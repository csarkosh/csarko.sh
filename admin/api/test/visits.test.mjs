import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCache } from "../src/cache.mjs";
import { createVisits, journeyOf, renderSql, stitchJourneys, sumBy, plainRow, utcDates, zoneDates } from "../src/collectors/visits.mjs";
import { groupReferrers } from "../src/referrers.mjs";
import { UpstreamError } from "../src/http.mjs";

const rows = JSON.parse(readFileSync(new URL("./fixtures/visits-rows.json", import.meta.url), "utf8"));
const queriesDir = new URL("../queries/", import.meta.url).pathname;

// Each saved SQL file starts with a distinct comment; the fake matches on the file's first line,
// so a test knows which file ran.
function fakeBigQuery(calls = []) {
  const first = (name) => readFileSync(`${queriesDir}${name}.sql`, "utf8").split("\n")[0];
  return {
    async query({ query, params }) {
      const name = Object.keys(rows).find((n) => query.startsWith(first(n)));
      if (!name) throw new Error(`no fixture for query starting ${query.slice(0, 60)}`);
      assert.ok(query.includes("`p.d._AllLogs`") || query.includes("`p.h.goatcounter_history`"), "tables rewritten");
      assert.ok(!query.includes("{{"), "fragments spliced in");
      calls.push({ name, params });
      return [rows[name]];
    },
  };
}

const range = { start: "2026-10-13T00:00:00Z", end: "2026-10-16T00:00:00Z", prevStart: "2026-10-10T00:00:00Z", prevEnd: "2026-10-13T00:00:00Z" };
const make = (opts = {}) => {
  const calls = [];
  const v = createVisits({ bigquery: fakeBigQuery(calls), projectId: "p", dataset: "d", historyDataset: "h", historyUntil: "2026-10-14T00:00:00Z", cache: createCache(), queriesDir, ...opts });
  return { v, calls };
};

test("visits sums live and history rows by day and window, and a row without a visit still counts", async () => {
  const { v, calls } = make();
  const r = await v.visits(range);
  assert.deepEqual(r.current.perDay, [{ day: "2026-10-13", visits: 0, readers: null, pageviews: null }, { day: "2026-10-14", visits: 6, readers: 2, pageviews: null }, { day: "2026-10-15", visits: 2, readers: 2, pageviews: null }]);
  assert.equal(r.current.visits, 8);
  assert.equal(r.current.readers, 4, "readers from lib-visits' rows only");
  assert.equal(r.current.readersSince, "2026-10-14T00:00:00Z", "the window reaches before the cutover");
  assert.deepEqual(r.previous.perDay.map((d) => [d.day, d.visits]), [["2026-10-10", 3], ["2026-10-11", 4], ["2026-10-12", 0]]);
  assert.equal(r.previous.visits, 7);
  assert.deepEqual(calls.map((c) => c.name), ["visits", "history-visits"]);
  assert.deepEqual(calls[0].params, { start: range.start, end: range.end, prev_start: range.prevStart, prev_end: range.prevEnd, tz: "UTC" }, "UTC when no zone is asked for");
  assert.deepEqual(calls[1].params, { ...calls[0].params, until: "2026-10-14T00:00:00Z" });
});

test("visits cuts its days in the reader's zone: the queries get it, and the dates and the cutover's day are that zone's", async () => {
  const { v, calls } = make();
  const r = await v.visits(range, "America/Los_Angeles");
  assert.equal(calls[0].params.tz, "America/Los_Angeles");
  assert.equal(calls[1].params.tz, "America/Los_Angeles", "the history is re-cut too");
  // 2026-10-13T00:00Z is 5 pm on the 12th in Los Angeles, and the window ends 4:59 pm on the 15th.
  assert.deepEqual(r.current.perDay.map((d) => d.day), ["2026-10-12", "2026-10-13", "2026-10-14", "2026-10-15"]);
  // The cutover, 2026-10-14T00:00Z, falls on the 13th there: days before it have no readers.
  assert.deepEqual(r.current.perDay.map((d) => d.readers === null), [true, false, false, false]);
});

test("history is asked for by each query's own lower bound, as instants", async () => {
  const { v, calls } = make({ historyUntil: "2026-10-11T00:00:00Z" });
  await v.visits(range);
  await v.pages(range);
  // Pages' range starts after the cutover, but the range before it does not: its visitors come from the history.
  assert.deepEqual(calls.map((c) => c.name), ["visits", "history-visits", "pages", "history-pages"]);
  assert.deepEqual(calls.at(-1).params, { start: range.prevStart, end: range.prevEnd, until: "2026-10-11T00:00:00Z" });
});

test("history is not queried when the window starts after the cutover", async () => {
  const { v, calls } = make({ historyUntil: "2026-10-01T00:00:00Z" });
  await v.visits(range);
  assert.deepEqual(calls.map((c) => c.name), ["visits"]);
});

test("after the cutover every day has its readers, zero included, and no readersSince", async () => {
  const { v } = make({ historyUntil: "2026-10-01T00:00:00Z" });
  const r = await v.visits(range);
  assert.deepEqual(r.current.perDay.map((d) => [d.day, d.visits, d.readers]), [["2026-10-13", 0, 0], ["2026-10-14", 5, 2], ["2026-10-15", 2, 2]]);
  assert.equal(r.current.readers, 4);
  assert.equal(r.current.readersSince, null);
  assert.equal(r.previous.readers, 1);
});

