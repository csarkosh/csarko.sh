// The calls to Stripe, and the stand-in that the later tests stand on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { copyOf } from '../copies.mjs';
import { titleOf } from '../titles.mjs';
import { createStripe, PriceDiffers, StripeError } from '../src/stripe.mjs';
import { stateOf } from '../src/state.mjs';
import { createFakeStripe } from './fakes/stripe.mjs';

const copy = copyOf('live');
const title = titleOf('noisefloor', 'live');
const NUMBER = 'xrpk-wgnb-nd9m-vywd';
const START = Date.UTC(2027, 0, 1, 10);

async function serve(t, handle) {
  const server = http.createServer(handle);
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

// The stand-in on a port, a client of it, and a clock that the test moves.
async function setUp(t, { hook = null, timeout } = {}) {
  const clock = { at: START };
  const now = () => clock.at;
  const key = ['rk', 'test', randomBytes(12).toString('hex')].join('_');
  const secret = ['whsec', randomBytes(12).toString('hex')].join('_');
  let handle;
  const base = await serve(t, (req, res) => handle(req, res));
  const fake = createFakeStripe({ origin: base, hook, secret, key, now });
  handle = fake.handle;
  t.after(() => fake.close());
  const stripe = createStripe({ key, base, now, ...(timeout && { timeout }) });
  return { fake, stripe, base, key, secret, clock, now };
}

const open = (stripe, more = {}) => stripe.createCheckout({
  title, price: 'price_noisefloor', account: NUMBER, chapter: 'live', copy, ...more,
});
async function paid(t, options) {
  const all = await setUp(t, options);
  const { id } = await open(all.stripe);
  all.fake.pay(id);
  const session = all.fake.session(id);
  return { ...all, id, payment: session.payment_intent };
}

// A call as it is, past the client.
async function raw({ base, key }, method, path, body, headers = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${key}`, 'stripe-version': '2026-12-16.endive', ...headers },
    ...(body && { body: new URLSearchParams(body) }),
  });
  return { status: response.status, body: await response.json() };
}

const GOOD = {
  mode: 'payment', 'managed_payments[enabled]': 'true', 'line_items[0][price]': 'price_noisefloor',
  'line_items[0][quantity]': '1', 'metadata[sale]': 'noisefloor', success_url: `${copy.origin}/bought?s={CHECKOUT_SESSION_ID}`,
};

test('createCheckout sends exactly these fields', async (t) => {
  const { fake, stripe, now } = await setUp(t);
  fake.prices[0].id = 'price_1';
  const made = await open(stripe, { price: 'price_1' });
  const call = fake.calls.at(-1);
  assert.equal(`${call.method} ${call.path}`, 'POST /v1/checkout/sessions');
  assert.deepEqual(call.params, {
    mode: 'payment',
    'managed_payments[enabled]': 'true',
    'line_items[0][price]': 'price_1',
    'line_items[0][quantity]': '1',
    'metadata[sale]': 'noisefloor',
    'metadata[account]': NUMBER,
    'payment_intent_data[metadata][sale]': 'noisefloor',
    success_url: 'https://accounts.csarko.sh/bought?title=noisefloor&chapter=live&s={CHECKOUT_SESSION_ID}',
    cancel_url: 'https://accounts.csarko.sh/buy/noisefloor?chapter=live&why=cancelled',
    expires_at: String(now() / 1000 + 3600),
  });
  assert.deepEqual(Object.keys(made).sort(), ['id', 'url']);
  assert.match(made.id, /^cs_test_/);
  assert.equal(made.url, fake.session(made.id).url);
});

test('a chapter that is not the title\'s is left out of both addresses', async (t) => {
  const { fake, stripe } = await setUp(t);
  await open(stripe, { chapter: 'nowhere&x=1' });
  const { params } = fake.calls.at(-1);
  assert.equal(params.success_url, 'https://accounts.csarko.sh/bought?title=noisefloor&s={CHECKOUT_SESSION_ID}');
  assert.equal(params.cancel_url, 'https://accounts.csarko.sh/buy/noisefloor?why=cancelled');
});

test('with an address also customer_email=dora@example.org, as it was typed, and never customer or customer_creation', async (t) => {
  const { fake, stripe } = await setUp(t);
  for (const email of ['dora@example.org', 'Do.Ra+x@Example.ORG']) {
    await open(stripe, { email });
    const { params } = fake.calls.at(-1);
    assert.equal(params.customer_email, email);
    assert.equal('customer' in params || 'customer_creation' in params, false);
    assert.equal(Object.keys(params).length, 11);
  }
});

test('every call carries Stripe-Version 2026-12-16.endive', async (t) => {
  const { fake, stripe, id, payment } = await paid(t);
  await stripe.price(title);
  await stripe.read(id);
  await stripe.byPayment(payment);
  await stripe.each(() => {});
  await stripe.mark(id, null);
  await stripe.refund(payment, { by: 'buyer' });
  const other = await open(stripe);
  await stripe.expire(other.id);
  assert.ok(fake.calls.length > 9);
  for (const call of fake.calls) {
    assert.equal(call.headers['stripe-version'], '2026-12-16.endive', call.path);
    assert.equal(call.headers['idempotency-key'], undefined, call.path);
  }
});

test('read asks for the refunds, and once there is a payment for its disputes and its warnings', async (t) => {
  const { fake, stripe } = await setUp(t);
  const { id } = await open(stripe);
  const asked = () => fake.calls.splice(0).map((call) => `${call.path.replace(id, ':id')}${call.query}`);
  asked();
  const before = await stripe.read(id);
  const first = '/v1/checkout/sessions/:id?expand[]=payment_intent.latest_charge.refunds&expand[]=line_items';
  assert.deepEqual(asked(), [first]);
  assert.deepEqual([before.disputes, before.warnings, before.session.payment_intent], [[], [], null]);

  fake.pay(id);
  const payment = fake.session(id).payment_intent;
  fake.refund(id, { amount: 100 });
  fake.dispute(id, 'won');
  fake.warn(id);
  const after = await stripe.read(id);
  const [one, ...rest] = asked();
  assert.equal(one, first);
  assert.deepEqual(rest.sort(), [
    `/v1/disputes?payment_intent=${payment}&limit=100`,
    `/v1/radar/early_fraud_warnings?payment_intent=${payment}&limit=100`,
  ]);
  assert.equal(after.session.payment_intent.latest_charge.refunds.data[0].amount, 100);
  assert.equal(after.session.line_items.data[0].price.id, 'price_noisefloor');
  assert.equal(after.disputes[0].status, 'won');
  assert.equal(after.warnings.length, 1);
  assert.equal(stateOf(after).state, 'owned');
});

test('read gets every refund, dispute and warning, past the first page', async (t) => {
  const { fake, stripe, id } = await paid(t);
  for (let i = 0; i < 13; i += 1) fake.refund(id, { amount: 23 });
  for (let i = 0; i < 101; i += 1) fake.dispute(id, 'won');
  for (let i = 0; i < 101; i += 1) fake.warn(id);
  const got = await stripe.read(id);
  assert.equal(got.session.payment_intent.latest_charge.refunds.data.length, 13);
  assert.equal(got.session.payment_intent.latest_charge.refunds.has_more, false);
  assert.equal(got.disputes.length, 101);
  assert.equal(got.warnings.length, 101);
  assert.equal(new Set(got.disputes.map((each) => each.id)).size, 101);
  assert.equal(stateOf(got).state, 'refunded');
});

test('byPayment finds the checkout, or null', async (t) => {
  const { stripe, id, payment } = await paid(t);
  assert.equal(await stripe.byPayment(payment), id);
  assert.equal(await stripe.byPayment('pi_nothing'), null);
});

test('each gives every checkout, newest first, 100 a page', async (t) => {
  const { fake, stripe, clock } = await setUp(t);
  const made = [];
  for (let i = 0; i < 101; i += 1) {
    clock.at += 1000;
    made.push((await open(stripe)).id);
  }
  fake.calls.length = 0;
  const seen = [];
  await stripe.each((session) => seen.push(session.id));
  assert.deepEqual(seen, [...made].reverse());
  assert.deepEqual(fake.calls.map((call) => call.query), ['?limit=100', `?limit=100&starting_after=${made[1]}`]);
});

test('expire closes an open page; one that is not open is refused', async (t) => {
  const { fake, stripe } = await setUp(t);
  const { id } = await open(stripe);
  await stripe.expire(id);
  assert.equal(fake.session(id).status, 'expired');
  await assert.rejects(stripe.expire(id), { why: 'refused' });
});

test('a page closes by itself after its hour', async (t) => {
  const { stripe, clock } = await setUp(t);
  const { id } = await open(stripe);
  clock.at += 3599 * 1000;
  assert.equal((await stripe.read(id)).session.status, 'open');
  clock.at += 1000;
  assert.equal((await stripe.read(id)).session.status, 'expired');
});

test('mark writes and removes the account number on the checkout only', async (t) => {
  const { fake, stripe, id } = await paid(t);
  await stripe.mark(id, 'aaaa-bbbb-cccc-dddd');
  assert.equal(fake.calls.at(-1).params['metadata[account]'], 'aaaa-bbbb-cccc-dddd');
  assert.deepEqual(fake.session(id).metadata, { sale: 'noisefloor', account: 'aaaa-bbbb-cccc-dddd' });
  await stripe.mark(id, null);
  assert.deepEqual(fake.session(id).metadata, { sale: 'noisefloor' });
  fake.fixedWhenDone = true;
  await assert.rejects(stripe.mark(id, NUMBER), { why: 'refused' });
  assert.deepEqual(fake.session(id).metadata, { sale: 'noisefloor' });
});

test('refund refunds the whole payment, and writes by whom', async (t) => {
  const { fake, stripe, id, payment } = await paid(t);
  assert.equal(await stripe.refund(payment, { by: 'buyer' }), 'done');
  assert.deepEqual(fake.calls.at(-1).params, { payment_intent: payment, 'metadata[by]': 'buyer' });
  const got = stateOf(await stripe.read(id));
  assert.deepEqual([got.state, got.refund, got.refundBy], ['refunded', 'done', 'buyer']);
});

test('charge_already_refunded gives "already", charge_disputed gives "disputed"', async (t) => {
  const { fake, stripe, id, payment } = await paid(t);
  await stripe.refund(payment, { by: 'support' });
  assert.equal(await stripe.refund(payment, { by: 'buyer' }), 'already');
  assert.equal(fake.refunds(id).length, 1);

  const other = await open(stripe);
  fake.pay(other.id);
  fake.dispute(other.id, 'needs_response');
  assert.equal(await stripe.refund(fake.session(other.id).payment_intent, { by: 'buyer' }), 'disputed');
});

test('a refund that fails later opens the way to another one', async (t) => {
  const { fake, stripe, id, payment } = await paid(t);
  fake.refundStatus = 'pending';
  await stripe.refund(payment, { by: 'buyer' });
  assert.equal(stateOf(await stripe.read(id)).refund, 'pending');
  fake.refundFails(id);
  assert.deepEqual([stateOf(await stripe.read(id)).state, stateOf(await stripe.read(id)).refund], ['owned', 'failed']);
  fake.refundStatus = 'succeeded';
  assert.equal(await stripe.refund(payment, { by: 'buyer' }), 'done');
  assert.equal(fake.refunds(id).length, 2);
});

test('a refusal that is neither of those is thrown as "refused"', async (t) => {
  const { stripe } = await setUp(t);
  await assert.rejects(stripe.refund('pi_nothing', { by: 'buyer' }), { why: 'refused' });
  await assert.rejects(stripe.read('cs_test_nothing'), { why: 'refused' });
  await assert.rejects(stripe.read('../disputes'), { why: 'refused' });
});

test('an id that is not one is refused without asking Stripe', async (t) => {
  const { fake, stripe } = await setUp(t);
  for (const id of ['../disputes', 'cs_1?x=1', '', null]) {
    for (const call of [() => stripe.read(id), () => stripe.expire(id), () => stripe.mark(id, null)]) {
      await assert.rejects(call(), { why: 'refused' });
    }
  }
  assert.deepEqual(fake.calls, []);
});

// A client of a server that gives one answer to everything.
async function answering(t, status, body, headers = {}) {
  const asked = [];
  const base = await serve(t, (req, res) => {
    asked.push(req.url);
    res.writeHead(status, headers).end(body);
  });
  return { stripe: createStripe({ key: 'k', base }), asked };
}

test('409 and 429 are "down", to be asked again; other 4xx are "refused", readable or not', async (t) => {
  for (const [status, why] of [[409, 'down'], [429, 'down'], [400, 'refused'], [403, 'refused']]) {
    for (const body of ['{"error":{"type":"invalid_request_error"}}', '<html>no</html>']) {
      const { stripe } = await answering(t, status, body);
      await assert.rejects(stripe.read('cs_test_1'), { why, status }, `${status} ${body}`);
    }
  }
});

test('an answer that says yes and cannot be read is "down"', async (t) => {
  const { stripe } = await answering(t, 200, '<html>no</html>');
  await assert.rejects(stripe.read('cs_test_1'), { why: 'down' });
  await assert.rejects(stripe.expire('cs_test_1'), { why: 'down' });
});

test('a redirect is not followed', async (t) => {
  const { stripe, asked } = await answering(t, 307, '', { location: '/elsewhere' });
  await assert.rejects(stripe.expire('cs_test_1'), { why: 'down' });
  assert.equal(asked.length, 1);
});

test('a refusal keeps none of Stripe\'s own words, only a short code', async (t) => {
  const email = 'dora@example.org';
  for (const [code, kept] of [['email_invalid', 'email_invalid'], [`no such ${email}`, null]]) {
    const { stripe } = await answering(t, 400, JSON.stringify({ error: { code, message: `Invalid: ${email}` } }));
    const error = await stripe.read('cs_test_1').then(() => assert.fail('it answered'), (caught) => caught);
    assert.equal(error.code, kept);
    assert.equal(`${error.message} ${error.stack} ${JSON.stringify(error)}`.includes(email), false);
  }
});

test('without an account or an address, neither field is sent', async (t) => {
  const { fake, stripe } = await setUp(t);
  await open(stripe, { account: null });
  const { params } = fake.calls.at(-1);
  assert.equal('metadata[account]' in params || 'customer_email' in params, false);
});

test('price finds the title\'s price by its lookup key and remembers it for 10 minutes', async (t) => {
  const { fake, stripe, clock } = await setUp(t);
  assert.equal(await stripe.price(title), 'price_noisefloor');
  assert.equal(fake.calls.at(-1).query, '?lookup_keys[]=title-noisefloor&expand[]=data.product');
  clock.at += 10 * 60 * 1000 - 1;
  assert.equal(await stripe.price(title), 'price_noisefloor');
  assert.equal(fake.calls.length, 1);
  clock.at += 1;
  await stripe.price(title);
  assert.equal(fake.calls.length, 2);
});

test('price refuses when the amount, currency, tax setting, tax code or active flag differs from the list', async (t) => {
  const changes = {
    amount: (price) => { price.unit_amount = 300; },
    currency: (price) => { price.currency = 'eur'; },
    'tax setting': (price) => { price.tax_behavior = 'exclusive'; },
    'tax code': (price) => { price.product.tax_code = 'txcd_10000000'; },
    active: (price) => { price.active = false; },
    'active product': (price) => { price.product.active = false; },
    missing: (price) => { price.lookup_key = 'title-other'; },
  };
  for (const [what, change] of Object.entries(changes)) {
    const { fake, stripe } = await setUp(t);
    change(fake.prices[0]);
    await assert.rejects(stripe.price(title), (error) => {
      assert.ok(error instanceof PriceDiffers, what);
      assert.deepEqual(error.differs, [what === 'active product' ? 'active' : what]);
      return true;
    });
    // Nothing wrong is remembered.
    await assert.rejects(stripe.price(title), PriceDiffers);
    assert.equal(fake.calls.length, 2, what);
  }
});

test('no answer in time and 5xx are "down"; the error never holds the key or an address', async (t) => {
  const { fake, stripe, base, key } = await setUp(t, { timeout: 200 });
  const failure = async (promise) => {
    const error = await promise.then(() => assert.fail('it answered'), (caught) => caught);
    assert.ok(error instanceof StripeError);
    const text = `${error.message} ${error.stack} ${JSON.stringify(error)} ${String(error.cause)}`;
    for (const secret of [key, 'dora@example.org', base]) assert.equal(text.includes(secret), false, secret);
    return error.why;
  };
  const email = 'dora@example.org';
  const { id } = await open(stripe);
  fake.mood = 'down';
  assert.equal(await failure(open(stripe, { email })), 'down');
  fake.mood = 'slow';
  fake.delay = 800;
  assert.equal(await failure(open(stripe, { email })), 'down');
  assert.equal(await failure(stripe.read(id, { timeout: 50 })), 'down');
  fake.mood = 'lost';
  const count = fake.count();
  assert.equal(await failure(open(stripe, { email })), 'down');
  assert.equal(fake.count(), count + 1, 'the page was made, and only its answer was lost');
  fake.mood = 'ok';
  fake.prices.length = 0;
  assert.equal(await failure(open(stripe, { email })), 'refused');
});

test('one timeout covers all that read asks', async (t) => {
  const { fake, stripe, id } = await paid(t);
  fake.mood = 'slow';
  fake.delay = 150;
  await assert.rejects(stripe.read(id, { timeout: 250 }), { why: 'down' });
});

test('a key that is wrong is "refused", and a call to nowhere is "down"', async (t) => {
  const { base, now } = await setUp(t);
  const wrong = createStripe({ key: ['rk', 'test', 'other'].join('_'), base, now });
  await assert.rejects(wrong.read('cs_test_1'), { why: 'refused' });
  const nowhere = createStripe({ key: 'k', base: 'http://127.0.0.1:1', now });
  await assert.rejects(nowhere.read('cs_test_1'), { why: 'down' });
});

// The stand-in itself.

test('the stand-in refuses the fields that Managed Payments refuses, and any field it does not know', async (t) => {
  const all = await setUp(t);
  assert.equal((await raw(all, 'POST', '/v1/checkout/sessions', GOOD)).status, 200);
  for (const field of [
    'automatic_tax[enabled]', 'payment_method_types[0]', 'payment_method_configuration', 'invoice_creation[enabled]',
    'payment_intent_data[receipt_email]', 'payment_intent_data[statement_descriptor]', 'shipping_address_collection[allowed_countries][0]',
    'shipping_options[0][shipping_rate]', 'customer', 'customer_creation', 'nonsense', 'line_items[0][tax_rates][0]',
  ]) {
    const { status, body } = await raw(all, 'POST', '/v1/checkout/sessions', { ...GOOD, [field]: 'x' });
    assert.equal(status, 400, field);
    assert.equal(body.error.type, 'invalid_request_error', field);
    assert.match(body.error.message, /unknown|not allowed/i, field);
  }
  const headers = { 'idempotency-key': 'one' };
  assert.equal((await raw(all, 'POST', '/v1/checkout/sessions', GOOD, headers)).status, 400);
  assert.equal((await raw(all, 'POST', '/v1/checkout/sessions', GOOD, { 'stripe-version': '2020-01-01' })).status, 400);
  assert.equal((await raw(all, 'GET', '/v1/disputes?limit=100&colour=red')).status, 400);
  assert.equal((await raw(all, 'GET', '/v1/checkout/sessions/cs_x?expand[]=customer')).status, 400);
  assert.equal((await raw({ ...all, key: 'other' }, 'GET', '/v1/disputes')).status, 401);
});

test('the stand-in answers in Stripe\'s shapes', async (t) => {
  const all = await paid(t);
  const { fake, id, payment } = all;
  fake.refund(id, { amount: 100 });
  fake.dispute(id, 'needs_response');
  fake.warn(id);
  const plain = (await raw(all, 'GET', `/v1/checkout/sessions/${id}`)).body;
  assert.equal(plain.object, 'checkout.session');
  assert.equal(plain.payment_intent, payment);
  assert.equal('line_items' in plain, false);
  const deep = (await raw(all, 'GET', `/v1/checkout/sessions/${id}?expand[]=payment_intent.latest_charge`)).body;
  assert.equal(deep.payment_intent.latest_charge.object, 'charge');
  assert.equal('refunds' in deep.payment_intent.latest_charge, false);
  for (const [path, object] of [['disputes', 'dispute'], ['radar/early_fraud_warnings', 'radar.early_fraud_warning'], ['refunds', 'refund']]) {
    const { body } = await raw(all, 'GET', `/v1/${path}?payment_intent=${payment}`);
    assert.deepEqual([body.object, body.has_more, body.data.length], ['list', false, 1], path);
    assert.equal(body.data[0].object, object);
    assert.equal(body.data[0].created, START / 1000);
    assert.equal(body.data[0].payment_intent, payment);
  }
  fake.dispute(fake.disputes(id)[0].id, 'lost');
  assert.deepEqual(fake.disputes(id).map((each) => each.status), ['lost']);
  fake.dispute(id, 'won');
  assert.deepEqual(fake.disputes(id).map((each) => each.status), ['won', 'lost'], 'newest first');
});

test('a tip has no mark, and a bank payment can arrive or fail later', async (t) => {
  const { fake, stripe } = await setUp(t);
  const tip = fake.tip();
  assert.equal(stateOf(await stripe.read(tip)).title, null);
  for (const [finish, state] of [['succeed', 'owned'], ['fail', 'failed']]) {
    const { id } = await open(stripe);
    fake.payLater(id);
    assert.equal(stateOf(await stripe.read(id)).state, 'processing');
    fake[finish](id);
    assert.equal(stateOf(await stripe.read(id)).state, state);
  }
});

// What the payment page's buttons send.
async function press(all, url, label) {
  const page = await (await fetch(url)).text();
  for (const [, action, inside] of page.matchAll(/<form method="get" action="([^"]*)">(.*?)<\/form>/gs)) {
    if (!inside.includes(`<button>${label}</button>`)) continue;
    const fields = [...inside.matchAll(/name="([^"]*)" value="([^"]*)"/g)].map(([, name, value]) => [name, value]);
    return fetch(`${action}?${new URLSearchParams(fields)}`, { redirect: 'manual' });
  }
  throw new Error(`no button ${label}`);
}

test('the payment page shows the address and has Pay, Pay later and Cancel', async (t) => {
  const all = await setUp(t);
  const { fake, stripe } = all;
  for (const [label, state, leads] of [['Pay', 'owned', 'success'], ['Pay later', 'processing', 'success'], ['Cancel', 'open-page', 'cancel']]) {
    const { id, url } = await open(stripe, { email: 'dora@example.org' });
    const page = await (await fetch(url)).text();
    assert.match(page, /dora@example\.org/);
    assert.match(page, /\$2\.99/);
    assert.equal(/<input(?![^>]*type="hidden")/.test(page), false, 'the address cannot be changed there');
    fake.country = 'DE';
    const response = await press(all, url, label);
    assert.equal(response.status, 303, label);
    const expected = leads === 'success'
      ? `https://accounts.csarko.sh/bought?title=noisefloor&chapter=live&s=${id}`
      : 'https://accounts.csarko.sh/buy/noisefloor?chapter=live&why=cancelled';
    assert.equal(response.headers.get('location'), expected);
    const got = stateOf(await stripe.read(id));
    assert.equal(got.state, state, label);
    if (label === 'Pay') assert.equal(got.country, 'DE');
  }
});

