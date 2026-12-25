// The accounts: their numbers, the ways into them, the counter, the letter, and what is stored.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { accountNumber, createPeople, letterOf, nextCounter } from '../src/people.mjs';
import { createMemoryStore } from '../src/store.mjs';

const ADA_ID = '100000000000000000001';
const CLEO_ID = '100000000000000000003';
const OTHER_ID = '100000000000000000009';
// Google does not run Ada's mailbox. It does run Cleo's and Dora's.
const ADA = { provider: 'google', sub: ADA_ID, email: 'ada@example.com', key: null };
const CLEO = { provider: 'google', sub: CLEO_ID, email: 'c.l.e.o@gmail.com', key: 'cleo@gmail.com' };
const DORA = { provider: 'google', sub: '100000000000000000004', email: 'dora@example.org', key: 'dora@example.org' };
const ADA_NUMBER = 'xrpk-wgnb-nd9m-vywd';
const CLEO_NUMBER = 'zbwq-t951-4qt8-rf48';
const FIELDS = { country: 'US', terms: 'draft', record: true };

const rowId = (kind, value) => createHash('sha256').update(`${kind}:${value}`).digest('hex');

let clock;
let store;
let people;
const now = () => clock;
const create = (who, fields = FIELDS) => store.run((t) => people.create(who, fields, t));
const join = (number, who) => store.run((t) => people.join(number, who, t));
const rows = async (name) => {
  const found = [];
  await store.each(name, (row) => found.push(row));
  return found;
};
const everything = () => Promise.all(['people', 'identities'].map(rows));

beforeEach(() => {
  clock = Date.UTC(2027, 0, 1);
  store = createMemoryStore();
  people = createPeople({ store, now });
});