test("journeyOf: a reader engaged 5 s on a page, saw two paths or clicked; a glance did none of them", () => {
  const step = (path, secs, stamp = "2026-10-15T15:32:16Z") => ({ stamp, path, title: "", nt: "navigate", secs, depth: null, reached: false, lcp: null, cls: null, inp: null });
  assert.equal(journeyOf(journeyRow({ steps: [step("/", 4)], last_click: null })).reader, false);
  assert.equal(journeyOf(journeyRow({ steps: [step("/", null)], last_click: null })).reader, false);
  assert.equal(journeyOf(journeyRow({ steps: [step("/", 5)], last_click: null })).reader, true);
  assert.equal(journeyOf(journeyRow({ steps: [step("/", null), step("/apps", null, "2026-10-15T15:32:30Z")], last_click: null })).reader, true);
  assert.equal(journeyOf(journeyRow({ steps: [step("/", null)], last_click: { stamp: "2026-10-15T15:33:00Z", ev: "out-github", u: "https://github.com/csarkosh" } })).reader, true);
});

test("pages merge history by path, the range before's too, and keep the rest from live rows", async () => {
  const { v } = make();
  const r = await v.pages(range);
  // The fake answers history-pages alike for both ranges: 10 visitors in each.
  assert.deepEqual(r[0], { path: "/", title: "Home", visitors: 16, previous: 13, pageviews: null, landed: 5, onward: 2, engagedMedian: 12, depthMedian: 40, lcp: 812, reached: null });
  assert.deepEqual([r[1].reached, r[1].lcp, r[1].depthMedian], [0.5, null, 88]);
});

test("places keep a row a placed city, and count the visits with no place apart", async () => {
  const { v } = make();
  const r = await v.places(range);
  assert.deepEqual(r.rows, [
    { city: "Shoreline", region: "Washington", country: "US", lat: 47.8, lon: -122.3, visitors: 3 },
    { city: null, region: null, country: "FR", lat: 46, lon: 2, visitors: 1 },
  ]);
  assert.equal(r.unplaced, 21);
});

test("referrers split into referrers (direct as empty name), campaigns and internal paths", async () => {
  const { v } = make();
  const r = await v.referrers(range);
  // Direct is 4 untagged visits and 1 tagged with a campaign of the site's own; google.com has the history's 7.
  assert.deepEqual(r.referrers, [{ name: "google.com", visitors: 10 }, { name: "chatgpt.com", visitors: 7 }, { name: "", visitors: 5 }]);
  assert.deepEqual(r.campaigns, [{ campaign: "substack", visitors: 1 }]);
  assert.deepEqual(r.paths, [{ from: "/", to: "/games", visitors: 2 }]);
});

test("a visit with no external referrer and an assistant's tag is that assistant's, grouped as ai, and its tag is no campaign", async () => {
  const { v } = make({ historyUntil: "2026-10-01T00:00:00Z" });
  const r = await v.referrers(range);
  // 5 arrived tagged utm_source=chatgpt.com with no referrer, 2 with chatgpt.com as the referrer itself.
  assert.deepEqual(r.referrers.find((x) => x.name === "chatgpt.com"), { name: "chatgpt.com", visitors: 7 });
  assert.equal(r.referrers.find((x) => x.name === "").visitors, 5, "the tagged visits are not direct as well");
  assert.ok(!r.campaigns.some((c) => c.campaign === "chatgpt.com"), "counted once, as a source");
  const { groups } = groupReferrers(r.referrers.map((x) => ({ name: x.name, count: x.visitors })));
  assert.equal(groups.find((g) => g.group === "ai").visitors, 7);
  assert.equal(groups.find((g) => g.group === "direct").visitors, 5);
  assert.equal(groups.reduce((n, g) => n + g.visitors, 0), 15, "every visit in one group");
});

const VISITS_QUERIES = ["visits", "pages", "referrers", "events", "journeys", "audience", "places"];
const botFragment = () => readFileSync(`${queriesDir}_bot.sql`, "utf8").replace(/^(--.*\n)+/, "").trim();

test("every visits query runs the one shared bot test over the page load, spliced in from _bot.sql", () => {
  const fragment = botFragment();
  for (const name of VISITS_QUERIES) {
    const file = readFileSync(`${queriesDir}${name}.sql`, "utf8");
    const sql = renderSql(name, queriesDir);
    assert.equal(file.split("{{bot}}").length, 2, `${name}.sql asks for the fragment once, and never in a comment`);
    assert.ok(sql.includes(`${fragment} AS bot`), `${name}: the fragment is the bot column`);
    assert.ok(!/\{\{|\}\}/.test(sql), `${name}: nothing left to splice`);
    assert.equal(sql.split("\n")[0], file.split("\n")[0], `${name}: the first line is the file's own`);
    assert.ok(!/s\.bot/.test(file), `${name}.sql keeps no copy of the rule`);
    assert.ok(/WHERE n = 'view' AND NOT bot/.test(sql), `${name}: views drop a bot's page load`);
  }
  for (const name of ["history-visits", "history-pages", "history-referrers", "history-events", "arkos-kpis", "finance-daily"]) {
    assert.equal(renderSql(name, queriesDir), readFileSync(`${queriesDir}${name}.sql`, "utf8"), `${name}: a file with no fragment is sent as it is`);
  }
  assert.throws(() => renderSql("_bot-missing", queriesDir), /ENOENT/);
});

