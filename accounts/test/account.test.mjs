// What somebody does with their account, over HTTP: see it, change it, sign out, take with them what is kept,
// and delete it. Also with another of these, or a deletion, at every call to the database.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { TERMS_VERSION, copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { createActivity } from '../src/activity.mjs';
import { clearAll } from '../src/cookies.mjs';
import { createDeletions } from '../src/deletions.mjs';
import { createLog } from '../src/log.mjs';
import { accountNumber } from '../src/people.mjs';
import { idOf } from '../src/sessions.mjs';
import {
  FORM, STOP, SUBS, atCall, createBrowser, freePort, goAndReturn, lookInto, runsAgain, signIn,
} from './helpers.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ADA = accountNumber('google', SUBS.Ada);
const BEN = accountNumber('google', SUBS.Ben);
const CLEO = accountNumber('address', 'cleo@gmail.com'); // Google runs her mailbox, so she goes by it
const SECOND_ID = '100000000000000000009'; // another ID at Google, with Cleo's address
const RECORDING = { form: { record: true } }; // signs up in the US with the record on
const IN_GERMANY = { form: { country: 'DE', place: { region: 'DE', zone: 'Europe/Berlin' }, record: true } };
// One change of each kind that `settings` takes, for somebody in the US with the record on.
const CHANGES = [{ record: true }, { record: false }, { forget: true }, { country: 'DE' }];
// Those of them that remove what was recorded.
const REMOVALS = CHANGES.slice(1);

let clock = Date.now();
const now = () => clock;
// A real clock moves between one call to the database and the next.
const tick = () => { clock += 3; };
let local;
let deletions;

before(async () => { local = await startLocal({ port: await freePort(), now }); });
after(() => local?.close());

const { rows, rowsFor, record, everything, empty, assertGone, member } = lookInto(() => local, now);

const deletionsOn = (store) => createDeletions({
  store, activity: createActivity({ store, now }), now, log: createLog(() => {}),
});

async function anew() {
  // Past the hour the limits count, and the half minute the switches are kept.
  clock += 61 * MINUTE;
  local.fakes.google.spoil = null;
  await empty();
  await local.store.remove('switches', 'main');
  local.lines.length = 0;
  deletions = deletionsOn(local.store);
}
beforeEach(anew);

const call = (browser, name, body = {}, options) => browser.call(`/api/${name}`, body, options);
// A call of `settings` from the browser of `who`, whose page shows their own account.
const change = (who, body) => call(who.browser, 'settings', { ...body, number: who.number });
// A call from a browser that holds this value of the session cookie, whatever it was answered before.
const holding = (value, name, body) => call(createBrowser(local.origin), name, body, {
  headers: { cookie: `__session=${value}` },
});
const opens = async (value) => (await holding(value, 'me')).status;
const answered = (answer) => [answer.status, answer.body];
// What a call of `delete` names: the account the page shows, by its number and since when it is.
const shownBy = ({ number, asks }) => ({ number, since: asks.createdAt.toISOString() });
const DONE = [200, { done: true }];
const SIGNED_OUT = [401, { error: 'signed-out' }];
const TROUBLE = [500, { error: 'trouble' }];
const cleared = (name) => clearAll(copyOf('local'), `/api/${name}`);
// The mark: Ada's, in a browser that was not asked to keep her signed in, where nothing else is said.
const mark = (on, n, { letter = 'A', keep = false } = {}) => (`cs_account_local=${letter}.${on}.${n}; `
  + `Domain=csarko.localhost; Path=/; ${keep ? 'Max-Age=15552000; ' : ''}Secure; SameSite=Lax`);
const person = (number) => local.store.get('people', number);
const recordRow = (number) => local.store.get('deletions', `${number}.record`);
const iso = (at) => new Date(at).toISOString();
const removal = (off) => ({ askedAt: new Date(clock), off, done: true, endsAt: new Date(clock + 30 * DAY) });

test('me renews once in 24 hours, only from the account pages, and then sends the session and the mark cookie '
  + 'with a new Max-Age; a session that is not kept is never made longer', async () => {
  const { browser, session } = await member('Ada', ADA, { keep: true });
  const row = () => local.store.get('sessions', idOf(session));
  const signedIn = await row();
  const { n } = await person(ADA);
  const both = [
    `__session=${session}; Path=/; Max-Age=15552000; Secure; HttpOnly; SameSite=Lax`,
    mark(0, n, { keep: true }),
  ];
  const markAlone = both.slice(1);
  const me = async () => {
    const answer = await call(browser, 'me');
    assert.equal(answer.status, 200);
    return answer.cookies;
  };
  clock += DAY - 1;
  assert.deepEqual(await me(), markAlone);
  assert.deepEqual(await row(), signedIn);

  clock += 1;
  for (const origin of [local.origin.replace('accounts', 'games'), 'https://example.com']) {
    const refused = await call(browser, 'me', {}, { headers: { origin } });
    assert.deepEqual([refused.status, refused.cookies], [403, []], origin);
  }
  assert.deepEqual(await row(), signedIn);
  assert.deepEqual(await me(), both);
  assert.deepEqual(await row(), { ...signedIn, endsAt: new Date(clock + 180 * DAY), renewedAt: new Date(clock) });
  assert.deepEqual(await me(), markAlone);
  clock += DAY;
  assert.deepEqual(await me(), both);

  const ben = await member('Ben', BEN);
  const short = await local.store.get('sessions', ben.asks.by);
  clock += DAY;
  const later = await call(ben.browser, 'me');
  assert.deepEqual([later.status, later.cookies], [200, [mark(0, (await person(BEN)).n, { letter: 'B' })]]);
  assert.deepEqual(await local.store.get('sessions', ben.asks.by), short);
});

