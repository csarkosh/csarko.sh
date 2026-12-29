// The calls of the buy page and of "It's yours", over HTTP, against the stand-ins for Google and Stripe.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocal } from '../dev.mjs';
import { accountNumber } from '../src/people.mjs';
import { FORM, SUBS, createBrowser, freePort, goAndReturn, runsAgain, signIn } from './helpers.mjs';

const DAY = 24 * 60 * 60 * 1000;
const ADA = accountNumber('google', SUBS.Ada);
const BEN = accountNumber('google', SUBS.Ben);
const COLLECTIONS = ['attempts', 'identities', 'people', 'sessions', 'orders', 'kept', 'days', 'switches', 'deletions', 'activity'];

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
  clock += 2 * 60 * 60 * 1000;
  for (const name of COLLECTIONS) {
    for (const { id } of await rows(name)) await local.store.remove(name, id);
  }
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false });
  local.lines.length = 0;
});

const browser = () => createBrowser(local.origin);
const today = () => new Date(clock).toISOString().slice(0, 10);
const totals = async () => {
  const row = await local.store.get('days', today());
  return row ?? {};
};
const offer = (who, title = 'noisefloor') => who.call('/api/offer', { title });
const checkout = (who, number, chapter = 'live') => who.call('/api/checkout', { title: 'noisefloor', chapter, number });
const bought = (who, body) => who.call('/api/bought', body);
const forBuy = { goal: 'buy', title: 'noisefloor', chapter: 'live' };
const markCount = (who) => Number(who.cookie('cs_account_local').split('.')[2]);

async function paidFor(who, { country = 'US' } = {}) {
  const { body } = await checkout(who, ADA);
  stripe.pay(body.id, { country });
  return body.id;
}

test('offer needs no sign-in, counts one opened, and never says why someone is on "support"', async () => {
  const nobody = await offer(browser());
  assert.deepEqual([nobody.status, nobody.body],
    [200, { selling: true, email: true, person: null, paid: null, state: 'not-owned' }]);
  assert.equal((await totals()).opened, 1);
  assert.equal((await browser().call('/api/offer', { title: 'nothing' })).status, 404);

  const ada = browser();
  await signIn(ada);
  const mine = { number: ADA, email: 'ada@example.com' };
  assert.deepEqual((await offer(ada)).body, { selling: true, email: true, person: mine, paid: null, state: 'not-owned' });
  await local.store.set('orders', 'cs_lost', {
    person: ADA, how: 'google', title: 'noisefloor', state: 'disputed', lost: true, readAt: new Date(clock), at: new Date(clock),
    owes: false,
  });
  assert.deepEqual((await offer(ada)).body, { selling: true, email: true, person: mine, paid: null, state: 'support' });
});

test('offer says owned and processing', async () => {
  const ada = browser();
  await signIn(ada);
  const { body } = await checkout(ada, ADA);
  stripe.payLater(body.id);
  assert.equal((await offer(ada)).body.state, 'processing');
  stripe.succeed(body.id);
  clock += 11 * 60_000;
  assert.equal((await offer(ada)).body.state, 'owned');
});

test('with sales off the offer sells nothing and checkout is 503 sales-off', async () => {
  const ada = browser();
  await signIn(ada);
  await local.store.set('switches', 'main', { sales: false });
  clock += 60_000;
  assert.equal((await offer(ada)).body.selling, false);
  assert.deepEqual([(await checkout(ada, ADA)).status], [503]);
});

test('totals hold numbers only, never a person', async () => {
  const ada = browser();
  await signIn(ada, forBuy);
  await offer(ada);
  const id = await paidFor(ada);
  await bought(ada, { id });
  const [row, ...more] = await rows('days');
  assert.deepEqual(more, []);
  const { id: day, ...fields } = row;
  assert.equal(day, today());
  assert.deepEqual(fields, { google: 1, opened: 1, sent: 1, paid: 1 });
});

test('finish for buy: a new person gets next "/buy/noisefloor?chapter=live" and go: true, a returning one no go', async () => {
  const ada = browser();
  const went = await goAndReturn(ada, forBuy);
  const first = await ada.call('/api/finish', went.what);
  assert.deepEqual(first.body, { new: true, provider: 'google', email: 'ada@example.com', goal: 'buy' });
  const done = await ada.call('/api/finish', { ...went.what, form: FORM });
  assert.deepEqual(done.body, { done: true, next: '/buy/noisefloor?chapter=live', go: true, number: ADA });

  const again = await signIn(browser(), forBuy);
  assert.deepEqual(again.done.body, { done: true, next: '/buy/noisefloor?chapter=live', number: ADA });
});

test('finish for have: an owner goes to /bought, anyone else to the buy page', async () => {
  const have = { goal: 'have', title: 'noisefloor', chapter: 'live' };
  const ada = browser();
  const first = await signIn(ada, have);
  assert.deepEqual(first.done.body, { done: true, next: '/buy/noisefloor?chapter=live&have=1', number: ADA });
  await paidFor(ada);
  const second = await signIn(browser(), have);
  assert.deepEqual(second.done.body, { done: true, next: '/bought?title=noisefloor&chapter=live', number: ADA });
});

test('buy and have need a title that is on sale', async () => {
  const at = { provider: 'google', keptHash: 'a'.repeat(43) };
  for (const goal of ['buy', 'have']) {
    assert.equal((await browser().call('/api/start', { ...at, goal })).status, 400, goal);
    assert.equal((await browser().call('/api/start', { ...at, goal, title: 'dayhike' })).status, 400, goal);
  }
});

