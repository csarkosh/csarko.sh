/**
 * switches.mjs: what can be turned off without a deploy (sales, the EU, the UK, recording, paying without
 * Google, codes), who may use a copy that takes listed people only, the numbers of the limits, and since when
 * the day's sales are lowered, and `down`, the days on which the refund button did not work. They are in the
 * database, in switches/main.
 */

import { SWITCHES } from '../countries.mjs';
import { LIMITS } from '../limits.mjs';

const KEPT_FOR = 30_000;

/** The numbers of limits.mjs, with those that Cyrus has set over them. `kept` is switches/main, or null. */
export const limitsOf = (kept) => ({ ...LIMITS, ...kept?.limits });

export function createSwitches({ store, now = Date.now }) {
  let asked = null;
  let askedAt = -Infinity;

  const ask = async () => {
    const kept = await store.get('switches', 'main');
    return { ...SWITCHES, people: [], down: [], ...kept, limits: limitsOf(kept), loweredAt: kept?.loweredAt ?? null };
  };

  return {
    read() {
      if (now() - askedAt >= KEPT_FOR) {
        askedAt = now();
        // A read that failed is not kept: the next call asks again.
        asked = ask().catch((error) => {
          askedAt = -Infinity;
          throw error;
        });
      }
      return asked;
    },
  };
}
