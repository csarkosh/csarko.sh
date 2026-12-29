// The ticket for a title's paid files, and the stand-in that checks it as the delivery does.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { accountNumber } from '../src/people.mjs';
import { idOf } from '../src/sessions.mjs';
import { createTickets } from '../src/tickets.mjs';
import { folderOf, titleOf } from '../titles.mjs';
import { createFakeFiles } from './fakes/files.mjs';
import { FORM, STOP, SUBS, createBrowser, freePort, runsAgain, send, signIn } from './helpers.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const at = (text) => () => Date.parse(text);
const NOON = at('2027-01-15T09:00:00Z');
const PAGE = 'http://games.csarko.localhost:4180';

const made = (now = NOON, origin = 'https://files.test') => createTickets({ origin, keyId: 'K1', key: privateKey, now });
const partsOf = (ticket) => ticket.split('&').map((part) => [part.slice(0, part.indexOf('=')), part.slice(part.indexOf('=') + 1)]);
const decoded = (value) => Buffer.from(value.replace(/-/g, '+').replace(/_/g, '=').replace(/~/g, '/'), 'base64');
const encoded = (bytes) => bytes.toString('base64').replace(/\+/g, '-').replace(/=/g, '_').replace(/\//g, '~');

test('a ticket ends at the end of the next day, UTC, and opens the title\'s folder', () => {
  const { files, ends } = made().ticket('noisefloor');
  assert.equal(ends, 1800144000);
  assert.equal(files, 'https://files.test/noisefloor/');
  assert.equal(made(at('2027-01-15T00:00:00.000Z')).ticket('noisefloor').ends, 1800144000);
  assert.equal(made(at('2027-01-15T23:59:59.999Z')).ticket('noisefloor').ends, 1800144000);
  assert.equal(made(at('2027-01-16T00:00:00.000Z')).ticket('noisefloor').ends, 1800144000 + 86_400);
});

test('the parts are Policy, Signature, Key-Pair-Id and Hash-Algorithm=SHA256, in that order; + = / became - _ ~; the signature verifies with SHA-256', () => {
  const parts = partsOf(made().ticket('noisefloor').ticket);
  assert.deepEqual(parts.map(([name]) => name), ['Policy', 'Signature', 'Key-Pair-Id', 'Hash-Algorithm']);
  const [[, policy], [, signature], [, keyId], [, hash]] = parts;
  assert.equal(keyId, 'K1');
  assert.equal(hash, 'SHA256');
  assert.equal(
    decoded(policy).toString(),
    '{"Statement":[{"Resource":"https://files.test/noisefloor/*","Condition":{"DateLessThan":{"AWS:EpochTime":1800144000}}}]}',
  );
  for (const value of [policy, signature]) {
    assert.match(value, /^[A-Za-z0-9~_-]+$/);
    assert.equal(value, encoded(decoded(value)));
  }
  assert.equal(verify('sha256', decoded(policy), publicKey, decoded(signature)), true);
});

test('the same day gives the same ticket, letter for letter', () => {
  const first = made(at('2027-01-15T00:00:01Z')).ticket('noisefloor');
  assert.deepEqual(made(at('2027-01-15T23:59:00Z')).ticket('noisefloor'), first);
  assert.notEqual(made(at('2027-01-16T00:00:01Z')).ticket('noisefloor').ticket, first.ticket);
});

let server;
let origin;
let root;
let fake;
let dist;

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'paid-'));
  await mkdir(path.join(root, 'r1'));
  await mkdir(path.join(root, 'r2'));
  await writeFile(path.join(root, 'r1', 'one.txt'), 'the first release');
  await writeFile(path.join(root, 'r2', 'two.txt'), 'the second release');
  await writeFile(path.join(root, 'secret.txt'), 'x');
  server = http.createServer((req, res) => fake.handle(req, res));
  await once(server.listen(0, '127.0.0.1'), 'listening');
  origin = `http://127.0.0.1:${server.address().port}`;
  fake = createFakeFiles({ origin, publicKey, root, now: NOON });
  dist = made(NOON, origin);
});

after(async () => {
  server.closeAllConnections();
  await new Promise((closed) => server.close(closed));
  await rm(root, { recursive: true });
});