test('country US to DE turns the record off and removes what was recorded', async () => {
  const ada = await member('Ada', ADA, RECORDING);
  await member('Ben', BEN);
  const held = await person(ADA);
  clock += MINUTE;
  const moved = await change(ada, { country: 'DE' });
  const stored = await person(ADA);
  assert.deepEqual(stored, { ...held, country: 'DE', record: false, recordAt: new Date(clock), n: stored.n });
  assert.ok(stored.n > held.n);
  assert.deepEqual([moved.status, moved.body.person.country, moved.body.person.record], [200, 'DE', false]);
  assert.deepEqual(moved.cookies, [mark(0, stored.n)]);
  assert.deepEqual(await rowsFor('activity', ADA), []);
  assert.equal((await rowsFor('activity', BEN)).length, 1);
  assert.deepEqual(await recordRow(ADA), removal(true));

  // No other change of country touches the record, nor does leaving the US while it is off.
  await local.store.remove('deletions', `${ADA}.record`);
  await record(ADA);
  const untouched = async (countries, on) => {
    const { recordAt } = await person(ADA);
    for (const country of countries) {
      clock += MINUTE;
      const answer = await change(ada, { country });
      const found = await person(ADA);
      assert.equal(answer.status, 200, country);
      assert.deepEqual([found.country, found.record, found.recordAt], [country, on, recordAt]);
    }
    assert.equal((await rowsFor('activity', ADA)).length, 1);
    assert.equal(await recordRow(ADA), null);
  };
  await untouched(['US', 'FR'], false);
  await change(ada, { record: true });
  await untouched(['DE', 'US', 'US'], true);
});

test('a closed country is 403 {"error":"closed"} and nothing changes', async () => {
  const ada = await member('Ada', ADA, RECORDING);
  const refused = async (country) => {
    const held = await everything();
    const answer = await change(ada, { country });
    assert.deepEqual([answered(answer), answer.cookies], [[403, { error: 'closed' }], []], country);
    assert.deepEqual(await everything(), held, country);
  };
  await refused('CN'); // never open
  for (const [off, country] of [['eu', 'DE'], ['uk', 'GB']]) {
    await local.store.set('switches', 'main', { [off]: false });
    clock += MINUTE;
    await refused(country);
  }
});

test('record off or forget removes the rows and leaves deletions/<number>.record with its date and whether '
  + 'it was switched off', async () => {
  const ada = await member('Ada', ADA, RECORDING);
  await member('Ben', BEN);
  const removes = async (body, off) => {
    await record(ADA);
    clock += MINUTE;
    const answer = await change(ada, body);
    assert.equal(answer.status, 200);
    assert.deepEqual(await rowsFor('activity', ADA), []);
    assert.deepEqual(await recordRow(ADA), removal(off));
    return answer;
  };

  const held = await person(ADA);
  const off = await removes({ record: false }, true);
  const switched = await person(ADA);
  assert.deepEqual(switched, { ...held, record: false, recordAt: new Date(clock), n: switched.n });
  assert.deepEqual([off.body.person.record, off.cookies], [false, [mark(0, switched.n)]]);
  // Off already: the rows go all the same, and the account is not written again.
  await removes({ record: false }, true);
  assert.deepEqual(await person(ADA), switched);

  // Forgetting leaves the switch on. The account's counter moves on, so that a title sees in the mark that what was
  // recorded is gone.
  await change(ada, { record: true });
  const on = await person(ADA);
  const forgot = await removes({ forget: true }, false);
  const emptied = await person(ADA);
  assert.deepEqual(emptied, { ...on, n: emptied.n });
  assert.ok(emptied.n > on.n);
  assert.deepEqual([forgot.body.person.record, forgot.cookies], [true, [mark(1, emptied.n)]]);
  assert.equal((await rowsFor('activity', BEN)).length, 1);
});

test('sign out everywhere ends every session of that person and no other', async () => {
  const laptop = await member('Ada', ADA);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Ada', keep: true });
  const phones = phone.cookie('__session');
  const ben = await member('Ben', BEN);
  const bens = await rowsFor('sessions', BEN);

  const out = await call(laptop.browser, 'signout', { everywhere: true, number: ADA });
  assert.deepEqual([answered(out), out.cookies], [DONE, cleared('signout')]);
  assert.deepEqual([laptop.browser.cookie('__session'), laptop.browser.cookie('cs_account_local')], [null, null]);
  assert.deepEqual(await rowsFor('sessions', ADA), []);
  assert.deepEqual(await rowsFor('sessions', BEN), bens);
  assert.deepEqual([await opens(laptop.session), await opens(phones), await opens(ben.session)], [401, 401, 200]);
});

// A page that was open before somebody else signed in here still shows the account of before.
test('settings and signing out everywhere are for the account the page shows', async () => {
  const shared = await member('Ada', ADA);
  await signIn(shared.browser, { person: 'Ben', ...RECORDING });
  // The first read of Ben's value ends Ada's session.
  assert.equal((await call(shared.browser, 'me')).body.person.number, BEN);
  const held = await everything();
  const asks = [...CHANGES.map((body) => ['settings', body]), ['signout', { everywhere: true }]];
  for (const [name, body] of asks) {
    for (const number of [ADA, undefined]) {
      const answer = await call(shared.browser, name, { ...body, number });
      const at = `${name} ${JSON.stringify(body)} ${number}`;
      assert.deepEqual([answered(answer), answer.cookies], [[409, { error: 'other-account' }], []], at);
    }
  }
  assert.deepEqual(await everything(), held);
  for (const [name, body] of asks) {
    assert.equal((await call(shared.browser, name, { ...body, number: BEN })).status, 200, JSON.stringify(body));
  }
  assert.deepEqual(await rowsFor('sessions', BEN), []);
  // Signing out of this browser alone ends what it holds, whatever the page shows.
  await signIn(shared.browser, { person: 'Ben' });
  assert.deepEqual(answered(await call(shared.browser, 'signout', { number: ADA })), DONE);
});

test('delete and download without a fresh sign-in are 403 {"error":"not-fresh"}', async () => {
  const ada = await member('Ada', ADA);
  clock += 10 * MINUTE - 1;
  assert.equal((await call(ada.browser, 'download', { number: ADA })).status, 200);
  assert.equal((await call(ada.browser, 'me')).body.fresh, true);
  clock += 1;
  const held = await everything();
  for (const name of ['delete', 'download']) {
    const refused = await call(ada.browser, name, shownBy(ada));
    assert.deepEqual([answered(refused), refused.cookies], [[403, { error: 'not-fresh' }], []], name);
  }
  assert.deepEqual(await everything(), held);
  assert.equal((await call(ada.browser, 'me')).body.fresh, false);
  // Signed in again for it, it is fresh.
  await signIn(ada.browser, { person: 'Ada', goal: 'delete' });
  assert.deepEqual(answered(await call(ada.browser, 'delete', shownBy(ada))), DONE);
});

