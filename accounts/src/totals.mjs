/**
 * totals.mjs: how many people reached each step of buying, a day at a time, with nobody in them.
 *
 * days/<YYYY-MM-DD>   { opened, google, email, sent, paid }, each there once it has counted
 */

import { kindOf } from './log.mjs';

export function createTotals({ store, log }) {
  return {
    /** Counts one of `field` on the day of `day`. A count that fails stops nothing that somebody asked for. */
    async bump(day, field) {
      try {
        await store.bump('days', day.toISOString().slice(0, 10), { [field]: 1 });
      } catch (error) {
        log.line('totals', { severity: 'WARNING', ...kindOf(error) });
      }
    },
  };
}
