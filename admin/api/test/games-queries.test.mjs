import { test } from "node:test";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGamesQueries, parseGameMark, PEOPLE_CAP } from "../src/games-queries.mjs";
import { createGames, GAMES_DAYS } from "../src/collectors/games.mjs";
import { createMemoryStore, withGameMark } from "../src/store.mjs";
import { createCache } from "../src/cache.mjs";
import { GAMES } from "../src/games-people.mjs";
import { savedId, createSaver } from "../src/saved.mjs";

// Made-up places and ids throughout.
const NOW = Date.parse("2026-12-30T12:00:00Z");
const DAY = 86_400_000;
const quiet = { error() {}, warn() {}, log() {} };

const visit = (vid, daysAgo, o = {}) => {
  const at = new Date(NOW - daysAgo * DAY).toISOString();
  return { sid: `sid-${vid}-${daysAgo}`, vid, game: "dayhike", first_at: at, last_at: at, owner: false, os: "win32-x64", gpu: null, mobile: false, city: "Larkmouth", region: "Westshire", country: "GB", la: 52, lo: -2, started: true, beats: 4, ...o };
};

function source(visits, { store = createMemoryStore() } = {}) {
  return { store, queries: createGamesQueries({ games: { configured: true, async visits() { return visits; } }, store, now: () => NOW, log: quiet }) };
}

test("people: the visits of the last days, owners decided over all of them", async () => {
  const { queries } = source([visit("mine", 60, { owner: true }), visit("same", 2), visit("old", 40), visit("fresh", 0.5, { game: "salt-marsh", city: "Vessby" })]);
  const month = await queries.people(30, "UTC");
  assert.deepEqual([month.app, month.at, month.days, month.total, month.capped], ["games", new Date(NOW).toISOString(), 30, 2, false]);
  assert.deepEqual(month.games, [...GAMES, { id: "salt-marsh", name: "Salt Marsh", short: "Salt Marsh", ending: true, page: null }]);
  assert.deepEqual(month.people.map((p) => [p.id, p.own]), [["fresh", null], ["same", "like"]], "newest first; the owner is out of range and still known");
  assert.equal("errors" in month, false);
  const day = await queries.people(1, "UTC");
  assert.deepEqual(day.people.map((p) => p.id), ["fresh"]);
  assert.deepEqual((await queries.people(90, "UTC")).people.map((p) => p.id), ["fresh", "same", "old", "mine"]);
});

test("people: at most 3,000, with the real number", async () => {
  const many = Array.from({ length: PEOPLE_CAP + 5 }, (_, i) => visit(`browser-${i}`, i / 1000));
  const answer = await source(many).queries.people(7, "UTC");
  assert.equal(PEOPLE_CAP, 3000);
  assert.deepEqual([answer.people.length, answer.total, answer.capped], [3000, 3005, true]);
  assert.equal(answer.people[0].id, "browser-0", "the newest are kept");
});

test("a mark moves a person and can be taken away", async () => {
  const { queries } = source([visit("alpha", 1)]);
  const own = async () => (await queries.people(7, "UTC")).people[0].own;
  assert.deepEqual(await queries.mark({ id: "alpha", mark: "me" }), { ok: true, id: "alpha", mark: "me", at: new Date(NOW).toISOString() });
  assert.equal(await own(), "marked");
  await queries.mark({ id: "alpha", mark: "not" });
  assert.equal(await own(), null);
  assert.equal((await queries.mark({ id: "alpha", mark: null })).mark, null);
  assert.equal(await own(), null);
});

test("a mark deletes every saved answer of the page, and only of this page", async () => {
  const { queries, store } = source([visit("alpha", 1)]);
  const games = [
    savedId("games", "/admin/kpis", { tz: "UTC" }),
    ...[1, 7, 30, 90].map((days) => savedId("games", "/admin/query/people", { days: String(days), tz: "UTC" })),
    savedId("games", "/admin/query/people", { days: "7", tz: "Europe/Paris" }),
  ];
  const others = [savedId("csarko.sh", "/admin/kpis", { tz: "UTC" }), savedId("film", "/admin/kpis", { tz: "UTC" })];
  for (const id of [...games, ...others]) await store.writeSaved(id, { at: "t", body: "{}" });
  await queries.mark({ id: "alpha", mark: "me" });
  for (const id of games) assert.equal(await store.getSaved(id), null, decodeURIComponent(id));
  for (const id of others) assert.notEqual(await store.getSaved(id), null, decodeURIComponent(id));
});

test("a mark stands when the saved answers cannot be deleted", async () => {
  const marked = [];
  const logged = [];
  const store = { async setGameMark(id, mark) { marked.push([id, mark]); }, async deleteSaved() { throw new Error("quota"); } };
  const queries = createGamesQueries({ games: { configured: true }, store, now: () => NOW, log: { error: (...args) => logged.push(args[0]) } });
  assert.equal((await queries.mark({ id: "alpha", mark: "me" })).ok, true);
  assert.deepEqual(marked, [["alpha", "me"]]);
  assert.equal(logged.length, 1);
});

