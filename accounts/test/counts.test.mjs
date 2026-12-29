// The limits on paying without Google, on a database in memory and the stand-in for Stripe. Hours and days are UTC.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { copyOf } from '../copies.mjs';
import { connectionsOf, createCounts } from '../src/counts.mjs';
import { createLog } from '../src/log.mjs';
import { createOrders } from '../src/orders.mjs';
import { accountNumber, createPeople } from '../src/people.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { StripeError, createStripe } from '../src/stripe.mjs';
import { createSwitches } from '../src/switches.mjs';
import * as switchTool from '../tools/switch.mjs';
import { createFakeStripe } from './fakes/stripe.mjs';
import { freePort, runsAgain } from './helpers.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.parse('2027-01-05T10:00:00Z');
const TODAY = '2027-01-05';
const TITLE = 'sample';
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

const from = (...addresses) => connectionsOf({ headers: { 'x-forwarded-for': [...addresses, '66.249.84.1'].join(', ') } });
// A connection of its own for each number.
const nth = (i) => from(`10.${Math.floor(i / 250)}.${i % 250}.1`);

function world() {
  const w = { clock: START, logged: [], made: 0 };
  const now = () => w.clock;
  w.fake = createFakeStripe({ origin, now });
  open.push(w.fake);
  mounted = w.fake;
  w.store = createMemoryStore();
  w.log = createLog((line) => w.logged.push(JSON.parse(line)));
  w.restart = () => {
    const switches = createSwitches({ store: w.store, now });
    w.counts = createCounts({ store: w.store, switches, log: w.log, now });
    w.stripe = { ...createStripe({ key: 'key', base: origin, now }) };
    const people = createPeople({ store: w.store, now });
    w.orders = createOrders({ store: w.store, stripe: w.stripe, people, copy, switches, log: w.log, counts: w.counts, now });
  };
  w.restart();

  /** Which limits have told of themselves, in the order they did. */
  w.told = () => w.logged.filter((line) => line.alert === 'limit').map((line) => line.which);
  w.place = async (connections) => (await w.counts.openPage({ connections })).opened(`cs_test_place${w.made += 1}`);
  w.places = async (count, connections) => {
    for (let i = 0; i < count; i += 1) await w.place(connections);
  };
  /** A payment page for a typed address. */
  w.page = async (connections = nth(w.made += 1)) => {
    const address = `buyer${w.made += 1}@example.com`;
    const number = accountNumber('address', address);
    const { id } = await w.orders.start({
      viewer: { number: null, holds: [] }, buyer: { number, how: null, address, email: address }, title: TITLE, connections,
    });
    return id;
  };
  w.paid = async (connections) => {
    const id = await w.page(connections);
    w.fake.pay(id);
    return id;
  };
  w.sale = async (connections) => {
    const id = await w.paid(connections);
    await w.orders.settle(id);
    return id;
  };
  w.row = (id) => w.store.get('orders', id);
  w.status = (id) => w.fake.session(id).status;
  w.day = (day = TODAY) => w.store.get('days', day);
  w.lowered = () => w.store.set('switches', 'main', { loweredAt: new Date(START - DAY) });
  w.tool = (...args) => switchTool.run({ store: w.store, copy, args, print: () => {} });
  w.rows = async (name) => {
    const found = [];
    await w.store.each(name, (row) => found.push(row));
    return found;
  };
  return w;
}

const resting = (error) => {
  assert.deepEqual([error.status, error.code], [403, 'resting']);
  return true;
};

test('the 10th payment page in an hour from one connection passes and the 11th is 403 {"error":"resting"}; the 30th and 31st in a day; the next hour and the next day begin at nothing', async () => {
  const w = world();
  const one = from('203.0.113.7');
  await w.places(10, one);
  await assert.rejects(w.place(one), resting);
  await w.place(from('203.0.113.8'));
  w.clock += HOUR;
  await w.places(10, one);
  w.clock += HOUR;
  await w.places(10, one);
  w.clock += HOUR;
  await assert.rejects(w.place(one), resting);
  w.clock = START + DAY;
  await w.places(10, one);
});

