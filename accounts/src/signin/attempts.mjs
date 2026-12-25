/**
 * attempts.mjs: the sign-ins under way, from the start until the page has its session. An attempt
 * is answered once and used once. Of the two values that tell which browser is which, the one the
 * starting page kept and the one the way back was given, the store holds only the hashes.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const TO_ANSWER = 10 * 60 * 1000;
const TO_FINISH = 60 * 60 * 1000;
const ID = /^[0-9a-f]{64}$/;
const VALUE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes in base64url

export const isValue = (text) => typeof text === 'string' && VALUE.test(text);
export const hashOf = (text) => createHash('sha256').update(text).digest('base64url');

// Both hashes are 43 characters: `hash` was checked, or made here, before it was stored.
const matches = (text, hash) => isValue(text) && timingSafeEqual(Buffer.from(hashOf(text)), Buffer.from(hash));

export function createAttempts({ store, now = Date.now, random = randomBytes }) {
  const newValue = () => random(32).toString('base64url');

  // Null when there is no such attempt or it has ended. `from` is the store, or a transaction.
  async function read(id, from = store) {
    if (typeof id !== 'string' || !ID.test(id)) return null;
    const attempt = await from.get('attempts', id);
    return attempt && attempt.endsAt.getTime() > now() ? attempt : null;
  }

  // The attempt, when this provider may answer it now. A used one names no provider.
  async function awaiting(id, provider, from) {
    const attempt = await read(id, from);
    return attempt?.provider === provider && !attempt.who ? attempt : null;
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

    /** Notes who came back. Gives the value for the browser that did, or null when it is too late. */
    async answer(id, provider, who) {
      const v = newValue();
      const answered = await store.run(async (t) => {
        const attempt = await awaiting(id, provider, t);
        if (!attempt) return false;
        const { nonce, verifier, ...rest } = attempt;
        t.set('attempts', id, { ...rest, who, vHash: hashOf(v), endsAt: new Date(now() + TO_FINISH) });
        return true;
      });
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
