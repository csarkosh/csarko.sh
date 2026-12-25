/**
 * sessions.mjs: who is signed in. A session is a row named by the SHA-256 of a token; the token
 * itself is only in the person's cookie.
 */

import { createHash, randomBytes } from 'node:crypto';
import {
  KEPT_SECONDS, SESSION_COOKIE, clearHint, clearSession, clearStraySessions, readCookies,
} from './cookies.mjs';
import { Refusal } from './http.mjs';

const DAY = 24 * 60 * 60 * 1000;
const KEPT = KEPT_SECONDS * 1000;
const NOT_KEPT = 2 * DAY;
const RENEW_AFTER = DAY;
const FRESH_FOR = 10 * 60 * 1000; // how long a sign-in counts as just done

const idOf = (token) => createHash('sha256').update(token).digest('hex');

export function createSessions({ store, now = Date.now, random = randomBytes }) {
  const ended = (doc) => doc.endsAt.getTime() <= now();
  const renewedLately = (doc) => now() - doc.renewedAt.getTime() < RENEW_AFTER;

  // Writes into a session only while it is still running, so that an ended one is never brought
  // back, and keeps what another request has just written. `changesFor` gives null to leave it.
  async function change(session, id, changesFor) {
    const changes = await store.run(async (t) => {
      const doc = await t.get('sessions', id);
      if (!doc || ended(doc)) return null;
      const wanted = changesFor(doc);
      if (wanted) t.set('sessions', id, { ...doc, ...wanted });
      return wanted;
    });
    Object.assign(session, changes);
    return Boolean(changes);
  }

  return {
    async start(person, { keep }) {
      const token = random(32).toString('base64url');
      const at = now();
      const doc = {
        person,
        keep: Boolean(keep),
        at: new Date(at),
        endsAt: new Date(at + (keep ? KEPT : NOT_KEPT)),
        renewedAt: new Date(at),
        freshAt: new Date(at),
      };
      const id = idOf(token);
      await store.set('sessions', id, doc);
      return { token, session: { id, ...doc } };
    },

    async read(token) {
      const id = idOf(token);
      const doc = await store.get('sessions', id);
      return doc && !ended(doc) ? { id, ...doc } : null;
    },

    /** True when the end has moved, and the cookie is to be sent again. */
    async renew(session, token) {
      // Asked of what was read first, so that an ordinary request costs no transaction.
      if (!session.keep || renewedLately(session)) return false;
      return change(session, idOf(token), (doc) => (
        renewedLately(doc) ? null : { endsAt: new Date(now() + KEPT), renewedAt: new Date(now()) }
      ));
    },

    async freshen(session) {
      await change(session, session.id, () => ({ freshAt: new Date(now()) }));
    },

    isFresh(session) {
      return now() - session.freshAt.getTime() < FRESH_FOR;
    },

    async end(token) {
      await store.remove('sessions', idOf(token));
    },

    async endAll(person) {
      await store.removeWhere('sessions', 'person', person);
    },
  };
}

/** For createApp: who the request's session cookie stands for, or null when it brought none. */
export function readPerson({ copy, sessions, store }) {
  return async (req, path) => {
    const tokens = readCookies(req.headers.cookie, SESSION_COOKIE);
    if (tokens.length === 0) return null;
    // A second one was put there by another site of the domain, and nothing tells which is ours.
    if (tokens.length > 1) throw new Refusal(409, 'again', { cookies: clearStraySessions(copy, path) });

    const session = await sessions.read(tokens[0]);
    const person = session && await store.get('people', session.person);
    if (!person) {
      const cookies = [clearSession(), clearHint(copy), ...clearStraySessions(copy, path)];
      throw new Refusal(401, 'signed-out', { cookies });
    }
    return { person: { ...person, number: session.person }, session };
  };
}
