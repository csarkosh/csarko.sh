/**
 * people.mjs: the accounts and the ways into them. An account goes by its address where Google runs
 * that mailbox, and by Google's ID everywhere else. Its number is made from the one it goes by when
 * it is made, and stays. Each way in is a row named by a hash, so no ID is kept once the sign-in is
 * finished. A way in that is older than the account it leads to was made for one that has been
 * deleted, and opens nothing.
 *
 * `who` is what a finished sign-in gives: { provider, sub, email, key }, with `key` null unless the
 * address is proven. A code gives no `sub`.
 *
 * An account that a payment made has no answers yet: `country`, `terms` and `termsAt` are null and `record`
 * false until somebody has filled in the form.
 */

import { createHash } from 'node:crypto';
import { beingDeleted } from './deletions.mjs';

const DIGITS = '0123456789abcdefghjkmnpqrstvwxyz'; // base 32 without i, l, o and u
const KINDS = ['google', 'address'];

// The ways in that somebody is told of, out of the kinds of their rows: each once, in the order of KINDS.
// An address opens an account only where a purchase brings it codes, which signin/code.mjs says.
export const waysTold = (kinds) => KINDS.filter((kind) => kind !== 'address' && kinds.includes(kind));

const sha256 = (text) => createHash('sha256').update(text).digest();

// The first 80 bits of the hash, as 16 digits of 5 bits.
export function accountNumber(kind, value) {
  let bits = BigInt(`0x${sha256(`${kind}:${value}`).toString('hex', 0, 10)}`);
  let digits = '';
  for (let i = 0; i < 16; i += 1) {
    digits = DIGITS[Number(bits & 31n)] + digits;
    bits >>= 5n;
  }
  return digits.match(/.{4}/g).join('-');
}

const NUMBER = new RegExp(`^[${DIGITS}]{4}(-[${DIGITS}]{4}){3}$`);

// A string of the shape `accountNumber` gives: nothing else goes into the name of a row.
export const isAccountNumber = (text) => typeof text === 'string' && NUMBER.test(text);

// Counts the changes of an account. It never falls behind the clock, so that an account that is
// deleted and made again does not count from the start.
export function nextCounter(n, now) {
  return Math.max(n + 1, Math.floor(now / 1000));
}

// One plain letter or digit, which the hint cookie can carry as it is.
export function letterOf({ email }) {
  return email?.match(/[A-Za-z0-9]/)?.[0].toUpperCase() ?? '-';
}

export function createPeople({ store, now = Date.now }) {
  const identityOf = (kind, value) => sha256(`${kind}:${value}`).toString('hex');
  // The number a new account gets.
  const numberOf = ({ sub, key }) => (key ? accountNumber('address', key) : accountNumber('google', sub));

  // Google's ID first and the address second, so that an address that changes at Google leaves the
  // account as it is. A row of a deleted account leads to nobody. A row or an account without its time
  // is not older than the other. `from` is the store, or the transaction to read in.
  async function find({ sub, key }, from = store) {
    // Who came with a code has no ID of Google's, and goes by the address alone.
    for (const [kind, value] of [['google', sub], ['address', key]]) {
      const way = value && await from.get('identities', identityOf(kind, value));
      const person = way && await from.get('people', way.person);
      if (person && !(way.at < person.createdAt)) return { ...person, number: way.person };
    }
    return null;
  }

  // The account that was read as `person`, as it is now. Null when it has gone, is being deleted, or was
  // made again since: the new one has the same number. `from` is as for `find`.
  async function readAgain({ number, createdAt }, from = store) {
    if (await beingDeleted(number, from)) return null;
    const held = await from.get('people', number);
    return held && +held.createdAt === +createdAt ? { ...held, number } : null;
  }

  const addWay = (t, kind, value, number, at) => {
    t.set('identities', identityOf(kind, value), { person: number, kind, at: new Date(at) });
  };

  // Writes a person as `readAgain` or `find` gave it, with `changes` and the counter moved on, and gives the
  // changed one. It reads nothing, so other writes of the transaction may come before it.
  function change(t, { number, ...person }, changes) {
    const changed = { ...person, ...changes, n: nextCounter(person.n, now()) };
    t.set('people', number, changed);
    return { ...changed, number };
  }

  // The answers of the form as they are stored. `termsAt` is when the terms were agreed to, where that was before.
  const answers = ({ country, terms, record, termsAt }, at) => ({
    country, terms, termsAt: terms === null ? null : new Date(termsAt ?? at), record, recordAt: new Date(at),
  });

  /**
   * Signs `who` in to the account they were found to have: all that signing in changes on it, so that
   * each document is written once. Inside a transaction that has written nothing yet. Null, with
   * nothing written, when that is no longer the account `number`, or it is being deleted. `form`, the answers that
   * this browser gave for a purchase of this very account, becomes the account's where it has none.
   */
  async function join(number, who, t, form = null) {
    const person = await find(who, t);
    if (person?.number !== number || await beingDeleted(number, t)) return null;
    // A row that is right already is not written again, and keeps its time.
    const way = who.sub && await t.get('identities', identityOf('google', who.sub));
    if (who.sub && (way?.person !== number || way.at < person.createdAt)) addWay(t, 'google', who.sub, number, now());
    // An address can change at Google. Only an account that goes by the ID follows it: any other keeps
    // the address it was made with.
    const byId = who.sub && number === accountNumber('google', who.sub);
    return change(t, person, {
      ...(byId && { email: who.email }),
      ...(form && person.country === null && answers(form, now())),
    });
  }

  return {
    numberOf,
    find: (who) => find(who),
    readAgain,
    join,
    change,
    answers: (form) => answers(form, now()),

    /**
     * Inside a transaction that has written nothing yet. When somebody is there already, the account
     * stays as it is and they are signed in to it. Null, with nothing written, while it is being deleted.
     * `form` is null for an account that a payment made and whose form nobody has filled in.
     */
    async create(who, form, t) {
      const known = await find(who, t);
      if (known) return join(known.number, who, t, form);
      const number = numberOf(who);
      if (await beingDeleted(number, t)) return null;
      const at = now();
      const person = {
        email: who.email,
        ...answers(form ?? { country: null, terms: null, record: false }, at),
        n: nextCounter(0, at),
        createdAt: new Date(at),
      };
      t.set('people', number, person);
      if (who.sub) addWay(t, 'google', who.sub, number, at);
      if (who.key) addWay(t, 'address', who.key, number, at);
      return { ...person, number };
    },

    /** The kinds of ways into an account, each once: 'google', then 'address'. */
    async waysOf(number) {
      const ways = await store.list('identities', 'person', number);
      return KINDS.filter((kind) => ways.some((way) => way.kind === kind));
    },
  };
}
