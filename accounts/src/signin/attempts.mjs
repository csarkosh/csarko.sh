/**
 * attempts.mjs: the sign-ins under way, from the start until the page has its session. An attempt
 * is answered once and used once. Of the two values that tell which browser is which, the one the
 * starting page kept and the one the way back was given, the store holds only the hashes.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const TO_ANSWER = 10 * 60 * 1000;
const TO_FINISH = 60 * 60 * 1000;
const MOST_TRIES = 5;
const ID = /^[0-9a-f]{64}$/;
const VALUE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes in base64url

export const isValue = (text) => typeof text === 'string' && VALUE.test(text);
export const hashOf = (text) => createHash('sha256').update(text).digest('base64url');

// Both hashes are 43 characters: `hash` was checked, or made here, before it was stored.
const matches = (text, hash) => isValue(text) && timingSafeEqual(Buffer.from(hashOf(text)), Buffer.from(hash));

export function createAttempts({ store, now = Date.now, random = randomBytes }) {
  const newValue = () => random(32).toString('base64url');
  // How often each attempt under way was taken to its provider, in this running copy of the service.
  // By the hash of its ID, which is a string of its own: the ID can be a view that keeps the whole
  // address it was cut from.
  const tries = new Map();

  // Null when there is no such attempt or it has ended. `from` is the store, or a transaction.
  async function read(id, from = store) {
    if (typeof id !== 'string' || !ID.test(id)) return null;
    const attempt = await from.get('attempts', id);
    return attempt && attempt.endsAt.getTime() > now() ? attempt : null;
  }

  // Whether this provider may answer the attempt now. A used one names no provider.
  const awaits = (attempt, provider) => attempt?.provider === provider && !attempt.who;

  // The attempt, when this provider may answer it now.
  async function awaiting(id, provider) {
    const attempt = await read(id);
    return awaits(attempt, provider) ? attempt : null;
  }

  return {
    read,
    awaiting,

    /** `fields` are provider, goal, keptHash, title, chapter, keep and whose. */
    async begin(fields) {
      const id = random(32).toString('hex');
      const nonce = newValue();
      const verifier = fields.provider === 'google' ? newValue() : null;
      const at = now();
      await store.set('attempts', id, { ...fields, nonce, verifier, createdAt: new Date(at), endsAt: new Date(at + TO_ANSWER) });
      return { id, nonce, verifier };
    },

    /** Counts one more try at the provider. Ask before the call, so that several at once count too. */
    mayTry(id, { endsAt }) {
      const key = hashOf(id);
      const { count } = tries.get(key) ?? { count: 0 };
      if (count === MOST_TRIES) return false;
      if (count === 0) {
        for (const [each, held] of tries) if (held.endsAt.getTime() <= now()) tries.delete(each);
      }
      tries.set(key, { count: count + 1, endsAt });
      return true;
    },

    /** How many attempts have their tries held. */
    get tracked() {
      return tries.size;
    },

    /** Notes who came back. Gives the value for the browser that did, or null when it is too late. */
    async answer(id, provider, who) {
      const v = newValue();
      const vHash = hashOf(v);
      const answered = await store.run(async (t) => {
        const attempt = await read(id, t);
        // The database runs this again when its commit landed and only the answer was lost. An attempt
        // that holds this value's hash was answered by this call.
        if (attempt?.vHash === vHash) return true;
        if (!awaits(attempt, provider)) return false;
        const { nonce, verifier, ...rest } = attempt;
        t.set('attempts', id, { ...rest, who, vHash, endsAt: new Date(now() + TO_FINISH) });
        return true;
      });
      tries.delete(hashOf(id)); // answered, now or before, or over: `awaiting` lets nobody try it again
      return answered ? v : null;
    },

    /** The attempt that has been answered and whose two values these are, or null. */
    async proven(id, v, kept) {
      const attempt = await read(id);
      return attempt?.vHash && matches(v, attempt.vHash) && matches(kept, attempt.keptHash) ? attempt : null;
    },

    /** Marks an attempt used, in the transaction that has read it. */
    use(t, id, { goal, title, chapter, keptHash, vHash, endsAt }, person) {
      t.set('attempts', id, { goal, title, chapter, keptHash, vHash, person, usedAt: new Date(now()), endsAt });
    },
  };
}
