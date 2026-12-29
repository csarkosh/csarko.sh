// Signing in over HTTP, through the local copy and its stand-in for Google: who gets which account and
// a session, who does not, and that whatever does not check out changes nothing.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { TERMS_VERSION, copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { clearAll } from '../src/cookies.mjs';
import { accountNumber } from '../src/people.mjs';
import { idOf } from '../src/sessions.mjs';
import { createAttempts } from '../src/signin/attempts.mjs';
import {
  FORM, SUBS, atCall, cookiesSet, createBrowser, freePort, goAndReturn, leave, newKept, runsAgain, signIn,
} from './helpers.mjs';

const MINUTE = 60_000;
const COLLECTIONS = ['attempts', 'identities', 'people', 'sessions', 'switches', 'deletions', 'activity'];
const ADA = accountNumber('google', SUBS.Ada);
const BEN = accountNumber('google', SUBS.Ben);
const CLEO = accountNumber('address', 'cleo@gmail.com'); // Google runs her mailbox, so she goes by it

let clock = Date.now();
const now = () => clock;
let local;
let google;

before(async () => {
  local = await startLocal({ port: await freePort(), now });
  ({ google } = local.fakes);
});
after(() => local?.close());

async function rows(name, { store } = local) {
  const found = [];
  await store.each(name, (row) => found.push(row));
  return found;
}
// The sessions that still open something: a replaced value leaves a row that leads on to the new one.
const live = async () => (await rows('sessions')).filter((session) => !session.next);
const everything = (where) => Promise.all(COLLECTIONS.map((name) => rows(name, where)));
async function wipe({ store }) {
  for (const name of COLLECTIONS) {
    for (const { id } of await rows(name, { store })) await store.remove(name, id);
  }
}

beforeEach(async () => {
  // Past the half minute the switches are kept, and the minute the limit counts.
  clock += MINUTE;
  await wipe(local);
  local.lines.length = 0;
  google.mood = 'ok';
  google.spoil = null;
  google.issuer = 'https://accounts.google.com';
});

// Holds the first two reads of a collection until both are there, or the first `pairs` of two, so that
// two calls are under way together, each having read what it did before the other wrote. Gives the way
// to undo it.
function together(collection, pairs = 1) {
  const get = local.store.get;
  let left = pairs;
  let waiting = [];
  local.store.get = async (name, id) => {
    const found = await get(name, id);
    if (name === collection && left > 0) {
      await new Promise((go) => {
        waiting.push(go);
        if (waiting.length < 2) return;
        for (const each of waiting) each();
        waiting = [];
        left -= 1;
      });
    }
    return found;
  };
  return () => { local.store.get = get; };
}

const browser = () => createBrowser(local.origin);
const signInPage = (query) => `${local.origin}/signin?${query}#_`;
const answered = (response) => [response.status, response.body];
const late = [410, { error: 'late' }];
const hashed = (text) => createHash('sha256').update(text).digest('base64url');
const none = async () => {
  assert.deepEqual(await rows('people'), []);
  assert.deepEqual(await rows('identities'), []);
  assert.deepEqual(await rows('sessions'), []);
};
// What a value of the session cookie still opens: 200 while it is good, 401 once it has ended. It asks
// with a start that needs a session, so asking is a use of the value.
const opens = async (value) => {
  const number = (await local.store.get('sessions', idOf(value)))?.person;
  const body = { provider: 'google', keptHash: newKept().keptHash, goal: 'delete', number };
  return (await browser().call('/api/start', body, { headers: { cookie: `__session=${value}` } })).status;
};
const logged = () => local.lines.map((line) => {
  const { severity, ...rest } = JSON.parse(line);
  return rest;
});

test('a new person fills the form, then has a session', async () => {
  const ada = browser();
  const went = await goAndReturn(ada);
  assert.equal(went.start.status, 200);
  assert.equal(went.back.status, 303);
  assert.match(went.back.location, new RegExp(`^${local.origin}/finish\\?a=[0-9a-f]{64}&v=[A-Za-z0-9_-]{43}#_$`));
  assert.equal(new URL(went.back.location).searchParams.get('a'), went.id);

  const first = await ada.call('/api/finish', went.what);
  assert.deepEqual(answered(first), [200, { new: true, provider: 'google', email: 'ada@example.com', goal: 'profile' }]);
  assert.deepEqual(first.cookies, []);
  await none();

  const done = await ada.call('/api/finish', { ...went.what, form: FORM });
  assert.deepEqual(answered(done), [200, { done: true, next: '/' }]);
  const person = await local.store.get('people', ADA);
  assert.deepEqual([person.email, person.country, person.terms, person.record], ['ada@example.com', 'US', TERMS_VERSION, false]);
  assert.equal(ada.cookie('cs_account_local'), `A.0.${person.n}`);
  assert.equal(ada.attributes('cs_account_local').domain, 'csarko.localhost');
  assert.match(ada.cookie('__session'), /^[A-Za-z0-9_-]{43}$/);
  assert.ok('httponly' in ada.attributes('__session'));
  const [session] = await rows('sessions');
  assert.deepEqual([session.person, session.how, session.keep], [ADA, 'google', false]);
});

test('a sign-in that began in a title leads back to it', async () => {
  const day = await signIn(browser(), { title: 'dayhike' });
  assert.equal(day.done.body.next, '/?back=dayhike');
  const noise = await signIn(browser(), { person: 'Ben', title: 'noisefloor', chapter: 'archive' });
  assert.equal(noise.done.body.next, '/?back=noisefloor&chapter=archive');
});

test('the attempt holds hashes, and less at each step', async () => {
  const ada = browser();
  const gone = await leave(ada, { title: 'noisefloor', chapter: 'live', keep: true });
  const attempt = () => local.store.get('attempts', gone.id);
  const asked = new URL(gone.start.body.url).searchParams;

  const { nonce, verifier, ...begun } = await attempt();
  assert.deepEqual(begun, {
    provider: 'google', goal: 'profile', keptHash: gone.keptHash, title: 'noisefloor', chapter: 'live', keep: true,
    whose: null, createdAt: new Date(clock), endsAt: new Date(clock + 10 * MINUTE),
  });
  assert.equal(asked.get('state'), gone.id);
  assert.equal(asked.get('nonce'), nonce);
  assert.match(nonce, /^[A-Za-z0-9_-]{43}$/);
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(verifier, nonce);
  assert.equal(asked.get('code_challenge'), hashed(verifier));
  assert.ok(!gone.start.body.url.includes(verifier), 'only its hash goes to Google');

  const back = await ada.press(gone.page, 'Ada');
  const v = new URL(back.location).searchParams.get('v');
  const { who, vHash, ...waiting } = await attempt();
  assert.deepEqual(who, { provider: 'google', sub: SUBS.Ada, email: 'ada@example.com', key: null });
  assert.equal(vHash, hashed(v));
  assert.deepEqual(waiting, { ...begun, endsAt: new Date(clock + 60 * MINUTE) });

  await ada.call('/api/finish', { id: gone.id, v, kept: gone.kept, form: FORM });
  assert.deepEqual(await attempt(), {
    goal: 'profile', title: 'noisefloor', chapter: 'live', keptHash: gone.keptHash, vHash, person: ADA,
    usedAt: new Date(clock), endsAt: new Date(clock + 60 * MINUTE),
  });
});

