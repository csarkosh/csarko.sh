/**
 * limits.mjs: how often a sign-in may start. The times of the starts are kept and counted, so the
 * numbers hold however the calls are spaced. Each running copy of the service counts its own.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const CALLER_A_MINUTE = 10;
const CALLER_AN_HOUR = 60;
const EDGE_AN_HOUR = 600;

export function createLimits({ now = Date.now, log }) {
  // Address to the times of its allowed starts, oldest first. A refused start is not written down,
  // so made-up callers cannot grow these past what the totals let through.
  const callers = new Map();
  const edges = new Map();
  let alertedAt = -Infinity;
  let sweptAt = -Infinity;

  const lastHour = (map, address, at) => (map.get(address) ?? []).filter((time) => at - time < HOUR);

  function sweep(at) {
    if (at - sweptAt < MINUTE) return;
    sweptAt = at;
    for (const map of [callers, edges]) {
      for (const [address, times] of map) {
        if (at - times.at(-1) >= HOUR) map.delete(address);
      }
    }
  }

  return {
    allow(kind, key) {
      if (kind !== 'signin') throw new RangeError(`no such limit: ${kind}`);
      const { caller, edge } = key;
      const at = now();
      sweep(at);
      const byEdge = lastHour(edges, edge, at);
      if (byEdge.length >= EDGE_AN_HOUR) {
        if (at - alertedAt >= HOUR) {
          alertedAt = at;
          log.alert('limit', { which: kind });
        }
        return false;
      }
      const byCaller = lastHour(callers, caller, at);
      if (byCaller.length >= CALLER_AN_HOUR) return false;
      if (byCaller.filter((time) => at - time < MINUTE).length >= CALLER_A_MINUTE) return false;
      callers.set(caller, [...byCaller, at]);
      edges.set(edge, [...byEdge, at]);
      return true;
    },

    /** How many addresses are held. */
    get tracked() {
      return callers.size + edges.size;
    },
  };
}