test("the bot test: the flag, an impossible device, the Linux fleet from google.com and the game's tooling lobby", () => {
  const sql = botFragment();
  const flat = sql.replace(/\s+/g, " ");
  const n = (k) => `SAFE_CAST(JSON_VALUE(json_payload.${k}) AS INT64)`;
  const dpr1 = "SAFE_CAST(JSON_VALUE(json_payload.dpr) AS FLOAT64) = 1";
  const perLoad = "OVER (PARTITION BY JSON_VALUE(json_payload.id))";
  // One boolean expression, never NULL: a NULL would drop a real page load from `NOT bot`.
  assert.ok(sql.startsWith("(") && sql.endsWith(")"));
  assert.ok(!sql.includes(";") && !/\bSELECT\b/.test(sql), "an expression, not a statement");
  assert.equal(flat.match(/IFNULL\(LOGICAL_OR\(/g).length, 4, "every window is NULL-safe");
  assert.equal(flat.split(`${perLoad}, FALSE)`).length, 4, "the flag and device, the fleet's view and its leave, each over the page load");
  // The collector's flag and the Headless brand, as before.
  assert.ok(flat.includes("IFNULL(JSON_VALUE(json_payload.s.bot), 'false') = 'true'"));
  assert.ok(flat.includes("STARTS_WITH(IFNULL(JSON_VALUE(json_payload.s.bn), ''), 'Headless')"));
  // The device rules read the view row only.
  assert.ok(flat.includes("JSON_VALUE(json_payload.n) = 'view' AND IFNULL("));
  // D1: a viewport larger than its screen at pixel ratio 1, on headless Chrome's default 800x600 screen
  // only: a reader on a scaled display who zooms out reports the same at any other size.
  assert.ok(flat.includes(`(${dpr1} AND ${n("sw")} = 800 AND ${n("sh")} = 600 AND (${n("vw")} > 800 OR ${n("vh")} > 600))`));
  // D2 a square screen, D3 a viewport that is the screen at pixel ratio 1; Firefox is spared both.
  assert.ok(flat.includes(`(IFNULL(JSON_VALUE(json_payload.s.bn), '') != 'Firefox' AND ${n("sw")} > 0 AND (${n("sw")} = ${n("sh")} OR (${dpr1} AND ${n("vw")} = ${n("sw")} AND ${n("vh")} = ${n("sh")})))`));
  // D4: a phone-width viewport at pixel ratio 1, or on a named desktop OS whose screen is phone-width
  // too. A narrow window on a desktop at a higher pixel ratio, and an OS the collector cannot name, stay in.
  assert.ok(flat.includes(`(${n("vw")} BETWEEN 1 AND 480 AND (${dpr1} OR (JSON_VALUE(json_payload.s.os) IN ('Windows', 'macOS', 'Linux', 'ChromeOS') AND ${n("sw")} BETWEEN 1 AND 480)))`));
  assert.ok(!flat.includes("'other'"), "an unnamed OS is not a desktop");
  // F1: the cloud Linux profile from google.com, its window Chrome's own bars and nothing else, and
  // only while the load has no leave.
  assert.ok(flat.includes(`JSON_VALUE(json_payload.s.bn) = 'Chrome' AND JSON_VALUE(json_payload.s.os) = 'Linux' AND ${n("sw")} = 1920 AND ${n("sh")} = 1080 AND ${n("vw")} >= 1919 AND ${n("vh")} >= 992 AND ${dpr1} AND JSON_VALUE(json_payload.th) = 'light' AND JSON_VALUE(json_payload.s.rk) = 'external' AND JSON_VALUE(json_payload.s.rh) = 'google.com'`));
  assert.ok(flat.includes(`AND NOT IFNULL(LOGICAL_OR(JSON_VALUE(json_payload.n) = 'leave') ${perLoad}, FALSE)`));
  // T1: every row of a visit that opened the game's tooling lobby.
  assert.ok(flat.includes("LOGICAL_OR( JSON_VALUE(json_payload.p) = '/dayhike/game/0f1c2a3b-4d5e-4f60-8a9b-0c1d2e3f4a5b' ) OVER (PARTITION BY COALESCE(JSON_VALUE(json_payload.s.visit), JSON_VALUE(json_payload.id)))"));
  // Left out on purpose: a UTC clock alone, a stock viewport size, a visitor's language or zone.
  assert.ok(!/json_payload\.(tz|lg)\b/.test(sql));
});

test("reached the end is the leave's re and a scroll depth of 50 or more, wherever it is computed", () => {
  const reached = "LOGICAL_OR(JSON_VALUE(j.re) = 'true') AND MAX(SAFE_CAST(JSON_VALUE(j.sd) AS INT64)) >= 50 AS reached";
  assert.ok(readFileSync(`${queriesDir}pages.sql`, "utf8").includes(reached));
  assert.ok(readFileSync(`${queriesDir}journeys.sql`, "utf8").includes(reached));
  const events = readFileSync(`${queriesDir}events.sql`, "utf8");
  assert.ok(events.includes("GROUP BY b.id\n    HAVING LOGICAL_OR(JSON_VALUE(b.j.re) = 'true') AND MAX(SAFE_CAST(JSON_VALUE(b.j.sd) AS INT64)) >= 50"), "read-<slug> counts a page load once, by its deepest leave");
  for (const name of VISITS_QUERIES) {
    const sql = readFileSync(`${queriesDir}${name}.sql`, "utf8").split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n");
    for (const m of sql.matchAll(/\.re\) = 'true'\)?/g)) assert.ok(sql.slice(m.index, m.index + 90).includes(">= 50"), `${name}: re is never read without the depth`);
  }
});

