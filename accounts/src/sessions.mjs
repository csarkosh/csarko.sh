/**
 * sessions.mjs: who is signed in. A session is a row named by the SHA-256 of a token; the token
 * itself is only in the person's cookie. Every sign-in makes a new one. A row holds `before`, the
 * session it replaces, until it is first read: the old value goes on until then and ends with that
 * read, so that an answer that got lost signs nobody out. What is left of an ended value is
 * { person, next, at, endsAt }, which leads to the one that replaced it.
 *
 * A session has two halves. `person` is who is signed in, or null. `holds` are the checkouts that this
 * browser made with a typed address, paid or not, [{ order, title, at, out, paid }], and `own` is what
 * this browser has of its own: { id, letter, country, terms, termsAt, record, recordAt, n }. A session
 * that holds nothing but a checkout without a payment reads as ended at `lapsesAt`.
 *
 * No row can be found by what it holds, so a session is read against the rows of its checkouts: a hold that is
 * older than its order's `outAt` is left out, and `own.record` is off where the account that was paid for by
 * any of them, one that is left out too, has switched this browser's record off (`recordOff`, typed.mjs). That is
 * then written to the session itself, where it stays until the browser's own switch is turned on.
 */

import { createHash, randomBytes } from 'node:crypto';
import {
  KEPT_SECONDS, SESSION_COOKIE, clearAll, clearStraySessions, markFor, readCookies, sessionCookie,
} from './cookies.mjs';
import { Refusal } from './http.mjs';
import { StripeError } from './stripe.mjs';

const DAY = 24 * 60 * 60 * 1000;
const KEPT = KEPT_SECONDS * 1000;
const NOT_KEPT = 2 * DAY;
const RENEW_AFTER = DAY;
const UNPAID_FOR = 2 * 60 * 60 * 1000; // a session with nothing but a checkout that nobody has paid
const FRESH_FOR = 10 * 60 * 1000; // how long a sign-in counts as just done

export const idOf = (token) => createHash('sha256').update(token).digest('hex');

/** How long a session lasts from `time`, by "Keep me signed in". */
export const endOf = (keep, time) => new Date(time + (keep ? KEPT : NOT_KEPT));

/** What is a browser's own, with its record switched off at `time` where it was on. */
export const recordEnded = (own, time) => (own?.record ? { ...own, record: false, recordAt: new Date(time) } : own);

export const holdsOrder = (session, order) => Boolean(session?.holds?.some((hold) => hold.order === order));