const urlOf = (name, folder = 'noisefloor', ticket = dist.ticket(folder).ticket) => `${origin}/${folder}/${name}?${ticket}`;
const get = (url, options) => send(url, { ...options, headers: { origin: PAGE, ...options?.headers } });
const cors = (answer) => answer.headers['access-control-allow-origin'];

async function refused(url, options) {
  const answer = await get(url, options);
  assert.equal(answer.status, 403);
  assert.equal(cors(answer), undefined);
}

test('one ticket opens r1 and r2', async () => {
  const { files, ticket } = dist.ticket('noisefloor');
  for (const [name, text] of [['r1/one.txt', 'the first release'], ['r2/two.txt', 'the second release']]) {
    const answer = await get(`${files}${name}?${ticket}`);
    assert.equal(answer.status, 200, name);
    assert.equal(answer.text, text);
    assert.equal(cors(answer), '*');
    assert.equal(answer.headers['content-type'], 'text/plain; charset=utf-8');
  }
});

test('the test copy\'s ticket is for test/, and the fake refuses it for noisefloor/', async () => {
  const folder = folderOf(titleOf('noisefloor', 'test'), copyOf('test'));
  const { files, ticket } = dist.ticket(folder);
  assert.equal(files, `${origin}/test/noisefloor/`);
  assert.equal((await get(`${files}r1/one.txt?${ticket}`)).status, 200);
  await refused(`${origin}/noisefloor/r1/one.txt?${ticket}`);
  await refused(`${origin}/test/noisefloor/r1/one.txt?${dist.ticket('noisefloor').ticket}`);
});

test('without a ticket, with a changed one, another key\'s or one that has ended, the answer is a 403 that a page cannot read', async () => {
  const { ticket } = dist.ticket('noisefloor');
  await refused(`${origin}/noisefloor/r1/one.txt`);
  await refused(`${origin}/noisefloor/r1/none.txt`);
  for (const name of ['Policy', 'Signature', 'Key-Pair-Id', 'Hash-Algorithm']) {
    const rest = partsOf(ticket).filter(([part]) => part !== name).map((part) => part.join('=')).join('&');
    await refused(urlOf('r1/one.txt', 'noisefloor', rest));
  }
  await refused(urlOf('r1/one.txt', 'noisefloor', ticket.replace('Signature=', 'Signature=A')));
  const policy = decoded(partsOf(ticket)[0][1]).toString().replace(/noisefloor/, 'sample');
  await refused(urlOf('r1/one.txt', 'sample', ticket.replace(/Policy=[^&]*/, `Policy=${encoded(Buffer.from(policy))}`)));
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const forged = encoded(sign('sha256', decoded(partsOf(ticket)[0][1]), other));
  await refused(urlOf('r1/one.txt', 'noisefloor', ticket.replace(/Signature=[^&]*/, `Signature=${forged}`)));
  const old = made(at('2027-01-13T09:00:00Z'), origin).ticket('noisefloor').ticket;
  await refused(urlOf('r1/one.txt', 'noisefloor', old));
  await refused(urlOf('%2e%2e/sample/r1/one.txt'));
  await refused(urlOf('r1/one.txt'), { method: 'POST' });
  await refused(urlOf('r1/one.txt'), { method: 'OPTIONS' });
});

test('a name that is not there is a 404 that a page on another site cannot read, and nothing outside the folder is served', async () => {
  for (const name of ['r1/none.txt', 'r3/one.txt', 'r1', 'r1/..%2fsecret.txt', 'r1/%00', 'r1/%zz']) {
    const answer = await get(urlOf(name));
    assert.equal(answer.status, 404, name);
    assert.equal(cors(answer), undefined, name);
  }
});

test('the header for another site comes with every file, whatever the request says of itself', async () => {
  for (const headers of [{}, { origin: PAGE, range: 'bytes=0-1' }, { origin: PAGE, priority: 'u=1, i' }]) {
    assert.equal(cors(await send(urlOf('r1/one.txt'), { headers })), '*');
  }
});

