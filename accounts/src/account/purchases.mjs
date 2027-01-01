/**
 * purchases.mjs: what the profile lists: each payment that is there or on its way, with what can be done
 * about it, and a bank payment that was not made while its order stands. A page that was left open or expired
 * is not listed, and neither is a free game that was given to the account: it is nobody's purchase.
 */

import { START_ENDS_REFUND } from '../../countries.mjs';
import { playUrl, titleOf } from '../../titles.mjs';
import { isGift, toldState } from '../orders.mjs';
import { holdsOrder } from '../sessions.mjs';

const LISTED = new Set(['owned', 'processing', 'refunded', 'disputed', 'failed']);
const ON_THE_WAY = new Set(['owned', 'processing']);
const MOST_CHANGES = 3;

const iso = (date) => date?.toISOString() ?? null;

export function createPurchases({ copy, store, switches, orders, notices, activity, now = Date.now }) {
  // What this browser typed for the order, where it paid for it and the address is still kept.
  async function typedOf(order, session) {
    if (!order.typed || !holdsOrder(session, order.id)) return null;
    const typed = await store.get('typed', order.id);
    if (!typed?.address) return null;
    return {
      address: typed.address,
      number: order.person,
      changes: MOST_CHANGES - (typed.changes ?? 0),
      confirmed: Boolean(order.confirmedAt),
    };
  }

  async function entryOf(order, { session, person, down }) {
    const listed = titleOf(order.title, copy.name);
    const title = listed ?? { id: order.title, name: order.name, chapters: [], free: [] };
    const owned = order.state === 'owned';
    const until = owned ? orders.refundableUntil(order, { down }) : null;
    const chapter = title.chapters.find((each) => !title.free.includes(each));
    return {
      order: order.id,
      title: title.id,
      name: title.name,
      state: toldState(order),
      refund: order.refund,
      gift: isGift(order.id),
      paid: isGift(order.id) ? null : order.shown ?? { amount: order.amount, currency: order.currency },
      paidAt: iso(order.paidAt),
      givenAt: isGift(order.id) ? iso(order.at) : null,
      refundUntil: until && now() <= until.getTime() ? iso(until) : null,
      startEnds: START_ENDS_REFUND.has(order.country),
      startedAt: iso(order.startedAt),
      withdrawnAt: iso(order.withdrawnAt),
      refundedAt: iso(order.refundedAt),
      soon: !listed,
      play: owned && listed ? playUrl(title, copy) : null,
      full: owned && chapter ? playUrl(title, copy, chapter) : null,
      // False for what sits on another account than the one signed in.
      here: person ? order.person === person.number : true,
      ...await typedOf(order, session),
    };
  }

  /**
   * Whether this browser holds a purchase, not of the account signed in, that is there or on its way and whose
   * typed address nobody has signed in with: signed out, a code to that address is the way back to it.
   */
  async function unconfirmed({ session, person }) {
    const viewer = { number: person?.number ?? null, holds: session.holds ?? [] };
    for (const order of await orders.listOf(viewer)) {
      if (!ON_THE_WAY.has(order.state) || order.person === viewer.number) continue;
      const typed = await typedOf(order, session);
      if (typed && !typed.confirmed) return true;
    }
    return false;
  }

  /** Who a purchase or a refund of `order` is recorded for, or null. */
  function recordedFor(order, { session, person }) {
    if (person) return order.person === person.number ? { person } : null;
    return holdsOrder(session, order.id) ? { own: session.own, session: session.id } : null;
  }

  // The changes of an order's account, with no number in them but `number`.
  const movesOf = (moves, number) => moves?.map(({ at, from, to }) => (
    { at, from: from === number ? from : null, to: to === number ? to : null }));

  return {
    recordedFor,
    unconfirmed,

    /** The entries for `viewer`, newest first. `person` is who is signed in, or null. */
    async list({ viewer, session, person, agent }) {
      const found = (await orders.listOf(viewer)).filter((order) => LISTED.has(order.state) && !titleOf(order.title, copy.name)?.gratis);
      if (!found.length) return [];
      const { down } = await switches.read();
      for (const order of found) {
        // A confirmation that did not leave is tried again.
        if (order.withdrawnAt && !order.noticeAt) await notices.send(order.id);
        const who = order.state === 'owned' && !isGift(order.id) && recordedFor(order, { session, person });
        if (who) await activity.purchase(who, { order: order.id, title: order.title, kind: 'purchase' }, agent);
      }
      const entries = [];
      for (const order of found) entries.push(await entryOf(order, { session, person, down }));
      return entries;
    },

    /** How many browsers that only paid keep a record for the account `number`. */
    async browsers(number) {
      const owns = new Set((await store.list('typed', 'person', number)).map((row) => row.own));
      let count = 0;
      for (const own of owns) if ((await store.list('activity', 'person', own)).length) count += 1;
      return count;
    },

    /** Every order of the account `number`, for its download. */
    async everyOrder(number) {
      const rows = (await store.list('orders', 'person', number)).sort((a, b) => a.at - b.at);
      const all = [];
      for (const row of rows) {
        const { id, title, state, how, shown, amount, currency, country, refund, moves } = row;
        all.push({
          order: id,
          title,
          name: titleOf(title, copy.name)?.name ?? row.name,
          state,
          paid: shown ?? { amount, currency },
          country,
          how,
          at: row.at,
          paidAt: row.paidAt,
          confirmedAt: row.confirmedAt,
          warnedAt: row.warnedAt,
          disputedAt: row.disputedAt,
          startedAt: row.startedAt,
          withdrawnAt: row.withdrawnAt,
          refundedAt: row.refundedAt,
          refund,
          address: (await store.get('typed', id))?.address ?? null,
          moves: movesOf(moves, number),
        });
      }
      return all;
    },
  };
}