test("referrers.sql hands a visit's tag over with its referrer row unless the referrer was external", () => {
  const sql = readFileSync(`${queriesDir}referrers.sql`, "utf8");
  assert.ok(sql.includes("IF(f.rk = 'external', '', IFNULL(f.campaign, '')) AS target"));
  assert.ok(sql.includes("FROM first_views GROUP BY name, target"));
});

test("events fold history (its one count stands for visitors and clicks) and lift (home) and (outbound) out of the rows", async () => {
  const { v } = make();
  const r = await v.events(range);
  assert.deepEqual(r.rows, [{ name: "out-github", visitors: 5, clicks: 6 }, { name: "link-example.org", visitors: 1, clicks: 1 }, { name: "read-a", visitors: 1, clicks: 1 }]);
  assert.equal(r.homeVisitors, 10);
  assert.equal(r.outboundVisitors, 5, "the live distinct visitors plus the history's out-* counts");
});

test("journeys come newest first, stitched across the UTC midnight roll, with the device and the suspect flag", async () => {
  const { v } = make();
  const rows = await v.journeys(range);
  assert.equal(rows.length, 3, "four visits, two of them one visitor");
  const [suspect, visit, fromChatGPT] = rows;
  assert.equal(suspect.started, "2026-10-14T23:59:00Z");
  assert.deepEqual(suspect.device, { browser: "Chrome", version: "148", os: "Windows", viewport: [1024, 768], screen: [null, null], dpr: null, darkened: null, controller: false, tz: "UTC", theme: "light", touch: false, lang: "en-US" });
  assert.equal(suspect.suspect, true);
  assert.equal(suspect.stitched, 0);
  assert.deepEqual(suspect.steps[0], { path: "/apps", title: "Apps", at: 0, left: null, secs: null, depth: null, read: null, nav: "navigate", lcp: null, cls: null, inp: null, back: false, seen: [] });

  assert.equal(visit.started, "2026-10-14T23:50:00Z");
  assert.deepEqual(visit.source, { kind: "external", host: "google.com", campaign: "substack" });
  assert.equal(visit.stitched, 1);
  assert.equal(visit.suspect, false);
  assert.deepEqual(visit.steps.map((s) => [s.path, s.at, s.left, s.secs, s.read, s.lcp, s.inp]), [["/", 0, 30, 30, null, 200, null], ["/research/x", 30, 790, 600, true, 250, 40], ["/games", 790, 805, 20, null, 300, null]]);
  assert.deepEqual(visit.exit, { kind: "click", event: "play-dayhike", url: "https://games.csarko.sh/dayhike", host: "games.csarko.sh" });
  assert.equal(visit.engaged, 650);

  // A link in a ChatGPT answer: no referrer, the tag alone. The journey names the assistant the
  // referrers count it under, and its kind stays the view's own.
  assert.deepEqual(fromChatGPT.source, { kind: "direct", campaign: "chatgpt.com", assistant: "chatgpt.com" });
  assert.equal(fromChatGPT.steps[0].read, true);
});

test("journeyOf: no external referrer and an assistant's tag names the assistant, as referrers() does; any other tag or a real referrer does not", () => {
  const sourceOf = (source) => journeyOf(journeyRow({ source })).source;
  assert.deepEqual(sourceOf({ rk: "direct", campaign: "chatgpt.com" }), { kind: "direct", campaign: "chatgpt.com", assistant: "chatgpt.com" });
  assert.deepEqual(sourceOf({ rk: null, campaign: "www.ChatGPT.com" }), { kind: "direct", campaign: "www.ChatGPT.com", assistant: "chatgpt.com" }, "the host, lower case, without www.");
  assert.deepEqual(sourceOf({ rk: "internal", rp: "/", campaign: "perplexity.ai" }), { kind: "internal", path: "/", campaign: "perplexity.ai", assistant: "perplexity.ai" }, "kind and path stay, so the stitching still reads them");
  assert.deepEqual(sourceOf({ rk: "external", rh: "google.com", campaign: "chatgpt.com" }), { kind: "external", host: "google.com", campaign: "chatgpt.com" }, "a real referrer keeps the visit");
  assert.deepEqual(sourceOf({ rk: "external", rh: "gemini.google.com", campaign: null }), { kind: "external", host: "gemini.google.com" }, "an assistant that sends its referrer needs no tag");
  assert.deepEqual(sourceOf({ rk: "direct", campaign: "substack" }), { kind: "direct", campaign: "substack" }, "a campaign of the site's own");
  assert.deepEqual(sourceOf({ rk: "direct", campaign: null }), { kind: "direct" });
});

