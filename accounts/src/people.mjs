/**
 * people.mjs: the accounts. An account is a provider's ID, never an email address, and its number
 * is made from that ID. The ID itself is not stored.
 */

import { createHash } from 'node:crypto';

const DIGITS = '0123456789abcdefghjkmnpqrstvwxyz'; // base 32 without i, l, o and u

const sha256 = (text) => createHash('sha256').update(text).digest();

// The first 80 bits of the hash, as 16 digits of 5 bits.
export function accountNumber(provider, sub) {
  let bits = BigInt(`0x${sha256(`${provider}:${sub}`).toString('hex', 0, 10)}`);
  let digits = '';
  for (let i = 0; i < 16; i += 1) {
    digits = DIGITS[Number(bits & 31n)] + digits;
    bits >>= 5n;
  }
  return digits.match(/.{4}/g).join('-');
}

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
  const identityOf = (provider, sub) => sha256(`${provider}:${sub}`).toString('hex');

  // `from` is the store, or the transaction to read in.
  async function find(provider, sub, from = store) {
    const identity = await from.get('identities', identityOf(provider, sub));
    const person = identity && await from.get('people', identity.person);
    return person ? { ...person, number: identity.person } : null;
  }

  return {
    find: (provider, sub) => find(provider, sub),

    /** Inside a transaction that has written nothing yet. Somebody who is there already is left as they are. */
    async create({ provider, sub, email, country, terms, record }, t) {
      const known = await find(provider, sub, t);
      if (known) return known;
      const number = accountNumber(provider, sub);
      const at = now();
      const person = {
        provider, email, country, terms, termsAt: new Date(at), record, recordAt: new Date(at),
        n: nextCounter(0, at), createdAt: new Date(at), seenAt: new Date(at),
      };
      t.set('people', number, person);
      t.set('identities', identityOf(provider, sub), { person: number, provider, createdAt: new Date(at) });
      return { ...person, number };
    },

    /** Changes an account and moves its counter on. Null when there is no such account. */
    touch(number, changes) {
      return store.run(async (t) => {
        const person = await t.get('people', number);
        if (!person) return null;
        const changed = { ...person, ...changes, n: nextCounter(person.n, now()) };
        t.set('people', number, changed);
        return { ...changed, number };
      });
    },
  };
}
