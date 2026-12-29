/**
 * attempts.mjs: the sign-ins under way, from the start until the page has its session. An attempt
 * is answered once and used once. Of the two values that tell which browser is which, the one the
 * starting page kept and the one the way back was given, the store holds only the hashes.
 */

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readAddress } from '../address.mjs';

const TO_ANSWER = 10 * 60 * 1000;
const TO_FINISH = 60 * 60 * 1000;
const MOST_TRIES = 5;
const MOST_CODE_TRIES = 5;
const ID = /^[0-9a-f]{64}$/;
const VALUE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes in base64url

export const isValue = (text) => typeof text === 'string' && VALUE.test(text);
export const hashOf = (text) => createHash('sha256').update(text).digest('base64url');

// Both hashes are 43 characters: `hash` was checked, or made here, before it was stored.
const matches = (text, hash, fits = isValue) => fits(text) && timingSafeEqual(Buffer.from(hashOf(text)), Buffer.from(hash));
const isText = (text) => typeof text === 'string';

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

  /**
   * Writes the code attempt `row` as `id`, after the request `earlier`, `{ id, kept }`, of the browser that made
   * it, where `same` says that both ask for the same thing. With no code of its own (`fresh`) the row goes on with
   * the code of that request where it is still alive: the code keeps its end and the guesses it has left, and the
   * request that held it is left with none, answering as it did. The request that the page names remembers the one
   * that came after it, so that a page whose answer was lost still goes on from there. False where nothing was
   * written.
   */
  function follow(id, row, { id: before, kept }, same, fresh) {
    return store.run(async (t) => {
      if (await t.get('attempts', id)) return true;
      const was = await read(before, t);
      if (was?.provider !== 'code' || was.who || was.usedAt || !matches(kept, was.keptHash) || !same(was)) return false;
      if (fresh) {
        t.set('attempts', id, row);
        t.set('attempts', before, { ...was, next: id });
        return true;
      }
      const after = was.next ? await read(was.next, t) : null;
      const [from, holder] = after ? [was.next, after] : [before, was];
      if (holder.who || holder.usedAt) return false;
      const codeEnds = holder.codeEnds ?? holder.endsAt;
      if (codeEnds.getTime() <= now()) return false;
      t.set('attempts', id, {
        ...row, email: holder.email, hash: holder.hash, salt: holder.salt ?? from, codeEnds,
        spent: (holder.spent ?? 0) + (holder.tries?.length ?? 0),
      });
      if (after) t.set('attempts', from, { ...holder, spent: MOST_CODE_TRIES });
      t.set('attempts', before, { ...was, next: id, ...(!after && { spent: MOST_CODE_TRIES }) });
      return true;
    });
  }

  return {
    read,
    awaiting,

    /**
     * `fields` are provider, goal, keptHash, title, chapter, keep and whose; for a code also `email`, the address
     * it went to. `code` is null for one that no mail was sent for: a random value stands where its hash would,
     * which no six digits can match. `earlier` and `same` are those of `follow`, for a code asked for again.
     */
    async begin(fields, code = null, { earlier = null, same } = {}) {
      const id = random(32).toString('hex');
      const nonce = newValue();
      const verifier = fields.provider === 'google' ? newValue() : null;
      const at = now();
      const row = {
        ...fields, nonce, verifier, createdAt: new Date(at), endsAt: new Date(at + TO_ANSWER),
        // With the id, so that one hash says nothing about another attempt.
        ...(fields.provider === 'code' && { hash: code === null ? newValue() : hashOf(`${id}:${code}`) }),
      };
      const followed = earlier && await follow(id, row, earlier, same, code !== null);
      if (!followed) await store.set('attempts', id, row);
      return { id, nonce, verifier };
    },

    /**
     * One try at the code of the attempt `id`, by the browser that asked for it. The try is counted in the
     * transaction that reads the row, before anything is compared, so that many at once get no more of them.
     * `{ v }`, the second value for the browser, when it is the code; 'code' when it is not; else 'late'.
     */
    async tryCode(id, kept, code) {
      const v = newValue();
      const vHash = hashOf(v);
      const mine = randomUUID();
      return store.run(async (t) => {
        const attempt = await read(id, t);
        // This very try, found again after its commit landed and only the answer was lost.
        if (attempt?.vHash === vHash) return { v };
        if (attempt?.tries?.includes(mine) && !attempt.who) return 'code';
        if (attempt?.provider !== 'code' || attempt.who || attempt.usedAt || !matches(kept, attempt.keptHash)) return 'late';
        const tries = [...attempt.tries ?? [], mine];
        if (tries.length > MOST_CODE_TRIES) return 'late';
        const { hash, salt, codeEnds, spent, next, nonce, verifier, ...rest } = attempt;
        // A code that was gone on with has the end and the guesses of the request that it was mailed for.
        const alive = (spent ?? 0) + tries.length <= MOST_CODE_TRIES && !(codeEnds && codeEnds.getTime() <= now());
        if (!alive || !matches(`${salt ?? id}:${code}`, hash, isText)) {
          t.set('attempts', id, { ...attempt, tries });
          return 'code';
        }
        const who = { provider: 'code', sub: null, email: attempt.email, key: readAddress(attempt.email).key };
        t.set('attempts', id, { ...rest, tries, who, vHash, endsAt: new Date(now() + TO_FINISH) });
        return { v };
      });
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