test('two /56 of one /48 share 20 pages an hour; one /56 alone has 10', async () => {
  const w = world();
  const [first, second, third] = ['100', '200', '300'].map((block) => from(`2001:db8:1:${block}::1`));
  assert.deepEqual(first, [{ name: '2001:db8:1:100::/56', times: 1 }, { name: '2001:db8:1::/48', times: 2 }]);
  await w.places(10, first);
  await assert.rejects(w.place(from('2001:db8:1:1ff::9')), resting);
  await w.places(10, second);
  await assert.rejects(w.place(third), resting);
  await w.place(from('2001:db8:2:100::1'));
});

test('a call straight to the service, with a made-up X-Forwarded-For, counts under its right-most address', () => {
  const straight = connectionsOf({ headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 198.51.100.9' } });
  assert.deepEqual(straight, [{ name: '198.51.100.9', times: 1 }]);
  assert.deepEqual(from('1.2.3.4', '198.51.100.9'), [{ name: '198.51.100.9', times: 1 }]);
});

test('the 200th page in an hour from everybody passes, the 201st rests for all', async () => {
  const w = world();
  for (let i = 0; i < 200; i += 1) await w.place(nth(i));
  await assert.rejects(w.place(nth(200)), resting);
  w.clock += HOUR;
  await w.place(nth(200));
});

test('log.alert("limit", { which }) runs once at each of these: 30 and 200 pages in an hour; 10 and 50 sales, 15 refunds, 100 and 1,000 mails in a day; and when the limit is lowered', async () => {
  const w = world();
  for (let i = 0; i < 201; i += 1) await w.place(nth(i)).catch(resting);
  assert.deepEqual(w.told(), ['all-pages-alert', 'all-pages-hour']);
  w.logged.length = 0;

  w.clock += HOUR;
  const paid = [];
  for (let i = 0; i < 52; i += 1) paid.push(await w.paid());
  for (const id of paid) await w.orders.settle(id);
  for (const id of paid) await w.orders.settle(id);
  assert.deepEqual(w.told().filter((which) => which.startsWith('all-sales')), ['all-sales-alert', 'all-sales-day']);
  w.logged.length = 0;

  for (let i = 0; i < 20; i += 1) await w.counts.refund(nth(i));
  assert.deepEqual(w.told(), ['all-refunds-alert']);
  w.logged.length = 0;

  for (let i = 0; i < 1001; i += 1) await w.counts.mail({ key: `key${i}` });
  assert.deepEqual(w.told(), ['all-mails-alert', 'all-mails-day']);
  w.logged.length = 0;

  for (const id of paid.slice(0, 4)) {
    w.fake.warn(id);
    await w.orders.settle(id);
    await w.orders.settle(id);
  }
  assert.deepEqual(w.told(), ['all-sales-lowered']);
});

test('two calls for the last place at the same moment: one passes', async () => {
  const w = world();
  const one = from('203.0.113.7');
  await w.places(9, one);
  const both = await Promise.allSettled([w.place(one), w.place(one)]);
  assert.deepEqual(both.map((each) => each.status).sort(), ['fulfilled', 'rejected']);
  assert.ok(resting(both.find((each) => each.status === 'rejected').reason));
});

test('the 5th sale of a connection that day closes its other open pages, as does every one after it, and its next page rests; while lowered, the 2nd', async () => {
  const w = world();
  const one = from('203.0.113.7');
  const elsewhere = await w.page(from('203.0.113.8'));
  const paid = [];
  for (let i = 0; i < 6; i += 1) paid.push(await w.paid(one));
  const left = [await w.page(one), await w.page(one)];
  for (const id of paid.slice(0, 4)) await w.orders.settle(id);
  assert.deepEqual(left.map(w.status), ['open', 'open']);
  // The 5th cannot reach Stripe to close, so the 6th does it.
  const { expire } = w.stripe;
  w.stripe.expire = async () => { throw new StripeError('down', { step: 'expire' }); };
  await w.orders.settle(paid[4]);
  assert.deepEqual(left.map(w.status), ['open', 'open']);
  w.stripe.expire = expire;
  await w.orders.settle(paid[5]);
  assert.deepEqual(left.map(w.status), ['expired', 'expired']);
  assert.equal(w.status(elsewhere), 'open');
  await assert.rejects(w.page(one), resting);

  const low = world();
  await low.lowered();
  const paidLow = [await low.paid(one), await low.paid(one)];
  const other = await low.page(one);
  await low.orders.settle(paidLow[0]);
  assert.equal(low.status(other), 'open');
  await low.orders.settle(paidLow[1]);
  assert.equal(low.status(other), 'expired');
  await assert.rejects(low.page(one), resting);
});

// `last` pages are paid before any is settled, as buyers who were on them already.
async function paidPages(w, count) {
  const paid = [];
  for (let i = 0; i < count; i += 1) paid.push(await w.paid());
  return paid;
}
const backOnce = async (w, id) => {
  await w.orders.settle(id);
  const row = await w.row(id);
  assert.deepEqual([row.state, row.refundBy], ['refunded', 'service']);
  assert.deepEqual(w.fake.refunds(id).map((refund) => [refund.amount, refund.metadata.by]), [[299, 'service']]);
};

test('the 50th sale of a day closes the open pages of everybody without Google, and so does every one after it; 51 to 60 count; the 61st is refunded in full, with by=service, once; all-sales-day set to 100 opens it again', async () => {
  const w = world();
  await w.store.set('people', accountNumber('google', 'ada'), { email: 'ada@example.com', country: 'US', n: 1, createdAt: new Date(START) });
  const google = (await w.orders.start({
    viewer: { number: accountNumber('google', 'ada'), holds: [] },
    buyer: { number: accountNumber('google', 'ada'), how: 'google', address: null, email: 'ada@example.com' },
    title: TITLE,
  })).id;
  const paid = await paidPages(w, 61);
  const waiting = await w.page();
  for (const id of paid.slice(0, 49)) await w.orders.settle(id);
  assert.equal(w.status(waiting), 'open');
  await w.orders.settle(paid[49]);
  assert.equal(w.status(waiting), 'expired');
  assert.equal(w.status(google), 'open');
  await assert.rejects(w.page(), resting);

  const expired = [];
  const { expire } = w.stripe;
  w.stripe.expire = async (id) => {
    expired.push(id);
    return expire(id);
  };
  for (const id of paid.slice(50, 60)) await w.orders.settle(id);
  assert.ok(expired.includes(paid[60]), 'every one after it closes too');
  assert.ok(!expired.includes(google));
  for (const id of paid.slice(0, 60)) assert.equal((await w.row(id)).state, 'owned');
  await backOnce(w, paid[60]);
  await backOnce(w, paid[60]);

  await w.tool('limit', 'all-sales-day', '100');
  await w.page();
});

test('while lowered: the 10th closes, 11 and 12 count, the 13th is refunded; lowered on a day that has 30 already: the next one goes back, and all other open pages are closed', async () => {
  const w = world();
  await w.lowered();
  const paid = await paidPages(w, 13);
  const waiting = await w.page();
  for (const id of paid.slice(0, 9)) await w.orders.settle(id);
  assert.equal(w.status(waiting), 'open');
  await w.orders.settle(paid[9]);
  assert.equal(w.status(waiting), 'expired');
  for (const id of paid.slice(10, 12)) await w.orders.settle(id);
  for (const id of paid.slice(0, 12)) assert.equal((await w.row(id)).state, 'owned');
  await backOnce(w, paid[12]);

  const later = world();
  const next = await later.paid();
  const others = [await later.page(), await later.page()];
  await later.store.set('days', TODAY, { without: 30 });
  await later.lowered();
  await later.orders.settle(next);
  await backOnce(later, next);
  assert.deepEqual(others.map(later.status), ['expired', 'expired']);
});

test('a sale counts when the buyer has finished on Stripe\'s page, a bank payment on its way included; once, however often it is settled; for its connection on the day its page was opened', async () => {
  const w = world();
  w.clock = Date.parse('2027-01-05T23:59:00Z');
  const one = from('203.0.113.7');
  const id = await w.page(one);
  await w.orders.settle(id);
  assert.equal(await w.day(), null);
  w.clock += 2 * MINUTE;
  w.fake.payLater(id);
  await w.orders.settle(id);
  await w.orders.settle(id);
  w.fake.succeed(id);
  await w.orders.settle(id);
  assert.equal((await w.day('2027-01-06')).without, 1);
  assert.equal(await w.day(), null);
  const sales = (await w.rows('counts')).filter((row) => row.sales);
  assert.deepEqual(sales.map((row) => [row.sales, row.endsAt.toISOString()]), [[1, '2027-01-06T02:00:00.000Z']]);
});

test('3 refunds asked for from one connection: its next page rests, and a 4th refund goes through', async () => {
  const w = world();
  const one = from('203.0.113.7');
  await w.counts.refund(one);
  await w.counts.refund(one);
  await w.place(one);
  await w.counts.refund(one);
  await assert.rejects(w.place(one), resting);
  await w.counts.refund(one);
  await w.place(from('203.0.113.8'));
  w.clock += DAY;
  await w.place(one);
});

// A warning or a dispute about a sale that was counted before.
async function troubled(w, id = 'cs_test_troubled') {
  let alerts;
  await w.store.run(async (t) => {
    const counted = await w.counts.settled({ id, state: 'owned', soldAt: new Date(START), warnedAt: new Date(START) }, t);
    alerts = counted.write();
  });
  return alerts;
}

test('the 3rd warning or dispute in 30 days lowers the limit with 299 sales in those days, and not with 300; a warning and a dispute about one payment are one; setting all-sales-day ends it', async () => {
  for (const [sales, lowers] of [[299, true], [300, false]]) {
    const w = world();
    await w.store.set('days', '2026-12-07', { without: sales, trouble: 2 });
    // The 31st day back is out of reach.
    await w.store.set('days', '2026-12-06', { without: 1000, trouble: 5 });
    assert.deepEqual(await troubled(w), lowers ? ['all-sales-lowered'] : []);
    assert.equal(Boolean((await w.store.get('switches', 'main'))?.loweredAt), lowers, `${sales} sales`);
  }
  const two = world();
  await two.store.set('days', TODAY, { without: 5, trouble: 1 });
  await troubled(two);
  assert.equal(await two.store.get('switches', 'main'), null);
  await troubled(two);
  assert.ok((await two.store.get('switches', 'main')).loweredAt);
  await two.tool('limit', 'all-sales-day', '50');
  assert.equal((await two.store.get('switches', 'main')).loweredAt, undefined);

  const w = world();
  const id = await w.sale();
  w.fake.warn(id);
  await w.orders.settle(id);
  w.fake.dispute(id, 'needs_response');
  await w.orders.settle(id);
  assert.equal((await w.day()).trouble, 1);
});

test('the counts hold when the service starts anew', async () => {
  const w = world();
  const one = from('203.0.113.7');
  await w.places(10, one);
  w.restart();
  await assert.rejects(w.place(one), resting);
});

test('a row\'s name is a hash with a random value that is new every day; it ends two hours after its day; none holds an internet address, an email address or an account number', async () => {
  const w = world();
  const connections = from('2001:db8:1:100::1');
  const key = accountNumber('address', 'kim@example.com');
  const day = async () => {
    await w.sale(connections);
    await (await w.counts.openPage({ account: key })).opened('cs_test_account');
    await w.counts.refund(connections);
    await w.counts.ask(connections);
    await w.counts.mail({ key, purchase: 'cs_test_bought' });
  };
  await day();
  const first = await w.rows('counts');
  w.clock += DAY;
  await day();
  const all = await w.rows('counts');
  const hashed = all.filter((row) => !/^(cs_|day-)/.test(row.id));
  for (const row of hashed) assert.match(row.id, /^[0-9a-f]{64}$/);
  const salts = all.filter((row) => row.id.startsWith('day-'));
  assert.equal(new Set(salts.map((row) => row.salt)).size, 2);
  const names = new Set(first.map((row) => row.id));
  assert.equal(all.filter((row) => !names.has(row.id)).length, first.length, 'no name is used on a second day');
  for (const row of all) {
    assert.ok(['2027-01-06T02:00:00.000Z', '2027-01-07T02:00:00.000Z'].includes(row.endsAt.toISOString()), row.id);
  }
  const text = JSON.stringify([all, await w.rows('mails'), await w.rows('days')]);
  // Whole addresses: a few letters of one can stand in any hash.
  for (const secret of ['2001:db8', '2001:0db8', '@', key, 'buyer', 'kim']) assert.ok(!text.includes(secret), secret);
  const orders = JSON.stringify(await w.rows('orders'));
  assert.ok(!orders.includes('2001:db8') && !orders.includes(hashed[0].id));
});

test('a code to one address: 1 a minute, 3 an hour, 5 a day, then nothing until the next day', async () => {
  const w = world();
  const send = () => w.counts.mail({ key: 'kim' });
  assert.equal(await send(), true);
  assert.equal(await send(), false);
  for (const may of [true, true, false]) {
    w.clock += MINUTE;
    assert.equal(await send(), may);
  }
  w.clock += HOUR;
  for (const may of [true, true, false]) {
    assert.equal(await send(), may);
    w.clock += MINUTE;
  }
  assert.equal(await w.counts.mail({ key: 'ben' }), true);
  w.clock += DAY;
  assert.equal(await send(), true);
});

test('one purchase causes 10 codes, over any number of days; clear sets them and the address back, once a day', async () => {
  const w = world();
  const purchase = 'cs_test_bought';
  let sent = 0;
  for (let day = 0; day < 3; day += 1) {
    for (let i = 0; i < 5; i += 1) {
      sent += await w.counts.mail({ key: 'kim', purchase }) ? 1 : 0;
      w.clock += 30 * MINUTE;
    }
    w.clock += DAY;
  }
  assert.equal(sent, 10);
  assert.equal(await w.counts.mail({ key: 'kim' }), true);
  // The purchase was last counted on an earlier day, and is found by its owner.
  await w.store.set('orders', purchase, { person: 'kim' });
  assert.equal(await w.counts.clear('kim'), true);
  assert.equal(await w.counts.mail({ key: 'kim', purchase }), true);
  assert.equal(await w.counts.clear('kim'), false);
  w.clock += DAY;
  assert.equal(await w.counts.clear('kim'), true);
});

test('codes from one connection: 20 asks an hour, 50 a day', async () => {
  const w = world();
  const one = from('203.0.113.7');
  const asks = async (count) => {
    let yes = 0;
    for (let i = 0; i < count; i += 1) yes += await w.counts.ask(one) ? 1 : 0;
    return yes;
  };
  assert.equal(await asks(25), 20);
  assert.equal(await w.counts.ask(from('203.0.113.8')), true);
  w.clock += HOUR;
  assert.equal(await asks(25), 20);
  w.clock += HOUR;
  assert.equal(await asks(25), 10);
});

test('every count holds when its transaction runs again', async () => {
  const w = world();
  runsAgain(w.store);
  const one = from('203.0.113.7');
  const id = await w.sale(one);
  w.fake.warn(id);
  await w.orders.settle(id);
  await w.counts.refund(one);
  assert.equal(await w.counts.ask(one), true);
  assert.equal(await w.counts.mail({ key: 'kim', purchase: id }), true);
  assert.equal(await w.counts.clear('ben'), true);
  const rows = await w.rows('counts');
  const connection = rows.find((row) => row.open);
  assert.deepEqual([connection.hours, connection.sales, connection.refunds, connection.asks, connection.open],
    [{ 10: 1 }, 1, 1, { 10: 1 }, [id]]);
  assert.equal(rows.find((row) => row.mails)?.mails, 1);
  assert.deepEqual(await w.store.get('mails', id), { sent: 1 });
  const { without, trouble } = await w.day();
  assert.deepEqual([without, trouble], [1, 1]);
  await w.places(9, one);
  await assert.rejects(w.place(one), resting);
});

test('the /48 has twice the sales, refunds and asks of one /56', async () => {
  const w = world();
  const block = (n) => from(`2001:db8:1:${n}00::1`);
  const paid = [];
  for (const n of [1, 1, 1, 1, 1, 2, 2, 2, 2]) paid.push(await w.paid(block(n)));
  const waiting = await w.page(block(4));
  for (const id of paid) await w.orders.settle(id);
  // 9 sales in the /48, one short of twice 5.
  assert.equal(w.status(waiting), 'open');
  await w.place(block(3));
  const last = await w.paid(block(3));
  await w.orders.settle(last);
  assert.equal(w.status(waiting), 'expired');
  await assert.rejects(w.place(block(5)), resting);

  const back = world();
  for (const n of [1, 1, 1, 2, 2]) await back.counts.refund(block(n));
  await back.place(block(3));
  await back.counts.refund(block(2));
  await assert.rejects(back.place(block(3)), resting);

  const codes = world();
  for (let i = 0; i < 40; i += 1) assert.equal(await codes.counts.ask(block(i < 20 ? 1 : 2)), true);
  assert.equal(await codes.counts.ask(block(3)), false);
});

test('a bank payment that is one sale too many is paid back when its money comes', async () => {
  const w = world();
  await w.store.set('days', TODAY, { without: 60 });
  await w.store.set('switches', 'main', { limits: { 'all-sales-day': 100 } });
  const id = await w.page();
  await w.tool('limit', 'all-sales-day', '50');
  w.fake.payLater(id);
  await w.orders.settle(id);
  assert.equal((await w.row(id)).state, 'processing');
  w.fake.succeed(id);
  await backOnce(w, id);
});

test('a payment page that Stripe could not make gives its place back', async () => {
  const w = world();
  runsAgain(w.store);
  const { createCheckout } = w.stripe;
  w.stripe.createCheckout = async () => { throw new StripeError('down', { step: 'create' }); };
  const one = from('203.0.113.7');
  for (let i = 0; i < 12; i += 1) await assert.rejects(w.page(one), (error) => error.code === 'sales-off');
  w.stripe.createCheckout = createCheckout;
  for (let i = 0; i < 10; i += 1) await w.page(one);
  await assert.rejects(w.page(one), resting);
});

test('the place of a page made with Google is given back to its account', async () => {
  const w = world();
  runsAgain(w.store);
  const account = accountNumber('address', 'kim@example.com');
  for (let i = 0; i < 40; i += 1) await (await w.counts.openPage({ account })).release();
  const left = await w.rows('counts');
  assert.ok(left.every((row) => Object.values(row.hours ?? {}).every((each) => each === 0)));
});

test('a warning that lowers the limit below what is sold today closes the open pages at once', async () => {
  const w = world();
  const sold = await w.sale();
  const waiting = [await w.page(), await w.page()];
  await w.store.set('days', TODAY, { without: 31, trouble: 2 });
  w.fake.warn(sold);
  await w.orders.settle(sold);
  assert.ok((await w.store.get('switches', 'main')).loweredAt);
  assert.deepEqual(waiting.map(w.status), ['expired', 'expired']);
});