test('a range is a 206 with those bytes', async () => {
  const whole = 'the first release';
  for (const [range, from, to] of [['bytes=0-2', 0, 2], ['bytes=4-', 4, 16], ['bytes=-7', 10, 16], ['bytes=10-999', 10, 16]]) {
    const answer = await get(urlOf('r1/one.txt'), { headers: { range } });
    assert.equal(answer.status, 206, range);
    assert.equal(answer.text, whole.slice(from, to + 1), range);
    assert.equal(answer.headers['content-range'], `bytes ${from}-${to}/${whole.length}`);
    assert.equal(cors(answer), '*');
  }
  const past = await get(urlOf('r1/one.txt'), { headers: { range: 'bytes=17-' } });
  assert.equal(past.status, 416);
  const head = await get(urlOf('r1/one.txt'), { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.text, '');
  assert.equal(head.headers['content-length'], String(whole.length));
});

test('slow holds an answer back, and cut breaks off in the middle of the body', async () => {
  try {
    Object.assign(fake, { mood: 'slow', delay: 200 });
    const start = performance.now();
    assert.equal((await get(urlOf('r1/one.txt'))).status, 200);
    assert.ok(performance.now() - start >= 190);

    fake.mood = 'cut';
    const response = await fetch(urlOf('r1/one.txt'));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-length'), '17');
    await assert.rejects(response.text());
  } finally {
    fake.mood = 'ok';
  }
});

test('by itself the fake serves the sample\'s paid files', async () => {
  const sample = createFakeFiles({ origin, publicKey, now: NOON });
  const kept = fake;
  fake = sample;
  try {
    const answer = await get(urlOf('r1/two.txt', 'sample'));
    assert.equal(answer.status, 200);
    assert.equal(answer.text, await readFile(new URL('../sample/paid/r1/two.txt', import.meta.url), 'utf8'));
  } finally {
    fake = kept;
  }
});

// --- /api/open and /api/owned, over HTTP, against the stand-ins ---

const DAY = 24 * 60 * 60 * 1000;
const ADA = accountNumber('google', SUBS.Ada);
const COLLECTIONS = ['attempts', 'identities', 'people', 'sessions', 'orders', 'typed', 'moved', 'kept', 'days', 'switches',
  'deletions', 'activity', 'counts', 'mails'];

let clock = Date.parse('2027-01-15T09:00:00Z');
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

async function emptied() {
  clock += 2 * 60 * 60 * 1000;
  for (const name of COLLECTIONS) {
    for (const { id } of await rows(name)) await local.store.remove(name, id);
  }
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false });
  stripe.calls.length = 0;
}

const route = (name, run) => test(name, async () => {
  await emptied();
  await run();
});

const browser = () => createBrowser(local.origin);
const games = () => `http://games.csarko.localhost:${new URL(local.origin).port}`;
const titleCall = (who, path, body = {}, headers = {}) => who.call(path, body, { headers: { origin: games(), ...headers } });
const open = (who, more = {}, title = 'noisefloor') => titleCall(who, '/api/open', { title, ...more });
const owned = (who) => titleCall(who, '/api/owned');
const orderRow = (id) => local.store.get('orders', id);
const answered = ({ status, body }) => [status, body];
const without = ({ body: { n, ...rest } }) => rest;
const storedOrders = async () => JSON.stringify(await rows('orders'));

async function adaBrowser() {
  const ada = browser();
  await signIn(ada);
  return ada;
}

/** Ada, who is signed in here, pays. */
async function pays(who, { title = 'noisefloor', country = 'US' } = {}) {
  const { body } = await who.call('/api/checkout', { title, number: ADA });
  stripe.pay(body.id, { country });
  await stripe.send('checkout.session.completed', body.id);
  return body.id;
}

/** A page for a typed address, not paid yet. */
async function typedPage(who, address = 'sam@example.com') {
  const answer = await who.call('/api/checkout', { title: 'noisefloor', address, form: FORM, keep: false });
  assert.ok(answer.body.id, answer.text);
  return answer.body.id;
}

function assertTicket(body, folder = 'noisefloor') {
  const ends = (Math.floor(clock / DAY) + 2) * 86_400;
  assert.equal(body.ends, ends);
  assert.equal(body.files, `http://files.csarko.localhost:${new URL(local.origin).port}/${folder}/`);
  assert.match(body.ticket, /^Policy=[^&]+&Signature=[^&]+&Key-Pair-Id=[^&]+&Hash-Algorithm=SHA256$/);
}

