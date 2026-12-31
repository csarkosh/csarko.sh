/**
 * orders.mjs: who owns what. Nothing but Stripe's own answer grants or removes a title that is paid for: `settle`
 * reads one checkout from Stripe and writes its row, and everything else reads the rows. A gift is a row that
 * tools/give.mjs writes: no checkout, no price and no
 * refund, and it goes with its account. Given before its title is on the list, it holds the title's `name`.
 *
 * orders/<checkout id>   one row a checkout. `state` is what stateOf says, save while `owes` is set:
 *                        money that has to go back counts as back, and the row reads `refunded`.
 * kept/<checkout id>     { person }: the owner of a checkout that Stripe would not change. It goes
 *                        before the mark at Stripe.
 *
 * A row that nobody paid gets `endsAt` once the account number is off its checkout.
 *
 * A checkout with a typed address has `typed` on its row and a row of its own (typed.mjs), which every write
 * here keeps in step. `confirmedAt` says that somebody has signed in with the address it is on. A move to
 * another account writes `moved/<checkout id>.<old number>` { person, order }, and holds `unmarked` until
 * Stripe has the new number.
 *
 * `outAt` on a row says when its account was deleted or signed out everywhere: a hold that is older is gone.
 *
 * A viewer is { number, holds }: the account that is signed in, or null, and the checkouts that this
 * browser holds, as [{ order }].
 */

import { randomUUID } from 'node:crypto';
import { START_ENDS_REFUND, mayBuy } from '../countries.mjs';
import { isOnSale, titleOf } from '../titles.mjs';
import { isSale, isTrouble } from './counts.mjs';
import { beingDeleted } from './deletions.mjs';
import { Refusal } from './http.mjs';
import { kindOf } from './log.mjs';
import { isAccountNumber } from './people.mjs';
import { createTyped } from './typed.mjs';
import { stateOf } from './state.mjs';
import { PriceDiffers, StripeError } from './stripe.mjs';

const DAY = 24 * 60 * 60 * 1000;
const TICKET_WAIT = 3000;
const ASKED_ANEW = 30_000;
const ASKS_IN_A_ROW = 5;
const BETWEEN_ASKS = 10 * 60 * 1000;
// The days after the day of the payment on which the button still works.
const DAYS_WHERE_A_START_ENDS_IT = 15;
const DAYS_ELSEWHERE = 20;
const PAID = new Set(['owned', 'refunded', 'disputed']);
const MOVABLE = new Set(['owned', 'processing']);
const MOST_CHANGES = 3;
// How often a message's read is made again where the row was written while Stripe was answering.
const READ_AGAIN = 3;
// What is told of one order. Every other name that a row keeps to be told is a limit's.
const OF_ORDER = new Set(['fraud-warning', 'refund-failed']);
const NO_TOTALS = { bump: async () => {} };
// Where no mail is owed to anybody: for a caller that gives no notices.
const NO_NOTICES = { able: true, add: () => {}, send: async () => {}, drop: async () => {} };
// Where nothing is counted: for a caller that gives no limits.
const NO_COUNTS = {
  openPage: async () => ({ opened: async () => {}, release: async () => {} }),
  settled: async () => ({ tooMany: false, close: [], write: () => [] }),
};
// Pages that are closed at Stripe at one time.
const CLOSED_AT_ONCE = 10;
const NOT_THERE_YET = new Set(['open-page', 'processing']);
const NOBODY_PAID = new Set(['expired', 'failed']);

const isCheckout = (id) => typeof id === 'string' && /^cs_[A-Za-z0-9_]+$/.test(id);
const dayOf = (date) => date.toISOString().slice(0, 10);
const olderFirst = (a, b) => (a.paidAt ?? a.at) - (b.paidAt ?? b.at) || (a.id < b.id ? -1 : 1);
// Of two open payments for one title, the one that is started, else the older one.
const preferred = (a, b) => Boolean(b.startedAt) - Boolean(a.startedAt) || olderFirst(a, b);
const startEnded = (order) => Boolean(order.startedAt) && START_ENDS_REFUND.has(order.country);
const gone = () => new Refusal(404, 'not-found');

/** The state that a buyer is told. Money that the service itself sends back is that of a sale it did not take. */
export const toldState = (order) => (
  order.state === 'refunded' && (order.refundIfPaid || order.refundBy === 'service') ? 'too-many' : order.state);

/**
 * The last moment of the refund button, or null where there is none: nothing was paid, or the start of the
 * paid part has ended it. `down` lists the days (YYYY-MM-DD, UTC) on which the button did not work.
 */
export function refundableUntil(order, { down = [] } = {}) {
  if (!order.paidAt || startEnded(order)) return null;
  const paid = Date.parse(dayOf(order.paidAt));
  let last = paid + DAY * (START_ENDS_REFUND.has(order.country) ? DAYS_WHERE_A_START_ENDS_IT : DAYS_ELSEWHERE);
  // In the order of the days, so that a day that was added can bring in the next one.
  for (const day of [...new Set(down)].sort()) {
    const at = Date.parse(day);
    if (at >= paid && at <= last) last += DAY;
  }
  return new Date(last + DAY - 1);
}

// Whether this payment was there at `time`, and not paid back or on its way back. Of two that were asked
// back at the very same moment, neither was there for the other.
const openAt = (row, time) => PAID.has(row.state) && (row.paidAt ?? row.at) <= time
  && !(row.refundedAt && row.refundedAt <= time)
  && !(row.withdrawnAt && row.refund !== 'failed' && row.withdrawnAt <= time);
