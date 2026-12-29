// Paying with a typed address, over HTTP, against the stand-ins for Google and Stripe.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocal } from '../dev.mjs';
import { accountNumber } from '../src/people.mjs';
import { idOf } from '../src/sessions.mjs';
import { FORM, SUBS, createBrowser, freePort, runsAgain, signIn } from './helpers.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KEPT = '15552000';
const ADA = accountNumber('google', SUBS.Ada);
const CLEO = accountNumber('address', 'cleo@gmail.com');
const KIM = accountNumber('address', 'kim@example.com');
const SAM = accountNumber('address', 'sam@example.com');
const COLLECTIONS = ['attempts', 'identities', 'people', 'sessions', 'orders', 'typed', 'moved', 'kept', 'days', 'switches',
  'deletions', 'activity', 'counts', 'mails'];

let clock = Date.now();
const now = () => clock;
let local;
let stripe;

before(async () => {
  local = await startLocal({ port: await freePort(), now });
  ({ stripe } = local.fakes);
});
after(() => local?.close());

async function rows(name) {
  const found = [];
  await local.store.each(name, (row) => found.push(row));
  return found;
}

beforeEach(async () => {
  clock += 2 * HOUR;
  for (const name of COLLECTIONS) {
    for (const { id } of await rows(name)) await local.store.remove(name, id);
  }
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false, fixedWhenDone: false });
  local.lines.length = 0;
});

const browser = () => createBrowser(local.origin);
const get = (name, id) => local.store.get(name, id);
const form = (more = {}) => ({ ...FORM, ...more });
const offer = (who, title = 'noisefloor') => who.call('/api/offer', { title });
const bought = (who, body) => who.call('/api/bought', body);
const pay = (who, id) => who.call('/api/pay', { id });
const move = (who, order, address) => who.call('/api/address', { order, address });
const me = (who) => who.call('/api/me', {});
const answered = ({ status, body }) => [status, body];
const tokenOf = (who) => who.cookie('__session');
const sessionOf = (who) => get('sessions', idOf(tokenOf(who)));
const markOf = (who) => who.cookie('cs_account_local');
const later = async (ms) => { clock += ms; };

/** What the buy page sends for a typed address. */
const checkout = (who, address, { title = 'noisefloor', keep = false, answers, ...more } = {}) => (
  who.call('/api/checkout', { title, address, form: form(answers), keep, ...more })
);

/** Continue to payment with a typed address. Gives the checkout's id. */
async function start(who, address = 'sam@example.com', how) {
  const answer = await checkout(who, address, how);
  assert.equal(answer.status, 200, answer.text);
  assert.ok(answer.body.id, answer.text);
  return answer.body.id;
}

/** The whole way: the page, paid, and Stripe's message. */
async function buy(who, address = 'sam@example.com', { country = 'US', ...how } = {}) {
  const id = await start(who, address, how);
  stripe.pay(id, { country });
  await stripe.send('checkout.session.completed', id);
  return id;
}

/** Somebody signed in with Google pays for a title. */
async function buyWithGoogle(who, title = 'noisefloor') {
  const { body: { person } } = await me(who);
  const { body } = await who.call('/api/checkout', { title, number: person.number });
  stripe.pay(body.id);
  await stripe.send('checkout.session.completed', body.id);
  return body.id;
}

const stateAtStripe = (id) => stripe.session(id).status;

test('before the payment the new session opens nothing; after it the one title, and still no email of the account, no '
  + 'other purchase, no download of the account and no deletion', async () => {
  const ada = browser();
  await signIn(ada);
  await buyWithGoogle(ada, 'sample');

  const other = browser();
  const id = await start(other, 'ada@example.com');
  assert.equal((await offer(other)).body.state, 'not-owned');
  assert.equal((await bought(other, { id })).body.state, 'open-page');
  assert.deepEqual(answered(await me(other)), [200, { person: null, own: null, browsers: 0, purchases: [], fresh: false }]);

  stripe.pay(id);
  assert.equal((await offer(other)).body.state, 'owned');
  assert.equal((await offer(other, 'sample')).body.state, 'not-owned');
  const answer = await me(other);
  // It lists what this browser paid for, and nothing of the account.
  const { purchases: listed, ...rest } = answer.body;
  assert.deepEqual([answer.status, rest], [200, { person: null, own: { record: false }, browsers: 0, fresh: false }]);
  assert.deepEqual(listed.map((each) => each.order), [id]);
  assert.equal((await other.call('/api/download', { number: ADA })).status, 409);
  assert.equal((await other.call('/api/delete', { number: ADA, since: new Date(clock).toISOString() })).status, 401);
  assert.equal((await other.call('/api/signout', { everywhere: true, number: ADA })).status, 403);
  // None of that ended what the browser has.
  assert.equal((await offer(other)).body.state, 'owned');
});

test('the checkout\'s id alone, from another browser: bought and address are 404 elsewhere, and pay gives no address', async () => {
  const sam = browser();
  const id = await start(sam);
  const other = browser();
  assert.deepEqual(answered(await bought(other, { id })), [404, { error: 'elsewhere' }]);
  assert.deepEqual(answered(await move(other, id, 'kim@example.com')), [404, { error: 'elsewhere' }]);
  assert.deepEqual(answered(await pay(other, id)), [403, { error: 'cookies' }]);
  await start(other, 'kim@example.com');
  const answer = await pay(other, id);
  assert.deepEqual(answered(answer), [409, { error: 'again' }]);
  assert.ok(!answer.text.includes('http'));
});

test('an address whose account owns the title already: the same answers as for any other; afterwards the account lists both', async () => {
  const ada = browser();
  await signIn(ada, { person: 'Dora' });
  const DORA = accountNumber('address', 'dora@example.org');
  await buyWithGoogle(ada);

  const shape = (answer) => [answer.status, Object.keys(answer.body), answer.cookies.map((line) => line.split('=')[0])];
  const owner = browser();
  const nobody = browser();
  const theirs = await checkout(owner, 'dora@example.org');
  const none = await checkout(nobody, 'kim@example.com');
  assert.deepEqual(shape(theirs), shape(none));
  assert.deepEqual(answered(await offer(owner)).map((each) => each.state ?? each),
    answered(await offer(nobody)).map((each) => each.state ?? each));
  stripe.pay(theirs.body.id);
  await stripe.send('checkout.session.completed', theirs.body.id);
  assert.equal((await local.store.list('orders', 'person', DORA)).filter((row) => row.state === 'owned').length, 2);
});

