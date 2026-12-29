// Who owns what: one function reads a payment at the stand-in for Stripe and writes its row, and buying,
// refunding, starting and deleting go by the rows.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { allCountries, mayHaveAccount, START_ENDS_REFUND, SWITCHES } from '../countries.mjs';
import { copyOf } from '../copies.mjs';
import { connectionsOf, createCounts } from '../src/counts.mjs';
import { createDeletions } from '../src/deletions.mjs';
import { createLog } from '../src/log.mjs';
import { createOrders, refundableUntil } from '../src/orders.mjs';
import { accountNumber, createPeople } from '../src/people.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { StripeError, createStripe } from '../src/stripe.mjs';
import { createSwitches } from '../src/switches.mjs';
import { TITLES } from '../titles.mjs';
import { createFakeStripe } from './fakes/stripe.mjs';
import { STOP, atCall, freePort, runsAgain } from './helpers.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PAID_AT = Date.parse('2027-01-01T10:00:00Z');
const ADA = accountNumber('google', 'ada');
const BEN = accountNumber('google', 'ben');
const KIM = accountNumber('address', 'kim@example.com');
const TITLE = 'sample';
const OTHER = 'noisefloor';
const copy = copyOf('local');

let server;
let origin;
let mounted;
const open = [];

before(async () => {
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  server = http.createServer((req, res) => mounted.handle(req, res));
  await once(server.listen(port, '127.0.0.1'), 'listening');
});
after(() => {
  open.forEach((fake) => fake.close());
  server.closeAllConnections();
  server.close();
});

/** A store, a Stripe and the orders over them, with a clock of their own. Ada and Ben have accounts. */
async function world({ wait, start = PAID_AT } = {}) {
  const w = { clock: start, logged: [] };
  const now = () => w.clock;
  w.now = now;
  w.fake = createFakeStripe({ origin, now });
  open.push(w.fake);
  mounted = w.fake;
  w.store = createMemoryStore();
  const real = createStripe({ key: 'key', base: origin, now });
  w.stripe = { ...real };
  w.people = createPeople({ store: w.store, now });
  w.log = createLog((line) => w.logged.push(JSON.parse(line)));
  const switches = createSwitches({ store: w.store, now });
  const counts = createCounts({ store: w.store, switches, log: w.log, now });
  w.orders = createOrders({ store: w.store, stripe: w.stripe, people: w.people, copy, switches, log: w.log, counts, now, wait });
  w.alerts = (kind) => w.logged.filter((line) => line.alert === kind);

  w.member = async (number, email, country = 'US') => {
    await w.store.set('people', number, { email, country, n: 1, createdAt: new Date(PAID_AT - DAY) });
    return number;
  };
  await w.member(ADA, 'ada@example.com');
  await w.member(BEN, 'ben@example.org');
  w.row = (id) => w.store.get('orders', id);
  w.counter = async (number) => (await w.store.get('people', number)).n;

  w.signedIn = (number = ADA) => ({ number, holds: [] });
  w.browser = (...ids) => ({ number: null, holds: ids.map((order) => ({ order })) });
  w.google = (number = ADA, email = 'ada@example.com') => ({ number, how: 'google', address: null, email });
  w.typed = (address = 'kim@example.com') => ({ number: accountNumber('address', address), how: null, address, email: address });
  w.start = (how = {}) => w.orders.start({
    viewer: w.signedIn(), buyer: w.google(), title: TITLE, chapter: null, ...how,
  });
  /** A page started and paid by Ada, and settled. */
  w.bought = async ({ country = 'US', ...how } = {}) => {
    const { id } = await w.start(how);
    w.fake.pay(id, { country });
    await w.orders.settle(id);
    return id;
  };
  /** A second payment for the title, made beside the first: two browsers that paid at once. */
  w.boughtTwice = async (options) => {
    const first = await w.start(options);
    const row = await w.row(first.id);
    await w.store.remove('orders', first.id);
    await w.store.set('people', ADA, { ...await w.store.get('people', ADA), paying: {} });
    const second = await w.start(options);
    await w.store.set('orders', first.id, row);
    for (const id of [first.id, second.id]) {
      w.fake.pay(id, { country: options?.country ?? 'US' });
      await w.orders.settle(id);
      w.clock += MINUTE;
    }
    return [first.id, second.id];
  };
  w.asked = (method, path) => w.fake.calls.filter((call) => call.method === method && path.test(call.path));
  w.reads = () => w.asked('GET', /^\/v1\/checkout\/sessions\/[^/]+$/).length;
  w.openPages = async (ids) => ids.filter((id) => w.fake.session(id).status === 'open');
  w.checkouts = async () => w.asked('POST', /^\/v1\/checkout\/sessions$/).length;
  w.all = async () => {
    const rows = [];
    await w.store.each('orders', (row) => rows.push(row));
    return rows;
  };
  w.deletions = (changes = {}) => createDeletions({
    store: w.store, activity: { forget: async () => {} }, now, log: w.log, steps: w.orders.steps, ...changes,
  });
  w.remove = async (number, changes) => w.deletions(changes).ask(number, {
    by: 'session', createdAt: (await w.store.get('people', number)).createdAt,
  });
  return w;
}

const refusal = (status, code) => (error) => {
  assert.equal(error.status, status);
  assert.equal(error.code, code);
  return true;
};
// What a row says, without what each read of it changes.
const told = ({ readAt, wrote, asks, tried, triedAt, ...row }) => row;

// --- settling ---

test('settle twice, after a late message, and in any order of paid, refunded, disputed ends in the same row', async () => {
  const ends = [];
  for (const order of [['settle', 'refund', 'settle', 'dispute', 'settle'], ['refund', 'dispute'], ['dispute-first']]) {
    const w = await world();
    const { id } = await w.start();
    w.fake.pay(id);
    await w.orders.settle(id);
    for (const step of order) {
      if (step === 'settle') await w.orders.settle(id);
      else if (step === 'refund') w.fake.refund(id);
      else if (step === 'dispute') w.fake.dispute(id, 'lost');
      else {
        w.fake.refund(id);
        w.fake.dispute(id, 'lost');
      }
    }
    await w.orders.settle(id);
    const once_ = told(await w.row(id));
    w.clock += HOUR;
    await w.orders.settle(id);
    await w.orders.settle(id);
    assert.deepEqual(told(await w.row(id)), once_);
    const { at, url, payment, ...rest } = once_;
    ends.push(rest);
  }
  assert.equal(ends[0].state, 'disputed');
  assert.equal(+ends[0].paidAt, PAID_AT);
  assert.deepEqual(ends[1], ends[0]);
  assert.deepEqual(ends[2], ends[0]);
});

test('an answer asked for earlier never overwrites one asked for later', async () => {
  const w = await world();
  const { id } = await w.start();
  w.fake.pay(id);
  await w.orders.settle(id);
  const read = w.stripe.read;
  let release;
  const held = new Promise((done) => { release = done; });
  w.stripe.read = async (...args) => {
    const answer = await read(...args);
    w.stripe.read = read;
    await held;
    return answer;
  };
  w.clock += MINUTE;
  const early = w.orders.settle(id);
  await new Promise((done) => setTimeout(done, 50));
  w.fake.refund(id);
  w.clock += MINUTE;
  await w.orders.settle(id);
  release();
  assert.equal((await early).state, 'refunded');
  assert.equal((await w.row(id)).state, 'refunded');
  assert.equal(+(await w.row(id)).readAt, w.clock);
});

test('a tip is no order: null, and nothing is written', async () => {
  const w = await world();
  const id = w.fake.tip();
  assert.equal(await w.orders.settle(id), null);
  assert.deepEqual(await w.all(), []);
  assert.equal(await w.orders.settle('cs_test_nothing'), null);
  assert.equal(await w.orders.settle('not/an id'), null);
});

test('a checkout without a row gets one only when it is paid or its payment is on its way', async () => {
  const w = await world();
  const make = async () => {
    const { id } = await w.start();
    await w.store.remove('orders', id);
    await w.store.set('people', ADA, { ...await w.store.get('people', ADA), paying: {} });
    return id;
  };
  const stillOpen = await make();
  const expired = await make();
  w.fake.expire(expired);
  const paid = await make();
  w.fake.pay(paid);
  const coming = await make();
  w.fake.payLater(coming);
  assert.equal(await w.orders.settle(stillOpen), null);
  assert.equal(await w.orders.settle(expired), null);
  assert.equal((await w.orders.settle(paid)).state, 'owned');
  assert.equal((await w.orders.settle(coming)).state, 'processing');
  assert.equal((await w.row(paid)).person, ADA);
  assert.equal((await w.row(paid)).how, null);
});

test('a refund or dispute on a payment we already have counts even when the marks are gone; the owner stays the last known', async () => {
  const w = await world();
  const first = await w.bought();
  await w.stripe.mark(first, null);
  const read = w.stripe.read;
  w.stripe.read = async (...args) => {
    const answer = await read(...args);
    answer.session.metadata = {};
    return answer;
  };
  w.fake.refund(first);
  const order = await w.orders.settle(first);
  assert.deepEqual([order.state, order.person, order.title], ['refunded', ADA, TITLE]);
  w.fake.dispute(first, 'lost');
  assert.equal((await w.orders.settle(first)).lost, true);
});

test('the owner follows metadata.account when support changes it, and both people\'s counters go up', async () => {
  const w = await world();
  const id = await w.bought();
  const before_ = [await w.counter(ADA), await w.counter(BEN)];
  await w.stripe.mark(id, BEN);
  await w.orders.settle(id);
  assert.equal((await w.row(id)).person, BEN);
  assert.ok(await w.counter(ADA) > before_[0]);
  assert.ok(await w.counter(BEN) > before_[1]);
  // Nothing changed: no counter moves.
  const then = [await w.counter(ADA), await w.counter(BEN)];
  await w.orders.settle(id);
  assert.deepEqual([await w.counter(ADA), await w.counter(BEN)], then);
});

test('Stripe down: the last known state stands', async () => {
  const w = await world();
  const id = await w.bought();
  const row = await w.row(id);
  w.fake.refund(id);
  w.fake.mood = 'down';
  w.clock += DAY;
  assert.equal((await w.orders.settle(id)).state, 'owned');
  assert.deepEqual(await w.row(id), row);
  assert.equal(await w.orders.settle('cs_test_unknown'), null);
  await assert.rejects(w.orders.settle(id, { strict: true }), { name: 'StripeError', why: 'down' });
});

test('titlesOf waits at most 3 seconds, then answers from the rows', async () => {
  const w = await world({ wait: 100 });
  const id = await w.bought();
  w.fake.refund(id);
  w.clock += 2 * DAY;
  w.fake.mood = 'slow';
  w.fake.delay = 800;
  const began = Date.now();
  const titles = await w.orders.titlesOf(w.signedIn());
  assert.ok(Date.now() - began < 700);
  assert.equal(titles.get(TITLE).id, id);

  // Without a time of its own it is 3 seconds, for the read and for the whole.
  const given = [];
  const orders = createOrders({
    store: w.store, copy, people: w.people, log: w.log, now: w.now, switches: createSwitches({ store: w.store }),
    stripe: { ...w.stripe, read: async (checkout, how) => { given.push(how.timeout); throw new TypeError('x'); } },
  });
  await orders.titlesOf(w.signedIn());
  assert.deepEqual(given, [3000]);
});