test('an account may download 10 times in any hour, counted once the call is confirmed and before anything is read; '
  + 'an account past them can still forget, switch off and delete', async () => {
  const ada = await member('Ada', ADA, RECORDING);
  const ben = await member('Ben', BEN);
  const download = (who, number = who.number) => call(who.browser, 'download', { number });
  // One that is refused for another reason does not count.
  assert.equal((await download(ada, BEN)).status, 409);
  for (let i = 1; i <= 10; i += 1) assert.equal((await download(ada)).status, 200, `download ${i}`);

  const { list } = local.store;
  let lists = 0;
  local.store.list = (...args) => {
    lists += 1;
    return list(...args);
  };
  local.lines.length = 0;
  const refused = await download(ada).finally(() => { local.store.list = list; });
  assert.deepEqual([answered(refused), refused.cookies, lists], [[429, { error: 'slow-down' }], [], 0]);
  assert.deepEqual(local.lines.map((each) => JSON.parse(each)),
    [{ severity: 'INFO', event: 'download', result: 'slow-down' }]);
  assert.equal((await download(ben)).status, 200);

  for (const body of [{ forget: true }, { record: false }]) assert.equal((await change(ada, body)).status, 200);
  assert.equal((await call(ada.browser, 'delete', shownBy(ada))).status, 200);
});

test('the download holds the person, sessions by date, activity and orders, and no token or hash', async () => {
  const laptop = await member('Cleo', CLEO, RECORDING);
  const made = clock;
  clock += MINUTE;
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo', keep: true });
  const first = phone.cookie('__session');
  // A second ID at Google with her address. It signs in on the phone too: the row of the phone's first
  // sign-in is there until the new value is read, and the new row holds its name.
  local.fakes.google.spoil = { claims: (good) => ({ ...good, sub: SECOND_ID }) };
  clock += MINUTE;
  await signIn(phone, { person: 'Cleo' });
  const second = phone.cookie('__session');

  // Rows whose names are in the other order than their dates.
  const signedIn = (at, keep) => ({
    how: 'google', keep, at: new Date(at), renewedAt: new Date(at), endsAt: new Date(at + (keep ? 180 : 2) * DAY),
  });
  await local.store.set('sessions', '0'.repeat(64), { person: CLEO, ...signedIn(clock + 1, false) });
  await local.store.set('sessions', 'f'.repeat(64), { person: CLEO, ...signedIn(made - DAY, false) });
  const newest = { person: CLEO, title: 'noisefloor', seconds: 40, at: new Date(clock + 1) };
  await local.store.set('activity', 'a-newest', newest);
  await local.store.set('activity', 'z-oldest', { person: CLEO, title: 'ascent', at: new Date(made + 1) });
  await record(BEN);

  clock += MINUTE;
  const answer = await call(laptop.browser, 'download', { number: CLEO });
  assert.deepEqual([answer.status, answer.cookies], [200, []]);
  const { account: { ways, ...account }, ...rest } = answer.body;
  assert.deepEqual(account, {
    number: CLEO, email: 'c.l.e.o@gmail.com', country: 'US', terms: TERMS_VERSION, termsAt: iso(made),
    record: true, recordAt: iso(made), since: iso(made),
  });
  // Her ID and her address are of one time, the second ID is later.
  assert.deepEqual(ways.map((way) => `${way.since} ${way.kind}`).sort(), [
    `${iso(made)} address`, `${iso(made)} google`, `${iso(made + 2 * MINUTE)} google`,
  ]);
  assert.deepEqual(ways.at(-1), { kind: 'google', since: iso(made + 2 * MINUTE) });
  const row = (at, keep) => JSON.parse(JSON.stringify(signedIn(at, keep)));
  // What the record holds of each of the three sign-ins.
  const recorded = (at) => ({
    title: null, kind: 'signin', chapter: null, minutes: 0, device: 'unknown', system: 'unknown', browser: 'unknown',
    at: iso(at), endsAt: iso(at + 396 * DAY),
  });
  assert.deepEqual(rest, {
    signIns: [
      row(made - DAY, false), row(made, false), row(made + MINUTE, true), row(made + 2 * MINUTE, false),
      row(made + 2 * MINUTE + 1, false),
    ],
    activity: [
      recorded(made),
      { title: 'dayhike', at: iso(made) },
      { title: 'ascent', at: iso(made + 1) },
      recorded(made + MINUTE),
      recorded(made + 2 * MINUTE),
      { title: 'noisefloor', seconds: 40, at: iso(made + 2 * MINUTE + 1) },
    ],
    orders: [],
  });

  const names = [...await rows('sessions'), ...await rows('identities'), ...await rows('activity')].map(({ id }) => id);
  for (const secret of [laptop.session, first, second, ...names]) assert.ok(!answer.text.includes(secret), secret);
  assert.doesNotMatch(answer.text, /[0-9a-f]{64}|[A-Za-z0-9_-]{43}/);
});

test('me says who it is, since when, and when this browser signed in', async () => {
  const laptop = await member('Cleo', CLEO);
  const made = clock;
  clock += HOUR;
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo' });
  local.lines.length = 0;
  const expected = (at, fresh) => ({
    person: {
      number: CLEO, email: 'c.l.e.o@gmail.com', country: 'US', record: false, since: iso(made), ways: ['google'],
    },
    own: null,
    browsers: 0,
    purchases: [],
    fresh,
    signedInAt: iso(at),
  });
  const onPhone = await call(phone, 'me');
  const marked = [mark(0, (await person(CLEO)).n, { letter: 'C' })];
  assert.deepEqual([onPhone.status, onPhone.body, onPhone.cookies], [200, expected(clock, true), marked]);
  assert.deepEqual((await call(laptop.browser, 'me')).body, expected(made, false));
  assert.deepEqual(answered(await call(createBrowser(local.origin), 'me')), SIGNED_OUT);
  assert.deepEqual(local.lines, []);
});