test("an attempt can be answered only by the provider it was begun for, and only Google's gets a verifier", async () => {
  const attempts = createAttempts({ store: local.store, now });
  const begun = await attempts.begin({
    provider: 'another', goal: 'profile', keptHash: newKept().keptHash, title: null, chapter: null, keep: false, whose: null,
  });
  assert.equal(begun.verifier, null);
  const stored = await everything();
  for (const sent of ['code=x', 'error=access_denied']) {
    const answer = await browser().request(`/auth/google?state=${begun.id}&${sent}`);
    assert.deepEqual([answer.status, answer.location], [303, signInPage('why=late')], sent);
  }
  assert.deepEqual(await everything(), stored);
});

test('/api/start with apple is 400 and /auth/apple is 404', async () => {
  const start = await browser().call('/api/start', { provider: 'apple', keptHash: newKept().keptHash, goal: 'profile' });
  assert.deepEqual(answered(start), [400, { error: 'bad-request' }]);
  for (const method of ['GET', 'POST']) {
    const answer = await browser().request('/auth/apple', { method });
    assert.deepEqual(answered(answer), [404, { error: 'not-found' }], method);
  }
  assert.deepEqual(await rows('attempts'), []);
});

test('a returning person has a session at once', async () => {
  await signIn(browser());
  const before = await local.store.get('people', ADA);
  clock += MINUTE;
  google.spoil = { claims: (good) => ({ ...good, email: 'new@example.com' }) };

  const again = browser();
  const went = await goAndReturn(again);
  const done = await again.call('/api/finish', went.what);
  assert.deepEqual(answered(done), [200, { done: true, next: '/' }]);
  const person = await local.store.get('people', ADA);
  assert.deepEqual(person, { ...before, email: 'new@example.com', n: person.n });
  assert.ok(person.n > before.n);
  assert.equal(again.cookie('cs_account_local'), `N.0.${person.n}`);
  assert.ok(again.cookie('__session'));
  assert.equal((await rows('people')).length, 1);
});

test('both Google issuers lead to the same account', async () => {
  await signIn(browser());
  google.issuer = 'accounts.google.com';
  const other = browser();
  const went = await goAndReturn(other);
  assert.deepEqual(answered(await other.call('/api/finish', went.what)), [200, { done: true, next: '/' }]);
  assert.equal((await rows('people')).length, 1);
});

test('somebody whose address Google has not verified signs in without one, and goes by the ID', async () => {
  google.spoil = { claims: (good) => ({ ...good, email_verified: false }) };
  const cleo = browser();
  const went = await goAndReturn(cleo, { person: 'Cleo' });
  assert.deepEqual(answered(await cleo.call('/api/finish', went.what)), [200, { new: true, provider: 'google', email: null, goal: 'profile' }]);
  assert.deepEqual(answered(await cleo.call('/api/finish', { ...went.what, form: FORM })), [200, { done: true, next: '/' }]);
  const number = accountNumber('google', SUBS.Cleo);
  const person = await local.store.get('people', number);
  assert.equal(person.email, null);
  assert.equal(cleo.cookie('cs_account_local'), `-.0.${person.n}`);
  assert.deepEqual((await rows('identities')).map((row) => [row.person, row.kind]), [[number, 'google']]);
});

test('Cleo in two browsers: one person, zbwq-t951-4qt8-rf48, and both stay signed in; Ada is xrpk-wgnb-nd9m-vywd', async () => {
  const [laptop, phone] = [browser(), browser()];
  await signIn(laptop, { person: 'Cleo' });
  await signIn(phone, { person: 'Cleo' });
  assert.deepEqual((await rows('people')).map((row) => row.id), ['zbwq-t951-4qt8-rf48']);
  for (const each of [laptop, phone, laptop]) assert.equal(await opens(each.cookie('__session')), 200);
  assert.deepEqual((await rows('sessions')).map((session) => session.person), [CLEO, CLEO]);

  await signIn(browser());
  assert.deepEqual((await rows('people')).map((row) => row.id), ['xrpk-wgnb-nd9m-vywd', 'zbwq-t951-4qt8-rf48']);
});

test('a second ID at Google with the same proven address signs into the account, also before a deletion', async () => {
  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  const account = await local.store.get('people', CLEO);
  const identities = await rows('identities');
  clock += MINUTE;
  google.spoil = { claims: (good) => ({ ...good, sub: '100000000000000000009', email: 'cleo@googlemail.com' }) };

  // A sign-in to delete counts as the same account, and writes no way in.
  const before = await goAndReturn(cleo, { person: 'Cleo', goal: 'delete' });
  assert.deepEqual(answered(await cleo.call('/api/finish', before.what)), [200, { done: true, next: '/' }]);
  assert.deepEqual(await rows('identities'), identities);

  const other = browser();
  const went = await goAndReturn(other, { person: 'Cleo' });
  assert.deepEqual(answered(await other.call('/api/finish', went.what)), [200, { done: true, next: '/' }]);
  assert.equal((await rows('identities')).length, 3);
  assert.equal((await rows('people')).length, 1);
  const person = await local.store.get('people', CLEO);
  assert.deepEqual(person, { ...account, n: person.n }, 'the address stays the one the account was made with');
  assert.ok(person.n > account.n);
});

test('the address of an account that goes by the ID follows Google; one that goes by its address keeps number, address and ways when it changes at Google', async () => {
  const ada = browser();
  await signIn(ada);
  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  const account = await local.store.get('people', CLEO);
  const kinds = async (number) => (await local.store.list('identities', 'person', number)).map((row) => row.kind).sort();

  // Ada's new address is one Google runs. Her account still goes by the ID, and gets no address as a way in.
  for (const [claims, email, letter] of [[{ email: 'zoe@gmail.com' }, 'zoe@gmail.com', 'Z'], [{ email_verified: false }, null, '-']]) {
    clock += MINUTE;
    google.spoil = { claims: (good) => ({ ...good, ...claims }) };
    await signIn(ada);
    assert.equal((await local.store.get('people', ADA)).email, email);
    assert.equal(ada.cookie('cs_account_local').split('.')[0], letter);
    assert.deepEqual(await kinds(ADA), ['google']);
  }

  google.spoil = { claims: (good) => ({ ...good, email: 'zoe@gmail.com' }) };
  await signIn(cleo, { person: 'Cleo' });
  const person = await local.store.get('people', CLEO);
  assert.deepEqual(person, { ...account, n: person.n });
  assert.equal(cleo.cookie('cs_account_local').split('.')[0], 'C');
  assert.deepEqual(await kinds(CLEO), ['address', 'google']);
  assert.equal((await rows('people')).length, 2);
  assert.equal((await rows('identities')).length, 3);
});

test('"Keep me signed in" lasts 180 days, and only true asks for it', async () => {
  const kept = browser();
  await signIn(kept, { keep: true });
  for (const name of ['__session', 'cs_account_local']) assert.equal(kept.attributes(name)['max-age'], '15552000', name);
  assert.equal((await rows('sessions'))[0].endsAt.getTime(), clock + 180 * 24 * 60 * MINUTE);

  const not = browser();
  await signIn(not, { keep: 'yes', person: 'Ben' });
  for (const name of ['__session', 'cs_account_local']) assert.equal(not.attributes(name)['max-age'], undefined, name);
});

