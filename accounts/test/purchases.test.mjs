// Purchases, refunds, the refund's mail and deleting with money involved, over HTTP against the stand-ins.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { createActivity } from '../src/activity.mjs';
import { accountNumber, createPeople } from '../src/people.mjs';
import { idOf } from '../src/sessions.mjs';
import { createSwitches } from '../src/switches.mjs';
import { run as runPeople } from '../tools/people.mjs';
import { FORM, SUBS, createBrowser, runsAgain, freePort, signIn } from './helpers.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ADA = accountNumber('google', SUBS.Ada);
const CLEO = accountNumber('address', 'cleo@gmail.com');
const SAM = accountNumber('address', 'sam@example.com');
const KIM = accountNumber('address', 'kim@example.com');
const COLLECTIONS = ['attempts', 'identities', 'people', 'sessions', 'orders', 'typed', 'moved', 'kept', 'notices',
  'days', 'switches', 'deletions', 'activity', 'counts', 'mails'];

let clock = Date.UTC(2027, 0, 1, 12);
const now = () => clock;
let local;
let stripe;
let mail;

before(async () => {
  local = await startLocal({ port: await freePort(), now });
  ({ stripe, mail } = local.fakes);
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
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false, fixedWhenDone: false, refundStatus: 'succeeded' });
  Object.assign(mail, { mood: 'ok', delay: 100 });
  mail.clear();
  local.lines.length = 0;
});

const browser = () => createBrowser(local.origin);
const get = (name, id) => local.store.get(name, id);
const answered = ({ status, body }) => [status, body];
const me = async (who) => {
  const answer = await who.call('/api/me', {});
  assert.equal(answer.status, 200, answer.text);
  return answer.body;
};
const purchases = async (who) => (await me(who)).purchases;
const refund = (who, order) => who.call('/api/refund', { order });
const markN = (who) => Number(who.cookie('cs_account_local').split('.')[2]);
const alerts = (which) => local.lines.map((line) => JSON.parse(line)).filter((line) => line.alert === which);

async function paid(id, { country = 'US', shown = null } = {}) {
  stripe.pay(id, { country, shown });
  await stripe.send('checkout.session.completed', id);
  return id;
}

async function checkoutTyped(who, address = 'sam@example.com', { title = 'noisefloor', record = false } = {}) {
  const answer = await who.call('/api/checkout', { title, address, form: { ...FORM, record }, keep: false });
  assert.equal(answer.status, 200, answer.text);
  return answer.body.id;
}
const buy = async (who, address, how = {}) => paid(await checkoutTyped(who, address, how), how);

async function signedIn(person = 'Ada', how) {
  const who = browser();
  await signIn(who, { person, ...how });
  who.number = (await me(who)).person.number;
  return who;
}
async function checkoutGoogle(who, title = 'noisefloor') {
  const answer = await who.call('/api/checkout', { title, number: who.number ?? (await me(who)).person.number });
  assert.equal(answer.status, 200, answer.text);
  return answer.body.id;
}
const buyGoogle = async (who, title, how) => paid(await checkoutGoogle(who, title), how);
const remove = async (who, name = 'Cleo') => {
  clock += MINUTE;
  await signIn(who, { person: name });
  const { person } = await me(who);
  const answer = await who.call('/api/delete', { number: person.number, since: person.since });
  assert.deepEqual(answered(answer), [200, { done: true }]);
};
const games = () => local.origin.replace('accounts', 'games');
const note = (who, visit = 'A'.repeat(22)) => who.call('/api/note', { title: 'noisefloor', kind: 'open', visit },
  { headers: { origin: games() } });

// ---- the list ----

test('an owned title has Play and "Skip to the full part", the second one opening ?reel=live; paid shows what the '
  + 'buyer was charged, in that currency', async () => {
  const ada = await signedIn();
  const id = await buyGoogle(ada);
  const [entry] = await purchases(ada);
  const play = entry.play;
  assert.equal(play, `${games()}/noisefloor/`);
  assert.equal(entry.full, `${play}?reel=live`);
  assert.deepEqual(entry.paid, { amount: 299, currency: 'usd' });
  assert.deepEqual([entry.order, entry.title, entry.name, entry.state, entry.here, entry.startEnds, entry.startedAt],
    [id, 'noisefloor', 'Noise Floor', 'owned', true, true, null]);
  assert.equal(entry.paidAt, new Date(clock).toISOString());
  assert.equal(entry.refundUntil, new Date(Date.parse(new Date(clock).toISOString().slice(0, 10)) + 16 * DAY - 1).toISOString());
  for (const field of ['address', 'number', 'changes', 'confirmed']) assert.equal(field in entry, false, field);
  await local.store.set('orders', id, { ...await get('orders', id), shown: { amount: 279, currency: 'eur' } });
  assert.deepEqual((await purchases(ada))[0].paid, { amount: 279, currency: 'eur' });
});

test('two payments for one title are two entries, each with its own button', async () => {
  const ada = await signedIn('Cleo');
  await buyGoogle(ada);
  await buy(browser(), 'cleo@gmail.com');
  const list = await purchases(ada);
  assert.equal(list.length, 2);
  assert.ok(list.every((each) => each.refundUntil));
  assert.equal(new Set(list.map((each) => each.order)).size, 2);
});

test('a page left open or expired is not listed; a payment on its way is, with nothing to pay back; a refunded or '
  + 'disputed title is listed as locked', async () => {
  const sam = browser();
  const open = await checkoutTyped(sam);
  assert.deepEqual(await purchases(sam), []);
  stripe.expire(open);
  await stripe.send('checkout.session.expired', open);
  assert.deepEqual(await purchases(sam), []);
  const later = await checkoutTyped(sam);
  stripe.payLater(later);
  await stripe.send('checkout.session.completed', later);
  const [coming] = await purchases(sam);
  assert.deepEqual([coming.state, coming.refundUntil, coming.play, coming.address, coming.changes],
    ['processing', null, null, 'sam@example.com', 3]);
  stripe.fail(later);
  await stripe.send('checkout.session.async_payment_failed', later);
  // The browser holds nothing any more.
  assert.equal((await sam.call('/api/me', {})).status, 401);

  const kim = browser();
  const id = await buy(kim, 'kim@example.com');
  stripe.dispute(id);
  await stripe.send('charge.dispute.created', id);
  const [disputed] = await purchases(kim);
  assert.deepEqual([disputed.state, disputed.refundUntil, disputed.play], ['disputed', null, null]);
});

