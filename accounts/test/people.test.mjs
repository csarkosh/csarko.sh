// The accounts: their numbers, the ways into them, the counter, the letter, and what is stored.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { accountNumber, createPeople, isAccountNumber, letterOf, nextCounter } from '../src/people.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { atCall } from './helpers.mjs';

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
const readAgain = (person) => store.run((t) => people.readAgain(person, t));
const change = (person, changes) => store.run(async (t) => {
  const held = await people.readAgain(person, t);
  return people.change(t, held, changes);
});
const deletionOf = (number, done) => store.set('deletions', number, {
  askedAt: new Date(clock), by: 'x', done, endsAt: null,
});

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
  assert.deepEqual(joined, { ...found, n: clock / 1000 }, 'the account is as it was, with the counter moved on');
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

test('join leaves a row that is right already untouched, its time included, and moves the counter on', async () => {
  const made = await create(CLEO);
  const [[person], identities] = await everything();
  clock += 60_000;
  assert.deepEqual(await join(CLEO_NUMBER, CLEO), { ...made, n: clock / 1000 });
  assert.deepEqual(await everything(), [[{ ...person, n: clock / 1000 }], identities]);
});

test('somebody who is there already is left as they are, and signed in', async () => {
  const first = await create(CLEO);
  clock += 60_000;
  const again = { ...CLEO, email: 'cleo+x@gmail.com' };
  const made = await create(again, { country: 'DE', terms: 'draft', record: false });
  assert.deepEqual(made, { ...first, n: clock / 1000 });
  assert.equal((await rows('people')).length, 1);
});

// The one that came second is signed in to what the first made, which moves the counter on.
const madeAndJoined = (both) => both.toSorted((a, b) => a.n - b.n);

test('two creations at once make one account', async () => {
  const [made, joined] = madeAndJoined(await Promise.all([create(ADA), create(ADA, { ...FIELDS, country: 'DE' })]));
  assert.deepEqual(joined, { ...made, n: made.n + 1 });
  assert.equal((await rows('people')).length, 1);
  assert.equal((await rows('identities')).length, 1);
});

test('two creations at once with two IDs and one address make one account that both IDs lead to', async () => {
  const second = { ...CLEO, sub: OTHER_ID };
  const [made, joined] = madeAndJoined(await Promise.all([create(CLEO), create(second)]));
  assert.deepEqual(joined, { ...made, n: made.n + 1 });
  assert.equal((await rows('people')).length, 1);
  for (const sub of [CLEO_ID, OTHER_ID]) assert.equal((await people.find({ ...CLEO, sub, key: null })).number, CLEO_NUMBER);
  assert.deepEqual(await people.waysOf(CLEO_NUMBER), ['google', 'address']);
});

test('a change always moves the counter on, and writes without reading', async () => {
  const made = await create(ADA);
  const changed = await change(made, { email: null });
  assert.deepEqual(changed, { ...made, email: null, n: made.n + 1 });
  clock += 60_000;
  // A transaction that may not read any more: `change` asks for nothing.
  const next = await store.run(async (t) => {
    t.set('other', 'row', {});
    return people.change(t, changed, {});
  });
  assert.deepEqual(next, { ...changed, n: clock / 1000 });
  const { number, ...stored } = next;
  assert.deepEqual(await store.get('people', number), stored);
});

test('readAgain gives the account as it is now, and null once it is being deleted, has gone or was made '
  + 'again', async () => {
  const made = await create(ADA);
  const isNow = async (expected, why) => {
    assert.deepEqual(await readAgain(made), expected, why);
    assert.deepEqual(await people.readAgain(made), expected, why);
  };
  await isNow(made, 'as it was made');
  const changed = await change(made, { email: null });
  await isNow(changed, 'changed since');
  await deletionOf(ADA_NUMBER, false);
  await isNow(null, 'being deleted');
  await deletionOf(ADA_NUMBER, true);
  await isNow(changed, 'a deletion that is done holds nothing back');
  await store.removeWhere('identities', 'person', ADA_NUMBER);
  await store.remove('people', ADA_NUMBER);
  await isNow(null, 'gone');
  clock += 1;
  assert.equal((await create(ADA)).number, made.number);
  await isNow(null, 'made again');
});

test('while an account is being deleted, join and create give null and write nothing', async () => {
  await create(CLEO);
  await deletionOf(CLEO_NUMBER, false);
  await deletionOf(ADA_NUMBER, false); // and of one that nobody is found for
  const stored = await everything();
  clock += 60_000;
  assert.equal(await join(CLEO_NUMBER, CLEO), null);
  assert.equal(await join(CLEO_NUMBER, { ...CLEO, sub: OTHER_ID }), null);
  assert.equal(await create(CLEO), null);
  assert.equal(await create(ADA), null);
  assert.deepEqual(await everything(), stored);
});