test('me brings the mark of this browser up to date', async () => {
  const laptop = await member('Ada', ADA);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Ada' });
  clock += MINUTE;
  assert.equal((await change(laptop, { record: true })).status, 200);
  assert.match(phone.cookie('cs_account_local'), /^A\.0\./);
  const { n } = await person(ADA);
  const answer = await call(phone, 'me');
  assert.deepEqual([answer.body.person.record, answer.cookies], [true, [mark(1, n)]]);
  assert.equal(phone.cookie('cs_account_local'), `A.1.${n}`);
});

test('settings takes exactly one of its three fields, and only values it knows', async () => {
  const ada = await member('Ada', ADA);
  const held = await everything();
  const bad = [
    {}, { again: true }, { number: ADA }, { country: 'DE', record: true }, { record: true, forget: true },
    { record: true, more: 1 }, { more: 1 }, { country: 'de' }, { country: 'XX' }, { country: 'EU' }, { country: null },
    { country: 5 }, { record: 'yes' }, { record: 1 }, { record: null }, { forget: false }, { forget: 'true' },
  ];
  for (const body of bad) {
    const answer = await call(ada.browser, 'settings', body);
    assert.deepEqual([answered(answer), answer.cookies], [[400, { error: 'bad-request' }], []], JSON.stringify(body));
  }
  assert.deepEqual(await everything(), held);
  assert.equal((await change(ada, { record: true, again: true })).status, 200);
});

test('the country it is already changes nothing, also where it is closed now', async () => {
  const ada = await member('Ada', ADA, IN_GERMANY);
  await local.store.set('switches', 'main', { eu: false });
  clock += MINUTE;
  const held = await everything();
  const { n } = await person(ADA);
  const same = await change(ada, { country: 'DE' });
  assert.deepEqual([same.status, same.body.person.country, same.cookies], [200, 'DE', [mark(1, n)]]);
  assert.deepEqual(await everything(), held);

  // Nor where the record is off and nothing of it is left to remove.
  await change(ada, { record: false });
  clock += MINUTE;
  const off = await everything();
  const again = await change(ada, { country: 'DE' });
  assert.deepEqual([again.status, again.cookies], [200, [mark(0, (await person(ADA)).n)]]);
  assert.deepEqual(await everything(), off);
});

test('the record switched on stores the choice and removes nothing; forgetting while it is off leaves '
  + 'off: true', async () => {
  const ada = await member('Ada', ADA, { keep: true });
  const held = await person(ADA);
  clock += MINUTE;
  const switched = await change(ada, { record: true });
  const on = await person(ADA);
  // The mark of a browser that keeps its person signed in is kept too.
  assert.deepEqual([switched.body.person.record, switched.cookies], [true, [mark(1, on.n, { keep: true })]]);
  assert.deepEqual(on, { ...held, record: true, recordAt: new Date(clock), n: on.n });
  assert.ok(on.n > held.n);
  assert.equal((await rowsFor('activity', ADA)).length, 1);
  assert.equal(await recordRow(ADA), null);
  // Once more: it is on already.
  clock += MINUTE;
  await change(ada, { record: true });
  assert.deepEqual(await person(ADA), on);

  await change(ada, { record: false });
  const off = await person(ADA);
  await record(ADA);
  clock += MINUTE;
  assert.equal((await change(ada, { forget: true })).status, 200);
  assert.deepEqual(await person(ADA), off);
  assert.deepEqual(await rowsFor('activity', ADA), []);
  assert.deepEqual(await recordRow(ADA), removal(true));
});

test('a change whose removal fails is 500 and stands, and resume() finishes the removal', async () => {
  for (const [body, country, on] of [
    [{ record: false }, 'US', false], [{ forget: true }, 'US', true], [{ country: 'DE' }, 'DE', false],
  ]) {
    await anew();
    const ada = await member('Ada', ADA, RECORDING);
    clock += MINUTE;
    const { removeWhere } = local.store;
    local.store.removeWhere = async () => STOP();
    const failed = await change(ada, body).finally(() => { local.store.removeWhere = removeWhere; });
    assert.deepEqual([answered(failed), failed.cookies], [TROUBLE, []]);
    const stored = await person(ADA);
    assert.deepEqual([stored.country, stored.record], [country, on]);
    assert.equal((await rowsFor('activity', ADA)).length, 2);
    assert.equal((await recordRow(ADA)).done, false);
    // Where the record is on again, what was recorded after the removal was asked for is not what was to go.
    if (!on) assert.equal((await change(ada, { record: true })).status, 200);
    await record(ADA, clock + 1);
    await local.resume();
    assert.deepEqual((await rowsFor('activity', ADA)).map((row) => +row.at), [clock + 1]);
    assert.equal((await recordRow(ADA)).done, true);
  }
});

test('a note that is stored while a switch-off is on its way goes too, also where resume() does the removal',
  async () => {
    const games = () => local.origin.replace('accounts', 'games');
    for (const body of [{ record: false }, { country: 'DE' }]) {
      const at = JSON.stringify(body);
      await anew();
      const ada = await member('Ada', ADA, RECORDING);
      const { run, removeWhere } = local.store;
      let noted;
      // The switch-off has taken its time and is not stored yet, so the record is still on for the note.
      local.store.run = (fn) => {
        local.store.run = run;
        return run(async (t) => {
          const result = await fn(t);
          clock += 3;
          const event = { title: 'dayhike', kind: 'open', visit: 'A'.repeat(22) };
          noted = await ada.browser.call('/api/note', event, { headers: { origin: games() } });
          return result;
        });
      };
      local.store.removeWhere = async () => STOP();
      const failed = await change(ada, body).finally(() => { local.store.removeWhere = removeWhere; });
      assert.deepEqual([answered(failed), noted.status], [TROUBLE, 204], at);
      assert.ok((await rowsFor('activity', ADA)).some((row) => row.at > (clock - 3)), at);
      clock += MINUTE;
      await local.resume();
      assert.deepEqual(await rowsFor('activity', ADA), [], at);
      assert.equal((await recordRow(ADA)).done, true, at);
    }
  });