test('Cleo has a payment page open and a stranger types her address: the stranger gets a page of their own, and nothing '
  + 'of Cleo\'s changes', async () => {
  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  const { body } = await cleo.call('/api/checkout', { title: 'noisefloor', number: CLEO });
  const account = await get('people', CLEO);
  const row = await get('orders', body.id);

  const stranger = browser();
  const id = await start(stranger, 'cleo@gmail.com');
  assert.notEqual(id, body.id);
  assert.equal(stateAtStripe(body.id), 'open');
  assert.deepEqual(await get('people', CLEO), account);
  assert.deepEqual(await get('orders', body.id), row);
});

test('paid and refunded, once with an address that has an account and once with one that has none: offer and bought say '
  + 'the same, and typed has neither address nor answers any more; it keeps them where somebody has signed in since the '
  + 'payment', async () => {
  const ada = browser();
  await signIn(ada, { person: 'Dora' });
  const told = [];
  const ids = [];
  for (const address of ['dora@example.org', 'kim@example.com']) {
    const who = browser();
    const id = await buy(who, address);
    stripe.refund(id);
    await stripe.send('refund.created', id);
    const after = [(await offer(who)).body, (await bought(who, { id })).body];
    told.push(JSON.stringify(after));
    ids.push(id);
    const typed = await get('typed', id);
    assert.deepEqual(Object.keys(typed).sort(), ['endsAt', 'own', 'person'], address);
  }
  assert.equal(told[0], told[1]);

  const kim = browser();
  const id = await buy(kim, 'dora@example.org');
  await signIn(browser(), { person: 'Dora' });
  stripe.refund(id);
  await stripe.send('refund.created', id);
  const typed = await get('typed', id);
  assert.deepEqual([typed.address, typed.form.country], ['dora@example.org', 'US']);
});

test('bought in this browser, then signed in as somebody else: both open', async () => {
  const who = browser();
  const id = await buy(who);
  await signIn(who, { person: 'Ada' });
  await buyWithGoogle(who, 'sample');
  assert.equal((await offer(who)).body.state, 'owned');
  assert.equal((await offer(who, 'sample')).body.state, 'owned');
  assert.equal((await bought(who, { id })).body.state, 'owned');
  assert.equal((await me(who)).body.person.number, ADA);
});

test('signed in eleven minutes ago, then Continue to payment: delete is still 403 not-fresh', async () => {
  const ada = browser();
  await signIn(ada);
  const { body: { person } } = await me(ada);
  await later(11 * MINUTE);
  await buy(ada, 'kim@example.com', { title: 'sample' });
  await me(ada);
  await signIn(ada);
  await later(11 * MINUTE);
  await start(ada, 'sam@example.com');
  assert.deepEqual(answered(await ada.call('/api/delete', { number: ADA, since: person.since })), [403, { error: 'not-fresh' }]);
});

/** The cookie jar of a browser as two tabs see it when both asked before either heard back. */
async function twoTabs(addresses) {
  const who = browser();
  const [one, two] = await Promise.all(addresses.map((address) => checkout(who, address)));
  return { who, ids: [one.body.id, two.body.id], addresses };
}

test('two tabs at once, also with two addresses: the tab whose checkout the last value does not hold gets 409 again, that '
  + 'page is closed at Stripe, and asking once more both end on one open page', async () => {
  for (const addresses of [['sam@example.com', 'sam@example.com'], ['sam@example.com', 'kim@example.com']]) {
    const { who, ids } = await twoTabs(addresses);
    const session = await sessionOf(who);
    const held = session.holds.map((hold) => hold.order);
    assert.equal(held.length, 1);
    const tab = held[0] === ids[0] ? 1 : 0; // the tab that lost
    assert.deepEqual(answered(await pay(who, ids[tab])), [409, { error: 'again' }]);
    assert.equal(stateAtStripe(ids[tab]), 'expired');
    const again = await start(who, addresses[tab]);
    assert.equal((await pay(who, again)).status, 200);
    const open = [];
    for (const id of [...ids, again]) if (stateAtStripe(id) === 'open' && !open.includes(id)) open.push(id);
    assert.deepEqual(open, [again], addresses.join());
    // The other tab's press finds that page, or one of its own that takes its place.
    const other = await pay(who, ids[1 - tab]);
    if (ids[1 - tab] !== again) assert.equal(other.status, 409);
  }
});

test('the same address again: the same page, only the answers change; another spelling or address: the old page is '
  + 'closed before the new one is made; if the old one was paid meanwhile, "owned"', async () => {
  const who = browser();
  const first = await start(who, 'sam@example.com');
  const again = await start(who, 'sam@example.com', { answers: { country: 'DE' }, keep: true });
  assert.equal(again, first);
  assert.equal(stripe.count() >= 1, true);
  assert.deepEqual([(await get('typed', first)).form.country, (await get('typed', first)).keep], ['DE', true]);
  // A domain is compared in small letters, what stands before it letter for letter.
  const spelt = await start(who, 'Sam@example.com');
  assert.notEqual(spelt, first);
  assert.equal(stateAtStripe(first), 'expired');
  const other = await start(who, 'kim@example.com');
  assert.equal(stateAtStripe(spelt), 'expired');
  stripe.pay(other);
  assert.deepEqual(answered(await checkout(who, 'sam@example.com')), [200, { id: other, state: 'owned' }]);
});

test('an answer that got lost: the old value opens what it did, and the next Continue to payment works', async () => {
  const who = browser();
  const paid = await buy(who, 'sam@example.com', { title: 'sample' });
  await offer(who, 'sample');
  const old = tokenOf(who);
  // Another title is begun, and the answer with the new cookie never arrives.
  await start(who, 'sam@example.com');
  const lost = createBrowser(local.origin);
  const send = (body) => lost.call('/api/bought', body, { headers: { cookie: `__session=${old}` } });
  assert.equal((await send({ id: paid })).body.state, 'owned');
  const next = await checkout(lost, 'sam@example.com', {});
  assert.equal(next.status, 200);
  assert.equal((await pay(lost, next.body.id)).status, 200);
});

test('somebody with a copied value presses Continue to payment first, so that the owner\'s own value is the ended one: once '
  + 'the owner\'s page has asked again (401 with again: true) and the owner has signed in, the copy opens nothing; the same '
  + 'when the owner signs in without that call', async () => {
  for (const asks of [true, false]) {
    const owner = browser();
    await signIn(owner);
    const value = tokenOf(owner);
    const copy = browser();
    const taken = await copy.call('/api/checkout', { title: 'noisefloor', address: 'kim@example.com', form: form(), keep: false },
      { headers: { cookie: `__session=${value}` } });
    assert.equal(taken.status, 200);
    await me(copy);
    assert.equal((await me(copy)).status, 200);

    if (asks) {
      const answer = await owner.call('/api/checkout', { title: 'noisefloor', address: 'sam@example.com', form: form() });
      assert.equal(answer.status, 401);
      assert.deepEqual(answer.cookies, []);
      const again = await owner.call('/api/me', { again: true });
      assert.equal(again.status, 401);
      assert.ok(again.cookies.length);
    }
    await signIn(owner);
    assert.equal((await me(copy)).status, 401, String(asks));
    assert.equal((await me(owner)).status, 200);
    for (const { id } of await rows('sessions')) await local.store.remove('sessions', id);
  }
});