route('open: owner, not owner, refunded, signed out', async () => {
  const nobody = await open(browser());
  assert.deepEqual(answered(nobody), [401, { error: 'signed-out' }]);
  assert.deepEqual(nobody.cookies, []);
  assert.deepEqual(answered(await owned(browser())), [401, { error: 'signed-out' }]);

  const ada = await adaBrowser();
  const none = await open(ada);
  assert.deepEqual(without(none), { state: 'not-owned' });
  assert.equal(typeof none.body.n, 'number');
  assert.deepEqual(answered(await owned(ada)), [200, { titles: [] }]);
  assert.equal(none.headers['access-control-allow-origin'], games());

  const id = await pays(ada);
  const mine = await open(ada);
  assert.deepEqual(without(mine), { state: 'owned', started: false });
  assert.equal(mine.body.n, (await local.store.get('people', ADA)).n);
  assert.ok(mine.body.n > none.body.n);
  assert.deepEqual(answered(await owned(ada)), [200, { titles: ['noisefloor'] }]);

  const refunded = await local.orders.refund({ number: ADA, holds: [] }, id);
  assert.equal(refunded.state, 'refunded');
  assert.deepEqual(without(await open(ada)), { state: 'not-owned' });
  assert.deepEqual(answered(await owned(ada)), [200, { titles: [] }]);

  assert.equal((await open(ada, {}, 'nothing')).status, 404);
  assert.equal((await ada.call('/api/open', { title: 'noisefloor' })).status, 403);
  await ada.call('/api/signout', {});
  assert.deepEqual(answered(await open(ada)), [401, { error: 'signed-out' }]);
});

route('fresh reads Stripe again, plain open does not within a day', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  await open(ada, { start: true });
  stripe.refund(id);
  stripe.calls.length = 0;
  assert.equal((await open(ada)).body.state, 'owned');
  assert.equal((await owned(ada)).body.titles.length, 1);
  assert.equal(stripe.calls.length, 0);
  // A row that was read in the last 30 seconds answers for itself.
  clock += 30_000;
  assert.equal((await open(ada, { fresh: true })).body.state, 'owned');
  assert.equal(stripe.calls.length, 0);
  clock += 1;
  assert.equal((await open(ada, { fresh: true })).body.state, 'not-owned');
  assert.ok(stripe.calls.length > 0);

  await emptied();
  const again = await adaBrowser();
  stripe.refund(await pays(again));
  clock += DAY + 1000;
  assert.equal((await open(again)).body.state, 'not-owned');
});

route('bought and not started: started is false, no ticket is in the answer, also with fresh, and the order has no '
  + 'startedAt', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  for (const more of [{}, { fresh: true }, { start: false }, { start: 'true' }, { start: 1 }]) {
    const answer = await open(ada, more);
    assert.deepEqual(without(answer), { state: 'owned', started: false }, JSON.stringify(more));
  }
  assert.equal((await orderRow(id)).startedAt, null);
});

route('with start: true: startedAt is on the order, and the answer has started and a ticket; from then on every open has '
  + 'them, on another device too', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  const first = await open(ada, { start: true });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.state, 'owned');
  assert.equal(first.body.started, true);
  assert.deepEqual(Object.keys(first.body).sort(), ['ends', 'files', 'n', 'started', 'state', 'ticket']);
  assertTicket(first.body);
  assert.deepEqual((await orderRow(id)).startedAt, new Date(clock));
  const startedAt = clock;
  clock += 1000;
  for (const who of [ada, await adaBrowser()]) {
    for (const more of [{}, { start: true }, { fresh: true }]) {
      const answer = await open(who, more);
      assert.equal(answer.body.started, true);
      assert.equal(answer.body.ticket, first.body.ticket);
    }
  }
  assert.deepEqual((await orderRow(id)).startedAt, new Date(startedAt));
});