test("journeyOf: the store page's own word on its colours, a controller and what was in use", () => {
  const j = journeyOf(journeyRow({ dark: "browser", pad: true, steps: [{ stamp: "2026-10-15T15:32:00Z", path: "/", host: "store.csarko.sh", title: "Store", nt: "navigate", secs: 20, depth: 90, lcp: 36968, pad: true, seen: ["games", "red-hunt"] }] }));
  assert.equal(j.device.darkened, "browser");
  assert.equal(j.device.controller, true);
  assert.deepEqual(j.steps[0].seen, ["games", "red-hunt"]);
  assert.equal(j.steps[0].host, "store.csarko.sh", "a step on another of the site's hosts names it");
  assert.equal(j.steps[0].lcp, null, "a controller's scroll never ends the reading");
});

test("audience groups by dimension", async () => {
  const { v } = make();
  const r = await v.audience(range);
  assert.deepEqual(r.themes, [{ name: "dark", visitors: 4 }]);
  assert.deepEqual(r.sizes, []);
});

test("a BigQuery failure is an upstream error, and the same window is cached", async () => {
  const { v, calls } = make();
  await v.audience(range);
  await v.audience(range);
  assert.equal(calls.filter((c) => c.name === "audience").length, 1);
  const broken = createVisits({ bigquery: { async query() { throw new Error("quota"); } }, projectId: "p", dataset: "d", historyDataset: "h", historyUntil: null, cache: createCache(), queriesDir });
  await assert.rejects(broken.audience(range), (e) => e instanceof UpstreamError && /BigQuery audience failed: quota/.test(e.message));
});

test("sumBy and plainRow", () => {
  assert.deepEqual(sumBy([{ k: "a", n: 1 }, { k: "b", n: 5 }, { k: "a", n: 2 }], "k", "n"), [{ k: "b", n: 5 }, { k: "a", n: 3 }]);
  assert.deepEqual(plainRow({ day: { value: "2026-10-14" }, n: 2, s: null }), { day: "2026-10-14", n: 2, s: null });
});

test("utcDates covers every date an hour-aligned window touches, so both windows are the same length", () => {
  assert.deepEqual(utcDates("2026-10-13T00:00:00Z", "2026-10-16T00:00:00Z"), ["2026-10-13", "2026-10-14", "2026-10-15"]);
  assert.equal(utcDates("2026-10-08T14:00:00Z", "2026-10-15T14:00:00Z").length, 8);
  assert.equal(utcDates("2026-10-01T14:00:00Z", "2026-10-08T14:00:00Z").length, 8);
});

test("zoneDates names the dates a window touches in a zone, across a DST change too", () => {
  assert.deepEqual(zoneDates("2026-10-13T00:00:00Z", "2026-10-16T00:00:00Z", "UTC"), utcDates("2026-10-13T00:00:00Z", "2026-10-16T00:00:00Z"));
  assert.deepEqual(zoneDates("2026-10-13T07:00:00Z", "2026-10-14T07:00:00Z", "America/Los_Angeles"), ["2026-10-13"], "a Los Angeles midnight to midnight is one day");
  assert.deepEqual(zoneDates("2026-11-01T07:00:00Z", "2026-11-02T08:00:00Z", "America/Los_Angeles"), ["2026-11-01"], "the 25-hour day DST ends on");
  assert.deepEqual(zoneDates("2026-10-22T03:00:00Z", "2026-10-22T05:00:00Z", "Asia/Kolkata"), ["2026-10-22"]);
});

const journeyRow = (over = {}) => ({
  started: "2026-10-15T15:32:16Z",
  source: { rk: "external", rh: "google.com", rp: null, campaign: null },
  device: { bn: "Safari", bv: 18, os: "iOS", vw: "390", vh: "844", tz: "America/New_York", th: "light", tp: "true", lg: "en-US" },
  steps: [
    { stamp: "2026-10-15T15:32:16Z", path: "/", title: "Home", nt: "navigate", secs: 41, depth: 70, reached: false, lcp: "180.0", cls: "0.0", inp: null },
    { stamp: "2026-10-15T15:32:17Z", path: "/", title: "Home", nt: "navigate", secs: null, depth: null, reached: false, lcp: null, cls: null, inp: null },
    { stamp: "2026-10-15T15:32:57Z", path: "/research/x", title: "X", nt: "navigate", secs: "185", depth: "100", reached: true, lcp: "220.0", cls: "0.02", inp: "30.0" },
  ],
  last_click: { stamp: "2026-10-15T15:36:10Z", ev: "out-github", u: "https://www.github.com/csarkosh" },
  ...over,
});