test('the list says of a bank payment that was not made, and of a sale that was not taken, which it is', async () => {
  const ada = await signedIn();
  const unpaid = await checkoutGoogle(ada);
  stripe.payLater(unpaid);
  await stripe.send('checkout.session.completed', unpaid);
  stripe.fail(unpaid);
  await stripe.send('checkout.session.async_payment_failed', unpaid);
  const [failed] = await purchases(ada);
  assert.deepEqual([failed.order, failed.state, failed.paidAt, failed.play, failed.refundUntil],
    [unpaid, 'failed', null, null, null]);

  const cleo = await signedIn('Cleo');
  const id = await buyGoogle(cleo);
  for (const [by, state] of [[{ refundBy: 'service' }, 'too-many'], [{ refundBy: null }, 'refunded']]) {
    await local.store.set('orders', id, { ...await get('orders', id), state: 'refunded', ...by });
    assert.equal((await purchases(cleo))[0].state, state);
  }
});

// ---- refunds ----

test('refund is 404 for a checkout this browser does not hold and this account does not have; after one the mark has '
  + 'a higher number, also where the purchase sits on another account than the one signed in', async () => {
  const sam = browser();
  const id = await buy(sam);
  const other = await signedIn();
  assert.deepEqual(answered(await refund(other, id)), [404, { error: 'not-found' }]);
  assert.deepEqual(answered(await refund(other, 'cs_test_nothing')), [404, { error: 'not-found' }]);
  const before = markN(sam);
  const answer = await refund(sam, id);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.body.purchases[0].state, 'refunded');
  assert.ok(markN(sam) > before);

  const cleo = browser();
  const theirs = await buy(cleo, 'kim@example.com');
  await signIn(cleo, { person: 'Ada' });
  const list = await purchases(cleo);
  assert.deepEqual(list.map((each) => [each.order, each.here, each.address]), [[theirs, false, 'kim@example.com']]);
  const mark = markN(cleo);
  clock += 1000;
  assert.equal((await refund(cleo, theirs)).status, 200);
  assert.ok(markN(cleo) > mark);
});

test('two quick presses make one refund; refunding counts for the connection, where the payment was made without '
  + 'Google', async () => {
  const sam = browser();
  const id = await buy(sam);
  const both = await Promise.all([refund(sam, id), refund(sam, id)]);
  assert.deepEqual(both.map((each) => each.status), [200, 200]);
  assert.equal(stripe.refunds(id).length, 1);
  assert.equal(mail.mailsTo('sam@example.com').length, 1);
  const counted = () => rows('counts').then((all) => all.filter((row) => row.refunds).length);
  assert.ok(await counted() >= 1);

  for (const { id: row } of await rows('counts')) await local.store.remove('counts', row);
  const ada = await signedIn();
  await refund(ada, await buyGoogle(ada));
  assert.equal(await counted(), 0);
});

test('a refund after the start where a start ends it is 403 started and locks nothing; after the last day 403 '
  + 'too-late', async () => {
  const sam = browser();
  const id = await buy(sam);
  const games_ = { headers: { origin: games() } };
  assert.equal((await sam.call('/api/open', { title: 'noisefloor', start: true }, games_)).status, 200);
  assert.deepEqual(answered(await refund(sam, id)), [403, { error: 'started' }]);
  const [entry] = await purchases(sam);
  assert.deepEqual([entry.state, entry.refundUntil, entry.startEnds], ['owned', null, true]);
  assert.ok(entry.startedAt);

  const kim = await signedIn('Cleo', { keep: true });
  const late = await buyGoogle(kim, 'noisefloor', { country: 'DE' });
  clock += 30 * DAY;
  assert.deepEqual(answered(await refund(kim, late)), [403, { error: 'too-late' }]);
});

test('a failed refund opens the title again; pressed again after it: no second email, and the first time stays',
  async () => {
    const sam = browser();
    const id = await buy(sam);
    await refund(sam, id);
    const first = (await get('orders', id)).withdrawnAt;
    stripe.refundFails(id);
    await stripe.send('refund.failed', id);
    const [entry] = await purchases(sam);
    assert.deepEqual([entry.state, entry.refund, entry.withdrawnAt], ['owned', 'failed', first.toISOString()]);
    clock += DAY;
    const again = await refund(sam, id);
    assert.equal(again.status, 200, again.text);
    assert.equal(again.body.purchases[0].withdrawnAt, first.toISOString());
    assert.equal(mail.mailsTo('sam@example.com').length, 1);
    assert.deepEqual(await rows('notices'), []);
  });

// ---- the refund's mail ----

test('the email leaves once for two quick presses; for a typed address to that one, for an account by Google to its '
  + 'own; for one without an address to the one at Stripe', async () => {
  const ada = await signedIn();
  await refund(ada, await buyGoogle(ada));
  const [own] = mail.mailsTo('ada@example.com');
  assert.equal(own.subject, 'Your refund for Noise Floor');
  const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(clock);
  assert.ok(own.text.includes(`Noise Floor, $2.99, paid on ${day}\n`), own.text);
  assert.equal(mail.mailsTo('ada@example.com').length, 1);

  const sam = browser();
  const id = await buy(sam, 'sam@example.com', { country: 'DE', shown: { amount: 279, currency: 'eur' } });
  await refund(sam, id);
  assert.match(mail.mailsTo('sam@example.com')[0].text, /€2\.79/);

  clock += MINUTE;
  const cleo = await signedIn('Cleo');
  await local.store.set('people', CLEO, { ...await get('people', CLEO), email: null });
  stripe.buyerEmail = 'receipt@example.org';
  const order = await buyGoogle(cleo);
  const later = await refund(cleo, order);
  assert.equal(later.status, 200, later.text);
  assert.equal(mail.mailsTo('receipt@example.org').length, 1);
  stripe.buyerEmail = 'buyer@example.com';
  assert.deepEqual(await rows('notices'), []);
});

