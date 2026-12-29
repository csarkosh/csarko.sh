// What the service reads of the switches, and how long it keeps it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS } from '../limits.mjs';
import { accountNumber } from '../src/people.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { createSwitches } from '../src/switches.mjs';
import { SUBS } from './helpers.mjs';

const ADA = accountNumber('google', SUBS.Ada);

test('the switches are asked for at most every 30 seconds', async () => {
  const store = createMemoryStore();
  let time = 0;
  const switches = createSwitches({ store, now: () => time });
  const open = {
    sales: true, eu: true, uk: true, recording: true, email: true, codes: true, people: [], down: [], limits: LIMITS, loweredAt: null,
  };
  assert.deepEqual(await switches.read(), open);
  await store.set('switches', 'main', { sales: false, people: [ADA] });
  time = 29_999;
  assert.deepEqual(await switches.read(), open);
  time = 30_000;
  assert.deepEqual(await switches.read(), { ...open, sales: false, people: [ADA] });
});

test('switches that could not be read are asked for again', async () => {
  const store = createMemoryStore();
  const get = store.get;
  store.get = async () => { throw new Error('down'); };
  const switches = createSwitches({ store, now: () => 0 });
  await assert.rejects(switches.read(), /down/);
  store.get = get;
  assert.equal((await switches.read()).sales, true);
});

test('the days on which the refund button did not work are read as `down`, none where nothing is stored', async () => {
  const store = createMemoryStore();
  assert.deepEqual((await createSwitches({ store }).read()).down, []);
  await store.set('switches', 'main', { down: ['2027-01-10'] });
  assert.deepEqual((await createSwitches({ store }).read()).down, ['2027-01-10']);
});