test('an ended value that nothing replaced changes nothing; signing out, there or everywhere, and a deletion leave no row '
  + 'of a value that was replaced', async () => {
  const stubs = async () => (await rows('sessions')).filter((row) => row.next).length;
  const gone = browser();
  await start(gone);
  await later(3 * HOUR);
  const before = await rows('sessions');
  assert.equal((await gone.call('/api/me', { again: true })).status, 401);
  assert.deepEqual(await rows('sessions'), before);

  // A chain of three: each value replaced and read.
  const chain = async () => {
    const who = browser();
    await signIn(who);
    for (const address of ['kim@example.com', 'sam@example.com']) {
      await start(who, address);
      assert.equal((await me(who)).status, 200);
    }
    return who;
  };
  for (const { id } of await rows('sessions')) await local.store.remove('sessions', id);
  const there = await chain();
  assert.equal(await stubs(), 2);
  await there.call('/api/signout', {});
  assert.deepEqual(await rows('sessions'), []);

  const everywhere = await chain();
  await everywhere.call('/api/signout', { everywhere: true, number: ADA });
  assert.deepEqual(await rows('sessions'), []);

  const doomed = await chain();
  const { body: { person } } = await me(doomed);
  await signIn(doomed, { goal: 'delete' });
  await doomed.call('/api/delete', { number: ADA, since: person.since });
  assert.deepEqual(await rows('sessions'), []);
});

test('no payment: a session that holds nothing else ends after two hours; one that has bought before, or where somebody '
  + 'is signed in, keeps its end, its cookie\'s age, its answers and its mark, and loses only the checkout', async () => {
  const fresh = browser();
  await start(fresh);
  assert.equal((await me(fresh)).status, 200);
  await later(2 * HOUR - MINUTE);
  assert.equal((await me(fresh)).status, 200);
  await later(2 * MINUTE);
  assert.equal((await me(fresh)).status, 401);

  const buyer = browser();
  await buy(buyer, 'sam@example.com', { keep: true });
  await offer(buyer);
  const signed = browser();
  await signIn(signed);
  for (const who of [buyer, signed]) {
    const before = await sessionOf(who);
    const mark = markOf(who);
    const id = await start(who, 'kim@example.com', { title: 'sample', answers: { country: 'DE' } });
    const held = await sessionOf(who);
    assert.deepEqual([held.endsAt, held.keep, held.own.country], [before.endsAt, before.keep, before.own?.country ?? null]);
    assert.equal(markOf(who), mark);
    await later(3 * HOUR);
    if (stateAtStripe(id) === 'open') stripe.expire(id);
    await stripe.send('checkout.session.expired', id);
    const after = await sessionOf(who);
    assert.deepEqual([after.endsAt, after.keep, after.holds.some((hold) => hold.order === id)], [before.endsAt, before.keep, false]);
    assert.equal((await me(who)).status, 200);
  }
});

test('paid, Stripe\'s message lost, and the browser back after three hours: open, with the end that keep says', async () => {
  for (const [keep, ends] of [[true, 180 * DAY], [false, 2 * DAY]]) {
    const who = browser();
    const id = await start(who, 'sam@example.com', { keep });
    stripe.pay(id);
    await later(3 * HOUR);
    assert.equal((await bought(who, { id })).body.state, 'owned');
    const session = await sessionOf(who);
    assert.equal(session.endsAt.getTime(), clock + ends);
    assert.equal(who.attributes('__session')['max-age'], keep ? KEPT : undefined);
    for (const name of ['orders', 'typed']) for (const { id: each } of await rows(name)) await local.store.remove(name, each);
  }
});

test('paid, and the browser never came back: Stripe\'s message moves the end of its session to 180 days, or two where '
  + '"Keep me signed in" was off, also when only the value before the last one ever arrived', async () => {
  for (const [keep, ends] of [[true, 180 * DAY], [false, 2 * DAY]]) {
    const who = browser();
    const id = await start(who, 'sam@example.com', { keep });
    const old = idOf(tokenOf(who));
    // The same again, and the answer is lost: the browser still has the value before.
    const lost = await who.call('/api/checkout', { title: 'noisefloor', address: 'sam@example.com', form: form(), keep },
      { headers: { cookie: `__session=${tokenOf(who)}` } });
    assert.equal(lost.body.id, id);
    stripe.pay(id);
    await later(HOUR);
    await stripe.send('checkout.session.completed', id);
    const typed = await get('typed', id);
    assert.equal(typed.session, null);
    const row = await get('sessions', old);
    assert.equal(row.endsAt.getTime(), clock + ends);
    for (const session of await rows('sessions')) {
      assert.equal(session.endsAt.getTime(), clock + ends);
      assert.equal(session.lapsesAt, undefined);
    }
    for (const name of ['orders', 'typed', 'sessions']) for (const { id: each } of await rows(name)) await local.store.remove(name, each);
  }
});

test('a bank payment on its way: the session stays, the address can be changed, and Ada is still signed in; when it '
  + 'fails, typed and the hold go, and Ada stays, with the end and the cookie\'s age from before; a session with nothing '
  + 'else in it ends', async () => {
  const fresh = browser();
  const id = await start(fresh);
  stripe.payLater(id);
  await stripe.send('checkout.session.completed', id);
  await later(3 * HOUR);
  assert.equal((await bought(fresh, { id })).body.state, 'processing');
  assert.equal((await move(fresh, id, 'kim@example.com')).status, 200);
  stripe.fail(id);
  await stripe.send('checkout.session.async_payment_failed', id);
  assert.equal(await get('typed', id), null);
  assert.equal(await sessionOf(fresh), null);
  assert.equal((await me(fresh)).status, 401);

  const ada = browser();
  await signIn(ada, { keep: true });
  const before = await sessionOf(ada);
  const other = await start(ada, 'kim@example.com');
  stripe.payLater(other);
  await stripe.send('checkout.session.completed', other);
  assert.equal((await me(ada)).body.person.number, ADA);
  stripe.fail(other);
  await stripe.send('checkout.session.async_payment_failed', other);
  const after = await sessionOf(ada);
  assert.deepEqual([after.person, after.endsAt, after.keep, after.holds], [ADA, before.endsAt, true, []]);
  assert.equal(await get('typed', other), null);
});

