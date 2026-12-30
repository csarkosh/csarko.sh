/**
 * The games' telemetry, another project's log read through Log Analytics
 * (`<GAMES_LOG>._AllLogs`): one saved query, `queries/games-visits.sql`, a row a page load, run by
 * the visits collector's runner with its own table name (five-minute cache). The job runs in this
 * service's project. It always reads the last GAMES_DAYS days: who the owner is, is decided over
 * all of them, so the caller cuts the range (src/games-queries.mjs).
 */

import { join } from "node:path";
import { createRunner } from "./visits.mjs";
import { hourlyRange } from "../time.mjs";

export const GAMES_DAYS = 98;
const TABLE = /`fps-csarko\.dayhike_telemetry\._AllLogs`/g;

export function createGames({ bigquery, projectId, config, cache, now = Date.now, ttlMs = 300_000, queriesDir = join(process.cwd(), "queries") }) {
  const tables = [[TABLE, `\`${config?.project}.${config?.dataset}._AllLogs\``]];
  const run = createRunner({ bigquery, projectId, cache, ttlMs, queriesDir, tables });

  return {
    get configured() {
      return Boolean(bigquery && config);
    },
    /** Every page load of the last GAMES_DAYS days, newest first. */
    visits() {
      const { start, end } = hourlyRange(GAMES_DAYS, now());
      return run("games-visits", { start, end });
    },
  };
}