test("journeyOf keeps a page loaded twice within two seconds once, times each step and its leaving, and names the exit", () => {
  const j = journeyOf(journeyRow());
  assert.deepEqual(j.source, { kind: "external", host: "google.com" });
  assert.deepEqual(j.device, { browser: "Safari", version: "18", os: "iOS", viewport: [390, 844], screen: [null, null], dpr: null, darkened: null, controller: false, tz: "America/New_York", theme: "light", touch: true, lang: "en-US" });
  assert.deepEqual(j.steps, [
    { path: "/", title: "Home", at: 0, left: 41, secs: 41, depth: 70, read: null, nav: "navigate", lcp: 180, cls: 0, inp: null, back: false, seen: [] },
    { path: "/research/x", title: "X", at: 41, left: 234, secs: 185, depth: 100, read: true, nav: "navigate", lcp: 220, cls: 0.02, inp: 30, back: false, seen: [] },
  ]);
  assert.deepEqual(j.exit, { kind: "click", event: "out-github", url: "https://www.github.com/csarkosh", host: "github.com" });
  assert.equal(j.engaged, 226);
  assert.equal(j.stitched, 0);
  assert.equal(j.returns, 0);
  assert.equal(j.suspect, false);
});

test("journeyOf puts the steps in time order whatever order the row holds them, and marks the one a visitor came back to", () => {
  const j = journeyOf(journeyRow({
    steps: [
      { stamp: "2026-10-17T09:00:00Z", path: "/dayhike/party/abc", host: "games.csarko.sh", title: "Day Hike", nt: "spa", secs: 600, depth: null, reached: false, lcp: null, cls: null, inp: null },
      { stamp: "2026-10-17T08:59:40Z", path: "/dayhike/", host: "games.csarko.sh", title: "Day Hike", nt: "navigate", secs: 20, depth: null, reached: false, lcp: null, cls: null, inp: null },
      { stamp: "2026-10-15T15:32:16Z", path: "/", title: "Home", nt: "navigate", secs: 41, depth: 70, reached: false, lcp: "180.0", cls: "0.0", inp: null },
    ],
    last_click: null,
  }));
  assert.deepEqual(j.steps.map((s) => [s.path, s.at, s.back, s.nav]), [["/", 0, false, "navigate"], ["/dayhike/", 149244, true, "navigate"], ["/dayhike/party/abc", 149264, false, "spa"]]);
  assert.equal(j.returns, 1);
  assert.equal(j.engaged, 661);
  assert.equal(j.steps[0].host, undefined, "csarko.sh's own pages name no host");
  assert.equal(j.steps[1].host, "games.csarko.sh");
});

test("journeyOf: a reload is the same step with the larger time and depth, a doc not read says so, and the last step leaves at + secs", () => {
  const j = journeyOf(journeyRow({
    steps: [
      { stamp: "2026-10-15T15:32:16Z", path: "/research/x", title: "X", nt: "navigate", secs: 10, depth: 20, reached: false, lcp: "300.0", cls: null, inp: null },
      { stamp: "2026-10-15T15:33:00Z", path: "/research/x", title: "X", nt: "reload", secs: 90, depth: 100, reached: false, lcp: "150.0", cls: "0.1", inp: null },
    ],
    last_click: null,
  }));
  assert.deepEqual(j.steps, [{ path: "/research/x", title: "X", at: 0, left: 90, secs: 90, depth: 100, read: false, nav: "navigate", lcp: 300, cls: 0.1, inp: null, back: false, seen: [] }]);
  assert.deepEqual(j.exit, { kind: "left" });
  assert.equal(j.engaged, 90);
});

test("journeyOf: a click before the last view is not the exit, a direct visit has no host, an internal one carries its path, no leave means no engaged time", () => {
  const j = journeyOf(journeyRow({ source: { rk: "direct" }, last_click: { stamp: "2026-10-15T15:32:20Z", ev: "out-x", u: "https://x.com/" } }));
  assert.deepEqual(j.source, { kind: "direct" });
  assert.deepEqual(j.exit, { kind: "left" });
  assert.equal(j.steps.at(-1).left, 226, "at 41 plus 185 engaged seconds");
  const quiet = journeyOf(journeyRow({ steps: [{ stamp: "2026-10-15T15:32:16Z", path: "/", title: "Home", nt: null, secs: null, depth: null, reached: false, lcp: null, cls: null, inp: null }], last_click: null }));
  assert.equal(quiet.engaged, null);
  assert.equal(quiet.steps[0].left, null);
  assert.equal(quiet.steps[0].nav, null);
  assert.equal(quiet.suspect, false, "a New York clock is not suspect");
  assert.deepEqual(journeyOf(journeyRow({ source: { rk: "internal", rp: "/", campaign: "substack" } })).source, { kind: "internal", path: "/", campaign: "substack" });
  const unnamed = journeyOf(journeyRow({ last_click: { stamp: "2026-10-15T15:40:00Z", ev: null, u: "https://example.org/a" } }));
  assert.deepEqual(unnamed.exit, { kind: "click", event: null, url: "https://example.org/a", host: "example.org" });
  assert.equal(unnamed.steps.at(-1).left, 464, "the click's time");
});

