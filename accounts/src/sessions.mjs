/**
 * sessions.mjs: who is signed in. A session is a row named by the SHA-256 of a token; the token
 * itself is only in the person's cookie. Every sign-in makes a new one. A row holds `before`, the
 * session it replaces, until it is first read: the old value goes on until then and ends with that
 * read, so that an answer that got lost signs nobody out.
 */

import { createHash, randomBytes } from 'node:crypto';
import { KEPT_SECONDS, SESSION_COOKIE, clearAll, clearStraySessions, readCookies } from './cookies.mjs';
import { Refusal } from './http.mjs';

const DAY = 24 * 60 * 60 * 1000;
const KEPT = KEPT_SECONDS * 1000;
const NOT_KEPT = 2 * DAY;
const RENEW_AFTER = DAY;
const FRESH_FOR = 10 * 60 * 1000; // how long a sign-in counts as just done

export const idOf = (token) => createHash('sha256').update(token).digest('hex');

export function createSessions({ store, now = Date.now, random = randomBytes }) {
  const ended = (doc) => doc.endsAt.getTime() <= now();
  const renewedLately = (doc) => now() - doc.renewedAt.getTime() < RENEW_AFTER;

  // The first read of a new value ends the one it replaces, in one step with forgetting which that was.
  function takeOver(id) {
    return store.run(async (t) => {
      const doc = await t.get('sessions', id);
      if (!doc || ended(doc)) return null;
      const { before, ...rest } = doc;
      if (before) {
        t.remove('sessions', before);
        t.set('sessions', id, rest);
      }
      return { id, ...rest };
    });
  }

  return {
    /**
     * `how` the person signed in. `from` is the id of the session that the new one replaces. `to` is the
     * store, or a transaction.
     */
    async start(person, { how, keep, from = null }, to = store) {
      const token = random(32).toString('base64url');
      const at = now();
      const doc = {
        person,
        how,
        keep: Boolean(keep),
        at: new Date(at),
        endsAt: new Date(at + (keep ? KEPT : NOT_KEPT)),
        renewedAt: new Date(at),
        ...(from && { before: from }),
      };
      const id = idOf(token);
      await to.set('sessions', id, doc);
      return { token, session: { id, ...doc } };
    },

    async read(token) {
      const id = idOf(token);
      const doc = await store.get('sessions', id);
      if (!doc || ended(doc)) return null;
      return doc.before ? takeOver(id) : { id, ...doc };
    },

    /** True when the end has moved, and the cookie is to be sent again. */
    async renew(session, token) {
      // Asked of what was read first, so that an ordinary request costs no transaction.
      if (!session.keep || renewedLately(session)) return false;
      const id = idOf(token);
      const changes = await store.run(async (t) => {
        const doc = await t.get('sessions', id);
        // Only while it is still running, so that an ended one is never brought back.
        if (!doc || ended(doc) || renewedLately(doc)) return null;
        const moved = { endsAt: new Date(now() + KEPT), renewedAt: new Date(now()) };
        t.set('sessions', id, { ...doc, ...moved });
        return moved;
      });
      Object.assign(session, changes);
      return Boolean(changes);
    },

    // `at` is the time of the sign-in that made the session.
    isFresh(session) {
      return now() - session.at.getTime() < FRESH_FOR;
    },

    async end(token) {
      await store.remove('sessions', idOf(token));
    },

    async endAll(person) {
      await store.removeWhere('sessions', 'person', person);
    },
  };
}

/**
 * The answer to a browser that nobody is signed in to. Only one that was asked again clears the cookies:
 * before that they may have changed while the call was on its way.
 */
export const signedOut = (copy, path, again) => new Refusal(401, 'signed-out', {
  cookies: again ? clearAll(copy, path) : [],
});

/**
 * For createApp: who the request's session cookie stands for, or null when it brought none. An
 * ended value is 401. It clears the cookies only when the caller asks `again`, because the first
 * call may have left before the value changed. Asked again without any, the mark is cleared too:
 * it can be left without a session.
 */
export function readPerson({ copy, sessions, store }) {
  return async (req, path, { again = false } = {}) => {
    const tokens = readCookies(req.headers.cookie, SESSION_COOKIE);
    if (tokens.length === 0 && !again) return null;
    // A second one was put there by another site of the domain, and nothing tells which is ours.
    if (tokens.length > 1) throw new Refusal(409, 'again', { cookies: clearStraySessions(copy, path) });

    const session = tokens.length === 1 ? await sessions.read(tokens[0]) : null;
    const person = session && await store.get('people', session.person);
    // A session that is older than its account was for one that has been deleted.
    if (!person || session.at < person.createdAt) throw signedOut(copy, path, again);
    return { person: { ...person, number: session.person }, session };
  };
}
