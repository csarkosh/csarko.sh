/**
 * notices.mjs: the mail that confirms a refund. It is owed from the moment the buyer's press is stored:
 * the row is written in the same transaction and stays until Amazon has taken the mail.
 *
 * notices/<checkout id>   { address, person, known, sendingAt, endsAt, alerted }
 *
 * `address` is null for an account without one: each try then asks Stripe for the address that the receipt
 * went to. A try that fails is made again by whoever comes by, never within 30 seconds of the last.
 */

import { randomUUID } from 'node:crypto';
import { titleOf } from '../titles.mjs';
import { refundMail } from './mail/text.mjs';

const BETWEEN_TRIES = 30_000;
const KEPT_FOR = 14 * 24 * 60 * 60 * 1000;

export function createNotices({ store, sender, stripe, counts, copy, log, now = Date.now }) {
  const date = () => new Date(now());

  // Takes the next try, or gives null where there is none to take.
  async function take(id, { first, force }) {
    const mine = randomUUID();
    return store.run(async (t) => {
      const row = await t.get('notices', id);
      if (!row || row.wrote === mine) return row;
      if (!first && !force && now() - row.sendingAt < BETWEEN_TRIES) return null;
      const next = { ...row, sendingAt: date(), wrote: mine };
      t.set('notices', id, next);
      return next;
    });
  }

  async function addressAtStripe(id) {
    const { session } = await stripe.read(id);
    return session.customer_details?.email ?? session.customer_email;
  }

  async function sent(id) {
    await store.run(async (t) => {
      const order = await t.get('orders', id);
      if (order) t.set('orders', id, { ...order, noticeAt: date() });
      t.remove('notices', id);
    });
  }

  async function failed(id, again) {
    const mine = randomUUID();
    let alert = false;
    await store.run(async (t) => {
      const row = await t.get('notices', id);
      if (row?.alerting === mine) return;
      alert = Boolean(row) && (again || !row.alerted);
      if (alert) t.set('notices', id, { ...row, alerted: true, alerting: mine });
    });
    if (alert) log.alert('mail', { order: id });
  }

  // One try. `force` is the last one, before the account goes: it is made however lately the one before was.
  async function send(id, { first = false, force = false } = {}) {
    if (!sender) return;
    const row = await take(id, { first, force });
    if (!row) return;
    try {
      const order = await store.get('orders', id);
      if (order) {
        const mail = refundMail({
          name: titleOf(order.title, copy.name).name,
          paid: order.shown ?? { amount: order.amount, currency: order.currency },
          country: order.country,
          paidAt: order.paidAt,
          withdrawnAt: order.withdrawnAt,
        });
        await sender.send({ to: row.address ?? await addressAtStripe(id), mail, known: row.known });
      }
    } catch {
      await failed(id, force);
      return;
    }
    await sent(id);
    // It counts among the day's mails and no limit holds it back.
    await counts.notice().catch(() => log.line('refund', { severity: 'ERROR', step: 'count' }));
  }

  return {
    /** Whether refunds can be confirmed. A copy that cannot sells nothing. */
    able: Boolean(sender),

    /** Among the writes of the caller's transaction: the mail for the order `id` is owed. */
    add(t, id, { address, person, known }) {
      t.set('notices', id, {
        address, person, known, sendingAt: date(), endsAt: new Date(now() + KEPT_FOR), alerted: false,
      });
    },

    send,

    /** Before an account goes: one more try for each mail that is owed to it, and then no row is left. */
    async drop(number, still) {
      for (const { id } of await store.list('notices', 'person', number)) {
        await send(id, { force: true });
        if (!await still()) return;
        await store.remove('notices', id);
      }
    },
  };
}
