// Stripe's messages: the signature over the body as it came, and which checkout each one has read again.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { copyOf } from '../copies.mjs';
import { signed } from '../src/hooks.mjs';
import { createLimits } from '../src/limits.mjs';
import { createLog } from '../src/log.mjs';
import { accountNumber } from '../src/people.mjs';
import { createService } from '../src/service.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { createStripe } from '../src/stripe.mjs';
import { titleOf } from '../titles.mjs';
import { createFakeStripe } from './fakes/stripe.mjs';

const NOW = Date.parse('2027-01-01T10:00:00Z');
const ADA = accountNumber('google', 'ada');
const copy = copyOf('local');
const made = () => randomBytes(24).toString('hex');
const signatureOf = (body, secret, at) => createHmac('sha256', secret).update(`${at}.${body}`).digest('hex');

const servers = [];
const fakes = [];
after(() => {
  fakes.forEach((fake) => fake.close());
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

async function listen(handle) {
  const server = http.createServer(handle);
  servers.push(server);
  await once(server.listen(0, '127.0.0.1'), 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

/** The whole service with a stand-in for Stripe that sends its messages to it, on a clock that stands still. */
async function world({ keys } = {}) {
  const w = { clock: NOW, logged: [] };
  const now = () => w.clock;
  const secret = made();
  const key = made();
  let fake;
  let app;
  // A test sets `w.answers` to have Stripe answer some calls with a status of its own.
  const stripeAt = await listen((req, res) => {
    const status = w.answers?.(req);
    // A test sets `w.hold` to keep one answer back: it is worked out now and delivered when the test says.
    if (!status && w.hold?.(req)) {
      w.hold = null;
      const end = res.end.bind(res);
      res.end = (...args) => { w.deliver(() => end(...args)); return res; };
    }
    if (!status) return fake.handle(req, res);
    return res.writeHead(status, { 'content-type': 'application/json' }).end('{"error":{"type":"api_error"}}');
  });
  const origin = await listen((req, res) => app(req, res));
  fake = createFakeStripe({ origin: stripeAt, hook: `${origin}/hooks/stripe`, secret, key, now });
  fakes.push(fake);
  w.fake = fake;
  w.secret = secret;
  w.store = createMemoryStore();
  const log = createLog((line) => w.logged.push(JSON.parse(line)));
  const service = createService({
    copy, store: w.store, providers: { google: null }, limits: createLimits({ now, log }), log, now,
    config: { keys: keys ? keys({ key, hook: secret }) : { stripe: { key, hook: secret } } },
    endpoints: { stripe: stripeAt },
  });
  app = service.app;
  w.orders = service.orders;
  w.stripe = createStripe({ key, base: stripeAt, now });
  await w.store.set('people', ADA, { email: 'ada@example.com', country: 'US', n: 1, createdAt: new Date(NOW - 1000) });

  /** A checkout of Ada's at Stripe. No row is written here. */
  w.checkout = async () => {
    const title = titleOf('sample', 'local');
    const price = await w.stripe.price(title);
    return (await w.stripe.createCheckout({ title, price, account: ADA, chapter: null, copy })).id;
  };
  w.paid = async () => {
    const id = await w.checkout();
    fake.pay(id);
    return id;
  };
  w.post = async (body, { header, headers = {}, path = '/hooks/stripe' } = {}) => {
    const at = Math.floor(w.clock / 1000);
    const response = await fetch(`${origin}${path}`, {
      method: 'POST',
      headers: { 'stripe-signature': header ?? `t=${at},v1=${signatureOf(body, secret, at)}`, ...headers },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.json() };
  };
  w.event = (type, object) => JSON.stringify({ id: `evt_${made()}`, object: 'event', type, data: { object } });
  w.row = (id) => w.store.get('orders', id);
  w.rows = async () => {
    const rows = [];
    await w.store.each('orders', (row) => rows.push(row));
    return rows;
  };
  w.reads = (id) => fake.calls.filter((call) => call.method === 'GET' && call.path === `/v1/checkout/sessions/${id}`).length;
  w.refundCalls = () => fake.calls.filter((call) => call.method === 'POST' && call.path === '/v1/refunds').length;
  return w;
}

test('a good signature passes, also as the second of two v1 values', async () => {
  const secret = made();
  const body = Buffer.from('{"a":"é"}');
  const at = NOW / 1000;
  const good = signatureOf(body, secret, at);
  assert.equal(signed(body, `t=${at},v1=${good}`, secret, NOW), true);
  assert.equal(signed(body, `t=${at},v1=${signatureOf(body, made(), at)},v1=${good}`, secret, NOW), true);
  assert.equal(signed(body, `t=${at},v0=abc,v1=${good}`, secret, NOW + 300_000), true, '300 seconds old');

  const w = await world();
  const event = w.event('unknown.kind', {});
  assert.deepEqual(await w.post(event), { status: 200, body: { ok: true } });
  const t = w.clock / 1000;
  assert.equal((await w.post(event, { header: `t=${t},v1=${'0'.repeat(64)},v1=${signatureOf(event, w.secret, t)}` })).status, 200);
});

test('one changed byte, another secret, 301 seconds old, or no v1: 400 and Stripe is not asked', async () => {
  const w = await world();
  const id = await w.paid();
  const body = w.event('checkout.session.completed', { id });
  const at = w.clock / 1000;
  const good = signatureOf(body, w.secret, at);
  const before = w.fake.calls.length;
  const bad = {
    'a changed byte': [body.replace('completed', 'completee'), `t=${at},v1=${good}`],
    'another secret': [body, `t=${at},v1=${signatureOf(body, made(), at)}`],
    '301 seconds old': [body, `t=${at - 301},v1=${signatureOf(body, w.secret, at - 301)}`],
    '301 seconds ahead': [body, `t=${at + 301},v1=${signatureOf(body, w.secret, at + 301)}`],
    'no v1': [body, `t=${at},v0=${good}`],
    'no time': [body, `v1=${good}`],
    'more after the signature': [body, `t=${at},v1=${good}00`],
    'no header': [body, ''],
  };
  for (const [what, [sent, header]] of Object.entries(bad)) {
    assert.deepEqual(await w.post(sent, { header }), { status: 400, body: { error: 'bad-signature' } }, what);
  }
  assert.equal(w.fake.calls.length, before);
  assert.deepEqual(await w.rows(), []);
});

test('a signed body that is no message is 400', async () => {
  const w = await world();
  for (const body of ['', 'not json', '[1]', 'null']) {
    assert.deepEqual(await w.post(body), { status: 400, body: { error: 'bad-request' } }, body);
  }
});

test('checkout.session.completed, .async_payment_succeeded, .async_payment_failed and .expired settle that checkout', async () => {
  const w = await world();
  const done = await w.paid();
  assert.deepEqual(await w.fake.send('checkout.session.completed', done), [200]);
  assert.equal((await w.row(done)).state, 'owned');

  const slow = await w.checkout();
  w.fake.payLater(slow);
  await w.fake.send('checkout.session.completed', slow);
  assert.equal((await w.row(slow)).state, 'processing');
  w.fake.succeed(slow);
  assert.deepEqual(await w.fake.send('checkout.session.async_payment_succeeded', slow), [200]);
  assert.equal((await w.row(slow)).state, 'owned');

  const lost = await w.checkout();
  w.fake.payLater(lost);
  await w.fake.send('checkout.session.completed', lost);
  w.fake.fail(lost);
  assert.deepEqual(await w.fake.send('checkout.session.async_payment_failed', lost), [200]);
  assert.equal((await w.row(lost)).state, 'failed');

  const left = await w.checkout();
  w.fake.expire(left);
  assert.deepEqual(await w.fake.send('checkout.session.expired', left), [200]);
  assert.equal(w.reads(left), 1);
  assert.equal(await w.row(left), null, 'a page that nobody paid gets no row');
});

test('refund.created, .updated and .failed, charge.dispute.created, .updated and .closed, and radar.early_fraud_warning.created and .updated settle the checkout found by the payment', async () => {
  const w = await world();
  const id = await w.paid();
  await w.fake.send('checkout.session.completed', id);
  const settles = async (type) => {
    const before = w.reads(id);
    assert.deepEqual(await w.fake.send(type, id), [200], type);
    assert.equal(w.reads(id), before + 1, type);
    return w.row(id);
  };
  w.fake.warn(id);
  assert.ok((await settles('radar.early_fraud_warning.created')).warnedAt);
  await settles('radar.early_fraud_warning.updated');
  w.fake.refund(id, { amount: 100 });
  assert.equal((await settles('refund.created')).refund, 'part');
  await settles('refund.updated');
  w.fake.refundFails(id);
  assert.equal((await settles('refund.failed')).refund, 'failed');
  const { id: dispute } = w.fake.dispute(id, 'needs_response');
  assert.equal((await settles('charge.dispute.created')).state, 'disputed');
  await settles('charge.dispute.updated');
  w.fake.dispute(dispute, 'won');
  assert.equal((await settles('charge.dispute.closed')).state, 'owned');
});

test('an event about a tip, an unknown payment or an unknown kind is 200 and writes nothing', async () => {
  const w = await world();
  const tip = w.fake.tip();
  assert.deepEqual(await w.fake.send('checkout.session.completed', tip), [200]);
  const known = await w.paid();
  for (const body of [
    w.event('refund.created', { id: 're_1', payment_intent: 'pi_nobody' }),
    w.event('charge.dispute.created', { id: 'dp_1' }),
    w.event('checkout.session.completed', { id: 'cs_test_nobody' }),
    w.event('checkout.session.completed', { id: '../x' }),
    w.event('checkout.session.completed'),
    w.event('customer.created', { id: known }),
    w.event('payment_intent.succeeded', { id: known }),
  ]) {
    assert.deepEqual(await w.post(body), { status: 200, body: { ok: true } }, body);
  }
  assert.deepEqual(await w.rows(), []);
  assert.equal(w.reads(known), 0);

  // An event that names no payment asks Stripe nothing.
  const before = w.fake.calls.length;
  for (const object of [{ id: 'dp_2' }, { id: 're_2', payment_intent: null }]) {
    assert.equal((await w.post(w.event('charge.dispute.created', object))).status, 200);
  }
  assert.equal(w.fake.calls.length, before);
});

test('the amounts and states inside the message are never used', async () => {
  const w = await world();
  const id = await w.checkout();
  const claim = { id, status: 'complete', payment_status: 'paid', amount_total: 1, metadata: { sale: 'noisefloor' } };
  assert.equal((await w.post(w.event('checkout.session.completed', claim))).status, 200);
  assert.equal(w.reads(id), 1);
  assert.equal(await w.row(id), null);

  w.fake.pay(id);
  await w.post(w.event('checkout.session.expired', { id, status: 'expired', payment_status: 'unpaid', amount_total: 1 }));
  const row = await w.row(id);
  assert.deepEqual([row.state, row.amount, row.title], ['owned', 299, 'sample']);
});

test('a copy without Stripe\'s keys starts, sells nothing (start is 503 sales-off, as with the switch), and answers this route with 503 {"error":"off"}', async () => {
  for (const keys of [() => ({}), ({ key }) => ({ stripe: { key } }), ({ hook }) => ({ stripe: { hook } })]) {
    const w = await world({ keys });
    const start = w.orders.start({
      viewer: { number: ADA, holds: [] },
      buyer: { number: ADA, how: 'google', address: null, email: 'ada@example.com' },
      title: 'sample',
    });
    await assert.rejects(start, { status: 503, code: 'sales-off' });
    assert.deepEqual(await w.post(w.event('checkout.session.completed', { id: 'cs_test_a' })), { status: 503, body: { error: 'off' } });
    assert.equal(w.fake.calls.length, 0);
  }
});

test('Stripe down while settling: 500, so Stripe sends it again', async () => {
  const w = await world();
  const id = await w.paid();
  w.fake.mood = 'down';
  assert.deepEqual(await w.fake.send('checkout.session.completed', id), [500]);
  assert.deepEqual(await w.post(w.event('refund.created', { payment_intent: 'pi_a' })), { status: 500, body: { error: 'trouble' } });
  assert.equal(await w.row(id), null);
  w.fake.mood = 'ok';
  assert.deepEqual(await w.fake.send('checkout.session.completed', id), [200]);
  assert.equal((await w.row(id)).state, 'owned');
});

test('a key that Stripe does not take while settling: 500, so Stripe sends it again', async () => {
  const w = await world({ keys: ({ hook }) => ({ stripe: { key: made(), hook } }) });
  const id = await w.paid();
  assert.deepEqual(await w.fake.send('checkout.session.completed', id), [500]);
  assert.equal(await w.row(id), null);
});

test('a 403 from Stripe, or Stripe down when the money goes back: 500, so Stripe sends it again', async () => {
  const w = await world();
  const id = await w.paid();
  w.answers = () => 403;
  assert.deepEqual(await w.fake.send('checkout.session.completed', id), [500]);

  w.answers = null;
  await w.fake.send('checkout.session.completed', id);
  await w.store.set('orders', id, { ...await w.row(id), refundIfPaid: true, owes: true });
  for (const status of [503, 403]) {
    w.answers = (req) => (req.method === 'POST' && req.url === '/v1/refunds' ? status : null);
    assert.deepEqual(await w.fake.send('checkout.session.completed', id), [500], String(status));
    assert.equal((await w.row(id)).owes, true);
  }
  w.answers = null;
  assert.deepEqual(await w.fake.send('checkout.session.completed', id), [200]);
  assert.equal(w.fake.refunds(id).length, 1);
});

test('the same message five times leaves one row and one refund at most', async () => {
  const w = await world();
  const once = await w.paid();
  assert.deepEqual(await w.fake.send('checkout.session.completed', once, { times: 5 }), [200, 200, 200, 200, 200]);
  assert.equal((await w.rows()).length, 1);
  assert.equal(w.refundCalls(), 0);

  // A payment that has to go back: the message that finds it paid gives it back.
  await w.store.set('orders', once, { ...await w.row(once), refundIfPaid: true, owes: true });
  await w.fake.send('checkout.session.completed', once, { times: 5 });
  assert.equal((await w.rows()).length, 1);
  assert.equal(w.fake.refunds(once).length, 1);
  assert.equal(w.refundCalls(), 1);
  assert.equal((await w.row(once)).state, 'refunded');

  // All five at the same moment.
  const twice = await w.paid();
  await w.fake.send('checkout.session.completed', twice);
  await w.store.set('orders', twice, { ...await w.row(twice), refundIfPaid: true, owes: true });
  const statuses = await Promise.all(Array.from({ length: 5 }, () => w.fake.send('checkout.session.completed', twice)));
  assert.deepEqual(statuses.flat(), [200, 200, 200, 200, 200]);
  assert.equal(w.fake.refunds(twice).length, 1);
  assert.deepEqual([(await w.row(twice)).state, (await w.row(twice)).owes], ['refunded', false]);
});

test('an answer asked for before a refund, and delivered after it in the same millisecond, does not open the title again', async () => {
  const w = await world();
  const id = await w.paid();
  await w.fake.send('checkout.session.completed', id);
  await w.store.set('orders', id, { ...await w.row(id), refundIfPaid: true, owes: true });

  const held = new Promise((done) => { w.deliver = done; });
  w.hold = (req) => req.method === 'GET' && req.url.startsWith(`/v1/checkout/sessions/${id}?`);
  const early = w.fake.send('checkout.session.completed', id);
  const release = await held;
  assert.deepEqual(await w.fake.send('checkout.session.completed', id), [200]);
  assert.equal((await w.row(id)).state, 'refunded');
  release();
  assert.deepEqual(await early, [200]);

  const row = await w.row(id);
  assert.deepEqual([row.state, row.refund, row.owes], ['refunded', 'done', false]);
  assert.equal(w.fake.refunds(id).length, 1);
  assert.equal((await w.rows()).length, 1);
});

// An answer asked for now and held back until the function it gives is called, which ends once it has been used.
async function askedNow(w, id) {
  const held = new Promise((done) => { w.deliver = done; });
  w.hold = (req) => req.method === 'GET' && req.url.startsWith(`/v1/checkout/sessions/${id}?`);
  const early = w.fake.send('checkout.session.completed', id);
  const release = await held;
  return async () => {
    release();
    assert.deepEqual(await early, [200]);
  };
}

for (const [earlier, before] of [
  ['a refund that failed', async (w, id, press) => {
    await press();
    w.fake.refundFails(id);
    await w.orders.settle(id);
  }],
  ['a part refund by support', async (w, id) => {
    w.fake.refund(id, { amount: 1 });
    await w.orders.settle(id);
  }],
]) {
  test(`after ${earlier}, an answer asked for before the next refund does not open the title again`, async () => {
    const w = await world();
    const id = await w.paid();
    await w.fake.send('checkout.session.completed', id);
    const press = () => w.orders.refund({ number: ADA, holds: [] }, id);
    await before(w, id, press);
    assert.equal((await w.row(id)).state, 'owned');

    const late = await askedNow(w, id);
    await press();
    assert.equal((await w.row(id)).state, 'refunded');
    await late();

    const row = await w.row(id);
    assert.deepEqual([row.state, row.owes], ['refunded', false]);
  });
}

test('where support refunded first and no read followed, an answer from before still does not open the title', async () => {
  const w = await world();
  const id = await w.paid();
  await w.fake.send('checkout.session.completed', id);
  await w.store.set('orders', id, { ...await w.row(id), refundIfPaid: true, owes: true });
  const late = await askedNow(w, id);

  let refunded = false;
  w.answers = (req) => {
    if (req.method === 'POST' && req.url === '/v1/refunds') {
      w.fake.refund(id);
      refunded = true;
      return null;
    }
    return refunded && req.method === 'GET' ? 500 : null;
  };
  await w.orders.settle(id);
  w.answers = null;
  await late();

  const row = await w.row(id);
  assert.deepEqual([row.state, row.owes], ['refunded', false]);
});

test('a signed event of 60,000 bytes is accepted; every other route still refuses more than 10,240', async () => {
  const w = await world();
  const sized = (length) => {
    const body = w.event('unknown.kind', { filler: '' });
    return body.replace('"filler":""', `"filler":"${'a'.repeat(length - body.length)}"`);
  };
  assert.equal(Buffer.byteLength(sized(60_000)), 60_000);
  assert.equal((await w.post(sized(60_000))).status, 200);
  assert.equal((await w.post(sized(262_144))).status, 200);
  assert.deepEqual(await w.post(sized(262_145)), { status: 413, body: { error: 'too-large' } });
  for (const path of ['/api/me', '/api/start']) {
    const answer = await w.post(sized(10_241), { path, headers: { origin: copy.origin } });
    assert.deepEqual(answer, { status: 413, body: { error: 'too-large' } }, path);
  }
});

test('the service gives its notices out, for a daily check to send what waits', async () => {
  const stripeAt = await listen((req, res) => res.writeHead(404).end());
  const log = createLog(() => {});
  const service = createService({
    copy, store: createMemoryStore(), providers: { google: null }, limits: createLimits({ log }), log,
    config: { keys: {} }, endpoints: { stripe: stripeAt },
  });
  assert.equal(typeof service.notices?.send, 'function');
});
