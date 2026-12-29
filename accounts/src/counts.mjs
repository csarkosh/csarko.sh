/**
 * counts.mjs: the limits of limits.mjs, counted in the database, so that they hold while the service sleeps
 * and wakes. Hours and days are UTC. Checking and counting are one transaction.
 *
 * counts/day-<day>       the random value that the day's row names are made with
 * counts/<hash>          one connection, account or address on one day, and one row for everybody
 * counts/<checkout id>   { rows }: the connection rows that its payment page was opened from
 * mails/<checkout id>    { sent }: the codes that this purchase has caused
 * days/<YYYY-MM-DD>      gains `without`, the sales without Google, and `trouble`
 *
 * No row holds an internet address, an email address or an account number, and nothing about a connection is
 * on an order. Every row of `counts` ends two hours after its day.
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { callerOf, edgeOf, Refusal } from './http.mjs';
import { limitsOf } from './switches.mjs';

const DAY = 24 * 60 * 60 * 1000;
const KEPT_AFTER = 2 * 60 * 60 * 1000;
// A checkout that its buyer has finished, a bank payment on its way or given up included.
const SOLD = new Set(['processing', 'failed', 'owned', 'refunded', 'disputed']);

const dayOf = (time) => new Date(time).toISOString().slice(0, 10);
const hourOf = (time) => new Date(time).toISOString().slice(11, 13);
const minuteOf = (time) => new Date(time).toISOString().slice(11, 16);
const endOf = (day) => new Date(Date.parse(day) + DAY + KEPT_AFTER);
const sum = (tally = {}) => Object.values(tally).reduce((total, each) => total + each, 0);
const one = (tally = {}, key) => ({ ...tally, [key]: (tally[key] ?? 0) + 1 });

export const isSale = (order) => !order.soldAt && SOLD.has(order.state);
export const isTrouble = (order) => !order.troubleAt && Boolean(order.warnedAt || order.disputedAt);

/**
 * What a call is counted under, from what a route has. An IPv6 /56 is counted by itself and with the /48 around
 * it, at twice the numbers.
 */
export function connectionsOf({ headers }) {
  const req = { headers, socket: {} };
  // Through the pages the right-most address is theirs and the one before it is the caller's.
  const network = edgeOf(req) ?? callerOf(req);
  if (!network.endsWith('::/56')) return [{ name: network, times: 1 }];
  const wider = `${network.slice(0, -'::/56'.length).split(':').slice(0, 3).join(':')}::/48`;
  return [{ name: network, times: 1 }, { name: wider, times: 2 }];
}

const resting = () => new Refusal(403, 'resting');