route('a start that was stored is answered with its ticket, also where the database\'s answer to the write got lost, '
  + 'or nothing is read after it', async () => {
  for (const after of ['the write\'s answer', 'every later read']) {
    await emptied();
    const ada = await adaBrowser();
    const id = await pays(ada);
    await open(ada);
    const { run, get } = local.store;
    let stored = false;
    local.store.run = async (fn) => {
      const result = await run(fn);
      if (stored || !(await get.call(local.store, 'orders', id)).startedAt) return result;
      stored = true;
      if (after === 'the write\'s answer') throw new TypeError('the database did not answer');
      return result;
    };
    local.store.get = async (name, ...rest) => {
      if (stored && after === 'every later read' && name === 'people') throw new TypeError('the database did not answer');
      return get.call(local.store, name, ...rest);
    };
    let answer;
    try {
      answer = await open(ada, { start: true });
    } finally {
      Object.assign(local.store, { run, get });
    }
    assert.equal(answer.body.started, true, `${after}: ${answer.text}`);
    assertTicket(answer.body);
  }
});

route('the start is stored once where its transaction runs again', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  await open(ada);
  const again = runsAgain(local.store);
  try {
    const answer = await open(ada, { start: true });
    assert.equal(answer.body.started, true);
    assertTicket(answer.body);
  } finally {
    again.undo();
  }
  assert.deepEqual((await orderRow(id)).startedAt, new Date(clock));
});

route('start: true for a title that is not owned or was refunded: not-owned, and nothing is stored', async () => {
  const ada = await adaBrowser();
  assert.deepEqual(without(await open(ada, { start: true })), { state: 'not-owned' });
  assert.deepEqual(await rows('orders'), []);

  const id = await pays(ada);
  await local.orders.refund({ number: ADA, holds: [] }, id);
  const before = await storedOrders();
  assert.deepEqual(without(await open(ada, { start: true })), { state: 'not-owned' });
  assert.equal(await storedOrders(), before);
});

route('a refund that is faster than the start: not-owned, no ticket and no startedAt', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  const { enter } = local.orders;
  local.orders.enter = async (viewer, title) => {
    await local.orders.refund(viewer, id);
    return enter(viewer, title);
  };
  try {
    assert.deepEqual(without(await open(ada, { start: true })), { state: 'not-owned' });
  } finally {
    local.orders.enter = enter;
  }
  assert.equal((await orderRow(id)).startedAt, null);
});

route('the database down: start: true gives no ticket for a purchase whose start is not stored yet', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  await open(ada);
  const { run } = local.store;
  local.store.run = async () => STOP();
  try {
    assert.deepEqual(answered(await open(ada, { start: true })), [500, { error: 'trouble' }]);
  } finally {
    local.store.run = run;
  }
  assert.equal((await orderRow(id)).startedAt, null);
});

route('offer, bought, me, owned and a sign-in never start anything', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  await ada.call('/api/offer', { title: 'noisefloor' });
  await ada.call('/api/bought', { id });
  await ada.call('/api/bought', { title: 'noisefloor' });
  await ada.call('/api/me', {});
  await titleCall(ada, '/api/owned', { start: true });
  await signIn(browser(), { goal: 'have', title: 'noisefloor' });
  await signIn(ada);
  assert.equal((await orderRow(id)).startedAt, null);
});

route('two payments for the title, one of them started: started is true at every open', async () => {
  const ada = await adaBrowser();
  const id = await pays(ada);
  const row = await orderRow(id);
  // The other one is the older, which would be the one taken if neither were started.
  await local.store.set('orders', 'cs_older', { ...row, paidAt: new Date(row.paidAt - 1000), startedAt: null });
  await local.store.set('orders', id, { ...row, startedAt: new Date(clock) });
  for (const more of [{}, { start: true }, {}]) {
    const answer = await open(ada, more);
    assert.equal(answer.body.started, true);
    assertTicket(answer.body);
  }
  assert.equal((await orderRow('cs_older')).startedAt, null);
});

route('a browser that only paid: owned for that title and not for another of the same account; not-owned while its '
  + 'payment is missing, and owned at the first open after it', async () => {
  const ada = await adaBrowser();
  await pays(ada, { title: 'sample' });

  const other = browser();
  const id = await typedPage(other, 'ada@example.com');
  assert.deepEqual(without(await open(other)), { state: 'not-owned' });
  assert.deepEqual(answered(await owned(other)), [200, { titles: [] }]);
  stripe.pay(id);
  const answer = await open(other);
  assert.deepEqual(without(answer), { state: 'owned', started: false });
  assert.equal(typeof answer.body.n, 'number');
  assert.deepEqual(without(await open(other, {}, 'sample')), { state: 'not-owned' });
  assert.deepEqual((await owned(other)).body, { titles: ['noisefloor'] });
  const started = await open(other, { start: true });
  assert.equal(started.body.started, true);
  assertTicket(started.body);
});