test('two payments for one title: one refunded leaves it open; both are listed', async () => {
  const w = await world();
  const [first, second] = await w.boughtTwice();
  assert.equal((await w.orders.titlesOf(w.signedIn())).get(TITLE).id, first);
  w.fake.refund(first);
  await w.orders.settle(first);
  assert.equal((await w.orders.titlesOf(w.signedIn())).get(TITLE).id, second);
  assert.deepEqual((await w.orders.listOf(w.signedIn())).map((order) => [order.id, order.state]), [
    [second, 'owned'], [first, 'refunded'],
  ]);
});

test('a row that is unfinished, or was read 25 hours ago, is read again by titlesOf; one read an hour ago is not', async () => {
  const w = await world();
  const { id } = await w.start();
  let reads = w.reads();
  await w.orders.titlesOf(w.signedIn());
  assert.equal(w.reads(), reads + 1);
  w.fake.pay(id);
  assert.equal((await w.orders.titlesOf(w.signedIn())).get(TITLE).id, id);
  w.clock += HOUR;
  reads = w.reads();
  await w.orders.titlesOf(w.signedIn());
  assert.equal(w.reads(), reads);
  w.clock += 24 * HOUR;
  await w.orders.titlesOf(w.signedIn());
  assert.equal(w.reads(), reads + 1);
});

test('a payment that is not there yet is asked about at Stripe five times in a row, then once every ten minutes; Stripe\'s own message settles it at once', async () => {
  const w = await world();
  const { id } = await w.start();
  const reads = w.reads();
  for (let i = 0; i < 8; i += 1) await w.orders.look(w.signedIn(), id);
  assert.equal(w.reads(), reads + 5);
  w.clock += 9 * MINUTE;
  await w.orders.look(w.signedIn(), id);
  await w.orders.titlesOf(w.signedIn());
  assert.equal(w.reads(), reads + 5);
  w.clock += 2 * MINUTE;
  await w.orders.look(w.signedIn(), id);
  await w.orders.look(w.signedIn(), id);
  assert.equal(w.reads(), reads + 6);
  w.fake.pay(id);
  assert.equal((await w.orders.settle(id)).state, 'owned');
});

test('the looks that a title has used up do not keep "It\'s yours" from seeing the payment at once', async () => {
  const w = await world();
  const { id } = await w.start();
  // The buyer looks back at the game before paying: every look in a row is taken.
  for (let i = 0; i < 8; i += 1) await w.orders.titlesOf(w.signedIn());
  w.fake.pay(id);
  assert.equal((await w.orders.titlesOf(w.signedIn())).size, 0);
  assert.equal((await w.orders.look(w.signedIn(), id)).state, 'owned');
});

test('the first look of "It\'s yours" begins a new row of five, once for each order, also where the database runs it again', async () => {
  const w = await world();
  const { id } = await w.start();
  const reads = w.reads();
  for (let i = 0; i < 8; i += 1) await w.orders.titlesOf(w.signedIn());
  assert.equal(w.reads(), reads + 5);
  const again = runsAgain(w.store);
  try {
    for (let i = 0; i < 9; i += 1) await w.orders.look(w.signedIn(), id);
  } finally {
    again.undo();
  }
  assert.equal(w.reads(), reads + 10);
});

test('look for a checkout the viewer does not hold is null, and Stripe is not asked', async () => {
  const w = await world();
  const { id } = await w.start();
  const reads = w.reads();
  assert.equal(await w.orders.look(w.signedIn(BEN), id), null);
  assert.equal(await w.orders.look(w.browser(), id), null);
  assert.equal(await w.orders.look(w.browser(), 'cs_test_unknown'), null);
  assert.equal(await w.orders.look(w.signedIn(), 'not an id'), null);
  assert.equal(w.reads(), reads);
  assert.equal((await w.orders.look(w.browser(id), id)).state, 'open-page');
  assert.equal(w.reads(), reads + 1);
});

// --- buying ---

test('start: owned, processing; and support after a lost dispute or two refunds of that title among the payments made signed in to this account; a refund with by=service, and one on a row with second, count for nothing', async () => {
  const w = await world();
  const first = await w.bought();
  assert.deepEqual(await w.start(), { id: first, state: 'owned' });

  // One refund, then a payment on its way.
  w.fake.refund(first);
  await w.orders.settle(first);
  const second = await w.start();
  assert.ok(second.url);
  w.fake.payLater(second.id);
  await w.orders.settle(second.id);
  assert.deepEqual(await w.start(), { id: second.id, state: 'processing' });
  w.fake.succeed(second.id);
  await w.orders.settle(second.id);

  // A refund by the service, and one of a second payment, count for nothing.
  w.fake.refund(second.id, { by: 'service' });
  await w.orders.settle(second.id);
  const third = await w.bought();
  w.fake.refund(third);
  await w.orders.settle(third);
  await w.store.set('orders', third, { ...await w.row(third), second: true });
  const fourth = await w.bought();
  w.fake.refund(fourth);
  await w.orders.settle(fourth);
  assert.deepEqual(await w.start(), { state: 'support' });

  // Another title, and another account, are not held back. A typed address takes nothing of the account's.
  assert.ok((await w.start({ title: OTHER })).url);
  assert.ok((await w.start({ viewer: w.signedIn(BEN), buyer: w.google(BEN, 'ben@example.org') })).url);
  assert.ok((await w.start({ viewer: w.browser(), buyer: w.typed('ada@example.com') })).url);
});

test('start: after one lost dispute it is support, and refunds by what a browser paid count for that browser', async () => {
  const w = await world();
  const disputed = await w.bought();
  w.fake.dispute(disputed, 'lost');
  await w.orders.settle(disputed);
  assert.deepEqual(await w.start(), { state: 'support' });

  const ids = [];
  for (let i = 0; i < 2; i += 1) {
    const { id } = await w.start({ viewer: w.browser(...ids), buyer: w.typed() });
    ids.push(id);
    w.fake.pay(id);
    await w.orders.settle(id);
    w.fake.refund(id);
    await w.orders.settle(id);
  }
  assert.deepEqual(await w.start({ viewer: w.browser(...ids), buyer: w.typed() }), { state: 'support' });
  assert.ok((await w.start({ viewer: w.browser(), buyer: w.typed() })).url);
});

test('start again: the same page while its price still matches the list and the buyer is the same; otherwise that page is closed first and then a new one made; if the old one turns out to be paid, "owned" with its id', async () => {
  const w = await world();
  const first = await w.start();
  assert.deepEqual(await w.start(), first);
  assert.equal(await w.checkouts(), 1);

  const other = await w.start({ buyer: w.google(ADA, 'ada.new@example.com') });
  assert.notEqual(other.id, first.id);
  assert.equal(w.fake.session(first.id).status, 'expired');
  assert.equal((await w.row(first.id)).state, 'expired');
  const calls = w.fake.calls.map((call) => call.path);
  assert.ok(calls.indexOf(`/v1/checkout/sessions/${first.id}/expire`) < calls.lastIndexOf('/v1/checkout/sessions'));

  // Another price on the list than the page was made with.
  const item = TITLES.find((title) => title.id === TITLE);
  const price = w.fake.prices.find((each) => each.id === `price_${TITLE}`);
  let third;
  try {
    item.cents = 399;
    price.unit_amount = 399;
    w.clock += 11 * MINUTE; // past the time a price is kept
    third = await w.start({ buyer: w.google(ADA, 'ada.new@example.com') });
  } finally {
    item.cents = 299;
  }
  price.unit_amount = 299;
  w.clock += 11 * MINUTE;
  assert.notEqual(third.id, other.id);
  assert.equal(w.fake.session(other.id).status, 'expired');

  // Another account in the same browser: the page it holds is closed.
  const ben = await w.start({ viewer: { number: BEN, holds: [{ order: third.id }] }, buyer: w.google(BEN, 'ben@example.org') });
  assert.notEqual(ben.id, third.id);
  assert.equal(w.fake.session(third.id).status, 'expired');

  w.fake.pay(ben.id);
  assert.deepEqual(
    await w.start({ viewer: w.signedIn(BEN), buyer: w.google(BEN, 'ben@example.org') }),
    { id: ben.id, state: 'owned' },
  );
});

test('start: a page that is paid at the moment of closing it gives "owned" with its id', async () => {
  const w = await world();
  const first = await w.start();
  const { expire } = w.stripe;
  w.stripe.expire = async (id) => {
    w.fake.pay(id);
    return expire(id);
  };
  assert.deepEqual(await w.start({ buyer: w.google(ADA, 'ada.new@example.com') }), { id: first.id, state: 'owned' });
  assert.equal(await w.checkouts(), 1);
});

test('start for a typed address reads no person and writes none', async () => {
  const w = await world();
  const mine = await w.start();
  const person = await w.store.get('people', ADA);
  const stranger = await w.start({ viewer: w.browser(), buyer: w.typed('ada@example.com') });
  assert.notEqual(stranger.id, mine.id);
  assert.deepEqual(await w.store.get('people', ADA), person);
  assert.equal(w.fake.session(mine.id).status, 'open');
  // Ada's own next press keeps her own page, and leaves the stranger's.
  assert.deepEqual(await w.start(), mine);
  assert.equal(w.fake.session(stranger.id).status, 'open');
});

test('start twice at the same moment: both get the same page, and one open checkout is left at Stripe', async () => {
  const w = await world();
  const both = await Promise.all([w.start(), w.start()]);
  assert.deepEqual(both[0], both[1]);
  const ids = (await w.all()).map((row) => row.id);
  assert.equal(ids.length, 1);
  assert.deepEqual(await w.openPages(ids), [both[0].id]);
  // Two were made, and the slower call closed its own.
  assert.equal(w.fake.count(), 2);
  assert.equal((await w.store.get('people', ADA)).paying[TITLE], both[0].id);
  assert.equal(await w.counter(ADA), 1);
});

test('Stripe answers 500, or its answer is lost: the next press gives a payment page', async () => {
  const w = await world();
  for (const mood of ['down', 'lost']) {
    w.fake.mood = mood;
    await assert.rejects(w.start(), refusal(503, 'sales-off'));
    w.fake.mood = 'ok';
    assert.ok((await w.start()).url, mood);
  }
  // A page is open and Stripe cannot be asked about it: no second one is made beside it.
  w.fake.mood = 'down';
  const count = w.fake.count();
  await assert.rejects(w.start({ buyer: w.google(ADA, 'ada.new@example.com') }), refusal(503, 'sales-off'));
  assert.equal(w.fake.count(), count);
});