test("a robot's user agent drops a load; a Cubot phone's does not", () => {
  const sql = readFileSync(new URL("../queries/games-visits.sql", import.meta.url), "utf8");
  const [, strip, words] = /REGEXP_CONTAINS\(REGEXP_REPLACE\(IFNULL\(JSON_VALUE\(j\.ua\), ''\), r'\(\?i\)([^']+)', ''\), r'\(\?i\)([^']+)'\)\) AS robot/.exec(sql);
  const robot = (ua) => new RegExp(words, "i").test(ua.replace(new RegExp(strip, "gi"), ""));
  // Made-up user agents.
  assert.equal(robot("Mozilla/5.0 (Linux; Android 14; CUBOT P90) Chrome/140.0 Mobile Safari/537.36"), false);
  assert.equal(robot("Mozilla/5.0 (Linux; Android 14; Cubot X90) Chrome/140.0 Mobile Safari/537.36"), false);
  assert.equal(robot("Mozilla/5.0 (compatible; ExampleBot/1.0)"), true);
  assert.equal(robot("Mozilla/5.0 (Linux; Android 14; CUBOT P90) (compatible; ExampleBot/1.0)"), true);
  assert.equal(robot("Mozilla/5.0 HeadlessChrome/140.0"), true);
});

test("marks that cannot be read: the answer still comes, and says so", async () => {
  const store = { async getGameMarks() { throw new Error("quota"); } };
  const { queries } = source([visit("alpha", 1)], { store });
  const answer = await queries.people(7, "UTC");
  assert.equal(answer.people.length, 1);
  assert.deepEqual(answer.errors, { marks: "quota" });
  assert.deepEqual((await queries.kpis()).errors, { marks: "quota" });
});

test("the index card: players of 7 days against the 7 before, 12 weeks", async () => {
  const { queries } = source([visit("a", 1), visit("b", 2), visit("c", 8), visit("d", 80), visit("e", 90), visit("mine", 1, { owner: true, city: "Vessby" })]);
  const card = await queries.kpis();
  assert.deepEqual([card.app, card.at], ["games", new Date(NOW).toISOString()]);
  assert.deepEqual(card.kpis.map((k) => [k.key, k.value, k.prev]), [["people", 2, 1], ["played", 2, 1], ["minutes", 2, 2], ["stopped", 0, 0]]);
  assert.deepEqual(card.kpis[0].trend, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2], "90 days ago is before the twelve weeks");
  assert.equal(card.health.status, "good");
});

test("not configured, and a failed read", async () => {
  const none = createGamesQueries({ games: { configured: false }, store: createMemoryStore(), now: () => NOW, log: quiet });
  const answer = await none.people(30, "UTC");
  assert.deepEqual([answer.people, answer.total, answer.capped, answer.days], [null, null, false, 30]);
  assert.deepEqual(answer.notConfigured, { games: "GAMES_LOG" });
  assert.deepEqual(answer.games, GAMES);
  const card = await none.kpis();
  assert.deepEqual(card.kpis.map((k) => [k.value, k.prev]), [[null, null], [null, null], [null, null], [null, null]]);
  assert.equal(card.kpis[0].trend.length, 12);
  assert.deepEqual(card.health, { status: "warning", note: "Not configured (GAMES_LOG)" });
  assert.deepEqual(card.notConfigured, { people: "GAMES_LOG", played: "GAMES_LOG", minutes: "GAMES_LOG", stopped: "GAMES_LOG" });

  const broken = createGamesQueries({ games: { configured: true, async visits() { throw new Error("BigQuery games-visits failed: quota"); } }, store: createMemoryStore(), now: () => NOW, log: quiet });
  await assert.rejects(broken.people(30, "UTC"), /quota/);
  const failed = await broken.kpis();
  assert.deepEqual(failed.errors, { games: "BigQuery games-visits failed: quota" });
  assert.equal(failed.kpis[0].value, null);
  assert.equal(failed.health.status, "warning");
});

test("a mark's body", () => {
  const body = (value) => JSON.stringify({ value });
  assert.deepEqual(parseGameMark(body({ id: "ab_C-9", mark: "me" })), { id: "ab_C-9", mark: "me" });
  assert.deepEqual(parseGameMark(body({ id: "abcd", mark: null })), { id: "abcd", mark: null });
  for (const bad of [null, "", "nope", "{}", body(null), body({ id: "abcd" }), body({ id: "abc", mark: "me" }), body({ id: "a".repeat(65), mark: "me" }), body({ id: "ab/cd", mark: "me" }), body({ id: 12345, mark: "me" }), body({ id: "abcd", mark: "owner" })]) {
    assert.equal(parseGameMark(bad), null, String(bad));
  }
});