test('signed in as Ada, paying with kim@example.com: Ada stays until the payment is there, then this browser alone is '
  + 'signed out of that account and the title is open; whoever signed in here meanwhile stays', async () => {
  const ada = browser();
  await signIn(ada);
  const elsewhere = browser();
  await signIn(elsewhere);
  const id = await start(ada, 'kim@example.com');
  assert.equal((await me(ada)).body.person.number, ADA);
  stripe.pay(id);
  await stripe.send('checkout.session.completed', id);
  assert.equal((await me(ada)).body.person, null);
  assert.equal((await offer(ada)).body.state, 'owned');
  assert.match(markOf(ada), /^K\./);
  assert.equal((await me(elsewhere)).body.person.number, ADA);

  const second = browser();
  await signIn(second);
  const other = await start(second, 'kim@example.com', { title: 'sample' });
  await signIn(second, { person: 'Ben' });
  stripe.pay(other);
  await stripe.send('checkout.session.completed', other);
  const answer = await me(second);
  assert.equal(answer.body.person.email, 'ben@example.com');
  assert.equal((await offer(second, 'sample')).body.state, 'owned');
});

test('signed in with Google as Cleo and typing C.L.E.O@googlemail.com: a payment for that same account, how "google", '
  + 'and confirmed from the start', async () => {
  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  const id = await start(cleo, 'C.L.E.O@googlemail.com');
  const row = await get('orders', id);
  assert.deepEqual([row.person, row.how, Boolean(row.confirmedAt)], [CLEO, 'google', true]);
});

test('a move changes the number at Stripe, on the order and on typed, adds { at, from, to } to moves, and raises both '
  + 'counters; it holds after the next read and after the old account is deleted', async () => {
  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  const kim = browser();
  await signIn(kim, { person: 'Ada' });
  const who = browser();
  const id = await buy(who, 'cleo@gmail.com');
  // Signed in before the payment: nothing is confirmed.
  assert.equal((await get('orders', id)).confirmedAt, null);
  const counts = async () => [(await get('people', CLEO)).n, (await get('people', KIM))?.n];
  const before = (await get('people', CLEO)).n;
  const own = (await sessionOf(who)).own.n;
  const answer = await move(who, id, 'kim@example.com');
  assert.deepEqual(answered(answer), [200, { address: 'kim@example.com', changes: 2 }]);
  assert.equal(stripe.session(id).metadata.account, KIM);
  const row = await get('orders', id);
  assert.deepEqual([row.person, row.unmarked, row.confirmedAt], [KIM, false, null]);
  const typed = await get('typed', id);
  assert.deepEqual([typed.person, typed.address], [KIM, 'kim@example.com']);
  for (const moves of [row.moves, typed.moves]) {
    assert.deepEqual(moves, [{ at: new Date(clock), from: CLEO, to: KIM }]);
  }
  assert.deepEqual((await rows('moved')).map((each) => [each.id, each.person, each.order]), [[`${id}.${CLEO}`, CLEO, id]]);
  assert.ok((await counts())[0] > before);
  assert.ok((await sessionOf(who)).own.n > own);
  await later(2 * DAY);
  await bought(who, { id });
  await stripe.send('checkout.session.completed', id);
  assert.equal((await get('orders', id)).person, KIM);

  await signIn(cleo, { person: 'Cleo' });
  const { body: { person } } = await me(cleo);
  await signIn(cleo, { person: 'Cleo', goal: 'delete' });
  await cleo.call('/api/delete', { number: CLEO, since: person.since });
  await stripe.send('checkout.session.completed', id);
  assert.equal((await get('orders', id)).person, KIM);
});

test('the 4th change is no-more', async () => {
  const who = browser();
  const id = await buy(who, 'a1@example.com');
  for (const [address, changes] of [['a2@example.com', 2], ['a3@example.com', 1], ['a4@example.com', 0]]) {
    assert.deepEqual(answered(await move(who, id, address)), [200, { address, changes }]);
  }
  assert.deepEqual(answered(await move(who, id, 'a5@example.com')), [403, { error: 'no-more' }]);
  assert.equal((await bought(who, { id })).body.changes, 0);
});

test('a refunded or disputed purchase is locked, and nothing is written; after somebody signed in with the address it is '
  + 'confirmed; a sign-in before the payment, or before the last change, does not count', async () => {
  for (const spoil of [(id) => stripe.refund(id), (id) => stripe.dispute(id, 'needs_response')]) {
    const who = browser();
    const id = await buy(who, 'kim@example.com');
    spoil(id);
    const before = [await get('typed', id), await rows('moved')];
    assert.deepEqual(answered(await move(who, id, 'sam@example.com')), [403, { error: 'locked' }]);
    assert.equal((await get('orders', id)).person, KIM);
    assert.deepEqual((await rows('moved')), before[1]);
  }
  const dora = browser();
  await signIn(dora, { person: 'Dora' });
  const who = browser();
  const id = await buy(who, 'dora@example.org');
  assert.equal((await move(who, id, 'dora@example.org')).status, 200);
  // Moved away and back: the sign-in of before counts for neither.
  assert.equal((await move(who, id, 'kim@example.com')).status, 200);
  assert.equal((await move(who, id, 'dora@example.org')).status, 200);
  await signIn(browser(), { person: 'Dora' });
  assert.deepEqual(answered(await move(who, id, 'sam@example.com')), [403, { error: 'confirmed' }]);
  assert.equal((await bought(who, { id })).body.confirmed, true);
});

test('the answer to a move is the same whether the new address has an account or not', async () => {
  await signIn(browser(), { person: 'Dora' });
  const told = [];
  for (const address of ['dora@example.org', 'kim@example.com']) {
    const who = browser();
    const id = await buy(who, 'sam@example.com', {});
    const answer = await move(who, id, address);
    told.push([answer.status, { ...answer.body, address: null }, answer.cookies.map((line) => line.split('=')[0])]);
    for (const name of ['orders', 'typed']) for (const { id: each } of await rows(name)) await local.store.remove(name, each);
  }
  assert.deepEqual(told[0], told[1]);
});

