// The accounts: their numbers, the counter, the letter, and what is stored.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { accountNumber, createPeople, letterOf, nextCounter } from '../src/people.mjs';
import { createMemoryStore } from '../src/store.mjs';

const ADA = '100000000000000000001';
const CLEO = '000001.0123456789abcdef0123456789abcdef.0001';
const NUMBER = 'xrpk-wgnb-nd9m-vywd';
const FIELDS = { provider: 'google', sub: ADA, email: 'ada@example.com', country: 'US', terms: 'draft', record: true };
const identity = createHash('sha256').update(`google:${ADA}`).digest('hex');

let clock;
let store;
let people;
const now = () => clock;
const create = (fields) => store.run((t) => people.create(fields, t));
const rows = async (name) => {
  const found = [];
  await store.each(name, (row) => found.push(row));
  return found;
};

beforeEach(() => {
  clock = Date.UTC(2027, 0, 1);
  store = createMemoryStore();
  people = createPeople({ store, now });
});

test('the number is 80 bits of SHA-256 of the provider and its ID, grouped by four', () => {
  assert.equal(accountNumber('google', ADA), NUMBER);
  assert.equal(accountNumber('apple', CLEO), '2q1f-ma3n-dpmr-kkp7');
  assert.notEqual(accountNumber('apple', ADA), NUMBER);
});

test('the counter goes up by one, and is never behind the clock', () => {
  assert.equal(nextCounter(5, 1e12), 1e9);
  assert.equal(nextCounter(2e9, 1e12), 2e9 + 1);
  assert.equal(nextCounter(0, 1999), 1);
});

test("the letter is the address's first letter or digit, or a dash", () => {
  for (const [email, letter] of [
    ['ada@example.com', 'A'], ['Zed@example.com', 'Z'], ['_.9lives@example.com', '9'],
    ['édith@example.com', 'D'], ['__@--.--', '-'], ['', '-'], [null, '-'],
  ]) {
    assert.equal(letterOf({ email }), letter, String(email));
  }
});

test('a new person is written with the way to sign in, and the ID itself nowhere', async () => {
  const made = await create(FIELDS);
  const at = new Date(clock);
  const person = {
    provider: 'google', email: 'ada@example.com', country: 'US', terms: 'draft', termsAt: at,
    record: true, recordAt: at, n: clock / 1000, createdAt: at,
  };
  assert.deepEqual(made, { ...person, number: NUMBER });
  assert.deepEqual(await store.get('people', NUMBER), person);
  assert.deepEqual(await store.get('identities', identity), { person: NUMBER, provider: 'google', at });
  assert.deepEqual(await people.find('google', ADA), made);
  assert.doesNotMatch(JSON.stringify([await rows('people'), await rows('identities')]), new RegExp(ADA));
});

test('a way to sign in is removed only when it is older than asked', async () => {
  await create(FIELDS);
  const remove = (before) => store.removeWhere('identities', 'person', NUMBER, { before: new Date(before) });
  assert.equal(await remove(clock - 1), 0);
  assert.equal((await rows('identities')).length, 1);
  assert.equal(await remove(clock + 1), 1);
  assert.deepEqual(await rows('identities'), []);
});

test('an unknown person is not found', async () => {
  await create(FIELDS);
  assert.equal(await people.find('apple', ADA), null);
  assert.equal(await people.find('google', CLEO), null);
  await store.remove('people', NUMBER);
  assert.equal(await people.find('google', ADA), null);
});

test('somebody who is there already is left as they are', async () => {
  const first = await create(FIELDS);
  clock += 60_000;
  assert.deepEqual(await create({ ...FIELDS, email: 'other@example.com', country: 'DE', record: false }), first);
  assert.equal((await rows('people')).length, 1);
});

test('two calls at once make one person', async () => {
  const [one, two] = await Promise.all([create(FIELDS), create({ ...FIELDS, country: 'DE' })]);
  assert.deepEqual(one, two);
  assert.equal((await rows('people')).length, 1);
});

test('a change always moves the counter on', async () => {
  const made = await create(FIELDS);
  const changed = await people.touch(NUMBER, { email: null });
  assert.deepEqual(changed, { ...made, email: null, n: made.n + 1 });
  clock += 60_000;
  assert.equal((await people.touch(NUMBER, {})).n, clock / 1000);
  assert.equal((await store.get('people', NUMBER)).n, clock / 1000);
});

test('a change to nobody writes nothing', async () => {
  assert.equal(await people.touch(NUMBER, { email: null }), null);
  assert.deepEqual(await rows('people'), []);
});