test('a settings call that fails at any call has stored the change with the removal that belongs to it, or '
  + 'neither', async () => {
  let stops = 0;
  for (const body of REMOVALS) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${JSON.stringify(body)} ${side} call ${n}`;
        await anew();
        const ada = await member('Ada', ADA, RECORDING);
        const held = await person(ADA);
        const spy = atCall(local.store, { at: n, side, tick, act: STOP });
        const failed = await change(ada, body).finally(spy.undo);
        if (n > spy.calls()) break;
        stops += 1;
        assert.deepEqual([answered(failed), failed.cookies], [TROUBLE, []], at);
        const stored = await person(ADA);
        const asked = await recordRow(ADA) !== null;
        if (asked) assert.deepEqual([stored.country, stored.record], [body.country ?? 'US', body.forget === true], at);
        else assert.deepEqual(stored, held, at);
        await local.resume();
        assert.equal((await rowsFor('activity', ADA)).length, asked ? 0 : 2, at);
        assert.equal((await change(ada, body)).status, 200, at);
        assert.deepEqual(await rowsFor('activity', ADA), [], at);
      }
    }
  }
  assert.equal(stops, 2 * (13 + 10 + 18));
});

// Nobody calls `resume` here: the call that says the record is off removes what is left of it.
test('the same settings call again after one that failed at any call removes what was recorded', async () => {
  let stops = 0;
  for (const body of REMOVALS) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${JSON.stringify(body)} ${side} call ${n}`;
        await anew();
        const ada = await member('Ada', ADA, RECORDING);
        const spy = atCall(local.store, { at: n, side, tick, act: STOP });
        const failed = await change(ada, body).finally(spy.undo);
        if (n > spy.calls()) break;
        stops += 1;
        assert.deepEqual(answered(failed), TROUBLE, at);
        clock += MINUTE;
        assert.equal((await change(ada, body)).status, 200, at);
        assert.deepEqual(await rowsFor('activity', ADA), [], at);
        assert.equal((await recordRow(ADA)).done, true, at);
      }
    }
  }
  assert.equal(stops, 2 * (13 + 10 + 18));
});

test('leaving the US twice at once: each answer of 200 comes when the rows are gone', async () => {
  let runs = 0;
  // The second runs at every call of the first.
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `${side} call ${n}`;
      await anew();
      const ada = await member('Ada', ADA, RECORDING);
      const send = () => holding(ada.session, 'settings', { country: 'DE', number: ADA });
      let second;
      let leftThen;
      const spy = atCall(local.store, {
        at: n, side, tick,
        act: async () => {
          second = await send();
          leftThen = await rowsFor('activity', ADA);
        },
      });
      const first = await send().finally(spy.undo);
      if (n > spy.calls()) break;
      runs += 1;
      assert.deepEqual([second.status, leftThen], [200, []], at);
      assert.deepEqual([first.status, await rowsFor('activity', ADA)], [200, []], at);
    }
  }
  assert.equal(runs, 2 * 14);
});

test('settings and delete whose every step the database runs again do what they say', async () => {
  for (const body of CHANGES) {
    const at = JSON.stringify(body);
    await anew();
    const ada = await member('Ada', ADA, RECORDING);
    clock += MINUTE;
    const again = runsAgain(local.store);
    const answer = await change(ada, body).finally(again.undo);
    const country = body.country ?? 'US';
    const on = body.country ? false : body.record ?? true;
    const stored = await person(ADA);
    assert.deepEqual([stored.country, stored.record], [country, on], at);
    assert.deepEqual([answer.status, answer.body.person?.country, answer.body.person?.record], [200, country, on], at);
    assert.equal((await rowsFor('activity', ADA)).length, body.record === true ? 2 : 0, at);
  }

  await anew();
  const ada = await member('Ada', ADA, RECORDING);
  const again = runsAgain(local.store);
  const gone = await call(ada.browser, 'delete', shownBy(ada)).finally(again.undo);
  assert.deepEqual([answered(gone), gone.cookies], [DONE, cleared('delete')]);
  await assertGone(ADA);
});