// Whether another payment for the title was open when this one was asked back: the refund of a second payment.
function besideAnother(row, rows) {
  const time = row.withdrawnAt ?? row.refundedAt;
  return Boolean(time) && rows.some((other) => other.id !== row.id && openAt(other, time));
}
// Whether this row is a refund that counts towards buying again only through support. `rows` are those of
// its title: worked out when asked, so the order in which Stripe's messages came does not matter.
const countsAsRefund = (row, rows) => !row.second && (row.refundedAt
  ? row.refundBy !== 'service'
  : row.state === 'refunded' && Boolean(row.withdrawnAt)) && !besideAnother(row, rows);

/** A row before anything has been heard about its checkout. */
const newRow = ({ person, how, title, amount, currency, url, at }) => ({
  person, how, title, state: 'open-page', lost: false, lostAt: null, disputedAt: null, warnedAt: null,
  refund: null, refundBy: null, amount, currency, shown: null, country: null, at, paidAt: null, refundedAt: null,
  payment: null, url, readAt: at, asks: 0, triedAt: null, refundIfPaid: false, startedAt: null, withdrawnAt: null,
  second: false, owes: false, endsAt: null, returned: false,
  // The refunds that Stripe holds, by who asked for them, and the buyer's among them at the last press.
  made: { buyer: 0, service: 0, all: 0 }, madeBefore: 0,
  // When its sale, and its first warning or dispute, were counted.
  soldAt: null, troubleAt: null,
  typed: false, confirmedAt: null, moves: [], unmarked: false,
});

/** The row of a title that was given to an account, and its name. */
export const giftId = (title, number) => `gift_${title}_${number}`;
export const isGift = (id) => typeof id === 'string' && id.startsWith('gift_');
export const giftRow = ({ person, title, name = null, at }) => ({
  ...newRow({ person, how: 'gift', title, amount: 0, currency: 'usd', url: null, at }), state: 'owned', confirmedAt: at, ...(name && { name }),
});

