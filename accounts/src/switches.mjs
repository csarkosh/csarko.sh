/**
 * switches.mjs: what can be turned off without a deploy (sales, the EU, the UK, recording) and who
 * may use a copy that takes listed people only. They are in the database, in switches/main.
 */

import { SWITCHES } from '../countries.mjs';

const KEPT_FOR = 30_000;

export function createSwitches({ store, now = Date.now }) {
  let asked = null;
  let askedAt = -Infinity;

  const ask = async () => ({ ...SWITCHES, people: [], ...await store.get('switches', 'main') });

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
