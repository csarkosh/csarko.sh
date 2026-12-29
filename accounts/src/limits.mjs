/**
 * limits.mjs: how often a sign-in may start, how often the calls of the buy page and of "It's yours" may be
 * made, and how often an account may tell the activity record something or download. The times of what was allowed are kept and counted, so the numbers hold however
 * the calls are spaced, in each running copy of the service.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// What one caller may do, [a minute, an hour], each kind counted by itself. A household behind one connection
// comes nowhere near any of them, its pages that wait for a payment and ask again included.
const CALLER = { signin: [10, 60], offer: [60, 600], checkout: [30, 200], address: [20, 100], bought: [90, 1200] };
// What all the callers behind one right-most address may do together, in one caller's numbers.
const EDGE_TIMES = 10;
// All sign-in starts together. Past it somebody is told; this count refuses nothing.
const ALERT_AN_HOUR = 20_000;
// What one account may do. A person who plays or watches comes nowhere near what it may tell the record,
// and a download reads every row of that.
const ACCOUNT_AN_HOUR = { note: 120, download: 10 };
// So many callers are held, as many right-most addresses and as many accounts, which bounds the memory they take.
const MOST_HELD = 100_000;

export function createLimits({ now = Date.now, log }) {
  // For each kind, `callers` maps a caller, written "edge caller" where the call has a right-most address of
  // its own, and `edges` such an address alone, each to the times of its allowed calls, oldest first. A refused
  // call is not written down.
  const calls = Object.fromEntries(Object.keys(CALLER).map((kind) => (
    [kind, { callers: new Map(), edges: new Map(), alertedAt: -Infinity }])));
  // For each thing an account does, its number to the times of it, apart from the starts.
  const accounts = { note: new Map(), download: new Map() };
  let totalAlertedAt = -Infinity;
  let sweptAt = -Infinity;

  const lastHour = (map, key, at) => (map.get(key) ?? []).filter((time) => at - time < HOUR);

  // The one whose last start is the oldest is forgotten first, and may start anew.
  function hold(map, key, times) {
    map.delete(key);
    map.set(key, times);
    if (map.size > MOST_HELD) map.delete(map.keys().next().value);
  }

  function sweep(at) {
    if (at - sweptAt < MINUTE) return;
    sweptAt = at;
    const ofCalls = Object.values(calls).flatMap(({ callers, edges }) => [callers, edges]);
    for (const map of [...ofCalls, ...Object.values(accounts)]) {
      for (const [key, times] of map) {
        if (at - times.at(-1) >= HOUR) map.delete(key);
      }
    }
    let total = 0;
    const { callers } = calls.signin;
    for (const caller of callers.keys()) total += lastHour(callers, caller, at).length;
    if (total > ALERT_AN_HOUR && at - totalAlertedAt >= HOUR) {
      totalAlertedAt = at;
      log.alert('limit', { which: 'signin-total' });
    }
  }

  function allowAccount(kind, number, at) {
    const times = lastHour(accounts[kind], number, at);
    if (times.length >= ACCOUNT_AN_HOUR[kind]) return false;
    hold(accounts[kind], number, [...times, at]);
    return true;
  }

  return {
    /**
     * Counts a call, or what an account does, and says whether it may go on. For a kind of CALLER the key is
     * { caller, edge }, with `edge` null for a call through Hosting, and for 'note' and 'download' the
     * account's number.
     */
    allow(kind, key) {
      const ofCall = Object.hasOwn(CALLER, kind);
      if (!ofCall && !Object.hasOwn(accounts, kind)) throw new RangeError(`no such limit: ${kind}`);
      const at = now();
      sweep(at);
      if (!ofCall) return allowAccount(kind, key, at);
      const [aMinute, anHour] = CALLER[kind];
      const held = calls[kind];
      const { caller, edge } = key;
      const byEdge = edge === null ? [] : lastHour(held.edges, edge, at);
      if (byEdge.length >= anHour * EDGE_TIMES) {
        if (at - held.alertedAt >= HOUR) {
          held.alertedAt = at;
          log.alert('limit', { which: kind });
        }
        return false;
      }
      // Within its edge: a call sent straight to the service can name anybody as its caller, and
      // must use up nothing but what is counted behind its own right-most address.
      const within = edge === null ? caller : `${edge} ${caller}`;
      const byCaller = lastHour(held.callers, within, at);
      if (byCaller.length >= anHour) return false;
      if (byCaller.filter((time) => at - time < MINUTE).length >= aMinute) return false;
      hold(held.callers, within, [...byCaller, at]);
      if (edge !== null) hold(held.edges, edge, [...byEdge, at]);
      return true;
    },

    /** How many callers and right-most addresses are held. */
    get tracked() {
      return Object.values(calls).reduce((sum, { callers, edges }) => sum + callers.size + edges.size, 0);
    },
  };
}