route('Stripe down: an owner still gets a ticket', async () => {
  const ada = await adaBrowser();
  await pays(ada);
  stripe.mood = 'down';
  clock += DAY + 1000;
  const first = await open(ada, { start: true });
  assert.equal(first.body.started, true);
  assertTicket(first.body);
  assertTicket((await open(ada, { fresh: true })).body);
});

route('no answer to a title sets or renews a cookie, or holds an email or a number; it clears cookies only for strays, '
  + 'and for an ended sign-in only when asked with again: true', async () => {
  const ada = browser();
  await signIn(ada, { keep: true });
  await pays(ada);
  // Long enough that a page call would renew the session.
  clock += 2 * DAY;
  const answers = [await open(ada), await open(ada, { start: true }), await open(ada, { fresh: true }), await owned(ada),
    await open(ada, {}, 'sample')];
  for (const answer of answers) {
    assert.equal(answer.status, 200, answer.text);
    assert.deepEqual(answer.cookies, []);
    assert.ok(!answer.text.includes('@'));
    assert.ok(!answer.text.includes(ADA));
  }

  const stray = await open(browser(), {}, 'noisefloor');
  assert.deepEqual(stray.cookies, []);
  const two = await titleCall(browser(), '/api/open', { title: 'noisefloor' }, { cookie: '__session=a; __session=b' });
  assert.deepEqual(answered(two), [409, { error: 'again' }]);
  assert.ok(two.cookies.length > 0);
  assert.ok(two.cookies.every((line) => line.startsWith('__session=;') && line.includes('Domain=')));

  await local.store.remove('sessions', idOf(ada.cookie('__session')));
  for (const path of ['/api/open', '/api/owned']) {
    const answer = await titleCall(ada, path, { title: 'noisefloor' });
    assert.deepEqual(answered(answer), [401, { error: 'signed-out' }]);
    assert.deepEqual(answer.cookies, []);
  }
  const again = await open(ada, { again: true });
  assert.deepEqual(answered(again), [401, { error: 'signed-out' }]);
  assert.ok(again.cookies.some((line) => line.startsWith('__session=;')));
  assert.ok(again.cookies.some((line) => line.startsWith('cs_account_local=;')));
});

route('the ticket opens the paid files of the local copy', async () => {
  const ada = await adaBrowser();
  await pays(ada, { title: 'sample' });
  const { files, ticket } = (await open(ada, { start: true }, 'sample')).body;
  const url = new URL(`${files}r1/two.txt?${ticket}`);
  const answer = await send(`http://127.0.0.1:${url.port}${url.pathname}${url.search}`,
    { headers: { host: url.host, origin: games() } });
  assert.equal(answer.status, 200);
  assert.equal(answer.text, await readFile(new URL('../sample/paid/r1/two.txt', import.meta.url), 'utf8'));
});

test('a copy without the files\' settings stores no start it cannot give a ticket for', async (t) => {
  const bare = await startLocal({ port: await freePort(), now, keys: { files: null } });
  t.after(() => bare.close());
  const ada = createBrowser(bare.origin);
  await signIn(ada);
  const { body } = await ada.call('/api/checkout', { title: 'noisefloor', number: ADA });
  bare.fakes.stripe.pay(body.id);
  await bare.fakes.stripe.send('checkout.session.completed', body.id);
  const from = { origin: `http://games.csarko.localhost:${new URL(bare.origin).port}` };
  const plain = await ada.call('/api/open', { title: 'noisefloor' }, { headers: from });
  assert.equal(plain.body.started, false);
  const started = await ada.call('/api/open', { title: 'noisefloor', start: true }, { headers: from });
  assert.deepEqual(answered(started), [503, { error: 'trouble' }]);
  assert.equal((await bare.store.get('orders', body.id)).startedAt, null);
});