test('start: sales switched off 503 {"error":"sales-off"}; a country closed since 403 {"error":"closed"}; not on sale in this copy 404', async () => {
  const w = await world();
  await assert.rejects(w.start({ title: 'dayhike' }), refusal(404, 'not-found'));
  await assert.rejects(w.start({ title: 'nothing' }), refusal(404, 'not-found'));
  await w.member(BEN, 'ben@example.org', 'DE');
  await w.store.set('switches', 'main', { ...SWITCHES, eu: false });
  w.clock += MINUTE;
  await assert.rejects(w.start({ viewer: w.signedIn(BEN), buyer: w.google(BEN, 'ben@example.org') }), refusal(403, 'closed'));
  await w.store.set('switches', 'main', { sales: false });
  w.clock += MINUTE;
  await assert.rejects(w.start(), refusal(503, 'sales-off'));
  const without = createOrders({
    store: w.store, stripe: null, people: w.people, copy, switches: { read: async () => ({ ...SWITCHES }) }, log: w.log, now: w.now,
  });
  await assert.rejects(
    without.start({ viewer: w.signedIn(), buyer: w.google(), title: TITLE, chapter: null }), refusal(503, 'sales-off'),
  );
  assert.equal(w.fake.count(), 0);
});

test('a price at Stripe that differs from the list sells nothing', async () => {
  const w = await world();
  w.fake.prices.find((price) => price.id === `price_${TITLE}`).unit_amount = 1;
  await assert.rejects(w.start(), refusal(503, 'sales-off'));
  assert.equal(w.fake.count(), 0);
});

// --- refunds and warnings from Stripe ---

test('a refund that failed later opens the title again, sets refund "failed" and runs log.alert("refund-failed")', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.refund(id);
  await w.orders.settle(id);
  const n = await w.counter(ADA);
  w.fake.refundFails(id);
  const order = await w.orders.settle(id);
  assert.deepEqual([order.state, order.refund], ['owned', 'failed']);
  assert.ok(await w.counter(ADA) > n);
  await w.orders.settle(id);
  assert.deepEqual(w.alerts('refund-failed').map((line) => line.order), [id]);
});

test('the first warning on a payment runs log.alert("fraud-warning", { order }), once, and changes nothing else', async () => {
  const w = await world();
  const id = await w.bought();
  const row = await w.row(id);
  const n = await w.counter(ADA);
  w.clock += HOUR;
  w.fake.warn(id);
  await w.orders.settle(id);
  w.fake.warn(id);
  await w.orders.settle(id);
  assert.deepEqual(w.alerts('fraud-warning').map((line) => line.order), [id]);
  assert.deepEqual(told({ ...await w.row(id), warnedAt: null }), told(row));
  assert.equal(await w.counter(ADA), n);
});

test('every write stands when the database runs its transaction a second time: one counter step, one alert', async () => {
  const w = await world();
  runsAgain(w.store);
  const { id } = await w.start();
  assert.equal((await w.store.get('people', ADA)).paying[TITLE], id);
  assert.equal(w.fake.session(id).status, 'open');
  w.fake.pay(id);
  w.fake.warn(id);
  await w.orders.settle(id);
  assert.equal(await w.counter(ADA), Math.floor(w.clock / 1000));
  assert.equal(w.alerts('fraud-warning').length, 1);
  assert.equal((await w.orders.enter(w.signedIn(), TITLE)).id, id);
  w.fake.refundStatus = 'failed';
  await w.store.set('orders', id, { ...await w.row(id), startedAt: null });
  await w.orders.refund(w.signedIn(), id);
  assert.equal(w.alerts('refund-failed').length, 1);
  assert.equal(w.fake.refunds(id).length, 1);
  await w.orders.look(w.signedIn(), id);
  await w.remove(ADA);
  assert.equal((await w.row(id)).person, null);
});

// --- refunds by the button, and the start ---

const until = (country, more = {}, days) => refundableUntil(
  { paidAt: new Date(PAID_AT), country, startedAt: null, ...more }, { down: days },
)?.toISOString() ?? null;

test('refundableUntil: US, not started: 2027-01-16T23:59:59.999Z; started: null', () => {
  assert.equal(until('US'), '2027-01-16T23:59:59.999Z');
  assert.equal(until('US', { startedAt: new Date(PAID_AT) }), null);
  assert.equal(until('US', { paidAt: null }), null);
});

test('DE, started or not, and an order without a country: 2027-01-21T23:59:59.999Z', () => {
  for (const more of [{}, { startedAt: new Date(PAID_AT) }]) {
    assert.equal(until('DE', more), '2027-01-21T23:59:59.999Z');
    assert.equal(until(null, more), '2027-01-21T23:59:59.999Z');
  }
});

test('every country of START_ENDS_REFUND goes as the US, every other open country as DE', () => {
  const started = { startedAt: new Date(PAID_AT) };
  for (const code of allCountries().filter((each) => mayHaveAccount(each, SWITCHES))) {
    const like = START_ENDS_REFUND.has(code) ? 'US' : 'DE';
    assert.equal(until(code), until(like), code);
    assert.equal(until(code, started), until(like, started), code);
  }
});

test('down 2026-12-31, 2027-01-10 and 2027-01-17, US: 2027-01-18T23:59:59.999Z', () => {
  assert.equal(until('US', {}, ['2027-01-17', '2026-12-31', '2027-01-10', '2027-01-10']), '2027-01-18T23:59:59.999Z');
});

test('enter stores startedAt the first time; a second time, from another device too, changes nothing; null when the title is not open', async () => {
  const w = await world();
  assert.equal(await w.orders.enter(w.signedIn(), TITLE), null);
  const { id } = await w.start();
  assert.equal(await w.orders.enter(w.signedIn(), TITLE), null);
  w.fake.pay(id);
  await w.orders.settle(id);
  w.clock += HOUR;
  const first = await w.orders.enter(w.signedIn(), TITLE);
  assert.equal(+first.startedAt, w.clock);
  w.clock += HOUR;
  assert.equal(+(await w.orders.enter(w.browser(id), TITLE)).startedAt, +first.startedAt);
  assert.equal(+(await w.row(id)).startedAt, +first.startedAt);
  assert.equal(await w.orders.enter(w.signedIn(BEN), TITLE), null);
});

test('enter with two payments for the title: the one that is started already, else the older one, and the other keeps its button', async () => {
  const w = await world();
  const [older, newer] = await w.boughtTwice();
  assert.equal((await w.orders.enter(w.signedIn(), TITLE)).id, older);
  assert.equal((await w.row(newer)).startedAt, null);
  assert.ok(refundableUntil(await w.row(newer)) > new Date(w.clock));
  assert.equal((await w.orders.refund(w.signedIn(), newer)).state, 'refunded');

  const v = await world();
  const [first, second] = await v.boughtTwice();
  await v.store.set('orders', second, { ...await v.row(second), startedAt: new Date(v.clock) });
  assert.equal((await v.orders.enter(v.signedIn(), TITLE)).id, second);
  assert.equal((await v.row(first)).startedAt, null);
  assert.equal((await v.orders.titlesOf(v.signedIn())).get(TITLE).id, second);
});

test('refund: withdrawnAt is stored before Stripe is asked; twice makes one refund, with by=buyer, and the first time stays', async () => {
  const w = await world();
  const id = await w.bought();
  const { refund } = w.stripe;
  const stored = [];
  w.stripe.refund = async (...args) => {
    stored.push((await w.row(id)).withdrawnAt);
    return refund(...args);
  };
  w.clock += HOUR;
  const first = w.clock;
  const n = await w.counter(ADA);
  const order = await w.orders.refund(w.signedIn(), id);
  assert.deepEqual([order.state, order.refund, order.refundBy, order.owes, order.second], ['refunded', 'done', 'buyer', false, false]);
  assert.ok(await w.counter(ADA) > n);
  w.clock += HOUR;
  await w.orders.refund(w.signedIn(), id);
  assert.equal(stored.length, 1);
  assert.equal(+stored[0], first);
  assert.equal(+(await w.row(id)).withdrawnAt, first);
  assert.deepEqual(w.fake.refunds(id).map((each) => each.metadata.by), ['buyer']);
});

test('refund: two quick presses make one refund, and a second payment\'s refund is marked second', async () => {
  const w = await world();
  const [first, second] = await w.boughtTwice();
  await Promise.all([w.orders.refund(w.signedIn(), first), w.orders.refund(w.signedIn(), first)]);
  assert.equal(w.fake.refunds(first).length, 1);
  await w.orders.refund(w.signedIn(), second);
  assert.equal((await w.row(first)).second, true);
  assert.equal((await w.row(second)).second, false);
});

test('refund: an order the viewer does not hold is 404; after the day 403 {"error":"too-late"}; started, with a US address 403 {"error":"started"}, with a German one it goes through', async () => {
  const w = await world();
  const id = await w.bought();
  await assert.rejects(w.orders.refund(w.signedIn(BEN), id), refusal(404, 'not-found'));
  await assert.rejects(w.orders.refund(w.browser(), id), refusal(404, 'not-found'));
  await assert.rejects(w.orders.refund(w.signedIn(), 'cs_test_unknown'), refusal(404, 'not-found'));
  w.clock = Date.parse('2027-01-17T00:00:00.000Z');
  await assert.rejects(w.orders.refund(w.signedIn(), id), refusal(403, 'too-late'));
  // A day on which the button did not work is added.
  await w.store.set('switches', 'main', {});
  const orders = createOrders({
    store: w.store, stripe: w.stripe, people: w.people, copy, log: w.log, now: w.now,
    switches: { read: async () => ({ ...SWITCHES, down: ['2027-01-05'] }) },
  });
  assert.equal((await orders.refund(w.signedIn(), id)).state, 'refunded');

  for (const [country, goes] of [['US', false], ['DE', true]]) {
    const v = await world();
    const paid = await v.bought({ country });
    await v.orders.enter(v.signedIn(), TITLE);
    if (goes) assert.equal((await v.orders.refund(v.signedIn(), paid)).state, 'refunded');
    else {
      await assert.rejects(v.orders.refund(v.signedIn(), paid), refusal(403, 'started'));
      assert.equal((await v.row(paid)).withdrawnAt, null);
    }
  }
});

test('enter and refund at the same moment, US: one of them wins, and the other gives null or 403 started', async () => {
  for (const enterFirst of [true, false]) {
    const w = await world();
    const id = await w.bought();
    const press = () => w.orders.refund(w.signedIn(), id);
    const begin = () => w.orders.enter(w.signedIn(), TITLE);
    const [a, b] = await Promise.allSettled(enterFirst ? [begin(), press()] : [press(), begin()]);
    const [entered, pressed] = enterFirst ? [a, b] : [b, a];
    const row = await w.row(id);
    if (row.startedAt) {
      assert.equal(entered.value.id, id);
      assert.equal(pressed.reason.code, 'started');
      assert.equal(row.withdrawnAt, null);
    } else {
      assert.equal(entered.value, null);
      assert.equal(pressed.value.state, 'refunded');
    }
  }
  // And each way round, one right between what the other reads and what it writes.
  for (const press of [true, false]) {
    const w = await world();
    const id = await w.bought();
    const one = () => (press ? w.orders.refund(w.signedIn(), id) : w.orders.enter(w.signedIn(), TITLE));
    const counting = atCall(w.store, { at: -1 });
    await one();
    counting.undo();
    const total = counting.calls();
    for (let at = 1; at <= total; at += 1) {
      const v = await world();
      const paid = await v.bought();
      const first = () => (press ? v.orders.refund(v.signedIn(), paid) : v.orders.enter(v.signedIn(), TITLE));
      const second = () => (press ? v.orders.enter(v.signedIn(), TITLE) : v.orders.refund(v.signedIn(), paid));
      const stop = atCall(v.store, { at, act: () => second().catch((error) => assert.equal(error.code, 'started')) });
      await first().catch((error) => assert.equal(error.code, 'started'));
      stop.undo();
      const row = await v.row(paid);
      assert.ok(!(row.startedAt && row.withdrawnAt), `at call ${at}`);
    }
  }
});