test("the store keeps marks, and past the cap the oldest go", async () => {
  const store = createMemoryStore();
  assert.deepEqual(await store.getGameMarks(), {});
  await store.setGameMark("alpha", "me", "2026-12-01T00:00:00Z");
  await store.setGameMark("bravo", "not", "2026-12-02T00:00:00Z");
  assert.deepEqual(await store.getGameMarks(), { alpha: "me", bravo: "not" });
  await store.setGameMark("alpha", null, "2026-12-03T00:00:00Z");
  assert.deepEqual(await store.getGameMarks(), { bravo: "not" });

  let entries = {};
  entries = withGameMark(entries, "one", "me", "2026-12-03T00:00:00Z", 2);
  entries = withGameMark(entries, "two", "me", "2026-12-01T00:00:00Z", 2);
  entries = withGameMark(entries, "three", "me", "2026-12-04T00:00:00Z", 2);
  assert.deepEqual(Object.keys(entries).sort(), ["one", "three"]);
});

// Given, so the test reads the query from any folder it is run in.
const queriesDir = fileURLToPath(new URL("../queries", import.meta.url));

test("the collector: one job over the last 98 days, its table rewritten, cached", async () => {
  const jobs = [];
  const bigquery = { async query(job) { jobs.push(job); return [[{ sid: "s", first_at: { value: "2026-12-30T11:00:00Z" } }]]; } };
  const games = createGames({ bigquery, projectId: "here", config: { project: "there-project", dataset: "game_logs" }, cache: createCache(), now: () => NOW, queriesDir });
  assert.equal(games.configured, true);
  assert.equal(GAMES_DAYS, 98);
  assert.deepEqual(await games.visits(), [{ sid: "s", first_at: "2026-12-30T11:00:00Z" }]);
  await games.visits();
  assert.equal(jobs.length, 1);
  assert.match(jobs[0].query, /FROM `there-project\.game_logs\._AllLogs`/);
  assert.doesNotMatch(jobs[0].query, /fps-csarko/);
  assert.deepEqual(jobs[0].params, { start: "2026-09-23T13:00:00Z", end: "2026-12-30T13:00:00Z" });

  assert.equal(createGames({ bigquery, projectId: "here", config: null, cache: createCache() }).configured, false);
  assert.equal(createGames({ bigquery: null, projectId: "here", config: { project: "p", dataset: "d" }, cache: createCache() }).configured, false);
});

const sqlText = () => readFileSync(new URL("../queries/games-visits.sql", import.meta.url), "utf8");

test("a beat that drew nothing (fps 0, a hidden tab) is neither play time nor in the median", () => {
  const sql = sqlText();
  assert.ok(sql.includes("COUNTIF(n = 'hb' AND IFNULL(SAFE_CAST(JSON_VALUE(j.fps) AS FLOAT64), -1) != 0) AS beats"));
  assert.ok(sql.includes("APPROX_QUANTILES(IF(n = 'hb', NULLIF(SAFE_CAST(JSON_VALUE(j.fps) AS FLOAT64), 0), NULL), 2)"));
});

test("a phone is told by its user agent, whether or not its graphics were read", () => {
  const sql = sqlText();
  const [, words] = /REGEXP_EXTRACT\(IFNULL\(JSON_VALUE\(j\.ua\), ''\), r'([^']+)'\)\) AS handset/.exec(sql);
  const handset = (ua) => new RegExp(words).exec(ua)?.[1] ?? null;
  // Made-up user agents.
  assert.equal(handset("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/605.1"), "iPhone");
  assert.equal(handset("Mozilla/5.0 (iPad; CPU OS 19_0 like Mac OS X) Safari/605.1"), "iPad");
  assert.equal(handset("Mozilla/5.0 (Linux; Android 16; K) Chrome/150.0 Mobile Safari/537.36"), "Android");
  assert.equal(handset("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1"), null);
  assert.ok(sql.includes("mobile OR handset IS NOT NULL AS mobile, handset,"));
});

test("a read that began before a mark, or during it, is not saved after it", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let held = true;
  const store = createMemoryStore();
  const queries = createGamesQueries({ games: { configured: true, async visits() { if (held) await gate; return [visit("alpha", 1)]; } }, store, now: () => NOW, log: quiet });
  const saver = createSaver({ store, log: quiet });
  const people = queries.people(30, "UTC");
  const card = queries.kpis();
  await queries.mark({ id: "alpha", mark: "me" });
  release();
  assert.equal(await saver.save("people", await people), false);
  assert.equal(await saver.save("card", await card), false);
  assert.ok(!Object.keys(await people).includes("unsaved"), "the answer itself is as before");
  held = false;
  assert.equal(await saver.save("people", await queries.people(30, "UTC")), true);
  assert.equal(await saver.save("card", await queries.kpis()), true);

  // While the mark is being written: the read sees the old marks and ends after the deletion.
  let written;
  const slow = { ...store, getGameMarks: store.getGameMarks, async setGameMark() { await new Promise((resolve) => { written = resolve; }); } };
  const during = createGamesQueries({ games: { configured: true, async visits() { if (held) await gate2; return [visit("alpha", 1)]; } }, store: slow, now: () => NOW, log: quiet });
  let free;
  const gate2 = new Promise((resolve) => { free = resolve; });
  held = true;
  const marking = during.mark({ id: "alpha", mark: "not" });
  const read = during.people(30, "UTC");
  written();
  await marking;
  free();
  assert.equal(await saver.save("people", await read), false);
});