test('the number is 80 bits of SHA-256 of the kind and its value, grouped by four', () => {
  assert.equal(accountNumber('address', 'sam@gmail.com'), 'rtge-90yn-6mn4-s4tq');
  assert.equal(accountNumber('address', 'sam@example.com'), 's2xz-new4-tq5a-1f1h');
  assert.equal(accountNumber('address', 'sam.smith@example.com'), 'txwc-6tnn-1ax1-52dt');
  assert.equal(accountNumber('address', 'kim@example.com'), 'czp6-2wby-1s76-h55g');
  assert.equal(accountNumber('google', ADA_ID), ADA_NUMBER);
  assert.equal(accountNumber('google', '100000000000000000002'), '4ebf-xr54-w67c-tzmf');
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

test('a Gmail address, or one with hd, makes the number; an address Google does not run goes by the ID', async () => {
  for (const [who, number, kinds] of [
    [CLEO, CLEO_NUMBER, ['google', 'address']],
    [DORA, 'ghar-yz51-pcy6-x82p', ['google', 'address']],
    [ADA, ADA_NUMBER, ['google']],
  ]) {
    assert.equal(people.numberOf(who), number);
    assert.equal((await create(who)).number, number);
    assert.deepEqual(await people.waysOf(number), kinds);
  }
  assert.equal((await rows('identities')).length, 5);
});

test('a new person is written with a row for each way in, and the ID itself nowhere', async () => {
  const made = await create(CLEO);
  const at = new Date(clock);
  const person = {
    email: 'c.l.e.o@gmail.com', country: 'US', terms: 'draft', termsAt: at,
    record: true, recordAt: at, n: clock / 1000, createdAt: at,
  };
  assert.deepEqual(made, { ...person, number: CLEO_NUMBER });
  assert.deepEqual(await store.get('people', CLEO_NUMBER), person);
  assert.deepEqual(await store.get('identities', rowId('google', CLEO_ID)), { person: CLEO_NUMBER, kind: 'google', at });
  assert.deepEqual(await store.get('identities', rowId('address', 'cleo@gmail.com')), { person: CLEO_NUMBER, kind: 'address', at });
  assert.deepEqual(await people.find(CLEO), made);
  assert.doesNotMatch(JSON.stringify(await everything()), new RegExp(`${CLEO_ID}|cleo@gmail`));
});

test('a way in is removed only when it is older than asked', async () => {
  await create(CLEO);
  const remove = (before) => store.removeWhere('identities', 'person', CLEO_NUMBER, { before: new Date(before) });
  assert.equal(await remove(clock - 1), 0);
  assert.equal((await rows('identities')).length, 2);
  assert.equal(await remove(clock + 1), 2);
  assert.deepEqual(await rows('identities'), []);
});

test('an unknown person is not found', async () => {
  await create(ADA);
  assert.equal(await people.find(CLEO), null);
  assert.equal(await people.find({ ...ADA, sub: OTHER_ID }), null);
  // The same address, not proven: it opens nothing.
  await create(CLEO);
  assert.equal(await people.find({ ...ADA, sub: OTHER_ID, email: CLEO.email }), null);
  await store.remove('people', ADA_NUMBER);
  assert.equal(await people.find(ADA), null);
});

test('a second ID at Google with the same proven address joins the account: both lead to it, and waysOf is ["google", "address"]', async () => {
  await create(CLEO);
  const second = { ...CLEO, sub: OTHER_ID, email: 'cleo@googlemail.com' };
  clock += 60_000;
  const found = await people.find(second);
  assert.equal(found.number, CLEO_NUMBER);
  const joined = await join(found.number, second);
  assert.deepEqual(joined, found, 'the account is as it was');
  assert.deepEqual(await store.get('identities', rowId('google', OTHER_ID)), { person: CLEO_NUMBER, kind: 'google', at: new Date(clock) });
  // Each ID by itself.
  for (const sub of [CLEO_ID, OTHER_ID]) assert.equal((await people.find({ ...CLEO, sub, key: null })).number, CLEO_NUMBER);
  assert.deepEqual(await people.waysOf(CLEO_NUMBER), ['google', 'address']);
  assert.equal((await rows('identities')).length, 3);
  assert.equal((await rows('people')).length, 1);
});

test('an address that changes at Google leaves the account as it is found, with the same number and ways', async () => {
  await create(CLEO);
  const moved = { ...CLEO, email: 'clea@gmail.com', key: 'clea@gmail.com' };
  const found = await people.find(moved);
  assert.equal(found.number, CLEO_NUMBER);
  assert.equal((await join(found.number, moved)).email, CLEO.email);
  assert.deepEqual(await people.waysOf(CLEO_NUMBER), ['google', 'address']);
  assert.equal(await people.find({ ...moved, sub: OTHER_ID }), null, 'the new address opens nothing');
  assert.equal((await people.find({ ...CLEO, sub: OTHER_ID })).number, CLEO_NUMBER, 'the old one still does');
});

test('an account that goes by the ID never gets an address as a way in', async () => {
  await create(ADA);
  const proven = { ...ADA, key: 'ada@example.com' };
  assert.equal((await people.find(proven)).number, ADA_NUMBER);
  await join(ADA_NUMBER, proven);
  assert.equal((await create(proven)).number, ADA_NUMBER);
  assert.deepEqual(await people.waysOf(ADA_NUMBER), ['google']);
  assert.equal(await store.get('identities', rowId('address', 'ada@example.com')), null);
});

test("Google's ID is looked up first, and the address second", async () => {
  await create(ADA);
  await create(CLEO);
  assert.equal((await people.find({ ...CLEO, sub: ADA_ID })).number, ADA_NUMBER);
  assert.equal((await join(ADA_NUMBER, { ...CLEO, sub: ADA_ID })).number, ADA_NUMBER);
  assert.equal(await join(CLEO_NUMBER, { ...CLEO, sub: ADA_ID }), null);
});

test('a row that leads to nobody counts as no row', async () => {
  await create({ ...ADA, sub: OTHER_ID });
  await store.remove('people', accountNumber('google', OTHER_ID));
  await create(CLEO);
  const who = { ...CLEO, sub: OTHER_ID };
  assert.equal((await people.find(who)).number, CLEO_NUMBER, "past the ID's row to the address's account");
  await join(CLEO_NUMBER, who);
  assert.equal((await store.get('identities', rowId('google', OTHER_ID))).person, CLEO_NUMBER);
});

test('join to an account that is gone, or to another, gives null and writes nothing', async () => {
  await create(ADA);
  await create(CLEO);
  let stored = await everything();
  assert.equal(await join(ADA_NUMBER, { ...CLEO, sub: OTHER_ID }), null);
  assert.equal(await join(CLEO_NUMBER, { ...ADA, sub: OTHER_ID }), null);
  assert.deepEqual(await everything(), stored);

  await store.remove('people', CLEO_NUMBER);
  stored = await everything();
  assert.equal(await join(CLEO_NUMBER, { ...CLEO, sub: OTHER_ID }), null);
  assert.equal(await join(CLEO_NUMBER, CLEO), null);
  assert.deepEqual(await everything(), stored);
});

// A deletion goes by the age of a row, so that a way in that is older than it is removed.
test('join leaves a row that is right already untouched, its time included', async () => {
  await create(CLEO);
  const stored = await everything();
  clock += 60_000;
  assert.equal((await join(CLEO_NUMBER, CLEO)).number, CLEO_NUMBER);
  assert.deepEqual(await everything(), stored);
});

test('somebody who is there already is left as they are', async () => {
  const first = await create(CLEO);
  clock += 60_000;
  const again = { ...CLEO, email: 'cleo+x@gmail.com' };
  assert.deepEqual(await create(again, { country: 'DE', terms: 'draft', record: false }), first);
  assert.equal((await rows('people')).length, 1);
});

test('two creations at once make one account', async () => {
  const [one, two] = await Promise.all([create(ADA), create(ADA, { ...FIELDS, country: 'DE' })]);
  assert.deepEqual(one, two);
  assert.equal((await rows('people')).length, 1);
  assert.equal((await rows('identities')).length, 1);
});

test('two creations at once with two IDs and one address make one account that both IDs lead to', async () => {
  const second = { ...CLEO, sub: OTHER_ID };
  const [one, two] = await Promise.all([create(CLEO), create(second)]);
  assert.deepEqual(one, two);
  assert.equal((await rows('people')).length, 1);
  for (const sub of [CLEO_ID, OTHER_ID]) assert.equal((await people.find({ ...CLEO, sub, key: null })).number, CLEO_NUMBER);
  assert.deepEqual(await people.waysOf(CLEO_NUMBER), ['google', 'address']);
});

test('a change always moves the counter on', async () => {
  const made = await create(ADA);
  const changed = await people.touch(ADA_NUMBER, { email: null });
  assert.deepEqual(changed, { ...made, email: null, n: made.n + 1 });
  clock += 60_000;
  assert.equal((await people.touch(ADA_NUMBER, {})).n, clock / 1000);
  assert.equal((await store.get('people', ADA_NUMBER)).n, clock / 1000);
});

test('a change to nobody writes nothing', async () => {
  assert.equal(await people.touch(ADA_NUMBER, { email: null }), null);
  assert.deepEqual(await rows('people'), []);
});

// The account goes after a transaction has read it and before its writes land.
const goesMeanwhile = (number) => {
  let gone = false;
  return {
    ...store,
    run: (fn) => store.run(async (t) => {
      const result = await fn(t);
      if (!gone) {
        gone = true;
        await store.removeWhere('identities', 'person', number);
        await store.remove('people', number);
      }
      return result;
    }),
  };
};

test('an account that goes while somebody joins it: null, and no way in is left', async () => {
  await create(CLEO);
  const meanwhile = goesMeanwhile(CLEO_NUMBER);
  const overtaken = createPeople({ store: meanwhile, now });
  assert.equal(await meanwhile.run((t) => overtaken.join(CLEO_NUMBER, { ...CLEO, sub: OTHER_ID }, t)), null);
  assert.deepEqual(await everything(), [[], []]);
});

test('an account that goes while it is changed: null, and it does not come back', async () => {
  await create(ADA);
  const overtaken = createPeople({ store: goesMeanwhile(ADA_NUMBER), now });
  assert.equal(await overtaken.touch(ADA_NUMBER, { email: null }), null);
  assert.deepEqual(await everything(), [[], []]);
});