test('Stripe\'s message about the refund while the mail is being sent sends no second one', async () => {
  const sam = browser();
  const id = await buy(sam);
  Object.assign(mail, { mood: 'slow', delay: 300 });
  const pressed = refund(sam, id);
  await delay(100);
  await stripe.send('refund.created', id);
  assert.equal((await pressed).status, 200);
  assert.equal(mail.mailsTo('sam@example.com').length, 1);
});

test('Stripe down for an account without an address: the notice waits, and the next try finds the address', async () => {
  const cleo = await signedIn('Cleo');
  await local.store.set('people', CLEO, { ...await get('people', CLEO), email: null });
  const order = await buyGoogle(cleo);
  stripe.mood = 'down';
  assert.equal((await refund(cleo, order)).status, 200);
  const [notice] = await rows('notices');
  assert.deepEqual([notice.id, notice.address, notice.person], [order, null, CLEO]);
  stripe.mood = 'ok';
  clock += MINUTE;
  await me(cleo);
  assert.equal(mail.mailsTo('buyer@example.com').length, 1);
  assert.deepEqual(await rows('notices'), []);
  assert.ok((await get('orders', order)).noticeAt);
});

test('Amazon down: the refund goes through all the same, one alert, and the next /api/me sends it and removes the '
  + 'notice; no log line holds the address', async () => {
  const sam = browser();
  const id = await buy(sam);
  mail.mood = 'down';
  const answer = await refund(sam, id);
  assert.equal(answer.status, 200);
  assert.equal(stripe.refunds(id).length, 1);
  clock += MINUTE;
  await me(sam);
  clock += MINUTE;
  await me(sam);
  assert.deepEqual(alerts('mail').map((line) => line.order), [id]);
  mail.mood = 'ok';
  // Not within 30 seconds of the last try.
  clock += 1000;
  await me(sam);
  assert.equal(mail.mailsTo('sam@example.com').length, 0);
  clock += MINUTE;
  await me(sam);
  assert.equal(mail.mailsTo('sam@example.com').length, 1);
  assert.deepEqual(await rows('notices'), []);
  assert.ok(!local.lines.join('').includes('sam@example.com'));
});

test('Amazon down, and the account deleted: a second alert for that order, and no row is left', async () => {
  const ada = await signedIn();
  const id = await buyGoogle(ada);
  mail.mood = 'down';
  await refund(ada, id);
  await remove(ada, 'Ada');
  assert.deepEqual(alerts('mail').map((line) => line.order), [id, id]);
  assert.deepEqual(await rows('notices'), []);
});

test('the switch codes off, and the day\'s 1,000 mails used up: it still leaves, and counts', async () => {
  const sam = browser();
  const id = await buy(sam);
  await local.store.set('switches', 'main', { codes: false, limits: { 'all-mails-day': 0 } });
  clock += MINUTE;
  await refund(sam, id);
  assert.equal(mail.mailsTo('sam@example.com').length, 1);
  assert.ok((await rows('counts')).some((row) => row.mails === 1));
});

test('without a sender: start is 503 sales-off, and nothing says that it is sold', async () => {
  const bare = await startLocal({ port: await freePort(), now, mail: null });
  try {
    const who = createBrowser(bare.origin);
    await signIn(who, { person: 'Ada' });
    const { person } = (await who.call('/api/me', {})).body;
    assert.deepEqual(answered(await who.call('/api/checkout', { title: 'noisefloor', number: person.number })),
      [503, { error: 'sales-off' }]);
    assert.equal((await who.call('/api/offer', { title: 'noisefloor' })).body.selling, false);
    assert.equal((await createBrowser(bare.origin).call('/api/checkout',
      { title: 'noisefloor', address: 'sam@example.com', form: FORM })).status, 503);
  } finally {
    await bare.close();
  }
});

// ---- a browser that only paid ----

test('a browser that only paid sees what it paid for with its address and account number, its own record switch, a '
  + 'file with that record and nothing else, and sign out', async () => {
  const sam = browser();
  const id = await buy(sam, 'sam@example.com', { record: true });
  assert.equal((await note(sam)).status, 204);
  const seen = await me(sam);
  assert.deepEqual([seen.person, seen.own, seen.browsers, seen.fresh], [null, { record: true }, 0, false]);
  assert.deepEqual(seen.purchases.map((each) => [each.order, each.address, each.number, each.changes, each.confirmed,
    each.here]), [[id, 'sam@example.com', SAM, 3, false, true]]);
  const file = await sam.call('/api/download', {});
  assert.equal(file.status, 200, file.text);
  assert.deepEqual(Object.keys(file.body), ['record', 'recordAt', 'activity']);
  assert.deepEqual(file.body.activity.map((row) => row.kind).sort(), ['open', 'purchase']);
  assert.ok(!file.text.includes('@') && !file.text.includes(SAM));
  assert.deepEqual(answered(await sam.call('/api/download', { number: SAM })), [409, { error: 'other-account' }]);
  assert.deepEqual(answered(await sam.call('/api/settings', { record: false, number: SAM })),
    [409, { error: 'other-account' }]);
  assert.equal((await sam.call('/api/settings', { country: 'DE' })).status, 400);
  assert.equal((await sam.call('/api/delete', { number: SAM, since: new Date(clock).toISOString() })).status, 401);

  const mark = markN(sam);
  const off = await sam.call('/api/settings', { record: false });
  assert.deepEqual([off.status, off.body.own], [200, { record: false }]);
  assert.ok(markN(sam) > mark);
  assert.deepEqual(await rows('activity'), []);
  assert.deepEqual(answered(await note(sam)), [409, { error: 'record-off' }]);
  assert.deepEqual((await sam.call('/api/settings', { record: true })).body.own, { record: true });
  assert.equal((await note(sam, 'B'.repeat(22))).status, 204);

  assert.deepEqual(answered(await sam.call('/api/signout', {})), [200, { done: true }]);
  assert.equal((await sam.call('/api/me', {})).status, 401);
});