export function createOrders({
  store, stripe, people, copy, switches, log, totals = NO_TOTALS, counts = NO_COUNTS, notices = NO_NOTICES,
  now = Date.now, wait = TICKET_WAIT,
}) {
  const date = () => new Date(now());
  const typed = createTyped({ store, now });
  const orderOf = (id, row) => (row ? { ...row, id } : null);
  const rowOf = async (id) => orderOf(id, await store.get('orders', id));
  const heldBy = (viewer) => new Set((viewer.holds ?? []).map((hold) => hold.order));
  const isFor = (viewer, id, row) => Boolean(row?.person && row.person === viewer.number) || heldBy(viewer).has(id);

  function stripeFailed(event, error) {
    if (!(error instanceof StripeError)) throw error;
    log.line(event, { severity: 'WARNING', step: error.step, status: error.status, code: error.code });
  }

  /** Moves on the counter of each account in `numbers`: read first, the writes are given back. */
  async function counters(t, numbers) {
    const found = [];
    for (const number of numbers) {
      if (!number) continue;
      const person = await t.get('people', number);
      if (person && !await beingDeleted(number, t)) found.push({ ...person, number });
    }
    return () => found.forEach((person) => people.change(t, person, {}));
  }

  // What the owner is to hear of is kept on the row, written in the same step as what it is about, until it has
  // been logged: where the answer of that write is lost, or the service stops, a later settle tells it.
  async function tellOf(id, names) {
    for (const which of names) {
      if (OF_ORDER.has(which)) log.alert(which, { order: id });
      else log.alert('limit', { which });
    }
    try {
      await store.run(async (t) => {
        const row = await t.get('orders', id);
        if (!row?.tell) return;
        const { tell, ...rest } = row;
        const left = tell.filter((which) => !names.includes(which));
        t.set('orders', id, left.length ? { ...rest, tell: left } : rest);
      });
    } catch (error) {
      // The next settle tells it again.
      log.line('settle', { severity: 'ERROR', ...kindOf(error) });
    }
  }

  // Writes what Stripe answered. `asked` is when the asking began: an older answer changes nothing, and `older`
  // says that the row has been written since then.
  async function write(id, asked, answer) {
    const said = stateOf(answer);
    const mine = randomUUID();
    let order = null;
    let older = false;
    let first = false; // whether this write is the one by which the order is first owned
    let close = [];
    await store.run(async (t) => {
      const row = await t.get('orders', id);
      // This very write, found again: what it worked out the first time stands.
      if (row?.wrote === mine) return;
      order = orderOf(id, row);
      older = Boolean(row) && row.readAt > asked;
      first = false;
      close = [];
      // Older too is an answer with fewer refunds than are known to have been made: Stripe keeps every one, failed
      // ones included. Two answers can carry the same millisecond.
      if (row && (older || said.made.all < (row.made?.all ?? 0)
        || (row.refundedAt && !row.owes && said.refund === null))) return;
      const title = row?.title ?? titleOf(said.title ?? '', copy.name)?.id;
      // A tip has no title, and a page that nobody has paid gets no row from here.
      if (!title || (!row && !PAID.has(said.state) && said.state !== 'processing')) return;

      const kept = await t.get('kept', id);
      const marked = isAccountNumber(said.account) ? said.account : null;
      // While a move has not reached Stripe, the row knows better than its checkout.
      let person = row?.unmarked ? row.person : kept ? kept.person : marked ?? row?.person ?? null;
      // Nothing is stored for the number of an account that is being deleted. A checkout older than a
      // deletion that is done goes to that number only where the account was made again since.
      if (person && person !== row?.person) {
        const deletion = await t.get('deletions', person);
        const held = await t.get('people', person);
        if (deletion && (!deletion.done
          || (said.created < deletion.askedAt && !(held?.createdAt > deletion.askedAt)))) person = null;
      }

      const before = row ?? newRow({ person: null, how: null, title, url: null, at: said.created });
      // Each refund is asked for once: one that Stripe shows, failed too, is one that was taken. The buyer's
      // count from the last press.
      const by = before.withdrawnAt ? 'buyer' : 'service';
      const taken = said.refundedAt !== null || said.made[by] > (before.madeBefore ?? 0);
      const nobody = NOBODY_PAID.has(said.state);
      // After a lost dispute the money has gone back through the bank.
      const owes = before.owes && !taken && !nobody && !said.lost;
      const closed = owes && said.state === 'owned';
      const next = {
        ...before,
        person,
        state: closed ? 'refunded' : said.state,
        lost: said.lost,
        lostAt: said.lostAt,
        disputedAt: said.disputedAt,
        warnedAt: before.warnedAt ?? said.warnedAt,
        // Where the buyer withdrew and the payment is open again, that refund did not go through, whatever
        // the newest refund says.
        refund: closed ? 'pending'
          : before.withdrawnAt && said.state === 'owned' && said.refund === 'part' ? 'failed' : said.refund,
        refundBy: closed ? by : said.refundBy,
        made: said.made,
        refundedAt: said.refundedAt,
        amount: said.amount,
        currency: said.currency,
        shown: said.shown,
        country: said.country ?? before.country,
        at: said.created,
        // When the title was unlocked: the first time that the payment was found to be there.
        paidAt: before.paidAt ?? (PAID.has(said.state) ? asked : null),
        payment: said.payment ?? before.payment,
        url: said.url,
        readAt: asked,
        owes,
        // With an account number, the end waits until the number is off at Stripe: see `settled`.
        endsAt: nobody && !before.paidAt ? before.endsAt ?? (person ? null : new Date(now() + DAY)) : null,
        wrote: mine,
      };
      // Only `start` knows how a payment is made, so only a row that it wrote is counted.
      let counted = null;
      if (row?.noted && row.how !== 'google') counted = await counts.settled({ ...next, id }, t);
      const sale = isSale(next) && (counted !== null || !row?.noted);
      const trouble = isTrouble(next) && (counted !== null || !row?.noted);
      if (sale) next.soldAt = date();
      if (trouble) next.troubleAt = date();
      // One sale too many: the money goes back, as for a payment that came too late.
      if (counted?.tooMany && !taken && (next.state === 'owned' || next.state === 'processing')) {
        Object.assign(next, { refundIfPaid: true, owes: true });
        if (next.state === 'owned') Object.assign(next, { state: 'refunded', refund: 'pending', refundBy: 'service' });
      }
      const changed = row?.person !== next.person ? [row?.person, next.person] : row.state !== next.state ? [next.person] : [];
      const count = await counters(t, changed);
      // What it does to the browser that typed the address, in the same step.
      const browser = next.typed ? await typed.settled({ ...next, id }, t, answer.session.customer_email) : null;
      const reached = counted?.write() ?? [];
      const news = [
        ...next.warnedAt && !row?.warnedAt ? ['fraud-warning'] : [],
        ...next.refund === 'failed' && row?.refund !== 'failed' ? ['refund-failed'] : [],
        ...reached,
      ];
      if (news.length) next.tell = [...before.tell ?? [], ...news];
      t.set('orders', id, next);
      count();
      browser?.();
      close = counted?.close ?? [];
      order = orderOf(id, next);
      first = !row?.paidAt && next.state === 'owned';
    });
    if (order?.tell) await tellOf(id, order.tell);
    for (let at = 0; at < close.length; at += CLOSED_AT_ONCE) {
      await Promise.all(close.slice(at, at + CLOSED_AT_ONCE).map((page) => drop(page)));
    }
    if (first) await totals.bump(date(), 'paid');
    return { order, older };
  }

  // What a later call may get an answer to: Stripe is down, or the key is not taken just now.
  const passing = (error) => error.why === 'down' || error.status === 401 || error.status === 403;

  // One read of a checkout. Where Stripe gives no answer, the last known row stands and `answered` is false.
  // A strict caller's answer must not be left unwritten: where the row was written while Stripe was answering, it
  // is asked again, and where that goes on the call is refused, so that Stripe's message comes once more.
  async function readOnce(id, { timeout, strict = false } = {}) {
    for (let again = 0; ; again += 1) {
      const asked = date();
      let answer;
      try {
        answer = await stripe.read(id, { timeout });
      } catch (error) {
        stripeFailed('settle', error);
        if (strict && passing(error)) throw error;
        return { order: await rowOf(id), answered: false };
      }
      const { order, older } = await write(id, asked, answer);
      if (older && strict) {
        if (again < READ_AGAIN) continue;
        throw new Refusal(503, 'trouble');
      }
      const { state, made } = stateOf(answer);
      return { order, answered: true, paid: state === 'owned', refunds: made.all, email: answer.session.customer_email ?? null };
    }
  }

  // Stripe has taken the refund: noted before the next read, which may get no answer. `refunds` is how many there
  // are at least by now, also where another call has noted the refund already.
  async function taken(id, by, refunds) {
    await store.run(async (t) => {
      const row = await t.get('orders', id);
      if (!row) return;
      const made = { ...row.made, all: Math.max(row.made?.all ?? 0, refunds) };
      if (row.owes) t.set('orders', id, { ...row, made, owes: false, refundBy: by, refundedAt: date(), readAt: date() });
      else if (made.all !== row.made?.all) t.set('orders', id, { ...row, made });
    });
  }

  // Takes the number off a checkout that nobody paid, and only then lets its row end. Until that works the
  // row keeps the number, so that a deletion finds it. A failed bank payment keeps it on the row to the end:
  // its buyer still sees what became of it.
  async function unnumber(id, { strict }) {
    let refused = false;
    try {
      await stripe.mark(id, null);
    } catch (error) {
      stripeFailed('checkout', error);
      // A key that is refused says nothing about this checkout.
      if (passing(error)) {
        if (strict) throw error;
        return;
      }
      refused = true;
    }
    await store.run(async (t) => {
      const row = await t.get('orders', id);
      if (!row || !NOBODY_PAID.has(row.state) || row.paidAt || row.endsAt) return;
      const failed = row.state === 'failed';
      // What Stripe will not change is kept here, so that the number does not come back.
      if (refused && !failed) t.set('kept', id, { person: null });
      t.set('orders', id, {
        ...row, person: failed ? row.person : null, readAt: date(), endsAt: new Date(now() + DAY),
      });
    });
  }

  // `settle`, with what `start` needs to know as well.
  async function settled(id, options = {}) {
    if (!stripe || !isCheckout(id)) return { order: isCheckout(id) ? await rowOf(id) : null, answered: false };
    const seen = await readOnce(id, options);
    let { order } = seen;
    // What is owed back does not wait for another message: the same call goes on once the move is at Stripe.
    if (seen.answered && order?.unmarked) {
      await finishMove(id, options);
      order = await rowOf(id);
    }
    const done = order?.state === 'failed' && order.endsAt;
    if (seen.answered && order?.person && !order.unmarked && NOBODY_PAID.has(order.state) && !order.paidAt && !done) {
      await unnumber(id, options);
      return { ...seen, order: await rowOf(id) };
    }
    if (!order?.owes || !seen.paid) return { ...seen, order };
    const by = order.withdrawnAt ? 'buyer' : 'service';
    let result;
    try {
      result = await stripe.refund(order.payment, { by });
    } catch (error) {
      stripeFailed('refund', error);
      if (options.strict && passing(error)) throw error;
      return { ...seen, order };
    }
    // One more than the read showed, where this call is the one that made it.
    if (result !== 'disputed') await taken(id, by, seen.refunds + (result === 'done' ? 1 : 0));
    const after = await readOnce(id, options);
    return { ...after, order: after.order ?? order };
  }

  /**
   * The one function. `timeout` is what the read may take. With `strict` it rejects where Stripe cannot
   * be reached or does not take the key, for a caller that wants to be called again.
   */
  async function settle(id, options) {
    const { order } = await settled(id, options);
    // A confirmation that did not leave is tried again by whoever comes by.
    if (order?.withdrawnAt && !order.noticeAt) await notices.send(id);
    return order;
  }

  // At most five asks in a row that Stripe answers for a payment that is not there yet, then one every ten
  // minutes. A look takes its place before it asks, so that calls at once do not all ask, and gives it back where
  // no answer came. `back` is the look of the page that the payment leads back to: the first of those begins a new
  // row, once for each order. Gives the row as it is then, or null where it is not time to ask.
  async function ask(id, { back = false, ...options } = {}) {
    const mine = randomUUID();
    let before = null;
    const may = await store.run(async (t) => {
      const row = await t.get('orders', id);
      if (!row || row.tried === mine) return true;
      const first = back && !row.returned;
      const asks = first ? 0 : row.asks;
      if (asks >= ASKS_IN_A_ROW && now() - row.triedAt < BETWEEN_ASKS) return false;
      before = row.triedAt;
      t.set('orders', id, {
        ...row, asks: asks + 1, tried: mine, triedAt: date(), returned: row.returned || first,
      });
      return true;
    });
    if (!may) return null;
    const { order, answered } = await settled(id, options);
    if (!answered) {
      await store.run(async (t) => {
        const row = await t.get('orders', id);
        if (row?.tried === mine && row.asks) {
          t.set('orders', id, { ...row, asks: row.asks - 1, tried: null, triedAt: before });
        }
      });
    }
    return order;
  }

  // The payment page is given out: what comes back from it has all its looks.
  function given(id) {
    return store.run(async (t) => {
      const row = await t.get('orders', id);
      if (row?.asks) t.set('orders', id, { ...row, asks: 0 });
    });
  }

  async function rowsFor(viewer) {
    const found = new Map();
    if (viewer.number) {
      for (const row of await store.list('orders', 'person', viewer.number)) found.set(row.id, row);
    }
    for (const id of heldBy(viewer)) {
      const row = !found.has(id) && isCheckout(id) && await rowOf(id);
      if (row) found.set(id, row);
    }
    return [...found.values()];
  }

  // `anew` is a title whose paid rows are read again sooner: once their last read is half a minute old.
  async function refresh(row, anew) {
    if (isGift(row.id)) return;
    if (NOT_THERE_YET.has(row.state) && !row.owes) {
      await ask(row.id, { timeout: wait });
      return;
    }
    // A row nobody paid that has no end yet still has its number to lose.
    if (!row.owes && (NOBODY_PAID.has(row.state) && !row.paidAt
      ? row.endsAt : now() - row.readAt <= (row.title === anew ? ASKED_ANEW : DAY))) {
      return;
    }
    await settle(row.id, { timeout: wait });
  }

  // The viewer's rows, read again where they are due. Waits for Stripe `wait` at most, all together.
  async function current(viewer, anew = null) {
    const rows = await rowsFor(viewer);
    let timer;
    const over = new Promise((done) => { timer = setTimeout(done, wait); });
    const work = Promise.all(rows.map((row) => refresh(row, anew).catch((error) => {
      log.line('settle', { severity: 'ERROR', ...kindOf(error) });
    })));
    await Promise.race([work, over]);
    clearTimeout(timer);
    return rowsFor(viewer);
  }

  /** The owned order of each title. `fresh` is a title to ask Stripe about again. */
  async function titlesOf(viewer, { fresh = null } = {}) {
    const titles = new Map();
    for (const order of (await current(viewer, fresh)).filter((row) => row.state === 'owned').sort(preferred)) {
      if (!titles.has(order.title)) titles.set(order.title, order);
    }
    return titles;
  }

  async function listOf(viewer) {
    return (await current(viewer)).sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  }

  async function look(viewer, id) {
    if (!isCheckout(id)) return null;
    const row = await rowOf(id);
    if (!isFor(viewer, id, row)) return null;
    if (!row || row.owes) return settle(id);
    return (NOT_THERE_YET.has(row.state) && await ask(id, { back: true })) || row;
  }

  // Whether what has been refunded or taken back leaves buying this title to support.
  // Only by what the viewer may see: that a refund was of a second payment was found from the purchases of the
  // account that was paid for, so it is heeded for that account alone.
  function barred(rows, viewer, account) {
    const held = heldBy(viewer);
    const counted = rows.filter((row) => (row.how ? Boolean(account) && row.person === account : held.has(row.id)));
    return counted.some((row) => row.lost)
      || counted.filter((row) => countsAsRefund(row.person === account ? row : { ...row, second: false }, rows)).length >= 2;
  }

  /** Where the viewer stands with `title`: 'owned', 'processing', 'support' or 'not-owned'. */
  async function standingOf(viewer, title) {
    const rows = (await listOf(viewer)).filter((row) => row.title === title);
    if (rows.some((row) => row.state === 'owned')) return 'owned';
    if (rows.some((row) => row.state === 'processing')) return 'processing';
    return barred(rows, viewer, viewer.number) ? 'support' : 'not-owned';
  }

  // --- buying ---

  const salesOff = () => new Refusal(503, 'sales-off');

  // Takes the number off a page of our own that is not to be used, and closes it, as far as Stripe lets.
  async function drop(id, { unmark = false } = {}) {
    for (const call of [unmark && (() => stripe.mark(id, null)), () => stripe.expire(id)]) {
      if (!call) continue;
      try {
        await call();
      } catch (error) {
        stripeFailed('checkout', error);
      }
    }
  }

  // Closes an open page. Gives the row as it is then: it may turn out to be paid.
  async function close(id) {
    try {
      await stripe.expire(id);
    } catch (error) {
      stripeFailed('checkout', error);
      if (error.why !== 'refused') throw salesOff();
    }
    const { order, answered } = await settled(id);
    if (!answered || order.state === 'open-page') throw salesOff();
    return order;
  }

  // The checkouts that bear on buying `title`, read again. `account` is the account that is bought for,
  // and null where nothing of it may be read: a typed address that is not signed in to. The account that
  // is signed in here is the viewer's own, and its page is looked at whoever is being paid for.
  async function standing(viewer, account, title) {
    const payingOf = async (number) => (number ? (await store.get('people', number))?.paying?.[title] ?? null : null);
    const pointer = await payingOf(account);
    const own = viewer.number === account ? null : await payingOf(viewer.number);
    const theirs = async () => (account ? await store.list('orders', 'person', account) : [])
      .filter((row) => row.title === title);
    // Where an unfinished payment can be found: the last one of each of those accounts, and this browser's.
    const leads = [...new Set([pointer, own, ...heldBy(viewer)])].filter(isCheckout);
    const before = new Map((await theirs()).map((row) => [row.id, row]));
    for (const id of leads) {
      const row = await rowOf(id);
      if (row?.title === title) before.set(id, row);
    }
    const newest = [...before.values()].sort((a, b) => b.at - a.at)[0];
    const emails = new Map();
    for (const row of before.values()) {
      const unfinished = leads.includes(row.id) && (NOT_THERE_YET.has(row.state) || row.owes);
      if (!unfinished && row !== newest) continue;
      const { email, answered } = await settled(row.id);
      // Without an answer about an unfinished one, a second page could be paid beside it.
      if (!answered && unfinished) throw salesOff();
      emails.set(row.id, email);
    }
    const all = new Map((await theirs()).map((row) => [row.id, row]));
    const held = heldBy(viewer);
    for (const id of leads) {
      const row = await rowOf(id);
      // The person's pointer can still name a purchase that was moved away: it is no longer theirs.
      if (row?.title === title && ((row.person && [account, viewer.number].includes(row.person)) || held.has(id))) {
        all.set(id, row);
      }
    }
    return { pointer, emails, rows: [...all.values()], leads };
  }

  const isOver = (order) => (order.state === 'owned' || order.state === 'processing'
    ? { id: order.id, state: order.state }
    : null);

  async function makePage({ buyer, item, chapter }) {
    try {
      const price = await stripe.price(item);
      return await stripe.createCheckout({ title: item, price, account: buyer.number, chapter, copy, email: buyer.email });
    } catch (error) {
      if (error instanceof PriceDiffers) log.line('checkout', { severity: 'ERROR', step: 'price', differs: error.differs });
      else stripeFailed('checkout', error);
      // Where Stripe refused what was sent, the place for the page stays taken.
      const keepsPlace = error instanceof StripeError && error.step === 'checkout' && !passing(error);
      throw Object.assign(salesOff(), { keepsPlace });
    }
  }

  // Writes the row of a new page. 'gone': the account is, or is being deleted. 'beaten': another call was faster.
  function note(id, url, { buyer, item, person, pointer, deletion }) {
    return store.run(async (t) => {
      if (await t.get('orders', id)) return 'stored';
      let held = null;
      if (person) {
        held = await people.readAgain({ number: buyer.number, createdAt: person.createdAt }, t);
        if (!held) return 'gone';
        if ((held.paying?.[item.id] ?? null) !== pointer) return 'beaten';
      } else {
        const found = await t.get('deletions', buyer.number);
        if (found && (!found.done || +found.askedAt !== +(deletion?.askedAt ?? 0))) return 'gone';
      }
      t.set('orders', id, {
        ...newRow({
          person: buyer.number, how: buyer.how, title: item.id, amount: item.cents, currency: item.currency, url, at: date(),
        }),
        noted: true,
        typed: Boolean(buyer.address),
        // Signed in to that very account, as the address's owner is.
        confirmedAt: buyer.address && buyer.how ? date() : null,
      });
      if (held) {
        const { number, ...rest } = held;
        // No counter moves: nothing that is owned has changed.
        t.set('people', number, { ...rest, paying: { ...rest.paying, [item.id]: id } });
      }
      return 'stored';
    });
  }

  // An open page that is given out again: how it is paid now, and on the account that is bought for, so that
  // its other devices find it. 'gone' and 'beaten' as for `note`.
  function adopt(id, { buyer, item, person, pointer }) {
    return store.run(async (t) => {
      const row = await t.get('orders', id);
      let held = null;
      if (person) {
        held = await people.readAgain({ number: buyer.number, createdAt: person.createdAt }, t);
        if (!held) return 'gone';
      }
      const last = held?.paying?.[item.id] ?? null;
      if (held && last !== pointer && last !== id) return 'beaten';
      const anew = row && (row.how !== buyer.how || (buyer.address && !row.typed));
      if (anew || row?.asks) {
        t.set('orders', id, {
          ...row,
          asks: 0,
          ...(anew && {
            how: buyer.how,
            ...(buyer.address && { typed: true, confirmedAt: buyer.how ? row.confirmedAt ?? date() : null }),
          }),
        });
      }
      if (held && last !== id) {
        const { number, ...rest } = held;
        // No counter moves: nothing that is owned has changed.
        t.set('people', number, { ...rest, paying: { ...rest.paying, [item.id]: id } });
      }
      return 'stored';
    });
  }

  /** `connections` is what counts.mjs's connectionsOf gives: a payment without Google is counted under it. */
  async function start({ viewer, buyer, title, chapter = null, connections = [] }) {
    const set = await switches.read();
    if (!stripe || !set.sales || !notices.able) throw salesOff();
    // Who typed an address is not signed in by it: the account going is, to them, the payment page failing.
    const wentAway = () => (buyer.address ? salesOff() : new Refusal(401, 'signed-out'));
    const item = titleOf(title, copy.name);
    if (!item || !isOnSale(item, copy)) throw gone();
    // A typed address that is not signed in to reads and writes no person.
    const account = buyer.how === null ? null : buyer.number;
    const person = account ? await store.get('people', account) : null;
    if (account && !person) throw wentAway();
    if (person && !mayBuy(person.country, set)) throw new Refusal(403, 'closed');

    const withGoogle = buyer.how === 'google';
    // The place for a new page: taken once, however often it is tried.
    let place = null;
    // Again from the start where another call for the same account made its page first.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { pointer, emails, rows, leads } = await standing(viewer, account, item.id);
      const owned = rows.filter((row) => row.state === 'owned').sort(preferred)[0];
      if (owned) return { id: owned.id, state: 'owned' };
      const coming = rows.find((row) => row.state === 'processing' && leads.includes(row.id));
      if (coming) return { id: coming.id, state: 'processing' };
      if (barred(rows, viewer, account)) return { state: 'support' };
      if (!withGoogle && !set.email) throw new Refusal(403, 'resting');

      const open = rows.filter((row) => row.state === 'open-page' && leads.includes(row.id));
      const fits = open.find((row) => !row.refundIfPaid && row.person === buyer.number
        && row.amount === item.cents && row.currency === item.currency && emails.get(row.id) === buyer.email);
      for (const row of open) {
        if (row === fits) continue;
        const over = isOver(await close(row.id));
        if (over) return over;
      }
      if (fits) {
        // Made with Google and asked for without it: from here it counts as a page of this connection.
        if (fits.how !== buyer.how && fits.how === 'google') {
          place ??= await counts.openPage({ connections });
          await place.opened(fits.id);
        }
        const adopted = await adopt(fits.id, { buyer, item, person, pointer });
        if (adopted === 'gone') throw wentAway();
        if (adopted === 'beaten') continue;
        return { id: fits.id, url: fits.url };
      }

      // For a typed address no person is read: what says that the account went while the page was made
      // is a deletion that is not the one seen here.
      const deletion = await store.get('deletions', buyer.number);
      if (deletion && !deletion.done) throw wentAway();

      place ??= await counts.openPage(withGoogle ? { account: buyer.number } : { connections });
      let page;
      try {
        page = await makePage({ buyer, item, chapter });
      } catch (error) {
        if (!error.keepsPlace) {
          await place.release().catch((failed) => log.line('checkout', { severity: 'ERROR', ...kindOf(failed) }));
        }
        throw error;
      }
      const { id, url } = page;
      // Before the row: a page that has one is always counted for its connection.
      await place.opened(id);
      const noted = await note(id, url, { buyer, item, person, pointer, deletion });
      if (noted === 'stored') return { id, url };
      if (noted === 'gone') {
        await drop(id, { unmark: true });
        throw wentAway();
      }
      await drop(id, { unmark: true });
    }
    throw salesOff();
  }

  /** Closes the page of a typed checkout whose browser did not arrive with it. */
  async function abandon(id) {
    if (!stripe || !isCheckout(id)) return;
    const row = await rowOf(id);
    if (row?.typed && row.state === 'open-page') await drop(id);
  }

  // --- the address of a purchase ---

  // Writes our number on the checkout of a moved purchase, and only then takes `unmarked` off.
  async function finishMove(id, { strict = false } = {}) {
    const row = await rowOf(id);
    if (!row?.unmarked || !stripe) return;
    try {
      await stripe.mark(id, row.person);
    } catch (error) {
      stripeFailed('move', error);
      // A key that is refused says nothing about this checkout.
      if (passing(error)) {
        if (strict) throw error;
        return;
      }
      await store.set('kept', id, { person: row.person });
    }
    await store.run(async (t) => {
      const held = await t.get('orders', id);
      const kept = await t.get('kept', id);
      if (!held?.unmarked || held.person !== row.person) return;
      // A record from before the move would take the purchase back.
      if (kept) t.set('kept', id, { person: row.person });
      t.set('orders', id, { ...held, unmarked: false, readAt: date() });
    });
  }

  /**
   * Moves a purchase to the account `number`, that of `address`, or without one, as support does by number.
   * A browser may do that three times, and only while nobody has signed in with the address it is on.
   */
  async function move(id, { number, address }, { by }) {
    if (!isCheckout(id)) throw gone();
    if (!stripe) throw salesOff();
    const mine = randomUUID();
    await store.run(async (t) => {
      const row = await t.get('orders', id);
      const held = await t.get('typed', id);
      if (!row) throw gone();
      if (held?.wrote === mine) return;
      if (by === 'browser') {
        if (!held || !MOVABLE.has(row.state)) throw new Refusal(403, 'locked');
        if (row.confirmedAt) throw new Refusal(403, 'confirmed');
        // Nothing to change: no change is used up.
        if (held.address === address && row.person === number) return;
        if ((held.changes ?? 0) >= MOST_CHANGES) throw new Refusal(403, 'no-more');
      }
      const deletion = await t.get('deletions', number);
      if (deletion && !deletion.done) throw new Refusal(503, 'trouble');
      const old = row.person;
      if (old && old !== number && await beingDeleted(old, t)) throw new Refusal(503, 'trouble');
      const count = await counters(t, old === number ? [number] : [old, number]);
      const moves = old === number ? row.moves ?? [] : [...row.moves ?? [], { at: date(), from: old, to: number }];
      t.set('orders', id, {
        ...row, person: number, how: null, unmarked: true, confirmedAt: null, readAt: date(), moves,
        // What was paid with Google stays uncounted, also once the row no longer says how it was paid.
        noted: Boolean(row.noted) && row.how !== 'google',
      });
      if (held) {
        t.set('typed', id, {
          ...held, person: number, address, moves, changes: (held.changes ?? 0) + (by === 'browser' ? 1 : 0), wrote: mine,
        });
      }
      if (old && old !== number) t.set('moved', `${id}.${old}`, { person: old, order: id });
      count();
    });
    await finishMove(id);
    return rowOf(id);
  }

  /** At every sign-in: the paid orders of that account are confirmed from now on. */
  async function confirm(number) {
    for (const { id, state, confirmedAt } of await store.list('orders', 'person', number)) {
      if (!PAID.has(state) || confirmedAt) continue;
      await store.run(async (t) => {
        const row = await t.get('orders', id);
        if (row?.person === number && PAID.has(row.state) && !row.confirmedAt) {
          t.set('orders', id, { ...row, confirmedAt: date() });
        }
      });
    }
  }

  // --- the refund button and the start ---

  // `pressed` is called where this press is the first of its purchase.
  async function refund(viewer, id, { pressed } = {}) {
    if (!isCheckout(id)) throw gone();
    const found = await rowOf(id);
    if (!found || !isFor(viewer, id, found)) throw gone();
    const { down = [] } = await switches.read();
    // The other payments that could leave the title open.
    const others = [...await rowsFor(viewer), ...found.person ? await store.list('orders', 'person', found.person) : []]
      .filter((row) => row.id !== id && row.title === found.title)
      .map((row) => row.id);

    const mine = randomUUID();
    let first = false;
    await store.run(async (t) => {
      const row = await t.get('orders', id);
      if (!row) throw gone();
      // This very write, found again.
      if (row.refunding === mine) return;
      first = false;
      // Pressed already, or nothing to pay back.
      if (row.state !== 'owned') return;
      // Once the buyer's own refund has failed, neither the day nor the start counts any more.
      const failed = Boolean(row.withdrawnAt) && row.refund === 'failed';
      if (!failed) {
        if (startEnded(row)) throw new Refusal(403, 'started');
        const until = refundableUntil(row, { down });
        if (!until || now() > until.getTime()) throw new Refusal(403, 'too-late');
      }
      let second = row.second;
      if (!row.withdrawnAt) {
        for (const other of others) {
          if ((await t.get('orders', other))?.state === 'owned') second = true;
        }
      }
      // The first press is the one that counts, and the only one that owes a mail.
      let owed = null;
      if (!row.withdrawnAt) {
        first = true;
        const typedRow = row.typed ? await t.get('typed', id) : null;
        const person = row.person ? await t.get('people', row.person) : null;
        // Where a deletion has begun on the account, no address is written beside the order: each try then
        // asks Stripe for it.
        const going = !row.person || await beingDeleted(row.person, t);
        owed = {
          address: going ? null : typedRow?.address ?? person?.email ?? null,
          person: row.person,
          known: Boolean(person || row.confirmedAt),
        };
      }
      const count = await counters(t, [row.person]);
      t.set('orders', id, {
        ...row, state: 'refunded', refund: 'pending', refundBy: 'buyer', withdrawnAt: row.withdrawnAt ?? date(), second, owes: true,
        madeBefore: row.made?.buyer ?? 0, refunding: mine,
      });
      if (owed) notices.add(t, id, owed);
      count();
    });
    // Told at once, before anything is asked of Stripe: a settle that fails takes nothing from it, and no later
    // press tells it again.
    if (first) {
      await Promise.resolve(pressed?.(await rowOf(id)))
        .catch((error) => log.line('refund', { severity: 'ERROR', step: 'press', ...kindOf(error) }));
    }
    await settle(id);
    if (first) await notices.send(id, { first: true });
    return rowOf(id);
  }

  // --- signing out everywhere: no session can be found by what it holds ---

  async function signOut(number) {
    const at = date();
    for (const { id } of await store.list('orders', 'person', number)) {
      await store.run(async (t) => {
        const row = await t.get('orders', id);
        if (row?.person === number) t.set('orders', id, { ...row, outAt: at });
      });
    }
  }

  async function enter(viewer, title) {
    const ids = (await rowsFor(viewer)).filter((row) => row.title === title).map((row) => row.id);
    return store.run(async (t) => {
      const open = [];
      for (const id of ids) {
        const row = await t.get('orders', id);
        if (row?.state === 'owned') open.push(orderOf(id, row));
      }
      const [order] = open.sort(preferred);
      if (!order || order.startedAt) return order ?? null;
      const { id, ...row } = order;
      const startedAt = date();
      t.set('orders', id, { ...row, startedAt });
      return { ...order, startedAt };
    });
  }

  // --- deleting an account: see deletions.mjs for `still` ---

  const theirs = (number) => store.list('orders', 'person', number);

  // Changes each of these rows that still is the account's, while the deletion is open.
  async function eachRow(rows, number, still, changes) {
    for (const { id } of rows) {
      await store.run(async (t) => {
        if (!await still(t)) return;
        const row = await t.get('orders', id);
        if (row?.person === number) t.set('orders', id, { ...row, ...changes(row) });
      });
    }
  }

  // A payment that may still come is paid back when it does, and its page is closed.
  async function closePayments(number, still) {
    const coming = (await theirs(number)).filter((row) => NOT_THERE_YET.has(row.state));
    await eachRow(coming, number, still, (row) => (NOT_THERE_YET.has(row.state) ? { refundIfPaid: true, owes: true } : {}));
    if (!stripe || !await still()) return;
    for (const { id, state } of coming) {
      if (state !== 'open-page') continue;
      try {
        await stripe.expire(id);
      } catch (error) {
        // A page that is finished already: what became of it is read at the end.
        if (error.why !== 'refused') throw error;
      }
    }
  }

  async function unmark(number, still) {
    const rows = (await theirs(number)).filter((row) => !isGift(row.id));
    if ((!stripe && !rows.length) || !await still()) return;
    const keep = (id) => store.run(async (t) => {
      if (await still(t)) t.set('kept', id, { person: null });
    });
    for (const { id } of rows) {
      // Without Stripe's keys no checkout can be changed, so what counts is kept here.
      if (!stripe) {
        await keep(id);
        continue;
      }
      try {
        await stripe.mark(id, null);
      } catch (error) {
        // A key that is refused says nothing about this checkout.
        if (error.why !== 'refused' || error.status === 401 || error.status === 403) throw error;
        await keep(id);
      }
    }
  }

  const forgotten = (moves, number) => (moves ?? []).map((move) => ({
    ...move, from: move.from === number ? null : move.from, to: move.to === number ? null : move.to,
  }));

  // What was moved from this account to another: the number goes from the moves and from what was kept of
  // the checkout, and a checkout that Stripe has not been told of yet is told now.
  async function forgetMoves(number, still) {
    for (const { id, order } of await store.list('moved', 'person', number)) {
      if ((await rowOf(order))?.unmarked) await finishMove(order, { strict: true });
      await store.run(async (t) => {
        if (!await still(t)) return;
        const row = await t.get('orders', order);
        const held = await t.get('typed', order);
        const kept = await t.get('kept', order);
        if (row) t.set('orders', order, { ...row, moves: forgotten(row.moves, number) });
        if (held) t.set('typed', order, { ...held, moves: forgotten(held.moves, number) });
        if (kept?.person === number) t.set('kept', order, { person: row?.person ?? null });
        t.remove('moved', id);
      });
    }
  }

  async function takeNumberOff(number, still) {
    const all = await theirs(number);
    const rows = all.filter((row) => !isGift(row.id));
    for (const { id } of all.filter((row) => isGift(row.id))) {
      await store.run(async (t) => { if (await still(t)) t.remove('orders', id); });
    }
    const at = date();
    // `readAt` moves, so that an answer asked for earlier brings nothing back. A row nobody paid may end now.
    await eachRow(rows, number, still, (row) => ({
      person: null,
      readAt: date(),
      outAt: at,
      unmarked: false,
      moves: forgotten(row.moves, number),
      ...(NOBODY_PAID.has(row.state) && !row.paidAt && { endsAt: row.endsAt ?? new Date(now() + DAY) }),
    }));
    // Once more, for a payment that finished meanwhile.
    for (const row of rows) {
      if ((row.refundIfPaid || row.owes) && await still()) await settle(row.id);
    }
  }

  const steps = [
    { name: 'payments', run: closePayments },
    { name: 'stripe', run: unmark },
    { name: 'moves', run: forgetMoves },
    { name: 'orders', run: takeNumberOff },
    // Last, so that no row of a refund's mail that names the account is left, whenever it was written.
    { name: 'notices', run: notices.drop },
  ];

  return {
    settle, look, given, titlesOf, listOf, standingOf, start, abandon, move, confirm, refund, refundableUntil, enter,
    signOut, steps,
  };
}