test('Stripe down while a refund is asked for: the title is closed, refund says "pending", and the next settle asks Stripe again, once', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.mood = 'down';
  const order = await w.orders.refund(w.signedIn(), id);
  assert.deepEqual([order.state, order.refund, order.owes], ['refunded', 'pending', true]);
  assert.equal((await w.orders.titlesOf(w.signedIn())).size, 0);
  w.fake.mood = 'ok';
  const posts = () => w.asked('POST', /^\/v1\/refunds$/).length;
  const then = posts();
  await w.orders.settle(id);
  await w.orders.settle(id);
  assert.equal(posts(), then + 1);
  assert.deepEqual([(await w.row(id)).refund, (await w.row(id)).owes], ['done', false]);
});

test('a refund whose answer is lost is not asked for again, and a disputed payment stays owed', async () => {
  const w = await world();
  const id = await w.bought();
  const { refund } = w.stripe;
  w.stripe.refund = async (...args) => {
    await refund(...args);
    return STOP();
  };
  await assert.rejects(w.orders.refund(w.signedIn(), id), TypeError);
  w.stripe.refund = refund;
  await w.orders.settle(id);
  assert.equal(w.fake.refunds(id).length, 1);
  assert.equal((await w.row(id)).owes, false);
});

test('a buyer\'s refund that failed after Stripe took it: the title is open, and neither the day nor the start counts for it any more; settle asks no second time by itself, a press does, also one while Stripe is down, at the next settle', async () => {
  const w = await world();
  const id = await w.bought();
  await w.orders.refund(w.signedIn(), id);
  w.fake.refundFails(id);
  await w.orders.settle(id);
  await w.orders.settle(id);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).refund, w.fake.refunds(id).length], ['owned', 'failed', 1]);
  assert.equal(w.alerts('refund-failed').length, 1);

  await w.orders.enter(w.signedIn(), TITLE);
  w.clock += 60 * DAY;
  assert.equal((await w.orders.refund(w.signedIn(), id)).state, 'refunded');
  assert.equal(w.fake.refunds(id).length, 2);
  assert.equal(+(await w.row(id)).withdrawnAt, PAID_AT);

  w.fake.refundFails(id);
  await w.orders.settle(id);
  w.fake.mood = 'down';
  assert.equal((await w.orders.refund(w.signedIn(), id)).refund, 'pending');
  w.fake.mood = 'ok';
  await w.orders.settle(id);
  assert.equal(w.fake.refunds(id).length, 3);
  assert.equal((await w.row(id)).state, 'refunded');
});

test('a bank payment finished on 1 January that succeeds on 5 January, US: paidAt is 5 January, also after later reads, and the button stays to the end of 20 January', async () => {
  const w = await world();
  const { id } = await w.start();
  w.fake.payLater(id);
  assert.equal((await w.orders.settle(id)).paidAt, null);
  assert.equal(refundableUntil(await w.row(id)), null);
  w.clock = Date.parse('2027-01-05T12:00:00Z');
  w.fake.succeed(id);
  await w.orders.settle(id);
  const at = w.clock;
  w.clock += 3 * DAY;
  await w.orders.settle(id);
  assert.equal(+(await w.row(id)).paidAt, at);
  assert.equal(refundableUntil(await w.row(id)).toISOString(), '2027-01-20T23:59:59.999Z');
});

test('a row nobody paid gets endsAt, a day after its page closed or its payment failed; a paid row never has one', async () => {
  const w = await world();
  const closed = await w.start();
  assert.equal((await w.row(closed.id)).endsAt, null);
  w.clock += 2 * HOUR;
  await w.orders.settle(closed.id);
  const at = w.clock;
  w.clock += HOUR;
  await w.orders.settle(closed.id);
  assert.equal(+(await w.row(closed.id)).endsAt, at + DAY);

  const failed = await w.start();
  w.fake.payLater(failed.id);
  await w.orders.settle(failed.id);
  assert.equal((await w.row(failed.id)).endsAt, null);
  w.fake.fail(failed.id);
  await w.orders.settle(failed.id);
  assert.equal(+(await w.row(failed.id)).endsAt, w.clock + DAY);

  const paid = await w.bought();
  w.fake.refund(paid);
  await w.orders.settle(paid);
  assert.equal((await w.row(paid)).endsAt, null);
});

// --- deleting ---

const nobodysNumber = async (w, number) => assert.deepEqual(await w.store.list('orders', 'person', number), []);

test('deleting closes an open payment page, marks unfinished rows refundIfPaid, takes the number off the rows and off Stripe', async () => {
  const w = await world();
  const paid = await w.bought();
  const page = await w.start({ title: OTHER });
  const coming = await w.start({ title: OTHER, viewer: w.browser(), buyer: w.typed('ada@example.com') });
  await w.store.set('orders', coming.id, { ...await w.row(coming.id), person: ADA });
  await w.stripe.mark(coming.id, ADA);
  w.fake.payLater(coming.id);
  await w.orders.settle(coming.id);
  assert.equal(await w.remove(ADA), true);
  await nobodysNumber(w, ADA);
  for (const id of [paid, page.id, coming.id]) assert.equal(w.fake.session(id).metadata.account, undefined);
  assert.equal(w.fake.session(page.id).status, 'expired');
  assert.deepEqual([(await w.row(page.id)).refundIfPaid, (await w.row(page.id)).owes, (await w.row(page.id)).state], [true, false, 'expired']);
  assert.deepEqual([(await w.row(coming.id)).refundIfPaid, (await w.row(coming.id)).owes], [true, true]);
  assert.deepEqual([(await w.row(paid)).refundIfPaid, (await w.row(paid)).state], [false, 'owned']);
  assert.equal(w.fake.refunds(paid).length, 0);
});

test('a payment that finishes after that, or while it is still running, is refunded in full, once, with by=service', async () => {
  // While it is running: paid between any two of its calls to the database.
  const counted = await world();
  await counted.start();
  const counting = atCall(counted.store, { at: -1 });
  await counted.remove(ADA);
  counting.undo();
  let paidBack = 0;
  for (let at = 1; at <= counting.calls(); at += 1) {
    const w = await world();
    const { id } = await w.start();
    let paid = false;
    const spy = atCall(w.store, {
      at,
      act: async () => {
        if (w.fake.session(id).status !== 'open') return;
        w.fake.pay(id);
        paid = true;
        await w.orders.settle(id);
      },
    });
    await w.remove(ADA);
    spy.undo();
    if (!paid) continue;
    await w.orders.settle(id);
    await w.orders.settle(id);
    const marked = (await w.row(id)).refundIfPaid;
    // Paid before the deletion looked at the row: an ordinary purchase, which the deletion leaves paid.
    assert.equal(w.fake.refunds(id).length, marked ? 1 : 0, `at call ${at}`);
    if (marked) assert.deepEqual(w.fake.refunds(id).map((each) => [each.amount, each.metadata.by]), [[299, 'service']]);
    await nobodysNumber(w, ADA);
    paidBack += marked ? 1 : 0;
  }
  assert.ok(paidBack > 0, 'no payment arrived while the deletion was running');

  // After it: a bank payment that was on its way.
  const w = await world();
  const { id } = await w.start();
  w.fake.payLater(id);
  await w.orders.settle(id);
  await w.remove(ADA);
  w.fake.succeed(id);
  await w.orders.settle(id);
  await w.orders.settle(id);
  assert.deepEqual(w.fake.refunds(id).map((each) => [each.amount, each.metadata.by]), [[299, 'service']]);
  assert.equal((await w.row(id)).person, null);
});

test('a refund of the service\'s own that Stripe has not taken yet: the title stays closed, look says refunded, and the next settle tries again; one that fails after Stripe took it: refund-failed once, the title open, no second try', async () => {
  const w = await world();
  const { id } = await w.start();
  w.fake.payLater(id);
  await w.orders.settle(id);
  await w.remove(ADA);
  w.fake.succeed(id);
  const { refund } = w.stripe;
  w.stripe.refund = async () => { throw new StripeError('down', { step: 'refund' }); };
  await w.orders.settle(id);
  assert.equal((await w.orders.look(w.browser(id), id)).state, 'refunded');
  assert.equal((await w.orders.titlesOf(w.browser(id))).size, 0);
  w.stripe.refund = refund;
  await w.orders.settle(id);
  assert.equal(w.fake.refunds(id).length, 1);

  w.fake.refundFails(id);
  await w.orders.settle(id);
  await w.orders.settle(id);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).refund], ['owned', 'failed']);
  assert.equal(w.alerts('refund-failed').length, 1);
  assert.equal(w.fake.refunds(id).length, 1);

  // The buyer's own press still asks, whatever the service's refund said.
  assert.equal((await w.orders.refund(w.browser(id), id)).state, 'refunded');
  assert.deepEqual(w.fake.refunds(id).map((each) => each.metadata.by), ['buyer', 'service']);
});

test('start answered by Stripe while the account is being deleted: nothing is written, the page loses the number and is closed, 401; Stripe\'s message that it has expired writes nothing either', async () => {
  for (const [viewer, buyer] of [[(w) => w.signedIn(), (w) => w.google()], [(w) => w.browser(), (w) => w.typed('ada@example.com')]]) {
    const w = await world();
    const { createCheckout } = w.stripe;
    let id;
    w.stripe.createCheckout = async (how) => {
      const made = await createCheckout(how);
      id = made.id;
      if (buyer(w).how === null) {
        await w.store.set('deletions', buyer(w).number, { done: false, askedAt: new Date(w.clock), endsAt: null });
      } else await w.remove(ADA);
      return made;
    };
    // Who typed an address is told what any trouble of the payment page tells.
    await assert.rejects(w.start({ viewer: viewer(w), buyer: buyer(w) }),
      buyer(w).address ? refusal(503, 'sales-off') : refusal(401, 'signed-out'));
    assert.deepEqual(await w.all(), []);
    assert.equal(w.fake.session(id).status, 'expired');
    assert.equal(w.fake.session(id).metadata.account, undefined);
    assert.equal(await w.orders.settle(id), null);
    assert.deepEqual(await w.all(), []);
  }
});