test('paid and refunded, once with an address that has an account and once with one that has none: me says the same',
  async () => {
    await signedIn('Cleo');
    const told = [];
    for (const address of ['cleo@gmail.com', 'kim@example.com']) {
      const who = browser();
      const id = await buy(who, address);
      stripe.refund(id);
      await stripe.send('refund.created', id);
      const { purchases: list, ...rest } = await me(who);
      told.push(JSON.stringify([rest, list.map(({ order, ...entry }) => entry)]));
    }
    assert.equal(told[0], told[1]);
  });

test('signing out drops both halves; with everywhere from a browser that only paid it is 403, and no session ends',
  async () => {
    const sam = browser();
    await buy(sam);
    const before = await rows('sessions');
    assert.deepEqual(answered(await sam.call('/api/signout', { everywhere: true, number: SAM })),
      [403, { error: 'forbidden' }]);
    assert.deepEqual(await rows('sessions'), before);
    await signIn(sam, { person: 'Ada' });
    assert.equal((await sam.call('/api/signout', {})).status, 200);
    assert.deepEqual(await rows('sessions'), []);
  });

// ---- the records of browsers ----

test('somebody signed in elsewhere reads that a browser keeps a record on this account and can delete it; after that '
  + 'a note from that browser is 409 record-off, also after a refund, until its own switch is turned on', async () => {
  for (const change of [{ forget: 'browsers' }, { record: false }]) {
    for (const name of COLLECTIONS) for (const { id } of await rows(name)) await local.store.remove(name, id);
    const cleo = await signedIn('Cleo', { form: { record: true } });
    const sam = browser();
    const id = await buy(sam, 'cleo@gmail.com', { record: true });
    assert.equal((await note(sam)).status, 204);
    const seen = await me(cleo);
    assert.equal(seen.browsers, 1);
    assert.ok(!JSON.stringify(seen).includes('noisefloor","kind'));
    const lines = [];
    await runPeople({ store: local.store, copy: copyOf('local'), args: [CLEO], print: (line) => lines.push(line) });
    assert.match(lines.join('\n'), /browser/);

    const answer = await cleo.call('/api/settings', { number: CLEO, ...change });
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.body.browsers, 0);
    const own = (await rows('typed')).map((row) => row.own);
    assert.deepEqual((await rows('activity')).filter((row) => own.includes(row.person)), []);
    assert.equal((await get('deletions', `${own[0]}.record`)).done, true);
    assert.equal((await get('typed', id)).recordOff, true);
    assert.deepEqual(answered(await note(sam)), [409, { error: 'record-off' }]);
    assert.equal((await me(sam)).own.record, false);
    assert.match(sam.cookie('cs_account_local'), /^C\.0\./);
    await refund(sam, id);
    assert.deepEqual(answered(await note(sam)), [409, { error: 'record-off' }]);
    assert.deepEqual((await rows('activity')).filter((row) => own.includes(row.person)), []);
    assert.equal((await sam.call('/api/settings', { record: true })).status, 200);
    assert.equal((await note(sam, 'B'.repeat(22))).status, 204);
  }
});

test('people.mjs also lists a buyer who never signed in, from the orders, with the record of the browser that paid',
  async () => {
    const sam = browser();
    await buy(sam, 'sam@example.com', { record: true });
    await note(sam);
    const run = async (...args) => {
      const lines = [];
      const code = await runPeople({ store: local.store, copy: copyOf('local'), args, print: (line) => lines.push(line) });
      return [code, lines.join('\n')];
    };
    const [, all] = await run();
    assert.match(all, new RegExp(SAM));
    const [code, one] = await run(SAM);
    assert.equal(code, 0);
    assert.match(one, /noisefloor/);
    assert.ok(!one.includes('@'));
  });

// ---- the activity record and the download ----

test('buying and refunding are in the activity record only while it is on', async () => {
  for (const record of [false, true]) {
    for (const name of COLLECTIONS) for (const { id } of await rows(name)) await local.store.remove(name, id);
    const ada = await signedIn('Ada', { form: { record } });
    const id = await buyGoogle(ada);
    await ada.call('/api/offer', { title: 'noisefloor' });
    await ada.call('/api/bought', { id });
    await me(ada);
    await refund(ada, id);
    const kinds = (await rows('activity')).map((row) => row.kind).filter((kind) => kind !== 'signin').sort();
    assert.deepEqual(kinds, record ? ['purchase', 'refund'] : [], String(record));
  }
});

test('the download lists every order, with its address where one was typed, and its moves', async () => {
  const cleo = await signedIn('Cleo');
  const sam = browser();
  const id = await buy(sam, 'sam@example.com');
  await sam.call('/api/address', { order: id, address: 'cleo@gmail.com' });
  await buyGoogle(cleo, 'sample');
  clock += MINUTE;
  await signIn(cleo, { person: 'Cleo' });
  const { body } = await cleo.call('/api/download', { number: CLEO });
  assert.equal(body.orders.length, 2);
  const moved = body.orders.find((each) => each.order === id);
  assert.equal(moved.address, 'cleo@gmail.com');
  // The other account's number is not this one's to see.
  assert.deepEqual(moved.moves.map((each) => [each.from, each.to]), [[null, CLEO]]);
  assert.ok(!JSON.stringify(body).includes(SAM));
  assert.equal(body.orders.find((each) => each.order !== id).address, null);
  // What is kept of each payment besides: how it was made, and when it was confirmed, warned about and disputed.
  await local.store.set('orders', id, { ...await get('orders', id), warnedAt: new Date(clock),
    disputedAt: new Date(clock) });
  const later = (await cleo.call('/api/download', { number: CLEO })).body.orders;
  const at = new Date(clock).toISOString();
  assert.deepEqual(later.map((each) => [each.how, each.warnedAt, each.disputedAt, Boolean(each.confirmedAt)])
    .sort(), [[null, at, at, true], ['google', null, null, true]]);
});

test('the answer to a refund carries the session cookie that is owed', async () => {
  const sam = browser();
  const id = await buy(sam);
  await me(sam);
  const [session] = await rows('sessions');
  await local.store.set('sessions', session.id, { ...session, resend: true });
  const answer = await refund(sam, id);
  assert.ok(answer.cookies.some((line) => line.startsWith('__session=')), answer.cookies.join('\n'));
});

