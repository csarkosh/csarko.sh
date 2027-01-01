// Titles given to an account without a payment, with the tool that gives them, over HTTP against the stand-ins.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { TITLES } from '../titles.mjs';
import { copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { giftId } from '../src/orders.mjs';
import { accountNumber } from '../src/people.mjs';
import * as giveTool from '../tools/give.mjs';
import { SUBS, createBrowser, freePort, newKept, signIn } from './helpers.mjs';

const DAY = 24 * 60 * 60 * 1000;
const ADA = accountNumber('google', SUBS.Ada);
const GAMES = ['dayhike', 'portashford', 'downbelow', 'ascentfromdarkness', 'redhunt', 'deadstorage', 'tsikna', 'noisefloor'];
// The others are free from their first minute to their last, and no purchase.
const LISTED = ['deadstorage', 'tsikna', 'noisefloor'];
let clock = Date.UTC(2027, 0, 1, 12);
let local;
before(async () => { local = await startLocal({ port: await freePort(), now: () => clock }); });
after(() => local?.close());

async function give(...args) {
  const lines = [];
  const code = await giveTool.run({ store: local.store, copy: copyOf('local'), args, print: (line) => lines.push(line), now: () => clock });
  return { code, lines };
}
const orders = () => local.store.list('orders', 'person', ADA);
const mark = (who) => Number(who.cookie('cs_account_local').split('.')[2]);

test('the tool takes an account number and titles that there are', () => {
  const fits = (...args) => giveTool.fits(copyOf('live'), args);
  assert.ok(fits(ADA, 'games'));
  assert.ok(fits(ADA, 'next-game=Next Game', 'noisefloor'));
  for (const args of [[], [ADA], ['games'], [ADA, 'nothing'], [ADA, 'store'], [ADA, 'sample'], [ADA, 'nextgame'], [ADA, 'redhunt=Other'], [ADA, 'next=']]) {
    assert.equal(fits(...args), false, args.join(' '));
  }
});

test('an account that is not there gets nothing', async () => {
  assert.deepEqual(await give(ADA, 'games'), { code: 1, lines: ['No such account here.'] });
  assert.deepEqual(await orders(), []);
});

test('every game that is sold or will be stands in the profile, once, with no price, no refund and nothing asked of Stripe', async () => {
  const ada = createBrowser(local.origin);
  await signIn(ada, 'Ada');
  assert.deepEqual((await give(ADA, 'games')).lines, TITLES.filter(({ id }) => GAMES.includes(id)).map(({ name }) => `${name}: given`));
  assert.equal((await give(ADA, 'games')).lines.filter((line) => line.endsWith('there already')).length, GAMES.length);
  assert.equal((await orders()).length, GAMES.length);

  clock += 30 * DAY;
  await signIn(ada, 'Ada');
  const { purchases } = (await ada.call('/api/me', {})).body;
  assert.deepEqual(purchases.map((entry) => entry.title), LISTED);
  for (const entry of purchases) {
    const { gift, state, paid, paidAt, refundUntil, startEnds } = entry;
    assert.ok(Date.parse(entry.givenAt) > 0, entry.title);
    assert.deepEqual({ gift, state, paid, paidAt, refundUntil, startEnds },
      { gift: true, state: 'owned', paid: null, paidAt: null, refundUntil: null, startEnds: false }, entry.title);
  }
  assert.equal((await give(ADA, 'next-game=Next Game', 'games')).lines[0], 'Next Game: given');
  const next = (await ada.call('/api/me', {})).body.purchases.find((entry) => entry.title === 'next-game');
  assert.deepEqual([next.name, next.soon, next.play], ['Next Game', true, null]);
  await local.store.remove('orders', next.order);
  const of = (id) => purchases.find((entry) => entry.title === id);
  assert.equal(of('deadstorage').soon, false);
  assert.match(of('deadstorage').play, /\/\/games\.[^/]+\/deadstorage\/$/);
  assert.match(of('tsikna').play, /\/\/games\.[^/]+\/tsikna\/$/);
  assert.match(of('noisefloor').play, /\/noisefloor\/$/);

  assert.equal((await ada.call('/api/refund', { order: of('noisefloor').order })).status, 404);
  const bought = await ada.call('/api/offer', { title: 'noisefloor' });
  assert.equal(bought.body.state, 'owned');
  assert.equal((await orders()).length, GAMES.length);
  const recorded = [];
  await local.store.each('activity', (row) => recorded.push(row.kind));
  assert.equal(recorded.includes('purchase'), false);
});

test('a gift alone brings no codes by mail to the account of an address', async () => {
  const address = 'sam@example.com';
  const sam = accountNumber('address', address);
  await local.store.set('people', sam, { ...await local.store.get('people', ADA), email: address });
  assert.equal((await give(sam, 'noisefloor')).code, 0);
  const { keptHash } = newKept();
  const sent = { provider: 'code', address, keptHash, goal: 'profile', keep: false };
  assert.equal((await createBrowser(local.origin).call('/api/start', sent)).status, 200);
  await local.idle();
  assert.equal(local.fakes.mail.mailsTo(address).length, 0);
  await local.store.remove('people', sam);
  await local.store.remove('orders', giftId('noisefloor', sam));
});

test('a gift moves the mark on, and goes with its account', async () => {
  for (const { id } of await orders()) await local.store.remove('orders', id);
  const ada = createBrowser(local.origin);
  await signIn(ada, 'Ada');
  const before = mark(ada);
  await give(ADA, 'redhunt');
  await ada.call('/api/me', {});
  assert.ok(mark(ada) > before);
  assert.equal((await orders()).length, 1);
  const { person } = (await ada.call('/api/me', {})).body;
  await signIn(ada, 'Ada');
  assert.equal((await ada.call('/api/delete', { number: person.number, since: person.since })).status, 200);
  assert.deepEqual(await orders(), []);
  const left = [];
  await local.store.each('orders', (row) => left.push(row.id));
  assert.deepEqual(left, []);
  assert.equal((await give(ADA, 'redhunt')).code, 1);
});