test('a new purchase by the same person after deleting is not touched, also when the deletion had stopped halfway and goes on only then; settling old rows never refunds anything else', async () => {
  const w = await world();
  const old = await w.bought();
  // Stops before the number comes off the rows.
  await assert.rejects(w.remove(ADA, { steps: [...w.orders.steps.slice(0, 2), { name: 'stop', run: STOP }] }), TypeError);
  await assert.rejects(w.start({ title: OTHER }), refusal(401, 'signed-out'));
  await w.deletions().finish(ADA);
  await nobodysNumber(w, ADA);
  w.clock += HOUR;
  await w.member(ADA, 'ada@example.com');
  const again = await w.bought();
  await w.deletions().finish(ADA);
  await w.deletions().resume();
  await w.orders.settle(old);
  await w.orders.settle(again);
  assert.deepEqual([(await w.row(again)).person, (await w.row(again)).state], [ADA, 'owned']);
  assert.equal(w.asked('POST', /^\/v1\/refunds$/).length, 0);
});

test('Stripe refusing to change a finished checkout: the row still loses its number, and kept/<checkout id> is written, a record with no number and no end date', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.fixedWhenDone = true;
  await w.remove(ADA);
  assert.equal((await w.row(id)).person, null);
  assert.deepEqual(await w.store.get('kept', id), { person: null });
  assert.equal(w.fake.session(id).metadata.account, ADA);
});

test('a deletion on a copy without Stripe\'s keys: the number does not come back when the checkout is read again', async () => {
  const w = await world();
  const id = await w.bought();
  const without = createOrders({ store: w.store, stripe: null, people: w.people, copy, switches: createSwitches({ store: w.store, now: w.now }), log: w.log, now: w.now });
  await w.remove(ADA, { steps: without.steps });
  assert.equal((await w.row(id)).person, null);
  w.clock += 2 * DAY;
  assert.equal((await w.orders.settle(id)).person, null);
});

test('a key that Stripe refuses stops the deletion and leaves no kept record', async () => {
  const w = await world();
  const id = await w.bought();
  w.stripe.mark = async () => { throw new StripeError('refused', { step: 'mark', status: 401 }); };
  await assert.rejects(w.remove(ADA), { name: 'StripeError' });
  assert.equal(await w.store.get('kept', id), null);
  assert.equal((await w.row(id)).person, ADA);
});

test('a checkout with a kept record never gets another owner than the one it names: not by a message, a re-read or a rebuild', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.fixedWhenDone = true;
  await w.remove(ADA);
  await w.orders.settle(id);
  w.clock += 2 * DAY;
  await w.orders.titlesOf(w.browser(id));
  assert.equal((await w.row(id)).person, null);
  // A rebuild: no row, and the record is there.
  await w.store.remove('orders', id);
  assert.equal((await w.orders.settle(id)).person, null);
  await w.store.set('kept', id, { person: BEN });
  assert.equal((await w.orders.settle(id)).person, BEN);
});

test('a settle that asked before the deletion and writes after it changes nothing: no number comes back, refundIfPaid stays', async () => {
  const w = await world();
  const { id } = await w.start();
  const { read } = w.stripe;
  let release;
  const held = new Promise((done) => { release = done; });
  w.stripe.read = async (...args) => {
    const answer = await read(...args);
    w.stripe.read = read;
    await held;
    return answer;
  };
  const early = w.orders.settle(id);
  await new Promise((done) => setTimeout(done, 50));
  w.clock += MINUTE;
  await w.remove(ADA);
  const row = await w.row(id);
  release();
  await early;
  assert.deepEqual(await w.row(id), row);
  assert.deepEqual([row.person, row.refundIfPaid], [null, true]);
});

test('no log line of an order holds an address or an account number', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.warn(id);
  w.fake.mood = 'down';
  await w.orders.refund(w.signedIn(), id);
  w.fake.mood = 'ok';
  await w.orders.settle(id);
  w.fake.refundFails(id);
  await w.orders.settle(id);
  const text = JSON.stringify(w.logged);
  for (const secret of ['@', ADA, KIM, BEN]) assert.ok(!text.includes(secret));
});

test('a purchase that support moved to another account no longer counts as the old account\'s: its next press gives a payment page', async () => {
  const w = await world();
  const id = await w.bought();
  await w.stripe.mark(id, BEN);
  await w.orders.settle(id);
  const again = await w.start();
  assert.notEqual(again.id, id);
  assert.ok(again.url);
  // The new owner has it, and so does a browser that holds the checkout.
  assert.deepEqual(await w.start({ viewer: w.signedIn(BEN), buyer: w.google(BEN, 'ben@example.org') }), { id, state: 'owned' });
  assert.deepEqual(await w.start({ viewer: { number: ADA, holds: [{ order: id }] } }), { id, state: 'owned' });
});

test('start: refunds of payments made with a typed address never count for the account of that address', async () => {
  const w = await world();
  // Somebody who is not signed in pays with Ada's address, twice, and takes the money back.
  const stranger = { number: ADA, how: null, address: 'ada@example.com', email: 'ada@example.com' };
  for (let i = 0; i < 2; i += 1) {
    const { id } = await w.start({ viewer: w.browser(), buyer: stranger });
    w.fake.pay(id);
    await w.orders.settle(id);
    w.fake.refund(id);
    await w.orders.settle(id);
  }
  assert.equal((await w.all()).filter((row) => row.person === ADA).length, 2);
  assert.ok((await w.start()).url);
});

test('start again: a page made for another account number is closed, also with the same address; a changed way of signing in only changes the note', async () => {
  const w = await world();
  const typed = await w.start({ viewer: w.browser(), buyer: w.typed('ada@example.com') });
  const viewer = { number: ADA, holds: [{ order: typed.id }] };
  const mine = await w.start({ viewer });
  assert.notEqual(mine.id, typed.id);
  assert.equal(w.fake.session(typed.id).status, 'expired');
  assert.equal(w.fake.session(mine.id).metadata.account, ADA);

  assert.deepEqual(await w.start({ buyer: { ...w.google(), how: 'code' } }), mine);
  assert.equal((await w.row(mine.id)).how, 'code');
});

test('start: an open page that Stripe cannot be asked about, or cannot close, gets no second page beside it', async () => {
  const w = await world();
  const first = await w.start();
  const { read, expire } = w.stripe;
  w.stripe.read = async () => { throw new StripeError('down', { step: 'read' }); };
  await assert.rejects(w.start(), refusal(503, 'sales-off'));
  await assert.rejects(w.start({ buyer: w.google(ADA, 'ada.new@example.com') }), refusal(503, 'sales-off'));
  w.stripe.read = read;
  w.stripe.expire = async () => { throw new StripeError('down', { step: 'expire' }); };
  await assert.rejects(w.start({ buyer: w.google(ADA, 'ada.new@example.com') }), refusal(503, 'sales-off'));
  w.stripe.expire = expire;
  assert.equal(w.fake.count(), 1);
  assert.equal(w.fake.session(first.id).status, 'open');
});

test('a refund that Stripe cannot be reached for rejects a strict settle, and stays owed', async () => {
  const w = await world();
  const id = await w.bought();
  const { refund } = w.stripe;
  w.stripe.refund = async () => { throw new StripeError('down', { step: 'refund' }); };
  await w.orders.refund(w.signedIn(), id);
  await assert.rejects(w.orders.settle(id, { strict: true }), { name: 'StripeError', why: 'down' });
  assert.equal((await w.row(id)).owes, true);
  w.stripe.refund = refund;
});

test('titlesOf does not wait for a refund that Stripe is slow to take', async () => {
  const w = await world({ wait: 100 });
  const id = await w.bought();
  const { refund } = w.stripe;
  w.stripe.refund = async () => { throw new StripeError('down', { step: 'refund' }); };
  await w.orders.refund(w.signedIn(), id);
  let taken;
  w.stripe.refund = (...args) => {
    taken = new Promise((done) => setTimeout(done, 700)).then(() => refund(...args));
    return taken;
  };
  const began = Date.now();
  assert.equal((await w.orders.titlesOf(w.signedIn())).size, 0);
  assert.ok(Date.now() - began < 600);
  await taken;
  await new Promise((done) => setTimeout(done, 100));
});

test('a refund by the service that Stripe shows, failed too, is not asked for again, also when its answer never came', async () => {
  const w = await world();
  const { id } = await w.start();
  w.fake.payLater(id);
  await w.orders.settle(id);
  await w.remove(ADA);
  w.fake.succeed(id);
  // Stripe has made the refund and it has failed, and the service never heard of either.
  w.fake.refund(id, { by: 'service', status: 'failed' });
  await w.orders.settle(id);
  await w.orders.settle(id);
  assert.equal(w.fake.refunds(id).length, 1);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).owes], ['owned', false]);
});

test('a settle that asked before the deletion brings no number back to a paid row', async () => {
  const w = await world();
  const id = await w.bought();
  const { read } = w.stripe;
  let release;
  const held = new Promise((done) => { release = done; });
  w.stripe.read = async (...args) => {
    const answer = await read(...args);
    w.stripe.read = read;
    await held;
    return answer;
  };
  w.clock += MINUTE;
  const early = w.orders.settle(id);
  await new Promise((done) => setTimeout(done, 50));
  w.clock += MINUTE;
  await w.remove(ADA);
  release();
  await early;
  assert.equal((await w.row(id)).person, null);
});

test('nothing is stored for the number of an account that is being deleted', async () => {
  const w = await world();
  const id = await w.bought();
  await w.stripe.mark(id, BEN);
  await w.store.set('deletions', BEN, { done: false, askedAt: new Date(w.clock), endsAt: null });
  await w.orders.settle(id);
  assert.equal((await w.row(id)).person, null);
});

test('the steps of a deletion that is over change no row and nothing at Stripe', async () => {
  const w = await world();
  const paid = await w.bought();
  const page = await w.start({ title: OTHER });
  const before_ = await w.all();
  const calls = w.fake.calls.length;
  for (const step of w.orders.steps) await step.run(ADA, async () => null);
  assert.deepEqual(await w.all(), before_);
  assert.equal(w.fake.calls.length, calls);
  for (const id of [paid, page.id]) assert.equal(w.fake.session(id).metadata.account, ADA);
  assert.equal(w.fake.session(page.id).status, 'open');
});

test('start: a page that a deletion has marked is not given out again', async () => {
  const w = await world();
  const first = await w.start();
  const { expire } = w.stripe;
  w.stripe.expire = async () => { throw new StripeError('down', { step: 'expire' }); };
  await assert.rejects(w.remove(ADA), { name: 'StripeError' });
  w.stripe.expire = expire;
  await assert.rejects(w.start(), refusal(401, 'signed-out'));
  assert.equal(w.fake.session(first.id).status, 'expired');
});