test('once the buyer\'s own refund has failed, neither the day nor the start refuses the next press', async () => {
  const sam = browser();
  const id = await buy(sam);
  await refund(sam, id);
  stripe.refundFails(id);
  await stripe.send('refund.failed', id);
  await local.store.set('orders', id, { ...await get('orders', id), startedAt: new Date(clock) });
  clock += DAY;
  await local.store.set('orders', id, { ...await get('orders', id), paidAt: new Date(clock - 40 * DAY) });
  const again = await refund(sam, id);
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.purchases[0].state, 'refunded');
});

test('a press on a payment that is on its way, or disputed, changes nothing and sends nothing', async () => {
  const sam = browser();
  const coming = await checkoutTyped(sam);
  stripe.payLater(coming);
  await stripe.send('checkout.session.completed', coming);
  const kim = browser();
  const disputed = await buy(kim, 'kim@example.com');
  stripe.dispute(disputed);
  await stripe.send('charge.dispute.created', disputed);
  for (const [who, id, state] of [[sam, coming, 'processing'], [kim, disputed, 'disputed']]) {
    assert.equal((await refund(who, id)).status, 200);
    const order = await get('orders', id);
    assert.deepEqual([order.state, order.withdrawnAt, order.owes], [state, null, false]);
  }
  assert.deepEqual(await rows('notices'), []);
});

test('a notice that waits is sent by Stripe\'s next message, and goes to the address that was typed also while Stripe '
  + 'cannot be read', async () => {
  const sam = browser();
  const id = await buy(sam);
  mail.mood = 'down';
  await refund(sam, id);
  mail.mood = 'ok';
  clock += MINUTE;
  await stripe.send('refund.created', id);
  assert.equal(mail.mailsTo('sam@example.com').length, 1);

  const kim = browser();
  const other = await buy(kim, 'kim@example.com');
  stripe.mood = 'down';
  await refund(kim, other);
  assert.equal(mail.mailsTo('kim@example.com').length, 1);
});

test('who did not pay in this browser gets no address, number, changes or confirmed; a purchase of another account is '
  + 'recorded for nobody who is signed in; each is recorded once', async () => {
  const cleo = await signedIn('Cleo', { form: { record: true } });
  await buy(browser(), 'cleo@gmail.com');
  const [entry] = await purchases(cleo);
  for (const field of ['address', 'number', 'changes', 'confirmed']) assert.equal(field in entry, false, field);
  const recorded = async () => (await rows('activity')).filter((row) => row.kind === 'purchase');
  const [first] = await recorded();
  clock += MINUTE;
  await me(cleo);
  assert.deepEqual(await recorded(), [first]);

  const sam = browser();
  await buy(sam, 'kim@example.com', { record: true });
  await signIn(sam, { person: 'Ada', form: { ...FORM, record: true } });
  assert.equal((await me(sam)).person.record, true);
  assert.deepEqual(await recorded(), [first]);
});

test('/api/bought alone records the purchase', async () => {
  const ada = await signedIn('Ada', { form: { record: true } });
  const id = await buyGoogle(ada);
  assert.equal((await ada.call('/api/bought', { id })).status, 200);
  assert.deepEqual((await rows('activity')).filter((row) => row.kind === 'purchase').length, 1);
});

test('the download leaves out what is left of a session that was replaced', async () => {
  const cleo = await signedIn('Cleo');
  const [session] = await rows('sessions');
  await local.store.set('sessions', 'replaced', { person: CLEO, next: session.id, at: new Date(clock), endsAt: new Date(clock + DAY) });
  clock += MINUTE;
  await signIn(cleo, { person: 'Cleo' });
  const { body } = await cleo.call('/api/download', { number: CLEO });
  assert.ok(body.signIns.length >= 1);
  assert.ok(body.signIns.every((row) => row.how));
});

// ---- deleting, and signing out everywhere ----

/** No row of any kind holds one of `texts`. Sign-in attempts end by themselves within the hour. */
async function holdsNone(texts) {
  for (const name of COLLECTIONS.filter((each) => !['deletions', 'attempts'].includes(each))) {
    for (const row of await rows(name)) {
      const text = JSON.stringify(row);
      for (const each of texts) assert.ok(!text.includes(each), `${name} holds ${each}: ${text}`);
    }
  }
}

test('moved from one account to another, then the first one deleted: no row of any kind holds its number any more',
  async () => {
    const ada = await signedIn('Cleo');
    const sam = browser();
    const id = await buy(sam, 'cleo@gmail.com');
    await sam.call('/api/address', { order: id, address: 'kim@example.com' });
    await remove(ada);
    await holdsNone([CLEO, 'cleo@gmail.com']);
    assert.equal((await get('orders', id)).person, KIM);
    assert.equal((await purchases(sam))[0].address, 'kim@example.com');
  });

test('moved while Stripe is down, then the first one deleted: no row holds its number, and Stripe has the new one',
  async () => {
    const ada = await signedIn('Cleo');
    const sam = browser();
    const id = await buy(sam, 'cleo@gmail.com');
    stripe.fixedWhenDone = true;
    await sam.call('/api/address', { order: id, address: 'kim@example.com' });
    await remove(ada);
    await holdsNone([CLEO, 'cleo@gmail.com']);
  });

test('the button pressed while the account is being deleted, with the mail down: no row holds its number or address',
  async () => {
    const ada = await signedIn('Cleo');
    const sam = browser();
    const id = await buy(sam, 'cleo@gmail.com');
    mail.mood = 'down';
    const { list } = local.store;
    let pressed = null;
    local.store.list = async (name, ...rest) => {
      if (name === 'moved' && !pressed) {
        pressed = 'started';
        pressed = (await refund(sam, id)).status;
      }
      return list.call(local.store, name, ...rest);
    };
    try {
      await remove(ada);
    } finally {
      local.store.list = list;
    }
    assert.equal(pressed, 200);
    await holdsNone([CLEO, 'cleo@gmail.com']);
  });