export function createSessions({ store, now = Date.now, random = randomBytes }) {
  const over = (doc) => doc.endsAt.getTime() <= now();
  const lapsed = (doc) => Boolean(doc.lapsesAt) && doc.lapsesAt.getTime() <= now();
  const ended = (doc) => over(doc) || Boolean(doc.next) || lapsed(doc);
  // A row that another write may go on with: neither replaced nor past its end. A lapsed one is, because a
  // payment can bring it back.
  const running = (doc) => Boolean(doc) && !doc.next && !over(doc);
  const renewedLately = (doc) => now() - doc.renewedAt.getTime() < RENEW_AFTER;
  const newToken = () => random(32).toString('base64url');

  // The first read of a new value ends the one it replaces, in one step with forgetting which that was.
  function takeOver(id) {
    return store.run(async (t) => {
      const doc = await t.get('sessions', id);
      if (!doc || ended(doc)) return null;
      const { before, ...rest } = doc;
      if (before) {
        const old = await t.get('sessions', before);
        // Signing out everywhere and a deletion find what is left by the person.
        if (old) t.set('sessions', before, { person: old.person ?? doc.person, next: id, at: old.at, endsAt: old.endsAt });
        t.set('sessions', id, rest);
      }
      return { id, ...rest };
    });
  }

  // Removes a row, and every value that was made from it and has not been read.
  async function drop(id) {
    await store.remove('sessions', id);
    for (const each of await store.list('sessions', 'before', id)) await store.remove('sessions', each.id);
  }

  // The values that lead to `id` by `next`, all along the chain.
  async function dropLeadingTo(id) {
    for (const each of await store.list('sessions', 'next', id)) {
      await dropLeadingTo(each.id);
      await drop(each.id);
    }
  }

  // The typed checkouts of `holds`, to be read before the writes of a transaction.
  const typedOf = (t, holds) => Promise.all(holds.map(({ order }) => t.get('typed', order)));

  // `typed.session` names the newest session that holds an unfinished checkout, and `keep` the newest choice.
  function point(t, holds, typed, session, keep, also = null) {
    holds.forEach(({ order }, i) => {
      const row = typed[i];
      if (row && (row.session || order === also)) t.set('typed', order, { ...row, session, keep });
    });
  }

  // The session as it holds now. Null stays null.
  async function dress(session) {
    if (!session?.holds?.length) return session;
    const holds = [];
    let off = false;
    for (const hold of session.holds) {
      // Asked of every checkout, one that is gone too: only the browser's own switch turns its record on again.
      if (session.own?.record && !off) off = Boolean((await store.get('typed', hold.order))?.recordOff);
      const order = await store.get('orders', hold.order);
      if (order?.outAt && hold.at <= order.outAt) continue;
      holds.push(hold);
    }
    return { ...session, holds, ...(off && { own: { ...session.own, record: false } }) };
  }

  // What a row of its checkouts says of the record is the session's own from now on. Both are read again: the
  // browser's own switch may have been turned on meanwhile.
  function keepOff(id) {
    return store.run(async (t) => {
      const doc = await t.get('sessions', id);
      if (!doc?.own?.record) return;
      const typed = await typedOf(t, doc.holds ?? []);
      if (typed.some((row) => row?.recordOff)) t.set('sessions', id, { ...doc, own: recordEnded(doc.own, now()) });
    });
  }

  return {
    dress,

    /** What a new session takes over from the one `from`, read inside the transaction that will `start` it. */
    async carry(from, t) {
      const doc = from && await t.get('sessions', from);
      if (!running(doc) || !doc.holds) return null;
      return { holds: doc.holds, own: doc.own, typed: await typedOf(t, doc.holds) };
    },

    /**
     * `how` the person signed in. `from` is the id of the session that the new one replaces, and `carried` what
     * `carry` gave of it. `to` is the store, or a transaction.
     */
    async start(person, { how, keep, from = null, carried = null }, to = store) {
      const token = newToken();
      const at = now();
      // Somebody has signed in here since, so no payment signs this browser out any more.
      const holds = carried?.holds.map((hold) => ({ ...hold, out: false }));
      const doc = {
        person,
        how,
        keep: Boolean(keep),
        at: new Date(at),
        endsAt: endOf(keep, at),
        renewedAt: new Date(at),
        ...(from && { before: from }),
        ...(carried && { holds, own: carried.own }),
      };
      const id = idOf(token);
      await to.set('sessions', id, doc);
      if (carried) point(to, holds, carried.typed, id, doc.keep);
      return { token, session: { id, ...doc } };
    },

    /**
     * A new value that also holds the checkout `order`. `own` is what this browser answered for it, `{ id,
     * country, terms, record }`, and `keep` its choice. Where somebody is signed in or has bought before, the
     * end, the cookie's age and what is the browser's own stay as they are, because the payment may never come.
     */
    async hold(session, { order, title, out }, { own, keep }) {
      const token = newToken();
      const id = idOf(token);
      const doc = await store.run(async (t) => {
        const found = session && await t.get('sessions', session.id);
        const old = running(found) ? found : null;
        const bought = Boolean(old && (old.person || old.own?.letter || old.holds?.some((hold) => hold.paid)));
        const at = now();
        // An unpaid checkout of this title was closed before the new one was made.
        const holds = [
          ...(old?.holds ?? []).filter((hold) => hold.order !== order && (hold.paid || hold.title !== title)),
          { order, title, at: new Date(at), out: Boolean(out), paid: false },
        ];
        const typed = await typedOf(t, holds);
        const { country, terms, record } = own;
        const answered = { country, terms, termsAt: new Date(at), record, recordAt: new Date(at) };
        const blank = { country: null, terms: null, termsAt: null, record: false, recordAt: null };
        const ownId = old?.own?.id ?? own.id;
        const mine = bought
          ? old.own ?? { id: ownId, letter: null, ...blank, n: 0 }
          : { id: ownId, letter: null, ...answered, n: old?.own?.n ?? 1 };
        const next = {
          person: old?.person ?? null,
          how: old?.how ?? null,
          keep: bought ? old.keep : keep,
          at: old?.at ?? new Date(at),
          endsAt: bought ? old.endsAt : new Date(at + DAY),
          renewedAt: bought ? old.renewedAt : new Date(at),
          holds,
          own: mine,
          ...(!bought && { lapsesAt: new Date(at + UNPAID_FOR) }),
          ...(old?.resend && { resend: true }),
          ...(old && { before: session.id }),
        };
        t.set('sessions', id, next);
        point(t, holds, typed, id, keep, order);
        return next;
      });
      return { token, session: { id, ...doc } };
    },

    async read(token) {
      const id = idOf(token);
      const doc = await store.get('sessions', id);
      if (!doc || ended(doc)) return null;
      const session = await dress(doc.before ? await takeOver(id) : { id, ...doc });
      // Nobody is signed in and nothing it paid for is its own any more: the row goes now, not at its end.
      if (session && !session.person && !session.holds?.length && doc.holds?.length) {
        await drop(id);
        return null;
      }
      if (doc.own?.record && session?.own?.record === false) await keepOff(id);
      return session;
    },

    /** The row of a value that reads as ended only because no payment has been seen yet, or null. */
    async waiting(token) {
      const doc = await store.get('sessions', idOf(token));
      return running(doc) && lapsed(doc) ? { id: idOf(token), ...doc } : null;
    },

    /** Where the value `token` was replaced, ends what it leads to as well. */
    async endReplaced(token) {
      let id = idOf(token);
      let doc = await store.get('sessions', id);
      if (!doc?.next) return;
      while (doc) {
        await drop(id);
        id = doc.next;
        doc = id && await store.get('sessions', id);
      }
    },

    /** True when the end has moved, and the cookie is to be sent again. */
    async renew(session, token) {
      // Asked of what was read first, so that an ordinary request costs no transaction.
      if (!session.keep || session.lapsesAt || renewedLately(session)) return false;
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

    /** True, once, after a payment has changed how long the cookies last. */
    async owesCookies(session) {
      if (!session.resend) return false;
      delete session.resend;
      return store.run(async (t) => {
        const doc = await t.get('sessions', session.id);
        if (!doc) return false;
        const { resend, ...rest } = doc;
        t.set('sessions', session.id, rest);
        return true;
      });
    },

    /** "Remember me here": kept from now on, also when a payment that is on its way arrives. */
    keepOn(session) {
      return store.run(async (t) => {
        const doc = await t.get('sessions', session.id);
        if (!running(doc)) return null;
        const holds = doc.holds ?? [];
        const typed = await typedOf(t, holds);
        const next = {
          ...doc,
          keep: true,
          renewedAt: new Date(now()),
          ...(!doc.lapsesAt && { endsAt: new Date(now() + KEPT) }),
        };
        t.set('sessions', session.id, next);
        holds.forEach(({ order }, i) => {
          if (typed[i]) t.set('typed', order, { ...typed[i], keep: true });
        });
        return { id: session.id, ...next };
      }).then(dress);
    },

    /**
     * Changes what is this browser's own, moves its mark's counter on, and gives the session as it is then.
     * `also` adds writes of its own to the same transaction.
     */
    async changeOwn(session, changes, also) {
      const next = await store.run(async (t) => {
        const doc = await t.get('sessions', session.id);
        if (!doc?.own) return null;
        const changed = { ...doc, own: { ...doc.own, ...changes, n: doc.own.n + 1 } };
        also?.(t);
        t.set('sessions', session.id, changed);
        return { id: session.id, ...changed };
      });
      return dress(next);
    },

    /** Moves the counter of this browser's own mark on. */
    count(session) {
      return store.run(async (t) => {
        const doc = await t.get('sessions', session.id);
        if (doc?.own) t.set('sessions', session.id, { ...doc, own: { ...doc.own, n: doc.own.n + 1 } });
      });
    },

    // `at` is the time of the sign-in that made the session.
    isFresh(session) {
      return now() - session.at.getTime() < FRESH_FOR;
    },

    async end(token) {
      const id = idOf(token);
      await dropLeadingTo(id);
      await drop(id);
    },

    async endAll(person) {
      // Every session in which nobody is signed in would be found without a number.
      if (!person) throw new TypeError('no account number');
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
 * The cookies of an answer to a browser with a session, `person` as they are now, or null where nobody is
 * signed in. A kept session that is due is renewed, and asked for last, so that nothing is waited for between
 * that and the answer. The mark goes out every time: another browser, or a message from Stripe, may have
 * changed what it says.
 */
export async function freshCookies({ copy, sessions }, person, { session, headers }) {
  const [token] = readCookies(headers.cookie, SESSION_COOKIE);
  const owed = await sessions.owesCookies(session);
  const again = await sessions.renew(session, token) || owed;
  return [...again ? [sessionCookie(token, session)] : [], markFor(copy, person, session)];
}

/**
 * For createApp: who the request's session cookie stands for, or null when it brought none. An
 * ended value is 401. It clears the cookies only when the caller asks `again`, because the first
 * call may have left before the value changed. Asked again without any, the mark is cleared too:
 * it can be left without a session. `person` is null where the browser only holds checkouts.
 */
export function readPerson({ copy, sessions, store, orders }) {
  // A payment that is there or on its way brings a lapsed session back.
  async function settledRead(token) {
    const waiting = await sessions.waiting(token);
    if (!waiting) return null;
    let unasked = false;
    for (const { order } of waiting.holds) {
      try {
        await orders.settle(order, { strict: true });
      } catch (error) {
        if (!(error instanceof StripeError)) throw error;
        unasked = true;
      }
    }
    // Where Stripe gives no answer, this is no time to say "signed out": the browser goes on with the checkouts
    // it holds, which open nothing until they are seen to be paid.
    return await sessions.read(token) ?? (unasked ? sessions.dress(waiting) : null);
  }

  return async (req, path, { again = false } = {}) => {
    const tokens = readCookies(req.headers.cookie, SESSION_COOKIE);
    if (tokens.length === 0 && !again) return null;
    // A second one was put there by another site of the domain, and nothing tells which is ours.
    if (tokens.length > 1) throw new Refusal(409, 'again', { cookies: clearStraySessions(copy, path) });

    const [token] = tokens;
    const session = token ? await sessions.read(token) ?? await settledRead(token) : null;
    // This answer takes the value out of the browser, and the sign-in after it brings none.
    if (!session && token && again) await sessions.endReplaced(token);
    if (session && !session.person && session.holds?.length) return { person: null, session };

    const person = session?.person && await store.get('people', session.person);
    // A session that is older than its account was for one that has been deleted.
    if (!person || session.at < person.createdAt) throw signedOut(copy, path, again);
    return { person: { ...person, number: session.person }, session };
  };
}