test('v without the kept value, or the kept value without v, is late, and the right browser can still finish', async () => {
  const ada = browser();
  const went = await goAndReturn(ada);
  const { id, v, kept } = went.what;
  const wrong = newKept().kept;
  const stored = await everything();
  for (const what of [
    { id, v }, { id, kept }, { id, v, kept: wrong }, { id, v: wrong, kept }, { id, v: kept, kept: v },
    { id, v, kept: [kept] }, { id: 'f'.repeat(64), v, kept }, { id: 'a/b', v, kept }, { v, kept }, {},
  ]) {
    const answer = await ada.call('/api/finish', { ...what, form: FORM });
    assert.deepEqual(answered(answer), late, JSON.stringify(what));
    assert.deepEqual(answer.cookies, []);
  }
  assert.deepEqual(await everything(), stored);
  assert.deepEqual((await ada.call('/api/finish', { ...went.what, form: FORM })).body, { done: true, next: '/' });
});

test('an attempt that nobody has answered cannot be finished', async () => {
  const ada = browser();
  const gone = await leave(ada);
  const answer = await ada.call('/api/finish', { id: gone.id, v: gone.kept, kept: gone.kept, form: FORM });
  assert.deepEqual(answered(answer), late);
});

test('started in one browser and finished in another: neither has a session', async () => {
  const starter = browser();
  const other = browser();
  const gone = await leave(starter);
  const page = await other.request(gone.start.body.url);
  const back = await other.press(page, 'Ada');
  const v = new URL(back.location).searchParams.get('v');

  assert.deepEqual(answered(await other.call('/api/finish', { id: gone.id, v, kept: newKept().kept, form: FORM })), late);
  assert.deepEqual(answered(await starter.call('/api/finish', { id: gone.id, v: newKept().kept, kept: gone.kept, form: FORM })), late);
  assert.equal(starter.cookie('__session'), null);
  assert.equal(other.cookie('__session'), null);
  await none();
});

test('finish again after it worked: done while that session lives, late without it', async () => {
  // Ada goes by the ID at Google, Cleo by her address.
  for (const person of ['Ada', 'Cleo']) {
    await wipe(local);
    const own = browser();
    const { what } = await signIn(own, { person, title: 'dayhike' });
    const session = own.cookie('__session');

    const again = await own.call('/api/finish', what);
    assert.deepEqual(answered(again), [200, { done: true, next: '/?back=dayhike' }], person);
    assert.deepEqual(again.cookies, []);
    assert.equal(own.cookie('__session'), session);
    assert.equal((await rows('sessions')).length, 1);

    assert.deepEqual(answered(await browser().call('/api/finish', what)), late);
    const ben = browser();
    await signIn(ben, { person: 'Ben' });
    assert.deepEqual(answered(await ben.call('/api/finish', what)), late);
    own.forget('__session');
    assert.deepEqual(answered(await own.call('/api/finish', what)), late);
  }
});

test('two attempts at once: both finish, the last account stands', async () => {
  const both = browser();
  const first = await goAndReturn(both, { person: 'Ada' });
  const second = await goAndReturn(both, { person: 'Ben' });
  for (const went of [first, second]) {
    assert.deepEqual((await both.call('/api/finish', { ...went.what, form: FORM })).body, { done: true, next: '/' });
  }
  const signedIn = async () => (await live()).map((session) => session.person).sort();
  assert.deepEqual(await signedIn(), [BEN, ADA], 'the value the browser no longer has waits for the new one to be used');
  assert.match(both.cookie('cs_account_local'), /^B\./);
  assert.equal(await opens(both.cookie('__session')), 200);
  assert.deepEqual(await signedIn(), [BEN]);
  assert.equal((await rows('people')).length, 2);
});

test('signing in again, also as somebody else, ends the old value only once the new one is used', async () => {
  const shared = browser();
  await signIn(shared);
  for (const person of ['Ada', 'Ben']) {
    const old = shared.cookie('__session');
    await signIn(shared, { person });
    const fresh = shared.cookie('__session');
    assert.notEqual(fresh, old, person);
    assert.equal(await opens(old), 200, person);
    assert.equal(await opens(fresh), 200, person);
    assert.equal(await opens(old), 401, person);
  }
  assert.deepEqual((await live()).map((session) => session.person), [BEN]);
});

test('an answer that got lost: the old value goes on, and a second sign-in works', async () => {
  const ada = browser();
  await signIn(ada);
  const old = ada.cookie('__session');
  const { what } = await goAndReturn(ada);
  // The call as the browser made it, with an answer whose cookies never reach it.
  const lost = await browser().call('/api/finish', what, { headers: { cookie: `__session=${old}` } });
  assert.deepEqual(answered(lost), [200, { done: true, next: '/' }]);
  assert.equal(ada.cookie('__session'), old);
  assert.equal(await opens(old), 200);

  await signIn(ada);
  const fresh = ada.cookie('__session');
  assert.notEqual(fresh, old);
  assert.equal(await opens(old), 200);
  assert.equal(await opens(fresh), 200);
  assert.equal(await opens(old), 401);
});

test('a finish that is repeated writes nothing, however often', async () => {
  for (const goal of ['profile', 'delete', 'download']) {
    const next = '/';
    await wipe(local);
    const ada = browser();
    await signIn(ada);
    const old = ada.cookie('__session');
    clock += MINUTE;
    const { what } = await goAndReturn(ada, { goal, keep: true });
    // As above: the cookies of this answer never reach her browser.
    await browser().call('/api/finish', what, { headers: { cookie: `__session=${old}` } });
    const stored = await everything();

    for (let time = 1; time <= 20; time += 1) {
      const again = await ada.call('/api/finish', what);
      assert.deepEqual(answered(again), [200, { done: true, next }], `${goal} ${time}`);
      assert.deepEqual(again.cookies, [], `${goal} ${time}`);
    }
    assert.deepEqual(await everything(), stored, goal);
    assert.equal(ada.cookie('__session'), old);

    assert.equal(await opens(old), 200);
    await signIn(ada, { keep: true });
    const fresh = ada.cookie('__session');
    assert.notEqual(fresh, old);
    assert.equal(ada.attributes('__session')['max-age'], '15552000', goal);
    assert.equal(await opens(fresh), 200);
    assert.equal(await opens(old), 401);
  }
});

test('two tabs of one new person both finish, and there is one account', async () => {
  for (const [person, number, ways] of [['Ada', ADA, 1], ['Cleo', CLEO, 2]]) {
    await wipe(local);
    const tabs = browser();
    const first = await goAndReturn(tabs, { person });
    const second = await goAndReturn(tabs, { person });
    const undo = together('identities'); // both find nobody
    const done = await Promise.all([first, second].map((went) => tabs.call('/api/finish', { ...went.what, form: FORM })))
      .finally(undo);
    assert.deepEqual(done.map(answered), [[200, { done: true, next: '/' }], [200, { done: true, next: '/' }]], person);
    assert.deepEqual((await rows('people')).map((row) => row.id), [number]);
    assert.equal((await rows('identities')).length, ways);
  }
});