test('a move that stops before Stripe has answered is finished by the next settle, never undone by it', async () => {
  const who = browser();
  const id = await buy(who);
  stripe.mood = 'down';
  assert.equal((await move(who, id, 'kim@example.com')).status, 200);
  assert.deepEqual([(await get('orders', id)).person, (await get('orders', id)).unmarked], [KIM, true]);
  assert.equal(stripe.session(id).metadata.account, SAM);
  stripe.mood = 'ok';
  await later(2 * DAY);
  await stripe.send('checkout.session.completed', id);
  assert.equal(stripe.session(id).metadata.account, KIM);
  assert.deepEqual([(await get('orders', id)).person, (await get('orders', id)).unmarked], [KIM, false]);
});

test('a settle that asked before the move and writes after it changes nothing, also where the move was finished by a '
  + 'settle', async () => {
  for (const finishedBySettle of [false, true]) {
    const who = browser();
    const id = await buy(who);
    // The first read is answered late: the move comes in between.
    const real = local.store.run;
    let held;
    const gate = new Promise((done) => { held = done; });
    let armed = true;
    local.store.run = async (fn) => {
      if (armed) {
        armed = false;
        await gate;
      }
      return real(fn);
    };
    const slow = stripe.send('checkout.session.completed', id);
    while (armed) await new Promise((done) => { setTimeout(done, 5); });
    await later(MINUTE);
    if (finishedBySettle) stripe.mood = 'ok';
    await move(who, id, 'kim@example.com');
    held();
    await slow;
    local.store.run = real;
    assert.deepEqual([(await get('orders', id)).person, stripe.session(id).metadata.account], [KIM, KIM]);
    for (const name of ['orders', 'typed']) for (const { id: each } of await rows(name)) await local.store.remove(name, each);
  }
});