test('start: a page that Stripe will not close and still shows open sells no second one; an expired row is not read again', async () => {
  const w = await world();
  const first = await w.start();
  const { expire } = w.stripe;
  w.stripe.expire = async () => { throw new StripeError('refused', { step: 'expire', status: 400 }); };
  await assert.rejects(w.start({ buyer: w.google(ADA, 'ada.new@example.com') }), refusal(503, 'sales-off'));
  assert.equal(w.fake.count(), 1);
  w.stripe.expire = expire;
  w.fake.expire(first.id);
  await w.orders.settle(first.id);
  w.clock += 2 * DAY;
  const reads = w.reads();
  await w.orders.titlesOf(w.signedIn());
  assert.equal(w.reads(), reads);
});

// --- from the review of the orders ---

// Runs `act` once, right after the next read of a checkout at Stripe.
function afterRead(w, act) {
  const { read } = w.stripe;
  w.stripe.read = async (...args) => {
    const answer = await read(...args);
    w.stripe.read = read;
    await act();
    return answer;
  };
}

/** A page made with a typed address, then asked for again signed in to the account of that address. */
async function typedThenSignedIn() {
  const w = await world();
  await w.member(KIM, 'kim@example.com');
  const typed = await w.start({ viewer: w.browser(), buyer: w.typed() });
  w.here = { viewer: { number: KIM, holds: [{ order: typed.id }] }, buyer: w.google(KIM, 'kim@example.com') };
  w.elsewhere = { ...w.here, viewer: w.signedIn(KIM) };
  w.paying = async () => (await w.store.get('people', KIM)).paying?.[TITLE];
  return { w, typed };
}

test('an open page that is given out again is noted on the account, so that another device gets the same one, or "processing"', async () => {
  const { w, typed } = await typedThenSignedIn();
  runsAgain(w.store);
  const n = await w.counter(KIM);
  assert.deepEqual(await w.start(w.here), typed);
  assert.equal(await w.paying(), typed.id);
  assert.equal((await w.row(typed.id)).how, 'google');
  assert.equal(await w.counter(KIM), n);
  assert.deepEqual(await w.start(w.elsewhere), typed);
  assert.equal(w.fake.count(), 1);

  w.fake.payLater(typed.id);
  await w.orders.settle(typed.id);
  assert.deepEqual(await w.start(w.elsewhere), { id: typed.id, state: 'processing' });
  assert.equal(w.fake.count(), 1);
});

test('a page given out again as the account is being deleted is 401; one given out as another call notes its page is looked at again', async () => {
  const going = await typedThenSignedIn();
  afterRead(going.w, () => going.w.store.set('deletions', KIM, { done: false, askedAt: new Date(going.w.clock), endsAt: null }));
  await assert.rejects(going.w.start(going.w.here), refusal(401, 'signed-out'));
  assert.equal(await going.w.paying(), undefined);

  const { w, typed } = await typedThenSignedIn();
  afterRead(w, async () => w.store.set('people', KIM, { ...await w.store.get('people', KIM), paying: { [TITLE]: 'cs_test_other' } }));
  const reads = w.reads();
  assert.deepEqual(await w.start(w.here), typed);
  assert.equal(await w.paying(), typed.id);
  assert.equal(w.reads(), reads + 2);
});

test('paying with a typed address while signed in closes the signed-in account\'s own open page; a title that account owns is "owned"', async () => {
  const w = await world();
  const mine = await w.start();
  const other = await w.start({ buyer: w.typed() });
  assert.notEqual(other.id, mine.id);
  assert.equal(w.fake.session(mine.id).status, 'expired');
  assert.equal(w.fake.session(other.id).status, 'open');

  const v = await world();
  const id = await v.bought();
  assert.deepEqual(await v.start({ buyer: v.typed() }), { id, state: 'owned' });
  assert.equal(await v.checkouts(), 1);
});

test('a typed checkout made while the account of that address is deleted from start to end writes nothing: 503, the number comes off and the page is closed', async () => {
  const w = await world();
  const how = { viewer: w.browser(), buyer: w.typed() };
  const { createCheckout } = w.stripe;
  let id;
  const deletedMeanwhile = async (args) => {
    const made = await createCheckout(args);
    id = made.id;
    await w.remove(KIM);
    return made;
  };
  // An account deleted before this checkout holds nothing back.
  await w.member(KIM, 'kim@example.com');
  await w.remove(KIM);
  w.clock += HOUR;
  assert.ok((await w.start(how)).url);

  // Deleted again while the page is made.
  await w.member(KIM, 'kim@example.com');
  w.stripe.createCheckout = deletedMeanwhile;
  w.clock += HOUR;
  const rows = (await w.all()).length;
  await assert.rejects(w.start({ ...how, title: OTHER }), refusal(503, 'sales-off'));
  assert.equal((await w.all()).length, rows);
  assert.equal(w.fake.session(id).status, 'expired');
  assert.equal(w.fake.session(id).metadata.account, undefined);
});

test('a row nobody paid ends only once the number is off at Stripe, and a failed removal is tried again', async () => {
  const w = await world();
  runsAgain(w.store);
  const { id } = await w.start();
  w.fake.expire(id);
  const { mark } = w.stripe;
  for (const [why, status] of [['down', 503], ['refused', 401]]) {
    w.stripe.mark = async () => { throw new StripeError(why, { step: 'mark', status }); };
    await w.orders.settle(id);
    const row = await w.row(id);
    assert.deepEqual([row.state, row.person, row.endsAt], ['expired', ADA, null], why);
  }
  await assert.rejects(w.orders.settle(id, { strict: true }), { name: 'StripeError' });
  w.stripe.mark = mark;
  w.clock += MINUTE;
  await w.orders.titlesOf(w.signedIn());
  assert.equal(w.fake.session(id).metadata.account, undefined);
  assert.equal((await w.row(id)).person, null);
  assert.equal(+(await w.row(id)).endsAt, w.clock + DAY);
  const reads = w.reads();
  await w.orders.titlesOf(w.browser(id));
  assert.equal(w.reads(), reads);

  const failed = await w.start();
  w.fake.payLater(failed.id);
  await w.orders.settle(failed.id);
  w.fake.fail(failed.id);
  w.stripe.mark = async () => { throw new StripeError('down', { step: 'mark', status: 503 }); };
  assert.equal((await w.orders.settle(failed.id)).endsAt, null);
  w.stripe.mark = mark;
  assert.ok((await w.orders.settle(failed.id)).endsAt);
  assert.equal(w.fake.session(failed.id).metadata.account, undefined);
});

test('a failed bank payment stays visible to its buyer until its row ends: the number is off at Stripe, the row keeps it', async () => {
  for (const fixed of [false, true]) {
    const w = await world();
    runsAgain(w.store);
    const { id } = await w.start();
    w.fake.payLater(id);
    await w.orders.settle(id);
    w.fake.fixedWhenDone = fixed;
    w.fake.fail(id);
    await w.orders.settle(id);
    const ends = w.clock + DAY;
    w.clock += HOUR;
    await w.orders.settle(id);
    for (let i = 0; i < 2; i += 1) assert.equal((await w.orders.look(w.signedIn(), id))?.state, 'failed', `${fixed}`);
    const row = await w.row(id);
    assert.deepEqual([row.person, +row.endsAt], [ADA, ends], `${fixed}`);
    assert.equal(await w.store.get('kept', id), null);
    assert.equal(await w.orders.look(w.signedIn(BEN), id), null);
    assert.equal(await w.orders.standingOf(w.signedIn(), TITLE), 'not-owned');
    // Stripe was asked to take the number off once, and not at every read after.
    assert.equal(w.asked('POST', /^\/v1\/checkout\/sessions\/[^/]+$/).length, 1);
    await w.remove(ADA);
    assert.equal((await w.row(id)).person, null);
  }
});

test('a row nobody paid whose checkout Stripe will not change ends too, and the number does not come back to it', async () => {
  const w = await world();
  const { id } = await w.start();
  w.fake.expire(id);
  w.fake.fixedWhenDone = true;
  await w.orders.settle(id);
  w.clock += MINUTE;
  await w.orders.settle(id);
  assert.equal((await w.row(id)).person, null);
  assert.ok((await w.row(id)).endsAt);
  assert.deepEqual(await w.store.get('kept', id), { person: null });
});

test('deleting an account ends the rows nobody paid that still had its number', async () => {
  const w = await world();
  const { id } = await w.start();
  w.fake.expire(id);
  const { mark } = w.stripe;
  w.stripe.mark = async () => { throw new StripeError('down', { step: 'mark' }); };
  await w.orders.settle(id);
  w.stripe.mark = mark;
  await w.remove(ADA);
  assert.equal(w.fake.session(id).metadata.account, undefined);
  assert.equal((await w.row(id)).person, null);
  assert.equal(+(await w.row(id)).endsAt, w.clock + DAY);
});

test('two presses at the same moment: the page that is not used loses the number at Stripe', async () => {
  const w = await world();
  const { createCheckout } = w.stripe;
  const ids = [];
  w.stripe.createCheckout = async (args) => {
    const made = await createCheckout(args);
    ids.push(made.id);
    return made;
  };
  const [{ id }] = await Promise.all([w.start(), w.start()]);
  assert.equal(ids.length, 2);
  const [spare] = ids.filter((each) => each !== id);
  assert.equal(w.fake.session(spare).metadata.account, undefined);
  assert.equal(w.fake.session(id).metadata.account, ADA);
});

test('a refund that is owed when the dispute is lost is owed no longer: the money has gone back through the bank', async () => {
  const w = await world();
  const id = await w.bought();
  const dispute = w.fake.dispute(id, 'needs_response');
  await w.orders.refund(w.signedIn(), id);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).owes], ['disputed', true]);
  w.fake.dispute(dispute.id, 'lost');
  await w.orders.settle(id);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).lost, (await w.row(id)).owes], ['disputed', true, false]);
  w.clock += 2 * DAY;
  const reads = w.reads();
  await w.orders.titlesOf(w.signedIn());
  w.clock += MINUTE;
  await w.orders.titlesOf(w.signedIn());
  assert.equal(w.reads(), reads + 1);
});

test('the refund of a second payment never counts, also one that support made at Stripe', async () => {
  for (const which of [0, 1]) {
    const w = await world();
    const both = await w.boughtTwice();
    w.fake.refund(both[which]);
    await w.orders.settle(both[which]);
    w.clock += MINUTE;
    await w.orders.refund(w.signedIn(), both[1 - which]);
    w.clock += MINUTE;
    // One real refund so far; the next makes two.
    const again = await w.bought();
    await w.orders.refund(w.signedIn(), again);
    assert.deepEqual(await w.start(), { state: 'support' }, `support refunded payment ${which}`);
  }
});

test('a double charge whose two refunds are both on their way counts once', async () => {
  const w = await world();
  const both = await w.boughtTwice();
  const { refund } = w.stripe;
  w.stripe.refund = async () => { throw new StripeError('down', { step: 'refund' }); };
  for (const id of both) {
    w.clock += MINUTE;
    await w.orders.refund(w.signedIn(), id);
  }
  w.stripe.refund = refund;
  w.clock += MINUTE;
  for (const id of both) await w.orders.settle(id);
  // One so far: the next refund makes two.
  const again = await w.bought();
  await w.orders.refund(w.signedIn(), again);
  assert.deepEqual(await w.start(), { state: 'support' });
});