test('one attempt finished twice at once makes one session', async () => {
  for (const known of [false, true]) {
    await wipe(local);
    if (known) await signIn(browser());
    const sessions = (await rows('sessions')).length;
    const ada = browser();
    const { what } = await goAndReturn(ada);
    const undo = together('attempts'); // both see it unused
    const done = await Promise.all([1, 2].map(() => ada.call('/api/finish', { ...what, form: FORM }))).finally(undo);
    assert.deepEqual(done.map((answer) => answer.status).sort(), [200, 410], `known: ${known}`);
    assert.equal((await rows('sessions')).length, sessions + 1);
    assert.equal((await rows('people')).length, 1);
  }
});

test('an attempt that ends while Google is answering is late, with nothing else in the address', async () => {
  const ada = browser();
  const gone = await leave(ada, { title: 'dayhike' });
  clock += 599_000;
  google.spoil = { claims: (good) => { clock += 2_000; return good; } };
  const back = await ada.press(gone.page, 'Ada');
  assert.deepEqual([back.status, back.location], [303, signInPage('why=late')]);
});

test('601 seconds before Google answers is late, and so is 3,601 seconds on the form', async () => {
  const slow = browser();
  const gone = await leave(slow, { title: 'dayhike' });
  clock += 601_000;
  const back = await slow.press(gone.page, 'Ada');
  assert.deepEqual([back.status, back.location], [303, signInPage('why=late')]);

  const quick = browser();
  const inTime = await leave(quick);
  clock += 599_000;
  assert.match((await quick.press(inTime.page, 'Ada')).location, /\/finish\?/);

  const reading = browser();
  const { what } = await goAndReturn(reading, { person: 'Ben' });
  clock += 3_599_000;
  assert.equal((await reading.call('/api/finish', what)).body.new, true);
  clock += 2_000;
  assert.deepEqual(answered(await reading.call('/api/finish', { ...what, form: FORM })), late);
  await none();
});

test('Cancel leads back with the title and chapter, and the same attempt can still be answered', async () => {
  for (const [person, more] of [['Ada', ''], ['Ben', '&title=noisefloor&chapter=ear']]) {
    const visitor = browser();
    const gone = await leave(visitor, { person, ...(more && { title: 'noisefloor', chapter: 'ear' }) });
    const stored = await everything();
    const back = await visitor.press(gone.page, 'Cancel');
    assert.deepEqual([back.status, back.location], [303, signInPage(`why=cancelled${more}`)]);
    assert.deepEqual(await everything(), stored);
    assert.match((await visitor.press(gone.page, person)).location, /\/finish\?/);
  }
});

test('an unknown or missing state is late, and nothing else is in the address', async () => {
  const stored = await everything();
  const answers = [
    await browser().request('/auth/google?code=x&title=dayhike'),
    await browser().request(`/auth/google?state=${'a'.repeat(64)}&code=x`),
    await browser().request('/auth/google?state=..%2F..&error=access_denied'),
    await browser().request('/auth/google?error=access_denied'),
  ];
  for (const answer of answers) {
    assert.deepEqual([answer.status, answer.location, answer.cookies], [303, signInPage('why=late'), []]);
  }
  assert.deepEqual(await everything(), stored);
});

test("an answer that is no sign-in is refused, and the attempt can still be answered", async () => {
  const where = 'title=dayhike';
  const ada = browser();
  const gone = await leave(ada, { title: 'dayhike' });
  for (const query of ['error=server_error', 'error=user_cancelled_authorize', '', 'code=', 'code=of-nobody']) {
    const answer = await ada.request(`/auth/google?state=${gone.id}&${query}`);
    assert.equal(answer.location, signInPage(`why=refused&${where}`), query);
  }
  assert.match((await ada.press(gone.page, 'Ada')).location, /\/finish\?/);
});

test('a token that does not check out is refused, and the log says which check', async () => {
  google.spoil = { claims: (good) => ({ ...good, nonce: 'of-another-attempt' }) };
  const ada = browser();
  const gone = await leave(ada);
  local.lines.length = 0;
  assert.equal((await ada.press(gone.page, 'Ada')).location, signInPage('why=refused'));
  assert.deepEqual(logged(), [{ event: 'return', provider: 'google', goal: 'profile', result: 'refused', step: 'token', detail: 'nonce' }]);
});

test('a provider that is down leads to why=down', async () => {
  const ada = browser();
  const gone = await leave(ada, { title: 'noisefloor', chapter: 'hall' });
  google.mood = 'down';
  const back = await ada.press(gone.page, 'Ada');
  assert.deepEqual([back.status, back.location], [303, signInPage('why=down&title=noisefloor&chapter=hall')]);
  google.mood = 'ok';
  assert.match((await ada.press(gone.page, 'Ada')).location, /\/finish\?/);
});

test('a store that fails during the return leads to why=down, not to an error', async () => {
  for (const [method, where] of [['get', ''], ['run', '&title=dayhike']]) {
    const ada = browser();
    const gone = await leave(ada, { title: 'dayhike' });
    local.lines.length = 0;
    const working = local.store[method];
    const refusal = Object.assign(new TypeError('no database for ada@example.com'), { code: 14 });
    local.store[method] = async () => { throw refusal; };
    try {
      const back = await ada.press(gone.page, 'Ada');
      assert.deepEqual([back.status, back.location], [303, signInPage(`why=down${where}`)], method);
    } finally {
      local.store[method] = working;
    }
    assert.deepEqual(logged()[0], { event: 'crash', route: '/auth/google', name: 'TypeError', code: 14 });
    assert.equal(logged()[1].result, 'down');
    assert.doesNotMatch(local.lines.join('\n'), /example|database/);
  }
});

test('an attempt is answered once', async () => {
  const ada = browser();
  const went = await goAndReturn(ada);
  const stored = await everything();
  assert.equal((await ada.press(went.page, 'Ben')).location, signInPage('why=late'));
  assert.deepEqual(await everything(), stored);
});

const junkCode = (id, i) => browser().request(`/auth/google?state=${id}&code=junk-${i}`);
const refusedAt = (count) => Array(count).fill(signInPage('why=refused&title=dayhike'));
const lateAt = (count) => Array(count).fill(signInPage('why=late'));

test('one attempt is taken to Google five times and no more, one after the other or at once', async (t) => {
  const { mock } = t.mock.method(globalThis, 'fetch');
  const exchanges = () => mock.calls.filter((call) => call.arguments[0] === google.endpoints.token).length;

  const { id } = await leave(browser(), { title: 'dayhike' });
  const places = [];
  for (let i = 0; i < 7; i += 1) places.push((await junkCode(id, i)).location);
  assert.deepEqual(places, [...refusedAt(5), ...lateAt(2)]);
  assert.equal(exchanges(), 5);
  // What is not taken there goes on as before.
  assert.equal((await browser().request(`/auth/google?state=${id}`)).location, signInPage('why=refused&title=dayhike'));

  const other = await leave(browser(), { title: 'dayhike' });
  const answers = await Promise.all(Array.from({ length: 10 }, (_, i) => junkCode(other.id, i)));
  assert.deepEqual(answers.map((answer) => answer.location).sort(), [...lateAt(5), ...refusedAt(5)].sort());
  assert.equal(exchanges(), 10);
});