test('a deletion that opens at any call before a join or a create is stored stops it', async () => {
  for (const [what, sign, calls] of [
    ['join', () => join(CLEO_NUMBER, CLEO), 5],
    ['create', () => create(CLEO), 4],
  ]) {
    let n = 1;
    for (; ; n += 1) {
      const at = `${what}, before call ${n}`;
      store = createMemoryStore();
      people = createPeople({ store, now });
      if (what === 'join') await create(CLEO);
      let stored;
      const spy = atCall(store, {
        at: n,
        act: async () => {
          await deletionOf(CLEO_NUMBER, false);
          stored = await everything();
        },
      });
      const given = await sign().finally(spy.undo);
      if (n > spy.calls()) break;
      assert.equal(given, null, at);
      assert.deepEqual(await everything(), stored, at);
    }
    assert.equal(n - 1, calls, what);
  }
});

test('signing in follows a new address at Google only where the account goes by the ID', async () => {
  await create(ADA);
  await create(CLEO);
  assert.equal((await join(ADA_NUMBER, { ...ADA, email: 'ada@example.net' })).email, 'ada@example.net');
  assert.equal((await store.get('people', ADA_NUMBER)).email, 'ada@example.net');
  assert.equal((await join(CLEO_NUMBER, { ...CLEO, email: 'clea@gmail.com' })).email, CLEO.email);
  assert.equal((await store.get('people', CLEO_NUMBER)).email, CLEO.email);
});

test('the person and the ways in get one and the same time', async () => {
  const ticking = createPeople({ store, now: () => (clock += 1) });
  await store.run((t) => ticking.create(CLEO, FIELDS, t));
  const [[person], identities] = await everything();
  const times = [person.createdAt, person.termsAt, person.recordAt, ...identities.map((row) => row.at)];
  assert.equal(new Set(times.map(Number)).size, 1);
});

test('a way in that is older than its account opens nothing, and join writes it anew', async () => {
  await create(CLEO);
  const stale = { person: CLEO_NUMBER, kind: 'google', at: new Date(clock - 1) };
  await store.set('identities', rowId('google', OTHER_ID), stale);
  const second = { ...CLEO, sub: OTHER_ID };
  assert.equal(await people.find({ ...second, key: null }), null);
  // The address still leads there, and signing in with it makes the ID's row the account's own.
  assert.equal((await people.find(second)).number, CLEO_NUMBER);
  clock += 60_000;
  await join(CLEO_NUMBER, second);
  assert.deepEqual(await store.get('identities', rowId('google', OTHER_ID)), { ...stale, at: new Date(clock) });
  assert.equal((await people.find({ ...second, key: null })).number, CLEO_NUMBER);
});

test('a way in or an account without its time is not older', async () => {
  const way = rowId('google', ADA_ID);
  for (const [at, createdAt] of [[undefined, new Date(clock)], [new Date(clock), undefined], [undefined, undefined]]) {
    await store.set('people', ADA_NUMBER, { email: null, n: 1, ...(createdAt && { createdAt }) });
    await store.set('identities', way, { person: ADA_NUMBER, kind: 'google', ...(at && { at }) });
    const stored = await store.get('identities', way);
    assert.equal((await people.find(ADA)).number, ADA_NUMBER);
    assert.equal((await join(ADA_NUMBER, ADA)).number, ADA_NUMBER);
    assert.deepEqual(await store.get('identities', way), stored);
  }
});

test('an account number has the shape that accountNumber gives, and nothing else has', () => {
  for (let i = 0; i < 500; i += 1) assert.ok(isAccountNumber(accountNumber('google', String(i))), String(i));
  assert.ok(isAccountNumber(ADA_NUMBER));
  for (const text of [
    '', ADA_NUMBER.toUpperCase(), ADA_NUMBER.replaceAll('-', ''), `${ADA_NUMBER}-abcd`, `${ADA_NUMBER}.record`,
    `${ADA_NUMBER}\n`, `a/${ADA_NUMBER}`, 'xrpk-wgnb-nd9m-vywi', 'xrpk-wgnb-nd9m-vywl', 'xrpk-wgnb-nd9m-vywo',
    'xrpk-wgnb-nd9m-vywu', 'xrpk-wgnb-nd9m', null, undefined, 5, [ADA_NUMBER],
  ]) {
    assert.equal(isAccountNumber(text), false, JSON.stringify(text));
  }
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
  const made = await create(ADA);
  const meanwhile = goesMeanwhile(ADA_NUMBER);
  const overtaken = createPeople({ store: meanwhile, now });
  const changed = await meanwhile.run(async (t) => {
    const person = await overtaken.readAgain(made, t);
    return person && overtaken.change(t, person, { email: null });
  });
  assert.equal(changed, null);
  assert.deepEqual(await everything(), [[], []]);
});