test('moved while Stripe cannot be reached, and deleted once it can: Stripe has the new number', async () => {
  const ada = await signedIn('Cleo');
  const sam = browser();
  const id = await buy(sam, 'cleo@gmail.com');
  stripe.mood = 'down';
  await sam.call('/api/address', { order: id, address: 'kim@example.com' });
  assert.equal((await get('orders', id)).unmarked, true);
  stripe.mood = 'ok';
  await remove(ada);
  assert.equal(stripe.session(id).metadata.account, KIM);
  await holdsNone([CLEO, 'cleo@gmail.com']);
});

test('purchases refunded, failed, unfinished, waiting at the bank and moved in, out and through: after the deletion no '
  + 'row holds its number or address', async () => {
  const ada = await signedIn('Cleo', { form: { record: true } });
  const paidBy = browser();
  await buy(paidBy, 'cleo@gmail.com', { record: true });
  await note(paidBy);
  const bare = browser();
  await refund(bare, await buy(bare, 'cleo@gmail.com'));
  const failing = browser();
  const failed = await buy(failing, 'cleo@gmail.com');
  await refund(failing, failed);
  stripe.refundFails(failed);
  await stripe.send('refund.failed', failed);
  const waiting = await buyGoogle(ada, 'sample');
  mail.mood = 'down';
  await refund(ada, waiting);
  await checkoutTyped(browser(), 'cleo@gmail.com');
  const bank = await checkoutTyped(browser(), 'cleo@gmail.com', { title: 'sample' });
  stripe.payLater(bank);
  await stripe.send('checkout.session.completed', bank);
  const move = async (from, ...to) => {
    const who = browser();
    const order = await buy(who, from);
    for (const address of to) assert.equal((await who.call('/api/address', { order, address })).status, 200);
  };
  await move('cleo@gmail.com', 'kim@example.com');
  await move('sam@example.com', 'cleo@gmail.com');
  await move('kim@example.com', 'cleo@gmail.com', 'sam@example.com');
  mail.mood = 'ok';
  await remove(ada);
  await holdsNone([CLEO, 'cleo@gmail.com']);
});

test('deleting takes the number off the orders and their moves, removes typed and the records of browsers, and a '
  + 'browser that only paid for something on it is signed out; what such a browser pays for after that opens again',
  async () => {
    const ada = await signedIn('Cleo');
    const sam = browser();
    const id = await buy(sam, 'cleo@gmail.com', { record: true });
    await note(sam);
    const refunded = await buy(browser(), 'cleo@gmail.com');
    stripe.refund(refunded);
    await stripe.send('refund.created', refunded);
    const open = await checkoutTyped(browser(), 'cleo@gmail.com');
    await buyGoogle(ada, 'sample');
    await remove(ada);
    await holdsNone([CLEO, 'cleo@gmail.com']);
    assert.deepEqual(await rows('typed'), []);
    assert.deepEqual(await rows('activity'), []);
    assert.equal(stripe.session(id).metadata.account, undefined);
    assert.equal(stripe.session(open).status, 'expired');
    // As the page asks: once more after the first 401, which clears the cookies.
    assert.equal((await sam.call('/api/me', {})).status, 401);
    assert.equal((await sam.call('/api/me', { again: true })).status, 401);
    assert.equal((await sam.call('/api/offer', { title: 'noisefloor' })).body.state, 'not-owned');

    clock += MINUTE;
    const again = await buy(sam, 'sam@example.com');
    assert.deepEqual((await purchases(sam)).map((each) => each.order), [again]);
  });

test('after "Sign out everywhere" a browser that only paid for something on it is signed out, and what it pays for '
  + 'after that opens again', async () => {
  const ada = await signedIn('Cleo');
  const sam = browser();
  await buy(sam, 'cleo@gmail.com');
  await buy(sam, 'kim@example.com', { title: 'sample' });
  const lone = browser();
  await buy(lone, 'cleo@gmail.com');
  clock += MINUTE;
  assert.equal((await ada.call('/api/signout', { everywhere: true, number: CLEO })).status, 200);
  assert.equal((await lone.call('/api/me', {})).status, 401);
  // What it paid for on another account stays.
  assert.deepEqual((await purchases(sam)).map((each) => each.address), ['kim@example.com']);
  clock += MINUTE;
  stripe.refund((await rows('orders')).find((row) => row.person === CLEO).id);
  const again = await buy(sam, 'cleo@gmail.com');
  assert.ok((await purchases(sam)).some((each) => each.order === again));
});

test('a transaction that runs a second time over its own writes: one refund, one mail, counted once, one alert; and a '
  + 'deletion after a move leaves no row with the number', async () => {
  const cleo = await signedIn('Cleo', { form: { record: true } });
  const sam = browser();
  const id = await buy(sam, 'cleo@gmail.com', { record: true });
  await note(sam);
  const second = await buy(browser(), 'kim@example.com', { title: 'sample' });
  const twice = runsAgain(local.store);
  try {
    mail.mood = 'down';
    assert.equal((await refund(sam, id)).status, 200);
    assert.equal(alerts('mail').length, 1);
    mail.mood = 'ok';
    clock += MINUTE;
    await me(sam);
    assert.equal(mail.mailsTo('cleo@gmail.com').length, 1);
    assert.equal((await local.store.list('notices', 'alerted', true)).length, 0);
    const sent = (await local.store.list('counts', 'mails', 1)).length;
    assert.equal(sent, 1);
    assert.equal((await cleo.call('/api/settings', { number: cleo.number, forget: 'browsers' })).status, 200);
    assert.equal((await get('typed', id)).recordOff, true);
    assert.equal((await cleo.call('/api/signout', { number: cleo.number, everywhere: true })).status, 200);
    assert.ok((await get('orders', id)).outAt);
    await remove(cleo);
  } finally {
    twice.undo();
  }
  // Only that the browser's record is off is left, with an end.
  assert.deepEqual(Object.keys(await get('typed', id)).sort(), ['endsAt', 'own', 'recordOff']);
  assert.equal((await get('orders', id)).person, null);
  assert.ok((await get('orders', second)).person);
});