test('two settings at once both count', async () => {
  let runs = 0;
  const [moves, off] = [{ country: 'FR' }, { record: false }];
  for (const [one, other] of [[moves, off], [off, moves]]) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${JSON.stringify(other)} ${side} call ${n} of ${JSON.stringify(one)}`;
        await anew();
        const ada = await member('Ada', ADA, IN_GERMANY);
        const send = (body) => holding(ada.session, 'settings', { ...body, number: ADA });
        let second;
        const spy = atCall(local.store, { at: n, side, tick, act: async () => { second = await send(other); } });
        const first = await send(one).finally(spy.undo);
        if (n > spy.calls()) break;
        runs += 1;
        assert.deepEqual([first.status, second.status], [200, 200], at);
        const { country, record: on } = await person(ADA);
        assert.deepEqual([country, on, await rowsFor('activity', ADA)], ['FR', false, []], at);
      }
    }
  }
  assert.equal(runs, 2 * (10 + 14));
});

test('settings of an account that is being deleted are 401 and change nothing', async () => {
  const ada = await member('Ada', ADA, RECORDING);
  // A deletion that was asked for and has removed nothing yet, so the session still opens.
  const broken = deletionsOn({ ...local.store, removeWhere: STOP });
  await assert.rejects(broken.ask(ADA, ada.asks), TypeError);
  const held = await everything();
  for (const body of CHANGES) {
    const answer = await change(ada, body);
    assert.deepEqual([answered(answer), answer.cookies], [SIGNED_OUT, []], JSON.stringify(body));
  }
  assert.deepEqual(await everything(), held);
  const again = await change(ada, { forget: true, again: true });
  assert.deepEqual([answered(again), again.cookies], [SIGNED_OUT, cleared('settings')]);
});

test('signing out ends this session alone; without one it says done and writes nothing; everywhere without '
  + 'one is 401', async () => {
  const laptop = await member('Ada', ADA);
  const [tablet, phone] = [createBrowser(local.origin), createBrowser(local.origin)];
  for (const browser of [tablet, phone]) await signIn(browser, { person: 'Ada' });
  const values = [laptop.session, tablet.cookie('__session'), phone.cookie('__session')];
  for (const [browser, body] of [[laptop.browser, {}], [tablet, { everywhere: false }]]) {
    const out = await call(browser, 'signout', body);
    assert.deepEqual([answered(out), out.cookies], [DONE, cleared('signout')]);
  }
  assert.deepEqual(await Promise.all(values.map(opens)), [401, 401, 200]);

  const held = await everything();
  // No session, an ended one, a made-up one.
  for (const headers of [{}, { cookie: `__session=${laptop.session}` }, { cookie: '__session=made-up' }]) {
    const send = (body) => call(createBrowser(local.origin), 'signout', body, { headers });
    const none = await send({});
    assert.deepEqual([answered(none), none.cookies], [DONE, cleared('signout')]);
    const all = await send({ everywhere: true });
    assert.deepEqual([answered(all), all.cookies], [SIGNED_OUT, []]);
    const again = await send({ everywhere: true, again: true });
    assert.deepEqual([answered(again), again.cookies], [SIGNED_OUT, cleared('signout')]);
  }
  assert.deepEqual(await everything(), held);
});

// A title's own sign-out, for the circle's menu on games. and films.
const fromTitle = (browser, body = {}, origin = local.origin.replace('accounts', 'games'), more = {}) => (
  browser.request('/api/out', { method: 'POST', body: JSON.stringify(body), headers: { origin, ...more } })
);

test('a title signs out this browser alone, whatever the body says, and clears what /api/signout clears; without a '
  + 'session it says done and writes nothing', async () => {
  const laptop = await member('Ada', ADA);
  await member('Ben', BEN);
  const [tablet, phone] = [createBrowser(local.origin), createBrowser(local.origin)];
  for (const browser of [tablet, phone]) await signIn(browser, { person: 'Ada' });
  const values = [laptop.session, tablet.cookie('__session'), phone.cookie('__session')];
  const bens = await rowsFor('sessions', BEN);
  for (const [browser, body, origin] of [
    [laptop.browser, { everywhere: true, number: ADA, again: true }, local.origin.replace('accounts', 'games')],
    [tablet, {}, local.origin.replace('accounts', 'films')],
  ]) {
    const out = await fromTitle(browser, body, origin);
    assert.deepEqual([answered(out), out.cookies], [DONE, cleared('out')]);
    assert.deepEqual([out.headers['access-control-allow-origin'], out.headers['access-control-allow-credentials']],
      [origin, 'true']);
    assert.deepEqual([browser.cookie('__session'), browser.cookie('cs_account_local')], [null, null]);
  }
  assert.deepEqual(await Promise.all(values.map(opens)), [401, 401, 200]);
  assert.deepEqual(await rowsFor('sessions', BEN), bens);

  const held = await everything();
  // No session, an ended one, a made-up one.
  for (const headers of [{}, { cookie: `__session=${laptop.session}` }, { cookie: '__session=made-up' }]) {
    for (const body of [{}, { everywhere: true }]) {
      const out = await fromTitle(createBrowser(local.origin), body, undefined, headers);
      assert.deepEqual([answered(out), out.cookies], [DONE, cleared('out')]);
    }
  }
  assert.deepEqual(await everything(), held);
});

test('a title\'s sign-out is taken from games. and films. only, by name, and their preflight is answered', async () => {
  const ada = await member('Ada', ADA);
  const held = await everything();
  for (const origin of [local.origin, 'https://example.com', 'https://games.csarko.sh',
    'https://fps-csarko--a-preview.web.app', 'null', undefined]) {
    const out = await ada.browser.request('/api/out', {
      method: 'POST', body: '{}', headers: { ...(origin && { origin }) },
    });
    assert.deepEqual([answered(out), out.cookies, out.headers['access-control-allow-origin']],
      [[403, { error: 'forbidden' }], [], undefined], String(origin));
    const asked = await ada.browser.request('/api/out', { method: 'OPTIONS', headers: { ...(origin && { origin }) } });
    assert.equal(asked.status, 403, String(origin));
  }
  assert.deepEqual(await everything(), held);
  for (const host of ['games', 'films']) {
    const origin = local.origin.replace('accounts', host);
    const asked = await ada.browser.request('/api/out', { method: 'OPTIONS', headers: { origin } });
    assert.deepEqual([asked.status, asked.headers['access-control-allow-origin']], [204, origin]);
  }
  assert.equal(await opens(ada.session), 200);
});

test('delete and download: another number is 409 {"error":"other-account"}, fresh or not, '
  + 'and changes nothing', async () => {
  const ada = await member('Ada', ADA);
  await member('Ben', BEN);
  const { since } = shownBy(ada);
  const refused = async () => {
    const held = await everything();
    for (const name of ['delete', 'download']) {
      for (const number of [BEN, ADA.toUpperCase(), '', undefined, 5]) {
        const answer = await call(ada.browser, name, { number, since });
        const at = `${name} ${number}`;
        assert.deepEqual([answered(answer), answer.cookies], [[409, { error: 'other-account' }], []], at);
      }
    }
    // Asked before whether the sign-in is fresh, as the number is.
    for (const other of [iso(clock + 1), since.replace('Z', '+00:00'), '', undefined, Date.parse(since)]) {
      const answer = await call(ada.browser, 'delete', { number: ADA, since: other });
      assert.deepEqual([answered(answer), answer.cookies], [[409, { error: 'other-account' }], []], `${other}`);
    }
    assert.deepEqual(await everything(), held);
  };
  await refused();
  clock += 11 * MINUTE;
  await refused();
});

test('the delete of a page that shows an account of before leaves the one made anew under its number', async () => {
  const cleo = await member('Cleo', CLEO);
  const { list } = local.store;
  local.store.list = async () => STOP();
  const failed = await call(cleo.browser, 'delete', shownBy(cleo)).finally(() => { local.store.list = list; });
  assert.deepEqual(answered(failed), TROUBLE);

  // In another tab: signing in finishes that deletion, and the form makes a new account.
  clock += MINUTE;
  await signIn(cleo.browser, { person: 'Cleo' });
  const anew = await person(CLEO);
  assert.equal(+anew.createdAt, clock);
  const held = await everything();
  const old = await call(cleo.browser, 'delete', shownBy(cleo));
  assert.deepEqual([answered(old), old.cookies], [[409, { error: 'other-account' }], []]);
  assert.deepEqual(await everything(), held);
  assert.deepEqual(answered(await call(cleo.browser, 'delete', { number: CLEO, since: iso(clock) })), DONE);
  await assertGone(CLEO);
});

test('a delete ends the sessions in every browser, clears the cookies here, and the person signs up again '
  + 'as somebody new', async () => {
  const laptop = await member('Cleo', CLEO, RECORDING);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo', keep: true });
  const phones = phone.cookie('__session');

  const gone = await call(laptop.browser, 'delete', shownBy(laptop));
  assert.deepEqual([answered(gone), gone.cookies], [DONE, cleared('delete')]);
  assert.deepEqual([laptop.browser.cookie('__session'), laptop.browser.cookie('cs_account_local')], [null, null]);
  await assertGone(CLEO);
  assert.deepEqual([await opens(laptop.session), await opens(phones)], [401, 401]);

  clock += MINUTE;
  const went = await goAndReturn(laptop.browser, { person: 'Cleo' });
  assert.equal((await laptop.browser.call('/api/finish', went.what)).body.new, true);
  assert.equal((await laptop.browser.call('/api/finish', { ...went.what, form: FORM })).body.done, true);
  const { body } = await call(laptop.browser, 'me');
  assert.deepEqual([body.person.number, body.person.since, body.person.record], [CLEO, iso(clock), false]);
});

test('a delete sent again after its answer was lost says done, to the browser that asked and to nobody '
  + 'else', async () => {
  const laptop = await member('Cleo', CLEO);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo' });
  await member('Ben', BEN);
  // The browser keeps its cookie: the answer that clears it never reached it.
  const send = (value, body = { number: CLEO }) => holding(value, 'delete', body);
  assert.deepEqual(answered(await send(laptop.session, shownBy(laptop))), DONE);
  // With the session gone there is no account to hold `since` against, and none is asked for.
  const again = await send(laptop.session);
  assert.deepEqual([answered(again), again.cookies], [DONE, cleared('delete')]);

  const held = await everything();
  const refused = async (answer, cookies = []) => {
    assert.deepEqual([answered(answer), answer.cookies], [SIGNED_OUT, cookies]);
  };
  await refused(await call(createBrowser(local.origin), 'delete', { number: CLEO }));
  await refused(await send(phone.cookie('__session')));
  await refused(await send('made-up'));
  await refused(await send('made-up', { number: CLEO, again: true }), cleared('delete'));
  for (const number of [BEN, `${CLEO}.record`, 'a/b', '', undefined, 5]) {
    await refused(await send(laptop.session, { number }));
  }
  const two = await call(createBrowser(local.origin), 'delete', { number: CLEO }, {
    headers: { cookie: `__session=${laptop.session}; __session=made-up` },
  });
  assert.deepEqual(answered(two), [409, { error: 'again' }]);
  assert.deepEqual(await everything(), held);

  // Nor does another browser go on with one that stopped after its sessions were gone.
  await anew();
  const cleo = await member('Cleo', CLEO);
  const { list } = local.store;
  local.store.list = async () => STOP();
  const failed = await call(cleo.browser, 'delete', shownBy(cleo)).finally(() => { local.store.list = list; });
  assert.deepEqual(answered(failed), TROUBLE);
  const stopped = await everything();
  await refused(await send('made-up'));
  assert.deepEqual(await everything(), stopped);
  assert.deepEqual(answered(await call(cleo.browser, 'delete', { number: CLEO })), DONE);
  await assertGone(CLEO);
});

test('a delete that fails at any call is 500 with the cookies left alone, and the same call again '
  + 'finishes it', async () => {
  let stops = 0;
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `${side} call ${n}`;
      await anew();
      const cleo = await member('Cleo', CLEO);
      const send = () => call(cleo.browser, 'delete', shownBy(cleo));
      const spy = atCall(local.store, { at: n, side, tick, act: STOP });
      const failed = await send().finally(spy.undo);
      if (n > spy.calls()) break;
      stops += 1;
      assert.deepEqual([answered(failed), failed.cookies], [TROUBLE, []], at);
      assert.equal(cleo.browser.cookie('__session'), cleo.session, at);
      const done = await send();
      assert.deepEqual([answered(done), done.cookies], [DONE, cleared('delete')], at);
      await assertGone(CLEO);
    }
  }
  assert.equal(stops, 2 * 21);
});

test('two deletes at once both say done', async () => {
  let runs = 0;
  // The second runs at every call of the first.
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `${side} call ${n}`;
      await anew();
      const cleo = await member('Cleo', CLEO);
      const send = () => holding(cleo.session, 'delete', shownBy(cleo));
      let second;
      const spy = atCall(local.store, { at: n, side, tick, act: async () => { second = await send(); } });
      const first = await send().finally(spy.undo);
      if (n > spy.calls()) break;
      runs += 1;
      assert.deepEqual([answered(first), answered(second)], [DONE, DONE], at);
      await assertGone(CLEO);
    }
  }
  assert.equal(runs, 2 * 21);
});

test('settings and signing out at every call of a deletion bring nothing back', async () => {
  let runs = 0;
  const others = [
    ...CHANGES.map((body) => ['settings', { ...body, number: CLEO }]),
    ['signout', {}], ['signout', { everywhere: true, number: CLEO }],
  ];
  for (const [name, body] of others) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${name} ${JSON.stringify(body)} ${side} call ${n} of a deletion`;
        await anew();
        const cleo = await member('Cleo', CLEO, RECORDING);
        const phone = createBrowser(local.origin);
        await signIn(phone, { person: 'Cleo' });
        let answer;
        const spy = atCall(local.store, {
          at: n, side, tick, act: async () => { answer = await call(phone, name, body); },
        });
        assert.equal(await deletions.ask(CLEO, cleo.asks).finally(spy.undo), true, at);
        if (n > spy.calls()) break;
        runs += 1;
        assert.ok([200, 401].includes(answer.status), `${at}: ${answer.status}`);
        await assertGone(CLEO);
        assert.deepEqual((await rows('deletions')).filter((row) => !row.done), [], at);
      }
    }
  }
  assert.equal(runs, 6 * 2 * 12);
});

