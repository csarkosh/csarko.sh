/**
 * The Games page's routes under `/games/admin/*` (admin/CONTRACT.md, Games): the index card, the
 * people, and the mark that says a person (a browser in one game) is the owner's or is not. The
 * rows come from the games collector, the shaping from src/games-people.mjs, the marks from the
 * store.
 */

import { GAMES, gamesOf, ownersOf, peopleOf, kpisOf } from "./games-people.mjs";
import { savedPrefix, SAVED_SLUGS } from "./saved.mjs";
import { DAY_MS } from "./time.mjs";

export const GAMES_APP = "games";
/** People an answer holds at most, the newest. */
export const PEOPLE_CAP = 3000;
export const TREND_WEEKS = 12;
const WEEK_MS = 7 * DAY_MS;
const ID = /^[A-Za-z0-9_-]{4,64}$/;

/** The mark in `{ "value": { id, mark } }`, `mark` "me", "not" or null (takes it away), or null when the body is anything else. */
export function parseGameMark(body) {
  if (body === null) return null;
  try {
    const { id, mark } = JSON.parse(body)?.value ?? {};
    if (typeof id !== "string" || !ID.test(id) || !["me", "not", null].includes(mark)) return null;
    return { id, mark };
  } catch {
    return null;
  }
}

const messageOf = (error) => (error instanceof Error ? error.message : String(error));

export function createGamesQueries({ games, store, now = Date.now, log = console }) {
  /** The marks, or none and why: the people are still worth showing without them. */
  async function readMarks() {
    try {
      return { marks: await store.getGameMarks() };
    } catch (error) {
      log.error("admin: reading the games' marks failed", error);
      return { marks: {}, errors: { marks: messageOf(error) } };
    }
  }

  // Counted as a mark's write begins and ends, in this instance: an answer whose read one of them
  // crossed may hold the old marks, and is not saved after the deletion (saved.mjs).
  let marking = 0;
  const unsavedSince = (seen, answer) => (seen === marking ? answer : Object.defineProperty(answer, "unsaved", { value: true }));

  return {
    async kpis() {
      const seen = marking;
      const t = now();
      const at = new Date(t).toISOString();
      // No numbers: every value and prev null, the trends zeros, as the shell expects.
      const blank = (note, extra) => {
        const base = kpisOf(Array.from({ length: TREND_WEEKS }, () => []), { app: GAMES_APP, at });
        return { ...base, kpis: base.kpis.map((k) => ({ ...k, value: null, prev: null })), health: { status: "warning", note }, ...extra };
      };
      if (!games.configured) {
        return blank("Not configured (GAMES_LOG)", { notConfigured: { people: "GAMES_LOG", played: "GAMES_LOG", minutes: "GAMES_LOG", stopped: "GAMES_LOG" } });
      }
      let visits;
      try {
        visits = await games.visits();
      } catch (error) {
        // The index card shows the error on the Games tile rather than losing the whole card.
        log.error("admin: games kpis failed", error);
        return blank("The games query failed", { errors: { games: messageOf(error) } });
      }
      const { marks, errors } = await readMarks();
      const owners = ownersOf(visits, marks);
      // Twelve windows of 7 days ending now, oldest first.
      const weeks = Array.from({ length: TREND_WEEKS }, () => []);
      for (const v of visits) {
        const back = Math.max(0, Math.floor((t - Date.parse(v.first_at)) / WEEK_MS));
        if (back < TREND_WEEKS) weeks[TREND_WEEKS - 1 - back].push(v);
      }
      return unsavedSince(seen, { ...kpisOf(weeks.map((week) => peopleOf(week, { owners })), { app: GAMES_APP, at }), ...(errors ? { errors } : {}) });
    },

    /** The people of the visits in the last `days` x 24 hours; who is the owner, from every day read. */
    async people(days, tz = "UTC") {
      const t = now();
      const seen = marking;
      const head = { app: GAMES_APP, at: new Date(t).toISOString(), days };
      if (!games.configured) return { ...head, games: GAMES, people: null, total: null, capped: false, notConfigured: { games: "GAMES_LOG" } };
      const [visits, { marks, errors }] = await Promise.all([games.visits(), readMarks()]);
      const since = t - days * DAY_MS;
      const people = peopleOf(visits.filter((v) => Date.parse(v.first_at) >= since), { tz, owners: ownersOf(visits, marks) });
      return unsavedSince(seen, { ...head, games: gamesOf(people), people: people.slice(0, PEOPLE_CAP), total: people.length, capped: people.length > PEOPLE_CAP, ...(errors ? { errors } : {}) });
    },

    async mark({ id, mark }) {
      const at = new Date(now()).toISOString();
      marking += 1;
      await store.setGameMark(id, mark, at);
      marking += 1;
      // Every saved answer of this page (each range and zone, and the index card) has the old mark
      // in it, and would be drawn first. A failed delete leaves them until each is asked again.
      try {
        await store.deleteSaved(savedPrefix(SAVED_SLUGS["/games"]));
      } catch (error) {
        log.error("admin: deleting the games' saved answers failed", error);
      }
      return { ok: true, id, mark, at };
    },
  };
}