// ---- once in the life of an order ----

const kindsRecorded = async () => (await rows('activity')).map((row) => row.kind)
  .filter((kind) => kind === 'purchase' || kind === 'refund').sort();
const set = async (who, change) => {
  const number = who.number ? { number: who.number } : {};
  const answer = await who.call('/api/settings', { ...number, ...change });
  assert.equal(answer.status, 200, answer.text);
};

test('a purchase and a refund are recorded once in the life of the order, also after the record was deleted and '
  + 'switched on again', async () => {
  const ada = await signedIn('Ada', { form: { record: true } });
  const id = await buyGoogle(ada);
  await me(ada);
  assert.deepEqual(await kindsRecorded(), ['purchase']);
  await set(ada, { record: false });
  await set(ada, { record: true });
  await stripe.send('checkout.session.completed', id);
  await me(ada);
  await ada.call('/api/offer', { title: 'noisefloor' });
  await ada.call('/api/bought', { id });
  assert.deepEqual(await kindsRecorded(), []);
  await refund(ada, id);
  assert.deepEqual(await kindsRecorded(), ['refund']);
  await set(ada, { forget: true });
  await refund(ada, id);
  await me(ada);
  assert.deepEqual(await kindsRecorded(), []);
  assert.deepEqual((await get('orders', id)).recorded, { purchase: true, refund: true });
});

test('for a browser that only paid, the choice as it is stored at the moment of writing decides', async () => {
  const sam = browser();
  const id = await buy(sam, 'sam@example.com', { record: true });
  await me(sam);
  const session = await get('sessions', idOf(sam.cookie('__session')));
  const typed = await get('typed', id);
  const activity = createActivity({
    store: local.store, people: createPeople({ store: local.store, now }), now,
    switches: createSwitches({ store: local.store, now }),
  });
  // What the call read before the choice was changed.
  const stale = { own: { ...session.own, record: true }, session: idOf(sam.cookie('__session')) };
  const write = () => activity.purchase(stale, { order: id, title: 'noisefloor', kind: 'refund' }, '');
  const changes = [
    ['sessions', idOf(sam.cookie('__session')), { ...session, own: { ...session.own, record: false } }, session],
    ['typed', id, { ...typed, recordOff: true }, typed],
    ['deletions', `${session.own.id}.record`, { askedAt: new Date(clock), off: true, done: false, endsAt: null }, null],
  ];
  for (const [name, row, changed, before] of changes) {
    await local.store.set(name, row, changed);
    await write();
    assert.ok(!(await kindsRecorded()).includes('refund'), name);
    if (before) await local.store.set(name, row, before);
    else await local.store.remove(name, row);
  }
  await write();
  assert.ok((await kindsRecorded()).includes('refund'));
});

test('what a title tells of a browser that only paid goes by the choice as it is stored at the moment of writing',
  async () => {
    const sam = browser();
    const id = await buy(sam, 'sam@example.com', { record: true });
    await me(sam);
    const of = idOf(sam.cookie('__session'));
    const session = await get('sessions', of);
    const typed = await get('typed', id);
    const activity = createActivity({
      store: local.store, people: createPeople({ store: local.store, now }), now,
      switches: createSwitches({ store: local.store, now }),
    });
    const event = (visit) => ({ title: 'noisefloor', kind: 'open', chapter: null, visit, minutes: null });
    // The call read the session before the choice was changed: only its id goes on to the write.
    const changes = [
      ['sessions', of, { ...session, own: { ...session.own, record: false } }, session],
      ['typed', id, { ...typed, recordOff: true }, typed],
      ['deletions', `${session.own.id}.record`, { askedAt: new Date(clock), off: true, done: false, endsAt: null }, null],
    ];
    for (const [name, row, changed, before] of changes) {
      await local.store.set(name, row, changed);
      assert.equal(await activity.noteOwn(of, event('B'.repeat(22)), ''), 'off', name);
      if (before) await local.store.set(name, row, before);
      else await local.store.remove(name, row);
    }
    assert.deepEqual((await rows('activity')).filter((row) => row.kind === 'open'), []);
    assert.equal(await activity.noteOwn(of, event('B'.repeat(22)), ''), 'done');
    const twice = runsAgain(local.store);
    try {
      assert.equal(await activity.noteOwn(of, event('C'.repeat(22)), ''), 'done');
    } finally {
      twice.undo();
    }
    assert.equal((await rows('activity')).filter((row) => row.kind === 'open').length, 2);
  });

// ---- a browser's own record ----

test('the record of a browser stays off until its own switch is turned on, also where the hold that says so is gone', async () => {
  const cleo = await signedIn('Cleo', { form: { record: true, country: 'US' } });
  const sam = browser();
  // Something of another account's, so that the browser holds on to its session.
  await buy(sam, 'kim@example.com', { title: 'sample', record: true });
  await buy(sam, 'cleo@gmail.com', { record: true });
  await set(cleo, { record: false });
  assert.equal((await me(sam)).own.record, false);
  assert.equal((await cleo.call('/api/signout', { number: cleo.number, everywhere: true })).status, 200);
  assert.equal((await me(sam)).own.record, false);
  await set(sam, { record: true });
  assert.equal((await me(sam)).own.record, true);
});

test('the record of a browser stays off also after the account that switched it off is deleted', async () => {
  const cleo = await signedIn('Cleo', { form: { record: true, country: 'US' } });
  const sam = browser();
  await buy(sam, 'kim@example.com', { title: 'sample', record: true });
  await buy(sam, 'cleo@gmail.com', { record: true });
  await set(cleo, { record: false });
  assert.equal((await me(sam)).own.record, false);
  const twice = runsAgain(local.store);
  try {
    await remove(cleo);
  } finally {
    twice.undo();
  }
  assert.equal((await me(sam)).own.record, false);
  await set(sam, { record: true });
  assert.equal((await me(sam)).own.record, true);
});