test('send posts signed messages, as often as asked and as late as asked', async (t) => {
  const got = [];
  const hook = await serve(t, async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    got.push({ body, signature: req.headers['stripe-signature'] });
    res.writeHead(200).end();
  });
  const { fake, secret, id, payment } = await paid(t, { hook });
  assert.deepEqual(await fake.send('checkout.session.completed', id, { times: 2 }), [200, 200]);
  const [, at, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(got[0].signature);
  assert.equal(Number(at), START / 1000);
  assert.equal(v1, createHmac('sha256', secret).update(`${at}.${got[0].body}`).digest('hex'));
  const event = JSON.parse(got[0].body);
  assert.deepEqual([event.object, event.type, event.data.object.object, event.data.object.id, event.api_version],
    ['event', 'checkout.session.completed', 'checkout.session', id, '2026-12-16.endive']);

  fake.refund(id);
  fake.dispute(id, 'needs_response');
  fake.warn(id);
  for (const [type, object] of [['refund.created', 'refund'], ['charge.dispute.closed', 'dispute'], ['radar.early_fraud_warning.created', 'radar.early_fraud_warning']]) {
    await fake.send(type, id);
    const sent = JSON.parse(got.at(-1).body).data.object;
    assert.deepEqual([sent.object, sent.payment_intent], [object, payment], type);
  }
  await fake.send('something.else', 'xx_1');
  assert.deepEqual(JSON.parse(got.at(-1).body).data.object, { id: 'xx_1' });

  const before = got.length;
  const late = fake.send('checkout.session.completed', id, { after: 50 });
  assert.equal(got.length, before);
  assert.deepEqual(await late, [200]);
  assert.equal(got.length, before + 1);
});