test("journeyOf: suspect is a UTC clock with no engaged second on any page; vitals alone do not clear it", () => {
  const utc = { bn: "Chrome", bv: "148", os: "Windows", vw: "1024", vh: "768", tz: "UTC", th: "light", tp: "false", lg: "en-US" };
  const bare = { stamp: "2026-10-15T15:32:16Z", path: "/", title: "Home", nt: "navigate", secs: null, depth: null, reached: false, lcp: null, cls: null, inp: null };
  assert.equal(journeyOf(journeyRow({ device: utc, steps: [bare], last_click: null })).suspect, true);
  assert.equal(journeyOf(journeyRow({ device: utc, steps: [{ ...bare, secs: "0", depth: "100" }], last_click: null })).suspect, true, "a leave of zero seconds");
  assert.equal(journeyOf(journeyRow({ device: utc, steps: [{ ...bare, lcp: "900.0" }], last_click: null })).suspect, true, "vitals are what headless browsers send");
  assert.equal(journeyOf(journeyRow({ device: utc, steps: [{ ...bare, secs: 5 }], last_click: null })).suspect, false);
  assert.equal(journeyOf(journeyRow({ device: { ...utc, tz: "Europe/Rome" }, steps: [bare], last_click: null })).suspect, false, "a real timezone");
});

test("journeyOf: the exit compares raw stamps, so a click half a second after the last view is the exit", () => {
  const j = journeyOf(journeyRow({ steps: [{ stamp: "2026-10-15T15:32:16.900Z", path: "/", title: "Home", secs: 3, depth: 50, reached: false }], last_click: { stamp: "2026-10-15T15:32:17.300Z", ev: "out-github", u: "https://github.com/csarkosh" } }));
  assert.equal(j.exit.kind, "click");
});

const stitchable = (started, over = {}) => ({
  started,
  source: { kind: "direct" },
  device: { browser: "Chrome", version: "155", os: "macOS", viewport: [1544, 1256], tz: "America/New_York", theme: "dark", touch: false, lang: "en-US" },
  steps: [{ path: "/", title: "Home", at: 0, left: 50, secs: 50, depth: 80, read: null, nav: "navigate", lcp: 200, cls: 0, inp: null }],
  exit: { kind: "left" },
  engaged: 50,
  stitched: 0,
  suspect: false,
  ...over,
});
const second = (started, over = {}) => stitchable(started, { source: { kind: "internal", path: "/" }, steps: [{ path: "/games", title: "Games", at: 0, left: 10, secs: 10, depth: 30, read: null, nav: "navigate", lcp: 150, cls: 0, inp: null }], exit: { kind: "click", event: "play-dayhike", url: "https://games.csarko.sh/dayhike", host: "games.csarko.sh" }, engaged: 10, ...over });

test("stitchJourneys joins the half that began, after UTC midnight, on the page the first half left, same device, within 30 minutes", () => {
  const a = stitchable("2026-10-14T23:58:00Z");
  const b = second("2026-10-15T00:01:00Z");
  const out = stitchJourneys([b, a]);
  assert.equal(out.length, 1);
  assert.equal(out[0].started, a.started);
  assert.deepEqual(out[0].steps.map((s) => [s.path, s.at, s.left]), [["/", 0, 180], ["/games", 180, 190]]);
  assert.deepEqual(out[0].exit, b.exit, "the second half's exit");
  assert.equal(out[0].engaged, 60);
  assert.equal(out[0].stitched, 1);
  assert.equal(a.steps[0].left, 50, "the inputs are not changed");

  const joins = (over) => stitchJourneys([second("2026-10-15T00:01:00Z", over), a]).length === 1;
  assert.ok(joins({}));
  assert.ok(!joins({ source: { kind: "internal", path: "/games" } }), "a different page");
  assert.ok(!joins({ source: { kind: "external", host: "csarko.sh" } }), "not from our own page");
  assert.ok(!joins({ device: { ...a.device, viewport: [390, 844] } }), "a different device");
  assert.ok(!joins({ started: "2026-10-15T00:40:00Z" }), "more than 30 minutes after the first one left");
  assert.ok(!joins({ suspect: true }), "a suspect half never joins");
  assert.equal(stitchJourneys([second("2026-10-14T23:59:30Z"), a]).length, 2, "both halves on one UTC day: the hash did not roll, so they are two people");
  assert.deepEqual(stitchJourneys([]), []);
});

test("stitchJourneys picks the nearest first half, and a half already stitched three times takes no more", () => {
  // Two people on the same kind of device: A left / at 23:59:40, B is still on / since 23:58 when
  // midnight rolls and B goes on to /games at 00:01:00. B's first half says it left at 00:01:00.
  const a = stitchable("2026-10-14T23:59:10Z", { steps: [{ ...stitchable("x").steps[0], secs: 30, left: 30 }], engaged: 30 });
  const b1 = stitchable("2026-10-14T23:58:00Z", { steps: [{ ...stitchable("x").steps[0], secs: 180, left: 180 }], engaged: 180 });
  const b2 = second("2026-10-15T00:01:00Z");
  const out = stitchJourneys([b2, a, b1]);
  assert.equal(out.length, 2);
  const joined = out.find((j) => j.stitched === 1);
  assert.equal(joined.started, b1.started, "B's halves are one visit, A stays alone");
  assert.equal(out.find((j) => j.stitched === 0).started, a.started);

  const full = stitchable("2026-10-14T23:58:00Z", { stitched: 3 });
  assert.equal(stitchJourneys([second("2026-10-15T00:01:00Z"), full]).length, 2, "three joins is the cap");
});