// A browser that paid for `other` and for something of Cleo's, whose account then switches its record off.
async function switchedOffBy(cleo, how = {}) {
  const sam = browser();
  await buy(sam, 'kim@example.com', { title: 'sample', record: true });
  const id = await (how.make ?? buy)(sam, 'cleo@gmail.com', { record: true });
  if (how.first) await how.first(sam, id);
  await set(cleo, { record: false });
  return { sam, id };
}
const recordIsOff = async (sam) => {
  assert.equal((await me(sam)).own.record, false);
  assert.deepEqual(answered(await note(sam)), [409, { error: 'record-off' }]);
};
const usCleo = () => signedIn('Cleo', { form: { record: true, country: 'US' } });
// What the database does once a row's `endsAt` has passed.
const rowEnds = (id) => local.store.remove('typed', id);

test('the record of a browser stays off when the row of the refunded purchase that says so has ended', async () => {
  for (const order of ['off, then refunded', 'refunded, then off']) {
    const cleo = await usCleo();
    const paidBack = async (sam, id) => assert.equal((await refund(sam, id)).status, 200);
    const early = order.startsWith('refunded');
    const { sam, id } = await switchedOffBy(cleo, { first: early ? paidBack : null });
    if (!early) await paidBack(sam, id);
    assert.equal('form' in await get('typed', id), false, order);
    await recordIsOff(sam);
    await rowEnds(id);
    await recordIsOff(sam);
    await set(sam, { record: true });
    assert.equal((await me(sam)).own.record, true, order);
    await set(cleo, { record: true });
  }
});

test('a row that ends soon and is told that the record is off lasts longer than any session that has not read it',
  async () => {
    const cleo = await usCleo();
    const { id } = await switchedOffBy(cleo, {
      first: async (sam, order) => {
        await refund(sam, order);
        const { confirmedAt, ...row } = await get('typed', order);
        await local.store.set('typed', order, { person: CLEO, own: row.own, endsAt: new Date(clock + DAY) });
      },
    });
    const row = await get('typed', id);
    assert.equal(row.recordOff, true);
    assert.ok(row.endsAt >= new Date(clock + 180 * DAY));
  });

test('the record of a browser stays off where the payment on its way that says so is not made, or its page ends unpaid',
  async () => {
    const cleo = await usCleo();
    const bank = async (sam, address, how) => {
      const id = await checkoutTyped(sam, address, how);
      stripe.payLater(id);
      await stripe.send('checkout.session.completed', id);
      return id;
    };
    const { sam, id } = await switchedOffBy(cleo, { make: bank });
    stripe.fail(id);
    await stripe.send('checkout.session.async_payment_failed', id);
    assert.equal(await get('typed', id), null);
    await recordIsOff(sam);

    await set(cleo, { record: true });
    const { sam: kim, id: open } = await switchedOffBy(cleo, { make: checkoutTyped });
    await rowEnds(open);
    await recordIsOff(kim);
  });

test('the record of a browser stays off after a deletion also where no other row of it is left to say so', async () => {
  const cleo = await usCleo();
  const { sam, id } = await switchedOffBy(cleo);
  const kims = (await rows('typed')).find((row) => row.id !== id);
  await rowEnds(kims.id);
  const twice = runsAgain(local.store);
  try {
    await remove(cleo);
  } finally {
    twice.undo();
  }
  await holdsNone([CLEO, 'cleo@gmail.com']);
  await recordIsOff(sam);
});

test('the row that leads from an account to what a browser records outlasts the newest entry', async () => {
  const sam = browser();
  const id = await buy(sam, 'dora@example.org', { record: true });
  assert.equal((await refund(sam, id)).status, 200);
  const before = +(await get('typed', id)).endsAt;
  clock += DAY;
  const twice = runsAgain(local.store);
  try {
    assert.equal((await note(sam, 'D'.repeat(22))).status, 204);
  } finally {
    twice.undo();
  }
  const row = await get('typed', id);
  const newest = Math.max(...(await rows('activity')).filter((each) => each.person === row.own).map((each) => +each.endsAt));
  assert.ok(newest > before);
  assert.ok(+row.endsAt >= newest);
});

test('a browser that only paid and is signed out by a deletion has its session removed when it is next seen',
  async () => {
    const cleo = await signedIn('Cleo');
    const sam = browser();
    await buy(sam, 'cleo@gmail.com');
    const of = idOf(sam.cookie('__session'));
    await remove(cleo);
    assert.ok(await get('sessions', of));
    assert.equal((await sam.call('/api/me', {})).status, 401);
    assert.equal(await get('sessions', of), null);
  });

test('switching off the record of a browser that only paid stores the choice before anything is removed', async () => {
  const sam = browser();
  await buy(sam, 'sam@example.com', { record: true });
  await note(sam);
  const real = local.store.removeWhere;
  local.store.removeWhere = async (name, ...rest) => {
    if (name === 'activity') throw new TypeError('the database did not answer');
    return real(name, ...rest);
  };
  const answer = await sam.call('/api/settings', { record: false }).finally(() => { local.store.removeWhere = real; });
  assert.equal(answer.status, 500);
  assert.equal((await get('sessions', idOf(sam.cookie('__session')))).own.record, false);
});

test('signing out everywhere leaves a hold that is newer than it', async () => {
  const first = await signedIn('Cleo');
  const id = await checkoutGoogle(first);
  assert.equal((await first.call('/api/signout', { number: first.number, everywhere: true })).status, 200);
  clock += MINUTE;
  // Signed in again, the same page is paid with the address typed: the browser holds it from now on.
  const again = await signedIn('Cleo');
  assert.equal(await checkoutTyped(again, 'c.l.e.o@gmail.com'), id);
  await paid(id);
  assert.ok((await get('orders', id)).outAt);
  assert.equal((await purchases(again))[0].address, 'c.l.e.o@gmail.com');
});

test('leaving the US ends the records that browsers keep for the account', async () => {
  const cleo = await signedIn('Cleo', { form: { record: true, country: 'US' } });
  const sam = browser();
  const id = await buy(sam, 'cleo@gmail.com', { record: true });
  await note(sam);
  await set(cleo, { country: 'DE' });
  assert.equal((await get('typed', id)).recordOff, true);
  assert.equal((await me(sam)).own.record, false);
  assert.deepEqual((await rows('activity')).filter((row) => row.kind === 'open'), []);
});