test('a good return as the fifth still signs in, and what is not taken to the provider does not count', async () => {
  const ada = browser();
  const gone = await leave(ada);
  for (let i = 0; i < 4; i += 1) await junkCode(gone.id, i);
  for (const query of ['error=access_denied', 'error=server_error', 'code=', '']) {
    for (let i = 0; i < 3; i += 1) await ada.request(`/auth/google?state=${gone.id}&${query}`);
  }
  const back = await ada.press(gone.page, 'Ada');
  const v = new URL(back.location).searchParams.get('v');
  assert.equal((await ada.call('/api/finish', { id: gone.id, v, kept: gone.kept, form: FORM })).body.done, true);
});

test('a good return after five tries is late', async () => {
  const ada = browser();
  const gone = await leave(ada, { title: 'dayhike' });
  for (let i = 0; i < 5; i += 1) await junkCode(gone.id, i);
  assert.equal((await ada.press(gone.page, 'Ada')).location, signInPage('why=late'));
});

test('the tries of an attempt are held until it is answered or its time is over', async () => {
  const attempts = createAttempts({ store: local.store, now });
  const begin = async () => {
    const { id } = await attempts.begin({ provider: 'google', keptHash: newKept().keptHash });
    return [id, await attempts.read(id)];
  };
  const [first, second] = [await begin(), await begin()];
  assert.equal(attempts.mayTry(...first), true);
  assert.equal(attempts.mayTry(...first), true);
  assert.equal(attempts.mayTry(...second), true);
  assert.equal(attempts.tracked, 2);
  assert.ok(await attempts.answer(first[0], 'google', { provider: 'google', sub: SUBS.Ada, email: null, key: null }));
  assert.equal(attempts.tracked, 1);
  clock += 10 * MINUTE;
  assert.equal(attempts.mayTry(...await begin()), true);
  assert.equal(attempts.tracked, 1);
});

// V8 can cut the state out of the address as a view that keeps the whole of it.
test('the tries that are held do not hold on to the address', () => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc');
  const heapUsed = () => { gc(); return process.memoryUsage().heapUsed; };
  const attempts = createAttempts({ store: local.store, now });
  const endsAt = new Date(clock + MINUTE);
  const start = heapUsed();
  for (let i = 0; i < 2000; i += 1) {
    // One flat string of its own, as the HTTP parser hands an address over.
    const query = Buffer.from(`state=${i.toString(16).padStart(64, '0')}&code=${'x'.repeat(15_000)}`).toString('latin1');
    attempts.mayTry(new URLSearchParams(query).get('state'), { endsAt });
  }
  const held = heapUsed() - start;
  assert.equal(attempts.tracked, 2000);
  assert.ok(held < 5_000_000, `${held} bytes held`);
});

test('two people coming back at once for one attempt: one is let in, the other is late', async () => {
  const both = browser();
  const gone = await leave(both);
  // Both see it unanswered. A second look outside the transaction would be held as well, and show.
  const undo = together('attempts', 2);
  const backs = await Promise.all(['Ada', 'Ben'].map((person) => both.press(gone.page, person))).finally(undo);
  const places = backs.map((back) => back.location);
  assert.equal(places.filter((place) => place === signInPage('why=late')).length, 1);
  assert.equal(places.filter((place) => place.startsWith(`${local.origin}/finish?`)).length, 1);
});

test('an account that is deleted while its person signs in is late, with no session', async () => {
  await signIn(browser());
  const ada = browser();
  const { what } = await goAndReturn(ada);
  const [attempts, identities, , sessions] = await everything();
  const get = local.store.get;
  local.store.get = async (name, id) => {
    const found = await get(name, id);
    if (name === 'people') await local.store.remove(name, id); // just after it was looked up
    return found;
  };
  const answer = await ada.call('/api/finish', what).finally(() => { local.store.get = get; });
  assert.deepEqual(answered(answer), late);
  assert.deepEqual(answer.cookies, []);
  // The attempt has not been used, and nothing else is written either.
  assert.deepEqual(await everything(), [attempts, identities, [], sessions, [], [], []]);
});

test('an account that create finds, and that is deleted before it is taken, is late, with no session', async () => {
  await signIn(browser());
  const ada = browser();
  const { what } = await goAndReturn(ada);
  const stored = await everything();
  // Nobody is found at first, as if another tab made the account just after. It is gone again by the
  // second look that is taken at it in the transaction.
  const { get, run } = local.store;
  local.store.get = async (name, id) => (name === 'identities' ? null : get(name, id));
  local.store.run = (fn) => run((t) => {
    let looked = 0;
    return fn({ ...t, get: async (name, id) => (name === 'people' && (looked += 1) > 1 ? null : t.get(name, id)) });
  });
  const answer = await ada.call('/api/finish', { ...what, form: FORM }).finally(() => Object.assign(local.store, { get, run }));
  assert.deepEqual(answered(answer), late);
  assert.deepEqual(answer.cookies, []);
  assert.deepEqual(await everything(), stored);
});

// Every write while `call` runs: a list for each transaction, and what is written outside of one.
async function writesOf(call) {
  const { run, set, remove } = local.store;
  const transactions = [];
  const outside = [];
  local.store.run = (fn) => run((t) => {
    const writes = [];
    transactions.push(writes);
    return fn({
      ...t,
      set: (name, id, doc) => { writes.push(`${name}/${id}`); t.set(name, id, doc); },
      remove: (name, id) => { writes.push(`${name}/${id}`); t.remove(name, id); },
    });
  });
  local.store.set = (name, id, doc) => { outside.push(name); return set(name, id, doc); };
  local.store.remove = (name, id) => { outside.push(name); return remove(name, id); };
  const answer = await call().finally(() => Object.assign(local.store, { run, set, remove }));
  return { answer, outside, transactions: transactions.filter((writes) => writes.length > 0) };
}

// So that no deletion comes between its steps, and a finish that fails can be asked for again.
test('a finish stores everything in one transaction, each document once, and nothing when it fails', async () => {
  for (const [what, documents, calls] of [
    ['a new person', ['attempts', 'identities', 'people', 'sessions'], 9],
    ['a known one', ['attempts', 'people', 'sessions'], 14],
    ['to delete', ['attempts', 'sessions'], 12],
  ]) {
    const goal = what === 'to delete' ? 'delete' : 'profile';
    // Ada's way back from Google, ready to be finished.
    const ready = async () => {
      await wipe(local);
      clock += MINUTE; // past what the switches are kept, so that every finish asks the same
      const ada = browser();
      if (what !== 'a new person') await signIn(ada);
      clock += MINUTE;
      const { what: sent } = await goAndReturn(ada, { goal });
      return () => ada.call('/api/finish', { ...sent, form: FORM });
    };

    let n = 1;
    for (; ; n += 1) {
      const finish = await ready();
      const stored = await everything();
      const fails = atCall(local.store, { at: n, act: () => { throw new TypeError('no database'); } });
      const answer = await finish().finally(fails.undo);
      if (n > fails.calls()) break;
      assert.deepEqual(answered(answer), [500, { error: 'trouble' }], `${what} ${n}`);
      assert.deepEqual(answer.cookies, []);
      assert.deepEqual(await everything(), stored, `${what} ${n}`);
    }
    assert.equal(n - 1, calls, `the calls of a finish, ${what}`);

    const finish = await ready();
    const { answer, outside, transactions } = await writesOf(finish);
    assert.equal(answer.body.done, true, what);
    assert.deepEqual(outside, [], what);
    assert.equal(transactions.length, 1, what);
    assert.deepEqual(transactions[0].map((each) => each.split('/')[0]).sort(), documents, what);
    assert.equal(new Set(transactions[0]).size, transactions[0].length, what);
  }
});