test('the owner changed at Stripe itself: typed has the new number, and no address that is not that account\'s own', async () => {
  for (const [marked, address] of [[KIM, null], [SAM, 'sam@example.com']]) {
    const who = browser();
    const id = await buy(who);
    const { key, hook } = stripe.client;
    await fetch(`${stripe.origin}/v1/checkout/sessions/${id}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'stripe-version': '2026-12-16.endive' },
      body: new URLSearchParams([['metadata[account]', marked]]),
    });
    assert.ok(hook);
    await stripe.send('checkout.session.completed', id);
    const typed = await get('typed', id);
    assert.deepEqual([typed.person, typed.address], [marked, address]);
    for (const name of ['orders', 'typed']) for (const { id: each } of await rows(name)) await local.store.remove(name, each);
  }
});

test('Stripe refusing to change a finished checkout: kept/<checkout id> names the new number, and every later read goes '
  + 'by that', async () => {
  const who = browser();
  const id = await buy(who);
  stripe.fixedWhenDone = true;
  assert.equal((await move(who, id, 'kim@example.com')).status, 200);
  assert.deepEqual(await get('kept', id), { person: KIM });
  assert.equal(stripe.session(id).metadata.account, SAM);
  await later(2 * DAY);
  await stripe.send('checkout.session.completed', id);
  assert.equal((await get('orders', id)).person, KIM);
  assert.equal((await get('orders', id)).unmarked, false);
});

test('later reads of a paid order change nothing in the session: not the 180 days of /api/keep, asked for before the '
  + 'payment was there or after, not a record switched off since, not a sign-in made since', async () => {
  for (const keptBefore of [true, false]) {
    const who = browser();
    const id = await start(who);
    if (keptBefore) await who.call('/api/keep', {});
    stripe.pay(id);
    await stripe.send('checkout.session.completed', id);
    await who.call('/api/keep', {});
    const session = await sessionOf(who);
    assert.equal(session.endsAt.getTime(), clock + 180 * DAY);
    await local.store.set('sessions', idOf(tokenOf(who)), { ...session, own: { ...session.own, record: false, recordAt: new Date(clock) } });
    const off = await sessionOf(who);
    await later(2 * DAY);
    await stripe.send('checkout.session.completed', id);
    await bought(who, { id });
    const after = await sessionOf(who);
    assert.deepEqual([after.keep, after.own], [true, off.own]);
    await signIn(who);
    const signed = await sessionOf(who);
    await later(2 * DAY);
    await stripe.send('checkout.session.completed', id);
    assert.deepEqual([(await sessionOf(who)).person, (await sessionOf(who)).keep], [signed.person, signed.keep]);
    for (const name of ['orders', 'typed', 'sessions']) for (const { id: each } of await rows(name)) await local.store.remove(name, each);
  }
});

const RECORDING = { country: 'US', record: true };

test('the record switched off in this browser stays off: with same, and when a bank payment arrives whose form said yes', async () => {
  const switchOff = async (who) => {
    await later(MINUTE);
    const session = await sessionOf(who);
    await local.store.set('sessions', idOf(tokenOf(who)), { ...session, own: { ...session.own, record: false, recordAt: new Date(clock) } });
  };
  const who = browser();
  const id = await buy(who, 'sam@example.com', { answers: RECORDING });
  await offer(who);
  assert.equal((await sessionOf(who)).own.record, true);
  await switchOff(who);
  const answer = await who.call('/api/checkout', { title: 'sample', same: id });
  assert.equal(answer.status, 200, answer.text);
  assert.equal((await get('typed', answer.body.id)).form.record, false);
  stripe.pay(answer.body.id);
  await stripe.send('checkout.session.completed', answer.body.id);
  assert.equal((await sessionOf(who)).own.record, false);

  const bank = browser();
  const slow = await start(bank, 'kim@example.com', { answers: RECORDING });
  stripe.payLater(slow);
  await stripe.send('checkout.session.completed', slow);
  await switchOff(bank);
  stripe.succeed(slow);
  await stripe.send('checkout.session.async_payment_succeeded', slow);
  assert.equal((await sessionOf(bank)).own.record, false);
  assert.match(markOf(bank), /^_\./);
  await offer(bank);
  assert.match(markOf(bank), /^K\.0\./);
});

test('Remember me here, then another purchase with same: still 180 days', async () => {
  const who = browser();
  const id = await buy(who);
  await who.call('/api/keep', {});
  const answer = await who.call('/api/checkout', { title: 'sample', same: id });
  stripe.pay(answer.body.id);
  await stripe.send('checkout.session.completed', answer.body.id);
  await offer(who);
  const session = await sessionOf(who);
  assert.equal(session.keep, true);
  assert.equal(session.endsAt.getTime() >= clock + 180 * DAY - DAY, true);
  assert.equal(who.attributes('__session')['max-age'], KEPT);
});

test('a bank payment that arrives after a sign-in here with the other choice for "Keep me signed in": the choice of the '
  + 'sign-in stays', async () => {
  const who = browser();
  const id = await start(who, 'kim@example.com', { keep: false });
  stripe.payLater(id);
  await stripe.send('checkout.session.completed', id);
  await signIn(who, { keep: true });
  stripe.succeed(id);
  await stripe.send('checkout.session.async_payment_succeeded', id);
  await me(who);
  const session = await sessionOf(who);
  assert.equal(session.keep, true);
  assert.equal(who.attributes('__session')['max-age'], KEPT);
});

test('keep off, then /api/keep: both cookies last 180 days', async () => {
  const who = browser();
  await buy(who);
  await offer(who);
  assert.equal(who.attributes('__session')['max-age'], undefined);
  const answer = await who.call('/api/keep', {});
  assert.deepEqual(answered(answer), [200, {}]);
  for (const name of ['__session', 'cs_account_local']) assert.equal(who.attributes(name)['max-age'], KEPT, name);
  assert.equal((await sessionOf(who)).endsAt.getTime(), clock + 180 * DAY);
  assert.equal((await browser().call('/api/keep', {})).status, 401);
});

test('refusals in the order above, each alone and the first of two', async () => {
  const off = async (name) => {
    await local.store.set('switches', 'main', { [name]: false });
    await later(MINUTE);
  };
  const on = async (more = {}) => {
    await local.store.set('switches', 'main', more);
    await later(MINUTE);
  };
  const ask = async (body) => answered(await browser().call('/api/checkout', {
    title: 'noisefloor', address: 'sam@example.com', form: form(), keep: false, ...body,
  }));
  const cases = [
    [{ address: 'no' }, 400, 'address'],
    [{ address: 'sam@nomail.example.com' }, 400, 'no-mail'],
    [{ form: undefined }, 400, 'form'],
    [{ form: form({ country: 'BR' }) }, 403, 'closed'],
    [{ form: form({ terms: 'old' }) }, 409, 'terms'],
  ];
  await off('sales');
  assert.deepEqual(await ask({ title: 'dayhike' }), [503, { error: 'sales-off' }]);
  await on();
  assert.deepEqual(await ask({ title: 'dayhike' }), [404, { error: 'not-found' }]);
  await off('email');
  assert.deepEqual(await ask({ title: 'dayhike' }), [404, { error: 'not-found' }]);
  assert.deepEqual(await ask({ address: 'no' }), [403, { error: 'resting' }]);
  await on();
  for (const [i, [body, status, error]] of cases.entries()) {
    assert.deepEqual(await ask(body), [status, { error }], error);
    // With the one after it: the first of the two is said.
    const [next] = cases[i + 1] ?? [];
    if (next) assert.deepEqual(await ask({ ...next, ...body }), [status, { error }], `${error} first`);
  }
  assert.deepEqual(await ask({ address: 'sam@quiet.example.com' }).then(([status]) => status), 200);
  // The limits come last.
  await on({ limits: { 'pages-hour': 0 } });
  assert.deepEqual(await ask({}), [403, { error: 'resting' }]);
  assert.deepEqual(await ask({ form: form({ terms: 'old' }) }), [409, { error: 'terms' }]);
});

test('on the test copy an address that is not listed is told its number', async () => {
  const test = await startLocal({ port: await freePort(), now, copy: { listedOnly: true } });
  try {
    const answer = await createBrowser(test.origin).call('/api/checkout',
      { title: 'noisefloor', address: 'sam@example.com', form: form(), keep: false });
    assert.deepEqual(answered(answer), [403, { error: 'not-listed', number: SAM }]);
  } finally {
    await test.close();
  }
});

test('the mark: _.0.1 while the first payment is under way; after it the letter, the browser\'s own record and a higher '
  + 'number, also when /bought was never reached and only offer is asked', async () => {
  const who = browser();
  const id = await start(who, 'sam@example.com', { answers: RECORDING });
  assert.equal(markOf(who), '_.0.1');
  stripe.pay(id);
  await offer(who);
  assert.equal(markOf(who), 'S.1.2');
});

const opening = (visit = 'A'.repeat(22)) => ({ title: 'noisefloor', kind: 'open', visit });
const note = (who, body = opening()) => who.request('/api/note', {
  method: 'POST', body: JSON.stringify(body), headers: { origin: 'http://games.csarko.localhost:4180' },
});

test('the browser\'s own record: its notes go under own.id, never under the account; once somebody signs in there, notes '
  + 'go to the account\'s record', async () => {
  const origin = local.origin.replace('accounts', 'games');
  const send = (who, body = opening()) => who.request('/api/note', {
    method: 'POST', body: JSON.stringify(body), headers: { origin },
  });
  const who = browser();
  const id = await start(who, 'sam@example.com', { answers: RECORDING });
  assert.deepEqual(answered(await send(who)), [409, { error: 'record-off' }]);
  stripe.pay(id);
  await offer(who);
  assert.equal((await send(who)).status, 204);
  const { own } = await sessionOf(who);
  const found = await rows('activity');
  assert.deepEqual([...new Set(found.map((row) => row.person))], [own.id]);
  await signIn(who);
  await local.store.set('people', ADA, { ...await get('people', ADA), record: true });
  assert.equal((await send(who, opening('B'.repeat(22)))).status, 204);
  assert.deepEqual((await local.store.list('activity', 'person', ADA)).filter((row) => row.kind === 'open').length, 1);
  // Beside the purchase, which was recorded when a page first said that it is owned.
  assert.deepEqual((await local.store.list('activity', 'person', own.id)).map((row) => row.kind).sort(), ['open', 'purchase']);
});

test('after a lost dispute or two refunds among what this browser paid for that title: "support"; the same address from '
  + 'another browser is not', async () => {
  for (const spoil of [
    async (who) => {
      const id = await buy(who);
      stripe.dispute(id, 'lost');
      await stripe.send('charge.dispute.created', id);
    },
    async (who) => {
      for (let turn = 0; turn < 2; turn += 1) {
        const id = await buy(who);
        stripe.refund(id);
        await stripe.send('refund.created', id);
        await later(2 * HOUR);
      }
    },
  ]) {
    const who = browser();
    await spoil(who);
    assert.equal((await offer(who)).body.state, 'support');
    assert.deepEqual(answered(await checkout(who, 'sam@example.com')), [200, { state: 'support' }]);
    assert.equal((await checkout(browser(), 'sam@example.com')).body.state, undefined);
  }
});

test('a typed checkout ends as any other when the database runs every transaction again', async () => {
  const undo = runsAgain(local.store);
  try {
    const who = browser();
    await signIn(who);
    const id = await start(who, 'kim@example.com', { answers: RECORDING });
    assert.equal((await pay(who, id)).status, 200);
    stripe.pay(id);
    await stripe.send('checkout.session.completed', id);
    assert.equal((await offer(who)).body.state, 'owned');
    const session = await sessionOf(who);
    assert.deepEqual([session.person, session.own.letter, session.own.n], [null, 'K', 1]);
    assert.equal((await move(who, id, 'sam@example.com')).body.changes, 2);
    assert.equal((await get('typed', id)).moves.length, 1);
    assert.equal(stripe.session(id).metadata.account, SAM);
  } finally {
    undo.undo();
  }
});

test('a payment that arrives after the end of its session brings back the checkout alone, never the sign-in', async () => {
  // Signed in to the very account that pays, and to another one.
  for (const [person, address] of [['Cleo', 'cleo@gmail.com'], ['Ada', 'kim@example.com']]) {
    const who = browser();
    await signIn(who, { person });
    const id = await start(who, address);
    stripe.payLater(id);
    await stripe.send('checkout.session.completed', id);
    await later(3 * DAY);
    assert.equal((await me(who)).status, 401, person);
    stripe.succeed(id);
    await stripe.send('checkout.session.async_payment_succeeded', id);
    const { status, body } = await me(who);
    assert.deepEqual([status, body.person, body.purchases.map((each) => each.order)], [200, null, [id]], person);
    assert.equal((await offer(who)).body.state, 'owned', person);
  }
});

test('signing out with a value that somebody else has replaced ends what it led to, from the account pages and from a '
  + 'title', async () => {
  for (const path of ['/api/signout', '/api/out']) {
    const owner = browser();
    await signIn(owner);
    const value = tokenOf(owner);
    const copy = browser();
    await copy.call('/api/checkout', { title: 'noisefloor', address: 'kim@example.com', form: form(), keep: false },
      { headers: { cookie: `__session=${value}` } });
    assert.equal((await me(copy)).status, 200);
    const headers = path === '/api/out' ? { origin: 'http://games.csarko.localhost:' + new URL(local.origin).port } : {};
    assert.equal((await owner.call(path, {}, { headers })).status, 200, path);
    assert.equal((await me(copy)).status, 401, path);
    assert.deepEqual(await rows('sessions'), [], path);
  }
});

test('signing out a browser whose unpaid checkout has lapsed leaves no row that a payment could bring back', async () => {
  const who = browser();
  await start(who);
  await later(3 * HOUR);
  assert.equal((await who.call('/api/signout', {})).status, 200);
  assert.deepEqual(await rows('sessions'), []);
});

test('a payment that arrives while the same address is sent once more leaves the address with the purchase', async () => {
  const who = browser();
  const id = await start(who);
  const { run } = local.store;
  let paid = false;
  local.store.run = async (...args) => {
    const result = await run.apply(local.store, args);
    // Right after the open page was taken up again.
    if (result === 'stored' && !paid) {
      paid = true;
      stripe.pay(id);
      await stripe.send('checkout.session.completed', id);
    }
    return result;
  };
  try {
    await checkout(who, 'sam@example.com');
  } finally {
    local.store.run = run;
  }
  assert.ok(paid);
  assert.equal((await get('typed', id)).endsAt, null);
});

test('the address of a purchase is told to the browser that typed it, not to its account signed in elsewhere', async () => {
  const id = await buy(browser(), 'dora@example.org');
  const dora = browser();
  await signIn(dora, { person: 'Dora' });
  const { body } = await bought(dora, { id });
  assert.deepEqual([body.state, body.address, body.order], ['owned', undefined, undefined]);
});

test('after a sign-in with "Keep me signed in", what was bought with it off is told as kept', async () => {
  const who = browser();
  const id = await buy(who, 'kim@example.com');
  assert.equal((await bought(who, { id })).body.keep, false);
  await signIn(who, { keep: true });
  assert.equal((await bought(who, { id })).body.keep, true);
});

test('the typed row of a bank payment on its way has no end', async () => {
  const id = await start(browser());
  stripe.payLater(id);
  await stripe.send('checkout.session.completed', id);
  assert.equal((await get('typed', id)).endsAt, null);
});

test('a payment that lengthens a session sends the cookie again with its new age', async () => {
  const who = browser();
  await signIn(who);
  assert.equal(who.attributes('__session')['max-age'], undefined);
  const id = await start(who, 'kim@example.com', { keep: true });
  stripe.pay(id);
  await stripe.send('checkout.session.completed', id);
  await me(who);
  assert.equal(who.attributes('__session')['max-age'], KEPT);
});

test('a payment that arrives after a sign-in here reaches the session of that sign-in', async () => {
  const who = browser();
  const id = await start(who, 'kim@example.com');
  await signIn(who);
  stripe.pay(id);
  await stripe.send('checkout.session.completed', id);
  const session = await sessionOf(who);
  assert.deepEqual([session.holds[0].paid, session.own.letter, session.person], [true, 'K', ADA]);
});

test('"Remember me here" asked while the payment is on its way holds for somebody who is signed in, too', async () => {
  const who = browser();
  await signIn(who);
  const id = await start(who, 'kim@example.com');
  await who.call('/api/keep', {});
  assert.equal((await get('typed', id)).keep, true);
  stripe.pay(id);
  await stripe.send('checkout.session.completed', id);
  assert.equal((await sessionOf(who)).keep, true);
});

test('a purchase that support moves is no longer confirmed', async () => {
  const id = await buy(browser());
  await local.store.set('orders', id, { ...await get('orders', id), confirmedAt: new Date(clock) });
  const moving = (await import('../src/orders.mjs')).createOrders({
    store: local.store, stripe: { mark: async () => {} }, people: { change: () => {} }, now, log: { line: () => {}, alert: () => {} },
  });
  await moving.move(id, { number: KIM, address: null }, { by: 'support' });
  assert.equal((await get('orders', id)).confirmedAt, null);
});

// --- while Stripe cannot be reached ---

test('while Stripe cannot be reached, a browser whose checkout has lapsed unseen reads its pages and signs in, and keeps '
  + 'the checkout', async () => {
  const who = browser();
  const id = await start(who);
  // Paid, and Stripe's message is lost.
  stripe.pay(id);
  await later(3 * HOUR);
  stripe.mood = 'down';
  for (const answer of [await me(who), await offer(who), await bought(who, { id }), await me(who)]) {
    assert.ok(answer.status < 500, `${answer.status} ${answer.text}`);
    assert.notEqual(answer.status, 401);
  }
  await signIn(who, { person: 'Ada' });
  assert.equal((await me(who)).body.person.number, ADA);
  stripe.mood = 'ok';
  await stripe.send('checkout.session.completed', id);
  assert.equal((await offer(who)).body.state, 'owned');
});

test('a payment lengthens only the sessions that hold its checkout', async () => {
  const who = browser();
  await buy(who);
  await offer(who);
  const old = idOf(tokenOf(who));
  const before = await get('sessions', old);
  await later(HOUR);
  // The answer to the next checkout is lost: the browser keeps the value from before it.
  const lost = await browser().call('/api/checkout', { title: 'sample', address: 'sam@example.com', form: form(), keep: true },
    { headers: { cookie: `__session=${tokenOf(who)}` } });
  stripe.pay(lost.body.id);
  await stripe.send('checkout.session.completed', lost.body.id);
  const after = await get('sessions', old);
  assert.deepEqual([after.endsAt, after.keep, after.own, after.holds, after.resend], [before.endsAt, before.keep,
    before.own, before.holds, before.resend]);
});

// --- an account that is being deleted ---

const deleting = (number, more = {}) => ({ askedAt: new Date(clock), by: 'x', done: false, endsAt: null, ...more });

test('a typed checkout for an address whose account is being deleted answers 503 sales-off', async () => {
  await local.store.set('deletions', SAM, deleting(SAM));
  const who = browser();
  assert.deepEqual(answered(await checkout(who, 'sam@example.com')), [503, { error: 'sales-off' }]);
  assert.deepEqual(who.cookie('__session') ?? null, null);
});

test('a typed checkout writes no typed row where its account is being deleted, or was deleted, since the page was made', async () => {
  for (const done of [false, true]) {
    for (const name of ['orders', 'typed', 'deletions', 'sessions']) {
      for (const { id } of await rows(name)) await local.store.remove(name, id);
    }
    const real = local.store.run;
    let armed = true;
    local.store.run = (fn) => real((t) => fn({
      ...t,
      get: async (name, id) => {
        if (armed && name === 'typed') {
          armed = false;
          await local.store.set('deletions', SAM, deleting(SAM, { done }));
        }
        return t.get(name, id);
      },
    }));
    const answer = await checkout(browser(), 'sam@example.com').finally(() => { local.store.run = real; });
    assert.equal(armed, false);
    assert.deepEqual(answered(answer), [503, { error: 'sales-off' }], `done: ${done}`);
    assert.deepEqual(await rows('typed'), [], `done: ${done}`);
  }
});

test('the looks before the payment page is asked for again use up none of those after it', async () => {
  const who = browser();
  const id = await start(who);
  for (let i = 0; i < 6; i += 1) await bought(who, { id });
  assert.equal((await pay(who, id)).status, 200);
  stripe.pay(id);
  assert.equal((await bought(who, { id })).body.state, 'owned');
});

const refundedAtStripe = async (id) => {
  stripe.refund(id);
  await stripe.send('refund.created', id);
};
const refundFailed = async (id) => {
  stripe.refundFails(id);
  await stripe.send('refund.failed', id);
};

test('a refund that looked done and then fails gives the purchase its address again, with the change of it; the other '
  + 'title is not offered with answers that are gone', async () => {
  const who = browser();
  const id = await buy(who, 'kim@example.com');
  await refundedAtStripe(id);
  assert.equal((await get('typed', id)).address, undefined);
  await refundFailed(id);
  const { purchases: [entry] } = (await me(who)).body;
  assert.deepEqual([entry.state, entry.address, entry.number], ['owned', 'kim@example.com', KIM]);
  assert.equal((await get('typed', id)).endsAt, null);
  assert.equal((await offer(who, 'sample')).body.paid, null);
  assert.deepEqual(answered(await who.call('/api/checkout', { title: 'sample', same: id })), [404, { error: 'not-found' }]);
  assert.equal((await move(who, id, 'sam@example.com')).status, 200);
});

test('what stays after a refund before any sign-in ends after 13 months, counted from the refund', async () => {
  const who = browser();
  const id = await buy(who, 'kim@example.com');
  await refundedAtStripe(id);
  const ends = clock + 396 * DAY;
  assert.equal(+(await get('typed', id)).endsAt, ends);
  await later(3 * DAY);
  await stripe.send('refund.created', id);
  assert.equal(+(await get('typed', id)).endsAt, ends);
});

test('changing the address of a payment on its way to that of the account signed in leaves that account signed in',
  async () => {
    const who = browser();
    await signIn(who, { person: 'Cleo' });
    const id = await start(who, 'kim@example.com');
    stripe.payLater(id);
    await stripe.send('checkout.session.completed', id);
    assert.equal((await move(who, id, 'cleo@gmail.com')).status, 200);
    stripe.succeed(id);
    await stripe.send('checkout.session.async_payment_succeeded', id);
    const { body } = await me(who);
    assert.deepEqual([body.person?.number, body.purchases.map((each) => each.order)], [CLEO, [id]]);
  });

const signOutFromATitle = (who) => who.call('/api/out', {},
  { headers: { origin: `http://games.csarko.localhost:${new URL(local.origin).port}` } });

test('the sign-out of a title\'s menu ends nothing where a purchase of this browser is reached only by a code to an '
  + 'address that nobody has signed in with; the account pages sign it out', async () => {
  for (const [address, how] of [['kim@example.com', 'paid'], ['sam@example.com', 'on its way']]) {
    const who = browser();
    const id = await start(who, address);
    if (how === 'paid') stripe.pay(id);
    else stripe.payLater(id);
    await stripe.send('checkout.session.completed', id);
    await signIn(who, { person: 'Cleo' });
    assert.deepEqual(answered(await signOutFromATitle(who)), [409, { error: 'unconfirmed' }], how);
    const { body } = await me(who);
    assert.deepEqual([body.person.number, body.purchases.map((each) => each.order)], [CLEO, [id]], how);
    assert.equal((await who.call('/api/signout', {})).status, 200);
    assert.equal((await me(who)).status, 401);
  }
});

test('the sign-out of a title\'s menu ends the session where the purchase is the signed-in account\'s own, or was '
  + 'refunded, or its address has been signed in with', async () => {
  const signedInAsCleo = async (who) => {
    await signIn(who, { person: 'Cleo' });
    assert.equal((await signOutFromATitle(who)).status, 200);
    assert.equal((await me(who)).status, 401);
  };
  const own = browser();
  await buy(own, 'cleo@gmail.com');
  await signedInAsCleo(own);

  const back = browser();
  await refundedAtStripe(await buy(back, 'kim@example.com'));
  await signedInAsCleo(back);

  const sure = browser();
  const id = await buy(sure, 'sam@example.com');
  await local.store.set('orders', id, { ...await get('orders', id), confirmedAt: new Date(clock) });
  await signedInAsCleo(sure);
});