test("a journey carries the city it was last placed in, null before the city database", () => {
  assert.deepEqual(journeyOf(journeyRow({ place: { ct: "Shoreline", rg: "Washington", cc: "US" } })).place, { city: "Shoreline", region: "Washington", country: "US" });
  assert.deepEqual(journeyOf(journeyRow({ place: { ct: null, rg: null, cc: "FR" } })).place, { city: null, region: null, country: "FR" });
  assert.equal(journeyOf(journeyRow()).place, null);
});

test("filtered pages pass the countries and the sources of the chosen groups, and leave the history out", async () => {
  const { v, calls } = make();
  await v.pages(range, { countries: ["US", "GB"], groups: ["ai", "direct"] });
  const pages = calls.find((c) => c.name === "pages");
  assert.deepEqual(pages.params.countries, ["US", "GB"]);
  // ChatGPT by referrer and by tag are ai; no referrer, untagged or tagged with the site's own campaign, is direct.
  assert.deepEqual(new Set(pages.params.sources), new Set(["|", "|chatgpt.com", "chatgpt.com|", "|substack"]));
  assert.ok(!calls.some((c) => c.name === "history-pages"), "the history cannot be filtered");
  const both = calls.filter((c) => c.name === "referrers").map((c) => c.params.start);
  assert.deepEqual(both, [range.start, range.prevStart], "the sources of the range before count too");
});

test("unfiltered pages keep every visit, and a group with no source in the range keeps none", async () => {
  const a = make();
  await a.v.pages(range);
  const all = a.calls.find((c) => c.name === "pages").params;
  assert.deepEqual([all.countries, all.sources], [["*"], ["*"]]);
  const b = make();
  await b.v.pages(range, { groups: ["video"] });
  assert.deepEqual(b.calls.find((c) => c.name === "pages").params.sources, ["\u0000none"]);
});

test("events count only clicks to Cyrus's own destinations: the films' videos are passed, and everyone else's are filtered in the SQL", async () => {
  const { v, calls } = make();
  await v.events(range);
  const { FILMS } = await import("../src/films.mjs");
  assert.deepEqual(calls.find((c) => c.name === "events").params.own_videos, FILMS.map((f) => f.videoId));
  const sql = readFileSync(`${queriesDir}events.sql`, "utf8");
  for (const use of ["FROM own_clicks WHERE ev IS NOT NULL", "FROM own_clicks WHERE ev IS NULL AND host IS NOT NULL", "'(outbound)', visit FROM own_clicks"]) assert.ok(sql.includes(use), use);
  assert.ok(!/FROM clicks WHERE/.test(sql), "no count reads every click");
  // The rule, as BigQuery's RE2 reads it: his profiles and hosts in, a look-alike out.
  const profile = /^https?:\/\/(www\.)?(linkedin\.com\/in\/csarkosh|github\.com\/csarkosh|youtube\.com\/@csarkosh|csarko\.substack\.com)([/?#]|$)/;
  assert.ok(profile.test("https://github.com/csarkosh/game-dayhike") && profile.test("https://www.youtube.com/@csarkosh"));
  assert.ok(!profile.test("https://github.com/csarkoshx") && !profile.test("https://www.youtube.com/watch?v=yBs_pMUDrrk"));
});

test("audience names a network by its owner and keeps its number as the id, an owner's commas and all", async () => {
  const { v } = make();
  const a = await v.audience(range);
  assert.deepEqual(a.networks, [{ name: "Comcast Cable Communications, LLC", asn: 7922, visitors: 4 }, { name: "AS15169", asn: 15169, visitors: 1 }]);
  assert.deepEqual(a.netkinds, [{ name: "isp", visitors: 5 }]);
  assert.deepEqual(a.connections, [{ name: "4g", visitors: 3 }]);
});

test("a journey carries its network and connection, null before lib-visits v0.7.0", () => {
  const j = journeyOf(journeyRow({ network: { an: "7922", ao: "Comcast", nk: null }, connection: { ect: "3g", rtt: "350", dl: "1.45", sd: true } }));
  assert.deepEqual(j.network, { asn: 7922, org: "Comcast", kind: null });
  assert.deepEqual(j.connection, { ect: "3g", rtt: 350, downlink: 1.45, saveData: true });
  const old = journeyOf(journeyRow());
  assert.equal(old.network, null);
  assert.equal(old.connection, null);
});

test("pages filtered by network pass its AS numbers, and every visit without one", async () => {
  const a = make();
  await a.v.pages(range, { networks: [7922] });
  assert.deepEqual(a.calls.find((c) => c.name === "pages").params.networks, ["7922"]);
  const b = make();
  await b.v.pages(range);
  assert.deepEqual(b.calls.find((c) => c.name === "pages").params.networks, ["*"]);
});

test("the bot test drops a page load on a cloud network (C1), and keeps VPNs and relays", () => {
  const sql = renderSql("visits", queriesDir);
  assert.ok(sql.includes("OR JSON_VALUE(json_payload.s.nk) = 'cloud'"));
  assert.ok(!/s\.nk\) = '(vpn|relay)'/.test(sql));
});