test('a form that does not pass stores nothing', async () => {
  const ada = browser();
  const { what } = await goAndReturn(ada);
  const stored = await everything();
  for (const [form, status, error] of [
    [{ ...FORM, agreed: false }, 400, 'form'],
    [{ ...FORM, agreed: 'true' }, 400, 'form'],
    [{ ...FORM, agreed: undefined, country: 'BR', terms: 'old' }, 400, 'form'],
    [{ ...FORM, country: undefined }, 400, 'form'],
    [{ ...FORM, country: 'XK' }, 400, 'form'],
    [{ ...FORM, country: ['US'] }, 400, 'form'],
    ['yes', 400, 'form'],
    [{ ...FORM, country: 'BR', terms: 'old' }, 403, 'closed'],
    [{ ...FORM, terms: 'old' }, 409, 'terms'],
    [{ ...FORM, terms: undefined }, 409, 'terms'],
  ]) {
    const answer = await ada.call('/api/finish', { ...what, form });
    assert.deepEqual(answered(answer), [status, { error }], JSON.stringify(form));
    assert.deepEqual(answer.cookies, []);
  }
  assert.deepEqual(await everything(), stored);
  assert.equal((await ada.call('/api/finish', { ...what, form: FORM })).body.done, true);
});

test('the activity record starts as the country and the browser say', async () => {
  const inGermany = { region: 'DE', zone: 'Europe/Berlin' };
  for (const [what, form, expected, headers] of [
    ['US from a US browser, nothing said', { record: undefined }, true],
    ['US from a US browser, yes', { record: true }, true],
    ['US from a US browser, no', { record: false }, false],
    ['US from a German browser, nothing said', { record: undefined, place: inGermany }, false],
    ['US from a German browser, yes', { record: true, place: inGermany }, true],
    ['US with a place that is no place', { record: undefined, place: 'US' }, false],
    ['US with a zone that is not text', { record: undefined, place: { region: 'US', zone: 7 } }, false],
    ['US with a very long zone', { record: undefined, place: { region: 'US', zone: 'x'.repeat(500) } }, false],
    ['DE, nothing said', { country: 'DE', record: undefined, place: inGermany }, false],
    ['DE, yes', { country: 'DE', record: true, place: inGermany }, true],
    ['DE, something else than true', { country: 'DE', record: 'yes' }, false],
    ['the page says do not sell or share', { record: true, gpc: true }, false],
    ['the request says do not sell or share', { record: true }, false, { 'sec-gpc': '1' }],
  ]) {
    await wipe(local);
    const ada = browser();
    const went = await goAndReturn(ada);
    const done = await ada.call('/api/finish', { ...went.what, form: { ...FORM, ...form } }, { headers });
    assert.equal(done.status, 200, what);
    assert.equal((await local.store.get('people', ADA)).record, expected, what);
    assert.match(ada.cookie('cs_account_local'), expected ? /^A\.1\./ : /^A\.0\./, what);
  }
});

test('with recording switched off, nobody is recorded', async () => {
  await local.store.set('switches', 'main', { recording: false });
  await signIn(browser(), { form: { record: true } });
  assert.equal((await local.store.get('people', ADA)).record, false);
});

test('closing the EU refuses a new German account and still signs an old one in', async () => {
  await signIn(browser(), { form: { country: 'DE' } });
  await local.store.set('switches', 'main', { eu: false });
  clock += 31_000;

  const ben = browser();
  const { what } = await goAndReturn(ben, { person: 'Ben' });
  const refused = await ben.call('/api/finish', { ...what, form: { ...FORM, country: 'DE' } });
  assert.deepEqual(answered(refused), [403, { error: 'closed' }]);
  assert.equal((await rows('people')).length, 1);

  const ada = browser();
  const old = await goAndReturn(ada);
  assert.equal((await ada.call('/api/finish', old.what)).body.done, true);
});

test('delete and download give a new value too: kept as the old one was, both cookies sent, nothing changed on the account', async () => {
  for (const keep of [true, false]) {
    await wipe(local);
    google.spoil = null;
    const ada = browser();
    await signIn(ada, { keep });
    const account = await local.store.get('people', ADA);
    const identities = await rows('identities');
    // A new address at Google, which only a sign-in that is one notes.
    google.spoil = { claims: (good) => ({ ...good, email: 'new@example.com' }) };
    for (const goal of ['delete', 'download']) {
      clock += 11 * MINUTE;
      const old = ada.cookie('__session');
      // What this sign-in was begun with does not count: the session is kept as it was.
      const went = await goAndReturn(ada, { goal, title: 'noisefloor', chapter: 'party', keep: !keep });
      assert.equal((await local.store.get('attempts', went.id)).whose, ADA);
      const done = await ada.call('/api/finish', went.what);
      // The way back to the title is kept, as after any other sign-in.
      const next = '/?back=noisefloor&chapter=party';
      assert.deepEqual(answered(done), [200, { done: true, next }]);
      assert.equal(done.cookies.length, 2);
      assert.notEqual(ada.cookie('__session'), old);
      for (const name of ['__session', 'cs_account_local']) {
        assert.equal(ada.attributes(name)['max-age'], keep ? '15552000' : undefined, `${name} ${keep}`);
      }
      assert.equal(ada.cookie('cs_account_local'), `A.0.${account.n}`);
      assert.deepEqual(await local.store.get('people', ADA), account, `${goal} leaves the account as it is`);
      assert.deepEqual(await rows('identities'), identities);

      const again = await ada.call('/api/finish', went.what);
      assert.deepEqual(answered(again), [200, { done: true, next }]);
      assert.deepEqual(again.cookies, []);
      const sessions = await live();
      assert.deepEqual(sessions.map((each) => [each.person, each.how, each.keep, each.at]), [[ADA, 'google', keep, new Date(clock)]]);
      assert.equal(await opens(old), 401);
    }
  }
});

test('delete finished twice at once: both calls say done', async () => {
  for (const person of ['Ada', 'Cleo']) {
    await wipe(local);
    const own = browser();
    await signIn(own, { person });
    const old = own.cookie('__session');
    clock += MINUTE;
    const { what } = await goAndReturn(own, { person, goal: 'delete' });
    const undo = together('attempts'); // both see it unused
    const done = await Promise.all([1, 2].map(() => own.call('/api/finish', what))).finally(undo);
    const deleted = [200, { done: true, next: '/' }];
    assert.deepEqual(done.map(answered), [deleted, deleted], person);
    assert.deepEqual(done.map((answer) => answer.cookies.length).sort(), [0, 2]);
    assert.equal(await opens(own.cookie('__session')), 200);
    assert.equal(await opens(old), 401);
  }
});