test('cancelled and late at Google lead back where the goal began', async () => {
  for (const [goal, back] of [
    ['buy', '/buy/noisefloor?chapter=live&why=cancelled'],
    ['have', '/signin?title=noisefloor&chapter=live&have=1&why=cancelled'],
  ]) {
    const who = browser();
    const went = await goAndReturn(who, { goal, title: 'noisefloor', chapter: 'live', person: 'Cancel' });
    assert.equal(went.back.location, `${local.origin}${back}#_`, goal);
    const refused = await who.request(`/auth/google?state=${went.id}&error=server_error`);
    assert.equal(refused.location, `${local.origin}${back.replace('cancelled', 'refused')}#_`, goal);
  }
});

test('signed in with Google: the account\'s own address goes to Stripe as customer_email; an account that has none sends none', async () => {
  const ada = browser();
  await signIn(ada);
  const { body } = await checkout(ada, ADA);
  assert.equal(stripe.session(body.id).customer_email, 'ada@example.com');

  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  const stored = await local.store.list('people', 'country', 'US');
  const number = stored.find((each) => each.id !== ADA).id;
  const row = await local.store.get('people', number);
  await local.store.set('people', number, { ...row, email: null });
  stripe.calls.length = 0;
  await checkout(cleo, number);
  const created = stripe.calls.find((call) => call.method === 'POST' && call.path === '/v1/checkout/sessions');
  assert.equal(created.params.customer_email, undefined);
  assert.equal(created.params['metadata[account]'], number);
});

test('paid is counted once, however often it is settled', async () => {
  const ada = browser();
  await signIn(ada);
  const id = await paidFor(ada);
  const again = runsAgain(local.store);
  try {
    await bought(ada, { id });
    await Promise.all([stripe.send('checkout.session.completed', id), stripe.send('checkout.session.completed', id)]);
    await bought(ada, { id });
  } finally {
    again.undo();
  }
  assert.equal((await totals()).paid, 1);
});

test('after a payment the counter in the mark cookie is higher, sent by bought or, where that page was never reached, by offer; '
  + 'both renew a kept session that is due, once in 24 hours', async () => {
  for (const call of ['bought', 'offer']) {
    for (const name of ['orders', 'people', 'identities', 'sessions']) {
      for (const { id } of await rows(name)) await local.store.remove(name, id);
    }
    const ada = browser();
    await signIn(ada, { keep: true });
    const before = markCount(ada);
    const id = await paidFor(ada);
    clock += 2 * DAY;
    const ask = () => (call === 'bought' ? bought(ada, { id }) : offer(ada));
    const first = await ask();
    assert.ok(markCount(ada) > before, call);
    assert.ok(first.cookies.some((line) => line.startsWith('__session=')), call);
    const second = await ask();
    assert.ok(!second.cookies.some((line) => line.startsWith('__session=')), call);
    assert.ok(second.cookies.some((line) => line.startsWith('cs_account_local=')), call);
  }
});

test('checkout for another number than the session\'s is 409 and makes nothing', async () => {
  const ada = browser();
  await signIn(ada);
  const before = stripe.count();
  const answer = await checkout(ada, BEN);
  assert.deepEqual([answer.status, answer.body], [409, { error: 'other-account' }]);
  assert.equal(stripe.count(), before);
  assert.deepEqual(await rows('orders'), []);
  assert.equal((await browser().call('/api/checkout', { title: 'noisefloor', number: ADA })).status, 401);
});

test('bought: days by the billing country, null once they are over; a checkout this browser does not hold is elsewhere', async () => {
  for (const [country, days] of [['US', 'until-start'], ['DE', 'all']]) {
    for (const name of ['orders', 'people', 'identities', 'sessions']) {
      for (const { id } of await rows(name)) await local.store.remove(name, id);
    }
    const ada = browser();
    await signIn(ada, { keep: true });
    const id = await paidFor(ada, { country });
    assert.deepEqual((await bought(ada, { id })).body, { state: 'owned', days }, country);
    assert.deepEqual((await bought(ada, { title: 'noisefloor' })).body, { state: 'owned', days }, country);
    const elsewhere = await bought(browser(), { id });
    assert.deepEqual([elsewhere.status, elsewhere.body], [404, { error: 'elsewhere' }]);
    assert.equal((await bought(ada, { title: 'sample' })).status, 404);
    assert.equal((await rows('orders'))[0].startedAt, null);
    clock += 40 * DAY;
    assert.deepEqual((await bought(ada, { id })).body, { state: 'owned', days: null }, country);
  }
});

test('checkout without Google is counted under the caller\'s connection, and rests with it', async () => {
  const ada = browser();
  await signIn(ada);
  for (const row of await rows('sessions')) {
    const { id, ...session } = row;
    await local.store.set('sessions', id, { ...session, how: 'code' });
  }
  await local.store.set('switches', 'main', { limits: { 'pages-hour': 0 } });
  const answer = await checkout(ada, ADA);
  assert.deepEqual([answer.status, answer.body], [403, { error: 'resting' }]);
});

test('offer, checkout, address and bought answer 429 slow-down past the limit of one caller', async () => {
  for (const [name, most, body] of [
    ['offer', 60, { title: 'noisefloor' }], ['checkout', 30, { title: 'noisefloor' }], ['address', 20, {}],
    ['bought', 90, { title: 'noisefloor' }],
  ]) {
    const who = browser();
    for (let i = 0; i < most; i += 1) {
      assert.notEqual((await who.call(`/api/${name}`, body)).status, 429, `${name} ${i + 1}`);
    }
    assert.deepEqual([(await who.call(`/api/${name}`, body)).body], [{ error: 'slow-down' }], name);
  }
});