test('a settings call from before a deletion changes nothing of an account made again while it ran', async () => {
  let runs = 0;
  for (const body of CHANGES) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${JSON.stringify(body)}, deleted and made again ${side} call ${n}`;
        await anew();
        const first = await member('Cleo', CLEO, RECORDING);
        let stored;
        const spy = atCall(local.store, {
          at: n, side, tick,
          act: async () => {
            assert.equal(await deletions.ask(CLEO, first.asks), true, at);
            clock += MINUTE;
            await member('Cleo', CLEO, RECORDING);
            stored = await everything();
          },
        });
        const answer = await holding(first.session, 'settings', { ...body, number: CLEO }).finally(spy.undo);
        if (n > spy.calls()) break;
        runs += 1;
        assert.ok([200, 401].includes(answer.status), `${at}: ${answer.status}`);
        assert.deepEqual(await everything(), stored, at);
      }
    }
  }
  assert.equal(runs, 108);
});

test('a download is whole or 401, also when the account is deleted while it runs, or deleted and made '
  + 'again', async () => {
  let runs = 0;
  for (const again of [false, true]) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `deleted${again ? ' and made again' : ''} ${side} call ${n}`;
        await anew();
        const cleo = await member('Cleo', CLEO, RECORDING);
        const download = () => holding(cleo.session, 'download', { number: CLEO });
        const whole = answered(await download());
        assert.deepEqual([whole[0], whole[1].activity.length, whole[1].signIns.length], [200, 2, 1]);
        const spy = atCall(local.store, {
          at: n, side, tick,
          act: async () => {
            assert.equal(await deletions.ask(CLEO, cleo.asks), true, at);
            clock += MINUTE;
            if (again) await member('Cleo', CLEO, RECORDING);
          },
        });
        const answer = answered(await download().finally(spy.undo));
        if (n > spy.calls()) break;
        runs += 1;
        assert.deepEqual(answer, answer[0] === 200 ? whole : SIGNED_OUT, at);
      }
    }
  }
  assert.equal(runs, 2 * 2 * 8);
});

test('the five calls answer the account pages only', async () => {
  const ada = await member('Ada', ADA);
  const held = await everything();
  const calls = {
    me: {}, settings: { forget: true, number: ADA }, download: { number: ADA }, delete: shownBy(ada), signout: {},
  };
  for (const [name, body] of Object.entries(calls)) {
    for (const origin of [local.origin.replace('accounts', 'games'), 'https://example.com', null]) {
      const answer = await ada.browser.request(`/api/${name}`, {
        method: 'POST', body: JSON.stringify(body), headers: { ...(origin && { origin }) },
      });
      assert.deepEqual([answered(answer), answer.cookies], [[403, { error: 'forbidden' }], []], `${name} ${origin}`);
    }
  }
  assert.deepEqual(await everything(), held);
  for (const [name, body] of Object.entries(calls)) {
    assert.equal((await call(ada.browser, name, body)).status, 200, name);
  }
});

test('a renewal at every call of a deletion brings no session back', async () => {
  // A whole `me` that renews at every call of a deletion, and a whole deletion at every call of such a `me`.
  const runs = [0, 0];
  for (const [which, inside] of ['me', 'deletion'].entries()) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `a ${inside} ${side} call ${n}`;
        await anew();
        const cleo = await member('Cleo', CLEO);
        const phone = createBrowser(local.origin);
        await signIn(phone, { person: 'Cleo', keep: true });
        clock += DAY;
        const me = () => call(phone, 'me');
        const remove = () => deletions.ask(CLEO, cleo.asks);
        const [outer, act] = inside === 'me' ? [remove, me] : [me, remove];
        const spy = atCall(local.store, { at: n, side, tick, act });
        await outer().finally(spy.undo);
        if (n > spy.calls()) break;
        runs[which] += 1;
        await assertGone(CLEO);
        assert.equal(await opens(phone.cookie('__session') ?? cleo.session), 401, at);
      }
    }
  }
  assert.deepEqual(runs, [2 * 12, 2 * 9]);
});

test('a renewal that crosses with signing out or a deletion puts the session back only where it was stored '
  + 'first', async () => {
  let runs = 0;
  const putBack = [];
  for (const what of ['signout', 'delete']) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${what} ${side} call ${n}`;
        await anew();
        const cleo = await member('Cleo', CLEO);
        const phone = createBrowser(local.origin);
        await signIn(phone, { person: 'Cleo', keep: true });
        clock += DAY;
        const act = what === 'signout' ? () => call(phone, 'signout') : () => deletions.ask(CLEO, cleo.asks);
        const spy = atCall(local.store, { at: n, side, tick, act });
        const answer = await call(phone, 'me').finally(spy.undo);
        if (n > spy.calls()) break;
        runs += 1;
        if (!answer.cookies.some((line) => line.startsWith('__session='))) continue;
        putBack.push(at);
        // What is put back opens nothing.
        assert.equal(await opens(phone.cookie('__session')), 401, at);
      }
    }
  }
  // The renewal is the last of the nine calls that `me` makes to the database.
  assert.deepEqual(putBack, ['signout after call 9', 'delete after call 9']);
  assert.equal(runs, 2 * 2 * 9);
});

test('settings, signout, delete and download write one line each with the result alone, and me writes '
  + 'none', async () => {
  const ada = await member('Ada', ADA);
  const ben = await member('Ben', BEN);
  local.lines.length = 0;
  await call(ada.browser, 'me');
  await change(ada, { country: 'DE' });
  await call(ada.browser, 'settings', {});
  await call(ada.browser, 'download', { number: ADA });
  await call(ada.browser, 'download', { number: BEN });
  await call(createBrowser(local.origin), 'signout', { everywhere: true });
  await call(ada.browser, 'signout', {});
  await fromTitle(createBrowser(local.origin));
  await call(ben.browser, 'delete', { number: ADA });
  await call(ben.browser, 'delete', shownBy(ben));
  const line = (event, result) => ({ severity: 'INFO', event, result });
  assert.deepEqual(local.lines.map((each) => JSON.parse(each)), [
    line('settings', 'ok'), line('settings', 'bad-request'),
    line('download', 'ok'), line('download', 'other-account'),
    line('signout', 'signed-out'), line('signout', 'done'), line('signout', 'done'),
    line('delete', 'other-account'), line('delete', 'done'),
  ]);
});