test('a sign-in finished twice at once by a browser that is signed in: both calls say done', async () => {
  const ada = browser();
  await signIn(ada);
  const old = ada.cookie('__session');
  clock += MINUTE;
  const { what } = await goAndReturn(ada);
  const undo = together('attempts');
  const done = await Promise.all([1, 2].map(() => ada.call('/api/finish', what))).finally(undo);
  assert.deepEqual(done.map(answered), [[200, { done: true, next: '/' }], [200, { done: true, next: '/' }]]);
  assert.deepEqual(done.map((answer) => answer.cookies.length).sort(), [0, 2]);
  assert.equal(await opens(ada.cookie('__session')), 200);
  assert.equal(await opens(old), 401);
});

// Firestore's client does that when a commit landed and only its answer was lost.
test('a sign-in whose every step the database runs again ends as any other', async (t) => {
  const { undo } = runsAgain(local.store);
  t.after(undo);
  const shared = browser();
  for (const [what, own, goal] of [
    ['somebody new', shared, 'profile'],
    ['somebody known', browser(), 'profile'],
    ['signed in here', shared, 'profile'],
    ['to delete', shared, 'delete'],
    ['to download', shared, 'download'],
  ]) {
    clock += MINUTE;
    const went = await goAndReturn(own, { goal });
    assert.match(went.back.location, /\/finish\?/, what);
    const old = own.cookie('__session');
    const sessions = (await live()).length;
    let done = await own.call('/api/finish', went.what);
    if (done.body.new) done = await own.call('/api/finish', { ...went.what, form: FORM });
    assert.deepEqual(answered(done), [200, { done: true, next: '/' }], what);
    assert.equal(done.cookies.length, 2, what);
    assert.notEqual(own.cookie('__session'), old, what);
    assert.equal((await live()).length, sessions + 1, what);
    // The first read of the new value ends the one it replaces.
    assert.equal((await own.call('/api/me', {})).status, 200, what);
    assert.equal((await live()).length, old ? sessions : sessions + 1, what);
  }
});

test('delete and download: another account is refused and nothing changes', async () => {
  for (const known of [true, false]) {
    await wipe(local);
    if (known) await signIn(browser(), { person: 'Ben' });
    const ada = browser();
    await signIn(ada);
    const went = await goAndReturn(ada, { goal: 'delete', person: 'Ben' });
    const stored = await everything();
    const answer = await ada.call('/api/finish', { ...went.what, form: FORM });
    assert.deepEqual(answered(answer), [409, { error: 'other-account' }], `known: ${known}`);
    assert.deepEqual(answer.cookies, []);
    assert.deepEqual(await everything(), stored);
  }
});

test('delete: a session that has changed to another account is refused', async () => {
  const shared = browser();
  await signIn(shared);
  const went = await goAndReturn(shared, { goal: 'delete' });
  await signIn(shared, { person: 'Ben' });
  assert.deepEqual(answered(await shared.call('/api/finish', went.what)), [409, { error: 'other-account' }]);
});

test('delete: somebody whose address has changed at Google since still gets to their account', async () => {
  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  google.spoil = { claims: (good) => ({ ...good, email: 'zoe@gmail.com' }) };
  const went = await goAndReturn(cleo, { person: 'Cleo', goal: 'delete' });
  assert.deepEqual(answered(await cleo.call('/api/finish', went.what)), [200, { done: true, next: '/' }]);
});

test('a start to delete or to download names the account that is signed in, or nothing is stored', async () => {
  const ada = browser();
  await signIn(ada);
  await signIn(browser(), { person: 'Ben' });
  const stored = await everything();
  const start = (who, goal, more) => who.call('/api/start', {
    provider: 'google', keptHash: newKept().keptHash, goal, ...more,
  });
  for (const goal of ['delete', 'download']) {
    clock += 61 * MINUTE; // past the hour that the limit on starting a sign-in counts
    for (const number of [accountNumber('google', SUBS.Ben), ADA.toUpperCase(), '', undefined, 5]) {
      const answer = await start(ada, goal, { number });
      const at = `${goal} ${number}`;
      assert.deepEqual([answered(answer), answer.cookies], [[409, { error: 'other-account' }], []], at);
    }
    // What does not fit is said first, and so is that nobody is signed in.
    assert.deepEqual(answered(await start(ada, goal, { keptHash: 'short' })), [400, { error: 'bad-request' }]);
    assert.deepEqual(answered(await start(browser(), goal, { number: ADA })), [401, { error: 'signed-out' }]);
  }
  assert.deepEqual(await everything(), stored);
  clock += 61 * MINUTE;
  for (const goal of ['delete', 'download']) {
    assert.equal((await start(ada, goal, { number: ADA })).status, 200, goal);
  }
  // A plain sign-in names no account, and one that is sent all the same is not looked at.
  assert.equal((await start(ada, 'profile', { number: 'somebody' })).status, 200);
});

test('a start or a finish that finds nobody signed in clears the cookies only when asked again', async () => {
  const ada = browser();
  await signIn(ada);
  const went = await goAndReturn(ada, { goal: 'delete' });
  await local.store.removeWhere('sessions', 'person', ADA);
  const asks = [
    ['/api/start', { provider: 'google', keptHash: newKept().keptHash, goal: 'delete', number: ADA }],
    ['/api/finish', went.what],
  ];
  for (const [path, body] of asks) {
    const once = await ada.call(path, body);
    assert.deepEqual([answered(once), once.cookies], [[401, { error: 'signed-out' }], []], path);
  }
  const mark = ada.cookie('cs_account_local');
  assert.ok(mark);
  for (const [path, body] of asks) {
    const again = await ada.call(path, { ...body, again: true });
    const expected = [[401, { error: 'signed-out' }], clearAll(copyOf('local'), path)];
    assert.deepEqual([answered(again), again.cookies], expected, path);
  }
  assert.deepEqual([ada.cookie('__session'), ada.cookie('cs_account_local')], [null, null]);
});

test('delete and download need a session, at the start and at the finish', async () => {
  const stranger = browser();
  for (const goal of ['delete', 'download']) {
    const answer = await stranger.call('/api/start', { provider: 'google', keptHash: newKept().keptHash, goal });
    assert.deepEqual(answered(answer), [401, { error: 'signed-out' }]);
  }
  assert.deepEqual(await rows('attempts'), []);

  const ada = browser();
  await signIn(ada);
  const went = await goAndReturn(ada, { goal: 'delete' });
  ada.forget('__session');
  assert.deepEqual(answered(await ada.call('/api/finish', went.what)), [401, { error: 'signed-out' }]);
  assert.equal(ada.cookie('__session'), null);
});

