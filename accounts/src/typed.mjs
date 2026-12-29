/**
 * typed.mjs: what a payment with a typed address does to the browser that made it.
 *
 * typed/<checkout id>   { person, address, form: { country, terms, record }, keep, own, session, moves, changes,
 *                       mails, at, endsAt }
 *
 * `person` is the number of the address's account, `own` the id of the browser's record, and `session` the id
 * of the newest session that holds the checkout, until the payment is there. `endsAt` is null once a payment
 * is there or on its way. sessions.mjs keeps `session` and `keep` right while the checkout is unfinished.
 * A refund before somebody has signed in with the address leaves only `person`, `own`, `recordOff` and the
 * count of `changes`, and that row ends after 13 months. Where such a refund then fails, the address comes back
 * from what Stripe holds of the payment; the answers do not.
 *
 * `recordOff` says that the account has switched off the record of the browser. The browser's session takes that
 * over (`own.record`), at the latest when it is next read, and such a row outlasts every session that has not
 * been read since: the end of a row never switches a record on. It also outlasts what the browser has recorded,
 * which is found from the account by it.
 */

import { readAddress } from './address.mjs';
import { accountNumber, letterOf } from './people.mjs';
import { endOf, recordEnded } from './sessions.mjs';

// The payment has been made, whatever became of it.
const THERE = new Set(['owned', 'refunded', 'disputed']);
// How long a row without an address stays: 13 months, longer than any session lasts unread.
const KEPT_BARE = 396 * 24 * 60 * 60 * 1000;

const isOf = (address, number) => Boolean(address) && accountNumber('address', readAddress(address).key) === number;

/** `row`, which is to last until `time` at least. One with an address keeps its own end. */
export const lasting = (row, time) => (row.endsAt && !row.form && row.endsAt.getTime() < time
  ? { ...row, endsAt: new Date(time) }
  : row);

// The browser's own answers once `row`'s are applied. A record that was switched off since the form was
// filled in stays off.
function ownAfter(own, row) {
  const at = row.at;
  const off = Boolean(row.recordOff) || (own.record === false && own.recordAt !== null && own.recordAt > at);
  const { country, terms, record } = row.form;
  return {
    ...own,
    country,
    terms,
    termsAt: at,
    record: off ? false : record,
    recordAt: off ? own.recordAt ?? at : at,
    letter: row.address ? letterOf({ email: row.address }) : own.letter,
    n: own.n + 1,
  };
}

const marked = (holds, id) => holds.map((hold) => (hold.order === id ? { ...hold, paid: true } : hold));
const without = (holds, id) => holds.filter((hold) => hold.order !== id);

// The session `doc` as it is once the payment of `id` is on its way, or there. A pending one, which has the
// answers from the start, gets its end here; any other only once the payment is there.
function coming(doc, id, row, time) {
  const holds = marked(doc.holds, id);
  if (!doc.lapsesAt) return { ...doc, holds };
  const { lapsesAt, ...rest } = doc;
  return { ...rest, holds, keep: row.keep, endsAt: endOf(row.keep, time), renewedAt: new Date(time) };
}

function there(doc, id, row, time) {
  const hold = doc.holds.find((each) => each.order === id);
  const { lapsesAt, ...rest } = doc;
  return {
    ...rest,
    holds: marked(doc.holds, id),
    own: ownAfter(doc.own, row),
    keep: row.keep,
    endsAt: endOf(row.keep, time),
    renewedAt: new Date(time),
    resend: true,
    // Somebody who paid as somebody else is signed out of the first account, in this browser alone. Where the
    // purchase has since been given to the account that is signed in, it stays.
    ...(hold?.out && doc.person !== row.person && { person: null, how: null }),
  };
}

// The newest session that holds the unfinished checkout of `row`, and the one it replaces while the new value has
// not been read: [[id, doc]].
async function holdersOf(id, row, t) {
  const newest = row.session && await t.get('sessions', row.session);
  const before = newest?.before && await t.get('sessions', newest.before);
  return [[row.session, newest], [newest?.before, before]]
    .filter(([, doc]) => doc && !doc.next && doc.holds?.some((hold) => hold.order === id));
}

/**
 * Inside a transaction of the account's: switches off the record of the browsers that `rows`, [[id, row]], lead to.
 * It only reads: the function it gives writes.
 */
export async function switchOff(t, rows, time) {
  const sessions = new Map();
  for (const [id, row] of rows) for (const [name, doc] of await holdersOf(id, row, t)) sessions.set(name, doc);
  return () => {
    for (const [id, doc] of sessions) if (doc.own?.record) t.set('sessions', id, { ...doc, own: recordEnded(doc.own, time) });
    for (const [id, row] of rows) t.set('typed', id, { ...lasting(row, time + KEPT_BARE), recordOff: true });
  };
}

export function createTyped({ store, now = Date.now }) {
  return {
    /**
     * Inside the transaction that writes `order`, whose checkout was made with a typed address. It only reads:
     * the function it gives writes, after the caller's own reads. `email` is the address Stripe has for it.
     */
    async settled(order, t, email) {
      const row = await t.get('typed', order.id);
      // Without a number it is what a deletion has left.
      if (!row?.person) return () => {};
      const time = now();
      const next = { ...row };
      // The owner was changed at Stripe: an address that is not that account's own goes.
      if (order.person && order.person !== row.person) {
        Object.assign(next, { person: order.person, address: isOf(row.address, order.person) ? row.address : null });
      }
      // A row that lost its address to a refund has it again once the purchase is there.
      if (!next.address && order.state !== 'refunded' && THERE.has(order.state) && isOf(email, next.person)) {
        next.address = readAddress(email).address;
      }
      const paid = THERE.has(order.state);
      const onItsWay = order.state === 'processing';
      const failed = order.state === 'failed';
      const over = order.state === 'expired';

      const sessions = [];
      if (paid || onItsWay || failed || over) {
        for (const [id, doc] of await holdersOf(order.id, row, t)) {
          // A payment brings back what the browser bought, never a sign-in that has ended.
          const ended = doc.endsAt.getTime() <= time;
          sessions.push([id, {
            ...doc,
            ...(ended && { person: null, how: null }),
            // The row, or the checkout in the session, may go with this.
            ...(row.recordOff && { own: recordEnded(doc.own, time) }),
          }]);
        }
      }

      return () => {
        for (const [id, doc] of sessions) {
          if (paid) t.set('sessions', id, there(doc, order.id, next, time));
          else if (onItsWay) t.set('sessions', id, coming(doc, order.id, next, time));
          // A session that only waits for a payment ends by itself. Any other loses the checkout.
          else if (failed || !doc.lapsesAt) {
            const holds = without(doc.holds, order.id);
            if (!doc.person && !holds.length) t.remove('sessions', id);
            else t.set('sessions', id, { ...doc, holds });
          }
        }
        if (failed) {
          t.remove('typed', order.id);
          return;
        }
        if (paid) Object.assign(next, { session: null, endsAt: null });
        else if (onItsWay) next.endsAt = null;
        // Paid back before anybody has signed in with the address: it goes, with the answers, whether or not it
        // has an account, because the difference would show. These are what the browser's record is found by.
        const bare = order.state === 'refunded' && !order.confirmedAt;
        // A row that is bare already keeps its end, so that reading it again does not move it.
        t.set('typed', order.id, bare ? {
          person: next.person,
          own: next.own,
          ...(next.recordOff && { recordOff: true }),
          ...(next.changes && { changes: next.changes }),
          endsAt: (!row.form && row.endsAt) || new Date(time + KEPT_BARE),
        } : next);
      };
    },
  };
}