export function createCounts({ store, switches, log, now = Date.now }) {
  const salts = new Map();
  const alert = (names) => names.forEach((which) => log.alert('limit', { which }));
  const salesLimit = (limits, lowered) => limits[lowered ? 'all-sales-lowered' : 'all-sales-day'];
  const perConnection = (limits, lowered) => limits[lowered ? 'sales-day-lowered' : 'sales-day'];

  async function saltOf(day) {
    if (!salts.has(day)) {
      const mine = randomBytes(32).toString('hex');
      let salt;
      await store.run(async (t) => {
        const row = await t.get('counts', `day-${day}`);
        salt = row?.salt ?? mine;
        if (!row) t.set('counts', `day-${day}`, { salt, endsAt: endOf(day) });
      });
      salts.clear();
      salts.set(day, salt);
      return salt;
    }
    return salts.get(day);
  }

  // The time of a call, and the name of a row of its day.
  async function moment() {
    const time = now();
    const day = dayOf(time);
    const salt = await saltOf(day);
    const name = (kind, key = '') => createHash('sha256').update(`${salt}|${kind}|${key}`).digest('hex');
    return { time, day, hour: hourOf(time), endsAt: endOf(day), name };
  }

  const getAll = (t, collection, ids) => Promise.all(ids.map((id) => t.get(collection, id)));

  /** Takes a place for one new payment page, or refuses. `opened` notes which checkout it became. */
  async function openPage({ connections = [], account }) {
    const { day, hour, endsAt, name } = await moment();
    const names = account
      ? [name('account', account)]
      : [...connections.map((each) => name('connection', each.name)), name('all')];
    const mine = randomUUID();
    let refusal = null;
    let alerts = [];
    await store.run(async (t) => {
      const rows = await getAll(t, 'counts', names);
      // This very call, found again: what it decided the first time stands.
      if (rows.some((row) => row?.wrote === mine)) return;
      const main = await t.get('switches', 'main');
      const limits = limitsOf(main);
      refusal = null;
      alerts = [];
      const write = (i, changes) => t.set('counts', names[i], { ...rows[i], ...changes, wrote: mine, endsAt });

      if (account) {
        const hours = rows[0]?.hours ?? {};
        if ((hours[hour] ?? 0) >= limits['account-pages-hour'] || sum(hours) >= limits['account-pages-day']) {
          refusal = new Refusal(429, 'slow-down');
        } else {
          write(0, { hours: one(hours, hour) });
        }
        return;
      }

      const lowered = Boolean(main?.loweredAt);
      const without = (await t.get('days', day))?.without ?? 0;
      const all = rows.at(-1);
      const full = connections.some(({ times }, i) => {
        const row = rows[i];
        return (row?.hours?.[hour] ?? 0) >= times * limits['pages-hour']
          || sum(row?.hours) >= times * limits['pages-day']
          || (row?.sales ?? 0) >= times * perConnection(limits, lowered)
          || (row?.refunds ?? 0) >= times * limits['refunds-day'];
      });
      if (full || (all?.hours?.[hour] ?? 0) >= limits['all-pages-hour'] || without >= salesLimit(limits, lowered)) {
        refusal = resting();
        return;
      }
      connections.forEach((each, i) => write(i, { hours: one(rows[i]?.hours, hour) }));
      const hours = one(all?.hours, hour);
      write(connections.length, { hours });
      for (const which of ['all-pages-alert', 'all-pages-hour']) {
        if (hours[hour] === limits[which]) alerts.push(which);
      }
    });
    alert(alerts);
    if (refusal) throw refusal;

    return {
      // Stripe made no page: the place counts for nothing.
      release() {
        const back = randomUUID();
        return store.run(async (t) => {
          const rows = await getAll(t, 'counts', names);
          if (rows.some((row) => row?.wrote === back)) return;
          rows.forEach((row, i) => {
            const taken = row?.hours?.[hour] ?? 0;
            if (taken) t.set('counts', names[i], { ...row, hours: { ...row.hours, [hour]: taken - 1 }, wrote: back });
          });
        });
      },

      opened(id) {
        if (account) return Promise.resolve();
        const rows = names.slice(0, -1);
        return store.run(async (t) => {
          const found = await getAll(t, 'counts', rows);
          t.set('counts', id, { rows: connections.map((each, i) => ({ name: rows[i], times: each.times })), endsAt });
          found.forEach((row, i) => {
            const open = row?.open ?? [];
            if (!open.includes(id)) t.set('counts', rows[i], { ...row, open: [...open, id], endsAt: row?.endsAt ?? endsAt });
          });
        });
      },
    };
  }

  // The checkouts among `ids` whose pages are open and were not made with Google.
  async function stillOpen(ids) {
    const rows = await Promise.all(ids.map((id) => store.get('orders', id)));
    return ids.filter((id, i) => rows[i]?.state === 'open-page' && rows[i].how !== 'google');
  }

  /**
   * For a sale without Google, and for the first warning or dispute about one, inside the transaction that writes
   * the order. It only reads: `write` is called after the caller's own reads, and gives the names of the alerts
   * to log once the transaction has landed. `close` lists checkouts to close at Stripe, and `tooMany` says that
   * the money goes back.
   */
  async function settled(order, t) {
    const sale = isSale(order);
    const trouble = isTrouble(order);
    if (!sale && !trouble) return { tooMany: false, close: [], write: () => [] };
    const time = now();
    const today = dayOf(time);
    const main = await t.get('switches', 'main');
    const limits = limitsOf(main);
    // Today first; the days before only where trouble has to be weighed against the sales.
    const dates = Array.from({ length: trouble ? Math.max(1, limits['trouble-days']) : 1 }, (_, i) => dayOf(time - i * DAY));
    const days = await getAll(t, 'days', dates);
    const from = sale ? (await t.get('counts', order.id))?.rows ?? [] : [];
    const connections = await getAll(t, 'counts', from.map((each) => each.name));

    const without = (days[0]?.without ?? 0) + (sale ? 1 : 0);
    const troubles = (days[0]?.trouble ?? 0) + (trouble ? 1 : 0);
    const total = (field, first) => days.slice(1).reduce((all, row) => all + (row?.[field] ?? 0), first);
    const lowers = trouble && !main?.loweredAt && total('trouble', troubles) > limits.trouble
      && total('trouble', troubles) * limits['trouble-share'] > total('without', without);
    const lowered = lowers || Boolean(main?.loweredAt);
    const most = salesLimit(limits, lowered);
    // No sale is taken past a fifth over the limit.
    const tooMany = sale && without > most + Math.floor(most / 5);

    let close = [];
    // The day's limit is met by a sale, or comes down below what is sold already.
    if (without >= most && (sale || lowers)) {
      const open = await store.list('orders', 'state', 'open-page');
      close = open.filter((row) => row.how !== 'google').map((row) => row.id);
    } else if (sale) {
      const full = from.flatMap((each, i) => {
        const row = connections[i];
        return row && (row.sales ?? 0) + 1 >= each.times * perConnection(limits, lowered) ? row.open ?? [] : [];
      });
      close = await stillOpen([...new Set(full)]);
    }
    close = close.filter((id) => id !== order.id);

    function write() {
      const alerts = [];
      t.set('days', today, { ...days[0], ...(sale && { without }), ...(trouble && { trouble: troubles }) });
      connections.forEach((row, i) => {
        if (row) t.set('counts', from[i].name, { ...row, sales: (row.sales ?? 0) + 1 });
      });
      if (sale) {
        for (const which of ['all-sales-alert', 'all-sales-day']) {
          if (without === limits[which]) alerts.push(which);
        }
      }
      if (lowers) {
        t.set('switches', 'main', { ...main, loweredAt: new Date(time) });
        alerts.push('all-sales-lowered');
      }
      return alerts;
    }

    return { tooMany, close, write };
  }

  /** Counts a refund that was asked for. It refuses none. */
  async function refund(connections) {
    const { endsAt, name } = await moment();
    const names = [...connections.map((each) => name('connection', each.name)), name('all')];
    const mine = randomUUID();
    let alerts = [];
    await store.run(async (t) => {
      const rows = await getAll(t, 'counts', names);
      if (rows.some((row) => row?.wrote === mine)) return;
      const limits = limitsOf(await t.get('switches', 'main'));
      rows.forEach((row, i) => t.set('counts', names[i], { ...row, refunds: (row?.refunds ?? 0) + 1, wrote: mine, endsAt }));
      alerts = (rows.at(-1)?.refunds ?? 0) + 1 === limits['all-refunds-alert'] ? ['all-refunds-alert'] : [];
    });
    alert(alerts);
  }

  /** Whether this connection may ask for a code now. A yes is counted. */
  async function ask(connections) {
    const { hour, endsAt, name } = await moment();
    const names = connections.map((each) => name('connection', each.name));
    const mine = randomUUID();
    let may = true;
    await store.run(async (t) => {
      const rows = await getAll(t, 'counts', names);
      if (rows.some((row) => row?.wrote === mine)) return;
      const limits = limitsOf(await t.get('switches', 'main'));
      may = connections.every(({ times }, i) => (rows[i]?.asks?.[hour] ?? 0) < times * limits['asks-hour']
        && sum(rows[i]?.asks) < times * limits['asks-day']);
      if (!may) return;
      rows.forEach((row, i) => t.set('counts', names[i], { ...row, asks: one(row?.asks, hour), wrote: mine, endsAt }));
    });
    return may;
  }

  /**
   * Whether a code may go to the address `key` now; a yes is counted. `purchase` is the checkout that it is
   * counted on, or null.
   */
  async function mail({ key, purchase = null }) {
    const { time, hour, endsAt, name } = await moment();
    const minute = minuteOf(time);
    const own = name('mail', key);
    const all = name('all');
    const mine = randomUUID();
    let may = true;
    let alerts = [];
    await store.run(async (t) => {
      const row = await t.get('counts', own);
      if (row?.wrote === mine) return;
      const everybody = await t.get('counts', all);
      const bought = purchase ? await t.get('mails', purchase) : null;
      const limits = limitsOf(await t.get('switches', 'main'));
      const sent = (everybody?.mails ?? 0) + 1;
      may = (row?.minutes?.[minute] ?? 0) < limits['mails-minute']
        && (row?.hours?.[hour] ?? 0) < limits['mails-hour']
        && sum(row?.hours) < limits['mails-day']
        && (bought?.sent ?? 0) < limits['mails-purchase']
        && sent <= limits['all-mails-day'];
      alerts = [];
      if (!may) return;
      const purchases = [...new Set([...row?.purchases ?? [], ...purchase ? [purchase] : []])];
      t.set('counts', own, {
        ...row, minutes: one(row?.minutes, minute), hours: one(row?.hours, hour), purchases, wrote: mine, endsAt,
      });
      t.set('counts', all, { ...everybody, mails: sent, endsAt });
      if (purchase) t.set('mails', purchase, { sent: (bought?.sent ?? 0) + 1 });
      alerts = ['all-mails-alert', 'all-mails-day'].filter((which) => sent === limits[which]);
    });
    alert(alerts);
    return may;
  }

  /** Counts a mail that leaves whatever the limits say: the one that confirms a refund. */
  async function notice() {
    const { endsAt, name } = await moment();
    const all = name('all');
    const mine = randomUUID();
    let alerts = [];
    await store.run(async (t) => {
      const row = await t.get('counts', all);
      if (row?.wrote === mine) return;
      const limits = limitsOf(await t.get('switches', 'main'));
      const sent = (row?.mails ?? 0) + 1;
      t.set('counts', all, { ...row, mails: sent, wrote: mine, endsAt });
      alerts = ['all-mails-alert', 'all-mails-day'].filter((which) => sent === limits[which]);
    });
    alert(alerts);
  }

  /** Sets an address's counts and its purchases' back to nothing. False when that was done today already. */
  async function clear(key) {
    const { endsAt, name } = await moment();
    const own = name('mail', key);
    // The purchases of the days before are found by their owner.
    const owned = (await store.list('orders', 'person', key)).map((row) => row.id);
    const mine = randomUUID();
    let done = true;
    await store.run(async (t) => {
      const row = await t.get('counts', own);
      if (row?.wrote === mine) return;
      done = !row?.cleared;
      if (!done) return;
      for (const id of new Set([...owned, ...row?.purchases ?? []])) t.remove('mails', id);
      t.set('counts', own, { cleared: true, wrote: mine, endsAt });
    });
    return done;
  }

  return { openPage, settled, refund, ask, mail, notice, clear };
}