test('the list of people on the test copy is asked for the number of the account that was found, else for numberOf(who)', async (t) => {
  const test = await startLocal({ port: await freePort(), now, copy: { listedOnly: true } });
  t.after(() => test.close());
  const ada = createBrowser(test.origin);
  const { what } = await goAndReturn(ada);
  const stored = await everything(test);
  for (const more of [{}, { form: FORM }]) {
    const answer = await ada.call('/api/finish', { ...what, ...more });
    assert.deepEqual(answered(answer), [403, { error: 'not-listed', number: ADA }]);
    assert.deepEqual(answer.cookies, []);
  }
  assert.deepEqual(await everything(test), stored);

  await test.store.set('switches', 'main', { people: [ADA] });
  clock += 31_000;
  assert.equal((await ada.call('/api/finish', what)).body.new, true);
  assert.equal((await ada.call('/api/finish', { ...what, form: FORM })).body.done, true);

  // Ada's address is now one that Google runs. Her account is the one that is listed, as before.
  test.fakes.google.spoil = { claims: (good) => ({ ...good, hd: 'example.com' }) };
  const proven = createBrowser(test.origin);
  const found = await goAndReturn(proven);
  assert.equal((await proven.call('/api/finish', found.what)).body.done, true);
  test.fakes.google.spoil = null;

  const cleo = createBrowser(test.origin);
  const fresh = await goAndReturn(cleo, { person: 'Cleo' });
  assert.deepEqual(answered(await cleo.call('/api/finish', fresh.what)), [403, { error: 'not-listed', number: CLEO }]);

  await test.store.set('switches', 'main', { people: [] });
  clock += 31_000;
  const again = createBrowser(test.origin);
  const known = await goAndReturn(again);
  assert.equal((await again.call('/api/finish', known.what)).status, 403);
});

test('a provider without keys is off: with half a key and with none', async (t) => {
  for (const key of [{ id: 'local-google' }, { secret: 'local-secret' }, null]) {
    const without = await startLocal({ port: await freePort(), now, keys: { google: key } });
    t.after(() => without.close());
    const start = { provider: 'google', keptHash: newKept().keptHash, goal: 'profile' };
    const off = await createBrowser(without.origin).call('/api/start', start);
    assert.deepEqual(answered(off), [503, { error: 'off' }], JSON.stringify(key));
    assert.deepEqual(await rows('attempts', without), []);
  }
});

test('an unknown title, chapter, goal or provider is 400', async () => {
  const visitor = browser();
  const good = { provider: 'google', keptHash: newKept().keptHash, goal: 'profile' };
  for (const body of [
    { ...good, provider: 'github' },
    { ...good, provider: 'apple' },
    { ...good, provider: undefined },
    { ...good, provider: ['google'] },
    { ...good, goal: 'buy' },
    { ...good, goal: undefined },
    { ...good, keptHash: undefined },
    { ...good, keptHash: 'short' },
    { ...good, keptHash: [good.keptHash] },
    { ...good, title: 'nothing' },
    { ...good, title: 'https://example.com/' },
    { ...good, title: '' },
    { ...good, chapter: 'flat' },
    { ...good, title: 'noisefloor', chapter: 'nothing' },
    { ...good, title: 'dayhike', chapter: 'flat' },
  ]) {
    const answer = await createBrowser(local.origin).call('/api/start', body);
    assert.deepEqual(answered(answer), [400, { error: 'bad-request' }], JSON.stringify(body));
  }
  assert.deepEqual(await rows('attempts'), []);
  assert.equal((await visitor.call('/api/start', { ...good, title: null, chapter: null })).status, 200);
});

test('the eleventh start in a minute is 429', async () => {
  const eager = browser();
  const start = () => eager.call('/api/start', { provider: 'google', keptHash: newKept().keptHash, goal: 'profile' });
  for (let i = 1; i <= 10; i += 1) assert.equal((await start()).status, 200, `start ${i}`);
  assert.deepEqual(answered(await start()), [429, { error: 'slow-down' }]);
  assert.equal((await rows('attempts')).length, 10);
});

test('nothing logged holds a code, a token, an email, a number, a title or an address', async () => {
  const secrets = ['ada@', 'example.com', 'c.l.e.o', 'cleo@', 'gmail', SUBS.Ada, SUBS.Cleo, ADA, CLEO,
    'noisefloor', 'archive', '192.0.2', '66.249.84', 'csarko'];
  const ada = browser();
  const gone = await leave(ada, { title: 'noisefloor', chapter: 'archive' });
  await ada.press(gone.page, 'Cancel');
  const back = await ada.press(gone.page, 'Ada');
  const v = new URL(back.location).searchParams.get('v');
  const what = { id: gone.id, v, kept: gone.kept };
  await ada.call('/api/finish', what);
  await ada.call('/api/finish', { ...what, form: { ...FORM, agreed: false } });
  await ada.call('/api/finish', { ...what, form: FORM });
  await ada.call('/api/finish', what);
  await browser().call('/api/finish', what);
  const cleo = browser();
  const atCleo = await signIn(cleo, { person: 'Cleo' });
  await browser().call('/api/start', { provider: 'ada@example.com', goal: 'noisefloor' });
  secrets.push(gone.id, gone.kept, gone.keptHash, v, ada.cookie('__session'), atCleo.id, atCleo.v, cleo.cookie('__session'));
  for (const page of [gone.page, atCleo.page]) {
    for (const name of ['code', 'state']) {
      const values = [...page.text.matchAll(new RegExp(`name="${name}" value="([^"]+)"`, 'g'))].map(([, value]) => value);
      assert.ok(values.length > 0, `no ${name} was found on the provider's page`);
      secrets.push(...values);
    }
  }

  const text = local.lines.join('\n');
  for (const secret of secrets) assert.ok(!text.includes(secret), secret);
  const entry = (event, result, more) => ({ event, provider: 'google', goal: 'profile', result, ...more });
  assert.deepEqual(logged(), [
    entry('start', 'ok'),
    entry('return', 'cancelled'),
    entry('return', 'ok'),
    entry('finish', 'new'),
    entry('finish', 'form'),
    entry('finish', 'done'),
    { event: 'finish', goal: 'profile', result: 'done' },
    { event: 'finish', goal: 'profile', result: 'late' },
    entry('start', 'ok'),
    entry('return', 'ok'),
    entry('finish', 'new'),
    entry('finish', 'done'),
    { event: 'start', result: 'bad-request' },
  ]);
});

// Last, so that it sees every answer of this file.
test('a cookie is set by a finished sign-in, the mark alone by me, both are cleared by a start or finish asked again '
  + 'that finds nobody, and nothing else sets one', () => {
  assert.ok(cookiesSet.length > 10);
  const clearedBy = (where) => clearAll(copyOf('local'), where).map((line) => line.slice(0, line.indexOf('=')));
  for (const { method, path: where, status, body, names } of cookiesSet) {
    if (where === '/api/me') assert.deepEqual([method, status, names], ['POST', 200, ['cs_account_local']]);
    else if (status === 401) {
      const asked = [method, ['/api/start', '/api/finish'].includes(where), body.error, names];
      assert.deepEqual(asked, ['POST', true, 'signed-out', clearedBy(where)]);
    } else {
      assert.deepEqual([method, where, status, body.done], ['POST', '/api/finish', 200, true]);
    }
  }
});
