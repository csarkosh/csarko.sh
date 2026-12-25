/**
 * limits.mjs: how often a sign-in may start. The times of the starts are kept and counted, so the
 * numbers hold however the calls are spaced. Each running copy of the service counts its own.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const CALLER_A_MINUTE = 10;
const CALLER_AN_HOUR = 60;
// Behind one right-most address: whoever goes around Hosting can name a new caller with every call.
const EDGE_AN_HOUR = 600;
// All together. Past it somebody is told, but nothing is refused: that would be a cheap way to switch
// signing in off for everybody.
const ALERT_AN_HOUR = 20_000;
// So many callers are held, and as many right-most addresses, or a flood from countless networks would fill
// the memory.
const MOST_HELD = 100_000;

export function createLimits({ now = Date.now, log }) {
  // `callers` maps a caller, written "edge caller" where the call has a right-most address of its own,
  // and `edges` such an address alone, each to the times of its allowed starts, oldest first. A refused
  // start is not written down.
  const callers = new Map();
  const edges = new Map();
  let alertedAt = -Infinity;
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
    for (const map of [callers, edges]) {
      for (const [key, times] of map) {
        if (at - times.at(-1) >= HOUR) map.delete(key);
      }
    }
    let total = 0;
    for (const caller of callers.keys()) total += lastHour(callers, caller, at).length;
    if (total > ALERT_AN_HOUR && at - totalAlertedAt >= HOUR) {
      totalAlertedAt = at;
      log.alert('limit', { which: 'signin-total' });
    }
  }

  return {
    /** Counts a start and says whether it may go on. `edge` is null for a call through Hosting. */
    allow(kind, key) {
      if (kind !== 'signin') throw new RangeError(`no such limit: ${kind}`);
      const { caller, edge } = key;
      const at = now();
      sweep(at);
      const byEdge = edge === null ? [] : lastHour(edges, edge, at);
      if (byEdge.length >= EDGE_AN_HOUR) {
        if (at - alertedAt >= HOUR) {
          alertedAt = at;
          log.alert('limit', { which: kind });
        }
        return false;
      }
      // Within its edge: a call sent straight to the service can name anybody as its caller, and
      // must use up nothing but what is counted behind its own right-most address.
      const within = edge === null ? caller : `${edge} ${caller}`;
      const byCaller = lastHour(callers, within, at);
      if (byCaller.length >= CALLER_AN_HOUR) return false;
      if (byCaller.filter((time) => at - time < MINUTE).length >= CALLER_A_MINUTE) return false;
      hold(callers, within, [...byCaller, at]);
      if (edge !== null) hold(edges, edge, [...byEdge, at]);
      return true;
    },

    /** How many callers and right-most addresses are held. */
    get tracked() {
      return callers.size + edges.size;
    },
  };
}