test('after the buyer\'s own refund failed, a part refund by support brings back neither the day nor the start', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.refundStatus = 'failed';
  await w.orders.refund(w.signedIn(), id);
  w.fake.refundStatus = 'succeeded';
  w.clock += MINUTE;
  w.fake.refund(id, { amount: 100 });
  await w.orders.settle(id);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).refund], ['owned', 'failed']);
  await w.orders.enter(w.signedIn(), TITLE);
  w.clock += 60 * DAY;
  assert.equal((await w.orders.refund(w.signedIn(), id)).state, 'refunded');
});

test('an older part refund that fails under a newer one that succeeded is a failed refund, with its alert', async () => {
  const w = await world();
  const id = await w.bought();
  const part = w.fake.refund(id, { amount: 100, status: 'pending' });
  await w.orders.settle(id);
  w.clock += MINUTE;
  await w.orders.refund(w.signedIn(), id);
  assert.equal((await w.row(id)).state, 'refunded');
  w.fake.refundFails(part.id);
  await w.orders.settle(id);
  await w.orders.settle(id);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).refund], ['owned', 'failed']);
  assert.equal(w.alerts('refund-failed').length, 1);
});

test('a buyer\'s refund whose answer was lost and that then failed is not asked for again, and is told', async () => {
  const w = await world();
  const id = await w.bought();
  const { refund } = w.stripe;
  w.stripe.refund = async (...args) => {
    await refund(...args);
    throw new StripeError('down', { step: 'refund' });
  };
  await w.orders.refund(w.signedIn(), id);
  w.stripe.refund = refund;
  w.fake.refundFails(id);
  w.clock += MINUTE;
  await w.orders.settle(id);
  await w.orders.settle(id);
  assert.equal(w.fake.refunds(id).length, 1);
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).refund, (await w.row(id)).owes], ['owned', 'failed', false]);
  assert.equal(w.alerts('refund-failed').length, 1);
});

test('a number that Stripe names goes on a row only for an account that the checkout is not older than, or one made again since', async () => {
  const w = await world();
  const id = await w.bought();
  await w.stripe.mark(id, BEN);
  w.clock += HOUR;
  await w.remove(BEN);
  w.clock += HOUR;
  await w.orders.settle(id);
  assert.equal((await w.row(id)).person, null);
  await w.orders.settle(id);
  assert.equal((await w.row(id)).person, null);
  await w.store.set('people', BEN, { email: 'ben@example.org', country: 'US', n: 1, createdAt: new Date(w.clock) });
  await w.orders.settle(id);
  assert.equal((await w.row(id)).person, BEN);
});

test('deleting the account asks Stripe for a refund that the buyer pressed for while Stripe was down', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.mood = 'down';
  await w.orders.refund(w.signedIn(), id);
  w.fake.mood = 'ok';
  w.clock += MINUTE;
  await w.remove(ADA);
  assert.deepEqual([(await w.row(id)).person, (await w.row(id)).owes], [null, false]);
  assert.deepEqual(w.fake.refunds(id).map((each) => each.metadata.by), ['buyer']);
});

// --- the limits on paying without Google ---

const ONE = connectionsOf({ headers: { 'x-forwarded-for': '203.0.113.7, 66.249.84.1' } });
const TODAY = '2027-01-01';

const countRows = async (w) => {
  const rows = [];
  await w.store.each('counts', (row) => { if (!/^(cs_|day-)/.test(row.id)) rows.push(row); });
  return rows;
};
// Ada, signed in with a code, or with Google and paying with another account's address.
const others = (w) => [
  { buyer: { number: ADA, how: 'code', address: null, email: 'ada@example.com' } },
  { buyer: w.typed() },
];

test('signed in with Google and buying for that account: none of these counts moves, its 11th page in an hour and its 31st in a day are 429 {"error":"slow-down"}', async () => {
  const w = await world();
  await w.store.set('switches', 'main', { limits: { 'pages-hour': 0, 'all-pages-hour': 0, 'all-sales-day': 0 } });
  const page = async () => {
    const { id } = await w.start({ connections: ONE });
    w.fake.expire(id);
  };
  const tooMany = refusal(429, 'slow-down');
  for (let hour = 0; hour < 3; hour += 1) {
    for (let i = 0; i < 10; i += 1) await page();
    if (!hour) await assert.rejects(page(), tooMany);
    w.clock += HOUR;
  }
  await assert.rejects(page(), tooMany);
  w.clock += DAY;
  const id = await w.bought({ connections: ONE });
  assert.equal((await w.row(id)).state, 'owned');
  assert.equal(await w.store.get('days', '2027-01-02'), null);
  // The account's own row of each day, and no other.
  assert.deepEqual((await countRows(w)).map((row) => Object.keys(row).sort()), Array(2).fill(['endsAt', 'hours', 'id', 'wrote']));
});

test('signed in with a code, or with Google and paying for another account: counted like nobody signed in', async () => {
  for (const which of [0, 1]) {
    const w = await world();
    const how = others(w)[which];
    const id = await w.bought({ ...how, connections: ONE });
    assert.equal((await w.store.get('days', TODAY)).without, 1);
    const connection = (await countRows(w)).find((row) => row.open);
    assert.deepEqual([connection.open, connection.sales], [[id], 1]);
  }
});

test('a page that is used again takes no new place; Stripe is not asked for one that rests', async () => {
  const w = await world();
  const how = { ...others(w)[0], connections: ONE };
  const first = await w.start(how);
  assert.equal((await w.start(how)).id, first.id);
  assert.deepEqual((await countRows(w)).map((row) => row.hours), [{ 10: 1 }, { 10: 1 }]);
  await w.store.set('switches', 'main', { limits: { 'pages-hour': 0 } });
  const asked = w.fake.calls.length;
  const viewer = w.signedIn(BEN);
  const buyer = { number: BEN, how: 'code', address: null, email: 'ben@example.org' };
  await assert.rejects(w.start({ viewer, buyer, connections: ONE }), refusal(403, 'resting'));
  assert.equal(w.fake.calls.length, asked);
});

test('a payment and a warning about it, first seen in the same settle: both are counted, in one transaction', async () => {
  const w = await world();
  const { id } = await w.start({ ...others(w)[1], connections: ONE });
  w.fake.pay(id);
  w.fake.warn(id);
  const { run } = w.store;
  const counted = [];
  w.store.run = async (fn) => {
    const result = await run(fn);
    const day = await w.store.get('days', TODAY);
    counted.push([day.without, day.trouble]);
    return result;
  };
  await w.orders.settle(id);
  // One step counts both; the other only takes off the row what has been told.
  assert.deepEqual(counted, [[1, 1], [1, 1]]);
  const row = await w.row(id);
  assert.deepEqual([+row.soldAt, +row.troubleAt], [w.clock, w.clock]);
});

test('a paid checkout without a row, as after a lost database: 70 of them in a day move no count, and none is refunded, then or at the next settle', async () => {
  const w = await world();
  const item = TITLES.find((title) => title.id === TITLE);
  const price = await w.stripe.price(item);
  const ids = [];
  for (let i = 0; i < 70; i += 1) {
    const { id } = await w.stripe.createCheckout({
      title: item, price, account: KIM, chapter: null, copy, email: 'kim@example.com',
    });
    w.fake.pay(id);
    if (i % 10 === 0) w.fake.warn(id);
    ids.push(id);
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (const id of ids) assert.equal((await w.orders.settle(id)).state, 'owned');
    w.clock += MINUTE;
  }
  assert.equal(await w.store.get('days', TODAY), null);
  assert.deepEqual(await countRows(w), []);
  assert.equal(w.asked('POST', /^\/v1\/refunds$/).length, 0);
});

test('the switch email off: every payment without Google is 403 resting, also for somebody signed in with a code; with Google nothing changes', async () => {
  const w = await world();
  const open_ = await w.start(others(w)[1]);
  await w.store.set('switches', 'main', { email: false });
  w.clock += MINUTE;
  const signedOut = { viewer: { number: null, holds: [] }, buyer: w.typed() };
  // The page that is open already is not handed out again.
  for (const how of [others(w)[0], others(w)[1], signedOut]) await assert.rejects(w.start(how), refusal(403, 'resting'));
  assert.ok(open_.url);
  assert.ok((await w.start({ viewer: w.signedIn(BEN), buyer: w.google(BEN, 'ben@example.org') })).url);
});

test('a database that fails as a new page is noted to its connection leaves no page that is not counted for it', async () => {
  const w = await world();
  const how = { ...others(w)[0], connections: ONE };
  const { run } = w.store;
  let failed = false;
  w.store.run = (fn) => run((t) => fn({
    ...t,
    set(name, id, doc) {
      if (!failed && name === 'counts' && id.startsWith('cs_')) {
        failed = true;
        STOP();
      }
      t.set(name, id, doc);
    },
  }));
  await assert.rejects(w.start(how), TypeError);
  const id = await w.bought(how);
  const connection = (await countRows(w)).find((row) => row.open);
  assert.deepEqual([connection?.open.includes(id), connection?.sales], [true, 1]);
});

test('a page made with Google and asked for again without it takes a place of its connection: it rests like a new one, and its sale is counted there', async () => {
  const w = await world();
  const first = await w.start({ connections: ONE });
  const byCode = { ...others(w)[0], connections: ONE };
  await w.store.set('switches', 'main', { limits: { 'pages-hour': 0 } });
  await assert.rejects(w.start(byCode), refusal(403, 'resting'));
  assert.equal((await w.row(first.id)).how, 'google');
  await w.store.remove('switches', 'main');
  assert.equal(await w.bought(byCode), first.id);
  const connection = (await countRows(w)).find((row) => row.open);
  assert.deepEqual([connection.open, connection.sales], [[first.id], 1]);
});

test('trouble-days set to 0 weighs today alone, and leaves the rest of the day\'s row as it was', async () => {
  const w = await world();
  const { id } = await w.start(others(w)[1]);
  await w.store.set('days', TODAY, { opened: 7, without: 5 });
  await w.store.set('switches', 'main', { limits: { 'trouble-days': 0 } });
  w.fake.pay(id);
  w.fake.warn(id);
  await w.orders.settle(id);
  const { opened, without, trouble } = await w.store.get('days', TODAY);
  assert.deepEqual([opened, without, trouble], [7, 6, 1]);
});

// --- the place of a page that could not be made ---

const placesTaken = async (w) => {
  let taken = 0;
  await w.store.each('counts', (row) => {
    taken += Object.values(row.hours ?? {}).reduce((sum, each) => sum + each, 0);
  });
  return taken;
};

test('a page that Stripe could not make, for a fault of ours or its own, gives its place back', async () => {
  for (const [what, fault] of Object.entries({
    down: new StripeError('down', { step: 'checkout' }),
    'a key that is not taken': new StripeError('refused', { step: 'checkout', status: 401 }),
    'a key that may not': new StripeError('refused', { step: 'checkout', status: 403 }),
    'the price cannot be read': new StripeError('refused', { step: 'price', status: 400 }),
  })) {
    const w = await world();
    w.stripe[fault.step === 'price' ? 'price' : 'createCheckout'] = async () => { throw fault; };
    await assert.rejects(w.start(), refusal(503, 'sales-off'), what);
    assert.equal(await placesTaken(w), 0, what);
  }
  const w = await world();
  w.fake.prices.find((price) => price.id === `price_${TITLE}`).unit_amount = 1;
  await assert.rejects(w.start(), refusal(503, 'sales-off'));
  assert.equal(await placesTaken(w), 0, 'a price that differs');
});

test('a page that Stripe refused to make from what was sent keeps its place taken', async () => {
  const w = await world();
  w.stripe.createCheckout = async () => { throw new StripeError('refused', { step: 'checkout', status: 400 }); };
  await assert.rejects(w.start(), refusal(503, 'sales-off'));
  assert.equal(await placesTaken(w), 1);
});

// --- the refund button, met by trouble ---

test('a refund that was pressed while a deletion took the number off the order writes no address beside it', async () => {
  const w = await world();
  const owed = [];
  const orders = createOrders({
    store: w.store, stripe: w.stripe, people: w.people, copy, switches: createSwitches({ store: w.store, now: w.now }),
    log: w.log, now: w.now,
    notices: { able: true, add: (t, id, row) => owed.push(row), send: async () => {}, drop: async () => {} },
  });
  await w.member(KIM, 'kim@example.com');
  const id = await w.bought({ viewer: w.browser(), buyer: w.typed() });
  await w.store.set('typed', id, { person: KIM, address: 'kim@example.com', own: 'o', session: null, endsAt: null });
  // After the number has come off the order, and before the rows that the browser left are removed.
  await w.remove(KIM, {
    steps: [...w.orders.steps, { name: 'press', run: async () => { await orders.refund(w.browser(id), id); } }],
  });
  assert.equal(owed.length, 1);
  assert.deepEqual([owed[0].address, owed[0].person], [null, null]);
});

test('a refund whose settle failed after it was stored is still told as pressed, once', async () => {
  const w = await world();
  const id = await w.bought();
  const pressed = [];
  const press = () => w.orders.refund(w.signedIn(), id, { pressed: async (order) => { pressed.push(order.id); } });
  const { read } = w.stripe;
  w.stripe.read = async () => { throw new TypeError('the database did not answer'); };
  await assert.rejects(press(), TypeError);
  w.stripe.read = read;
  await press();
  await w.orders.settle(id);
  assert.deepEqual(pressed, [id]);
  assert.equal(w.fake.refunds(id).length, 1);
});

// --- two things that hold and that nothing else asks ---

test('an answer asked for while a move was on its way to Stripe, and delivered after it arrived, does not move the '
  + 'purchase back', async () => {
  const w = await world();
  const id = await w.bought({ viewer: w.browser(), buyer: w.typed() });
  await w.store.set('typed', id, { person: KIM, address: 'kim@example.com', own: 'o', session: null, endsAt: null });
  const lee = accountNumber('address', 'lee@example.com');
  // Another running copy of the service, over the same database.
  const other = createOrders({
    store: w.store, stripe: { ...createStripe({ key: 'key', base: origin, now: w.now }) }, people: w.people, copy,
    switches: createSwitches({ store: w.store, now: w.now }), log: w.log, now: w.now,
  });
  const { mark } = w.stripe;
  let release;
  const gate = new Promise((done) => { release = done; });
  let stale;
  w.stripe.mark = async (...args) => {
    w.stripe.mark = mark;
    w.clock += 1000;
    const real = w.fake.handle;
    let read;
    const answered = new Promise((done) => { read = done; });
    // Worked out before the mark is made, and held on its way back.
    w.fake.handle = (req, res) => {
      w.fake.handle = real;
      const end = res.end.bind(res);
      res.end = (...body) => { read(); gate.then(() => end(...body)); return res; };
      return real(req, res);
    };
    stale = other.settle(id);
    await answered;
    w.clock += 1000;
    return mark(...args);
  };
  await w.orders.move(id, { number: lee, address: 'lee@example.com' }, { by: 'browser' });
  release();
  await stale;
  assert.deepEqual([(await w.row(id)).person, (await w.row(id)).unmarked], [lee, false]);
});

test('somebody signed in who pays with another address is not stopped by what their own account lost to a dispute', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.dispute(id, 'lost');
  await w.orders.settle(id);
  assert.deepEqual(await w.start(), { state: 'support' });
  assert.ok((await w.start({ buyer: w.typed() })).url);
});

// --- what support moves, what is told, and what is read once more ---

// A purchase whose move has reached our rows and not yet Stripe.
async function movedUnmarked(w, id, number = BEN, address = 'ben@example.org') {
  const { mark } = w.stripe;
  w.stripe.mark = async () => { throw new StripeError('down', { step: 'checkout' }); };
  await w.orders.move(id, { number, address }, { by: 'support' });
  w.stripe.mark = mark;
  assert.equal((await w.row(id)).unmarked, true);
}

test('a Google purchase that support moves on a day past the limit stays owned, and changes no count, also when it '
  + 'is disputed later', async () => {
  const w = await world();
  const id = await w.bought();
  await w.store.set('days', '2027-01-01', { without: 100 });
  await w.orders.move(id, { number: BEN, address: 'ben@example.org' }, { by: 'support' });
  await w.orders.settle(id);
  const row = await w.row(id);
  assert.deepEqual([row.state, row.person, row.refund], ['owned', BEN, null]);
  assert.equal(w.fake.refunds(id).length, 0);
  w.fake.dispute(id);
  await w.orders.settle(id);
  assert.deepEqual(await w.store.get('days', '2027-01-01'), { without: 100 });
});

// The next write lands, and its answer does not come back.
function answerLost(store) {
  const { run } = store;
  store.run = async (fn) => {
    await run(fn);
    store.run = run;
    throw new TypeError('the database did not answer');
  };
}

test('a fraud warning and a failed refund are told also where the answer of the write that found them got lost, and '
  + 'once told they are not told again', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.warn(id);
  answerLost(w.store);
  await assert.rejects(w.orders.settle(id, { strict: true }), TypeError);
  await w.orders.settle(id, { strict: true });
  await w.orders.settle(id, { strict: true });
  assert.deepEqual(w.alerts('fraud-warning').map((line) => line.order), [id]);
  w.fake.refund(id);
  await w.orders.settle(id);
  w.fake.refundFails(id);
  answerLost(w.store);
  await assert.rejects(w.orders.settle(id, { strict: true }), TypeError);
  await w.orders.settle(id, { strict: true });
  await w.orders.settle(id, { strict: true });
  assert.deepEqual(w.alerts('refund-failed').map((line) => line.order), [id]);
  assert.equal('tell' in await w.row(id), false);
});

test('a purchase that is owed back while its move has not reached Stripe: one settle finishes the move and asks for '
  + 'the refund', async () => {
  const w = await world();
  const id = await w.bought();
  await movedUnmarked(w, id);
  await w.orders.refund(w.signedIn(BEN), id);
  assert.equal(w.fake.refunds(id).length, 1);
  const row = await w.row(id);
  assert.deepEqual([row.unmarked, row.owes, row.state], [false, false, 'refunded']);
  assert.equal(w.fake.session(id).metadata.account, BEN);
});

test('a message from Stripe whose answer is overtaken by a move is read again, so that a refund is not lost', async () => {
  const w = await world();
  const id = await w.bought();
  w.fake.refund(id);
  const { read } = w.stripe;
  w.stripe.read = async (...args) => {
    w.stripe.read = read;
    const answer = await read(...args);
    // The answer is from before the refund, and a move is written while it is on its way.
    answer.session.payment_intent.latest_charge.refunds.data = [];
    w.clock += 1000;
    await w.orders.move(id, { number: BEN, address: 'ben@example.org' }, { by: 'support' });
    return answer;
  };
  await w.orders.settle(id, { strict: true });
  assert.deepEqual([(await w.row(id)).state, (await w.row(id)).person], ['refunded', BEN]);
});

test('a message whose every answer is overtaken is read four times and then refused, so that Stripe sends it again; a '
  + 'call that is no message reads once', async () => {
  const w = await world();
  const id = await w.bought();
  const { read } = w.stripe;
  let reads = 0;
  w.stripe.read = async (...args) => {
    const answer = await read(...args);
    reads += 1;
    w.clock += 1000;
    await w.store.set('orders', id, { ...await w.row(id), readAt: new Date(w.clock) });
    return answer;
  };
  await assert.rejects(w.orders.settle(id, { strict: true }), refusal(503, 'trouble'));
  assert.equal(reads, 4);
  await w.orders.settle(id);
  assert.equal(reads, 5);
});

test('five looks in a row ask Stripe about a payment that is not there yet, then one in ten minutes', async () => {
  const w = await world();
  const { id } = await w.start();
  const before = w.reads();
  for (let i = 0; i < 8; i += 1) await w.orders.look(w.signedIn(), id);
  assert.equal(w.reads() - before, 5);
  w.clock += 10 * MINUTE;
  for (let i = 0; i < 3; i += 1) await w.orders.look(w.signedIn(), id);
  assert.equal(w.reads() - before, 6);
});

test('the looks before the payment page is given out again use up none of those after it', async () => {
  const w = await world();
  const { id } = await w.start();
  for (let i = 0; i < 6; i += 1) await w.orders.look(w.signedIn(), id);
  assert.equal((await w.start()).id, id);
  w.fake.pay(id);
  assert.equal((await w.orders.look(w.signedIn(), id)).state, 'owned');
});

test('a look that Stripe did not answer is not counted', async () => {
  const w = await world();
  const { id } = await w.start();
  w.fake.mood = 'down';
  for (let i = 0; i < 8; i += 1) await w.orders.look(w.signedIn(), id);
  w.fake.mood = 'ok';
  w.fake.pay(id);
  assert.equal((await w.orders.look(w.signedIn(), id)).state, 'owned');
});

test('what is offered goes only by what the one asking can see: the same answers about an address that owns the '
  + 'title and one that does not', async () => {
  const told = [];
  for (const owns of [true, false]) {
    const w = await world();
    if (owns) await w.bought({ viewer: w.browser(), buyer: w.typed() });
    const held = [];
    const answers = [];
    for (let turn = 0; turn < 2; turn += 1) {
      const { id } = await w.start({ viewer: w.browser(...held), buyer: w.typed() });
      held.push(id);
      w.fake.pay(id);
      await w.orders.settle(id);
      w.clock += MINUTE;
      await w.orders.refund(w.browser(...held), id);
      w.clock += HOUR;
      answers.push(await w.orders.standingOf(w.browser(...held), TITLE));
    }
    answers.push((await w.start({ viewer: w.browser(...held), buyer: w.typed() })).state ?? 'a page');
    told.push(answers);
  }
  assert.deepEqual(told[0], told[1]);
  assert.deepEqual(told[1], ['not-owned', 'support', 'support']);
});
