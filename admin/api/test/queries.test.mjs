import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createQueries, weeklyTrend, snapshotAgo, eventKindOf } from "../src/queries.mjs";
import { createMemoryStore } from "../src/store.mjs";
import { addDays } from "../src/time.mjs";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const NOW = Date.parse("2026-10-12T15:30:00Z");
const TODAY = "2026-10-12";

/** Fakes for every collector: configured ones answer from the fixtures, the rest are switched off. */
function fakes({ visitsOn = true, gscOn = true, youtubeOn = false, githubToken = false, psiOn = false } = {}) {
  const perDay = [20, 25, 30, 28, 26, 27, 25].map((visits, i) => ({ day: `2026-10-0${6 + i}`, visits }));
  const eventRows = [
    { name: "out-linkedin", visitors: 18, clicks: 20 },
    { name: "out-github", visitors: 12, clicks: 12 },
    { name: "play-dayhike", visitors: 9, clicks: 11 },
    { name: "read-stylized-shader-looks", visitors: 6, clicks: 6 },
    { name: "watch-who-is-standing-in-my-hallway", visitors: 4, clicks: 4 },
    { name: "link-example.org", visitors: 2, clicks: 2 },
    { name: "signup", visitors: 1, clicks: 1 },
  ];
  const log = { error() {}, warn() {}, log() {} };
  return {
    visits: {
      configured: visitsOn,
      async visits() {
        return { current: { visits: 181, pageviews: null, perDay }, previous: { visits: 150, pageviews: null, perDay } };
      },
      async pages() {
        return [
          { path: "/", visitors: 90, pageviews: null, engagedMedian: 40, reached: null },
          { path: "/research/stylized-shader-looks", visitors: 40, pageviews: null, engagedMedian: 120, reached: 0.4 },
          { path: "/games", visitors: 20, pageviews: null, engagedMedian: 30, reached: null },
          { path: "/docs/old-slug", visitors: 7, pageviews: null, engagedMedian: 2, reached: null },
          { path: "/wp-login.php", visitors: 2, pageviews: null, engagedMedian: 0, reached: null },
          { path: "apps.csarko.sh/ide-arkos", visitors: 6, pageviews: null, engagedMedian: 25, reached: null },
          { path: "apps.csarko.sh/nope", visitors: 1, pageviews: null, engagedMedian: 0, reached: null },
          { path: "donate.csarko.sh/arkos", visitors: 1, pageviews: null, engagedMedian: 9, reached: null },
        ];
      },
      async referrers() {
        return {
          referrers: fixture("goatcounter-toprefs").stats.map((x) => ({ name: x.name, visitors: x.count })),
          campaigns: [{ campaign: "substack", visitors: 5 }],
          paths: [{ from: "/", to: "/games", visitors: 12 }],
        };
      },
      async events(range) {
        const prev = range.start < "2026-10-05";
        return { rows: prev ? eventRows.map((r) => ({ ...r, visitors: Math.floor(r.visitors / 2), clicks: Math.floor(r.clicks / 2) })) : eventRows, homeVisitors: 120, outboundVisitors: prev ? 12 : 24 };
      },
      async journeys() {
        return [{ started: "2026-10-15T15:51:34Z", source: { kind: "external", host: "github.com" }, device: { browser: "Chrome", version: "155", os: "macOS", viewport: [1544, 1256], tz: "America/New_York", theme: "dark", touch: false, lang: "en-US" }, steps: [{ path: "/", title: "Home", at: 0, left: 26, secs: 26, depth: 100, read: null, nav: "navigate", lcp: 216, cls: 0, inp: null }], exit: { kind: "left" }, engaged: 26, stitched: 0, suspect: false }];
      },
      async audience() {
        return {
          countries: [{ name: "US", visitors: 100 }],
          sizes: [], browsers: [], systems: [], languages: [], themes: [{ name: "dark", visitors: 70 }], viewports: [], touch: [], timezones: [],
        };
      },
    },
    gsc: {
      configured: gscOn,
      // Google has finished through yesterday in these fakes; the search ranges end there.
      async completeThrough(today) {
        return addDays(today, -1);
      },
      async query({ startDate, endDate, dimensions }) {
        // The previous period, whatever its length, gets one row on its first day.
        if (dimensions[0] === "date") return endDate < "2026-10-06" ? [{ keys: [startDate], clicks: 4, impressions: 90, ctr: 0.04, position: 20 }] : fixture("gsc-dates").rows;
        if (dimensions[0] === "query") return [{ keys: ["stylized shader"], clicks: 2, impressions: 30, ctr: 0.066, position: 8 }];
        return [{ keys: ["https://csarko.sh/research/stylized-shader-looks"], clicks: 2, impressions: 30, ctr: 0.066, position: 8 }];
      },
      async indexedOf(urls) {
        return { indexed: urls.length - 1, total: urls.length, missing: [urls.at(-1)] };
      },
      async sitemap() {
        return { lastDownloaded: "2026-10-11T03:00:00Z", errors: 0, warnings: 0 };
      },
    },
    youtube: { configured: youtubeOn, async channel() { return { subscribers: 40, views: 1200, videos: 2, videosList: [] }; } },
    github: {
      configured: githubToken,
      enabled: true,
      owner: "csarkosh",
      async all() {
        return [{ repo: "csarkosh/game-dayhike", stars: 3, forks: 0, watchers: 1, traffic: githubToken ? { views: 20, uniques: 9, clones: 2, referrers: [] } : null }];
      },
    },
    hn: { async mentions() { return { mentions: 0, items: [] }; } },
    psi: { configured: psiOn, async performance() { return { performance: 97, at: "2026-10-12T15:00:00Z" }; } },
    uptime: { async check() { return { up: true, status: 200, ttfbMs: 120, certDaysLeft: 70 }; } },
    hosting: { async lastDeployAt() { return "2026-10-11T20:00:00Z"; } },
    sitemap: { async urls() { return ["https://csarko.sh/", "https://csarko.sh/games", "https://csarko.sh/research/stylized-shader-looks"]; } },
    // The other hosts' sitemaps: the apps site has one, the donate site's fails to load here.
    sitemapFor: (host) => ({ async urls() { if (host === "apps.csarko.sh") return ["https://apps.csarko.sh/ide-arkos", "https://apps.csarko.sh/lib-visits"]; throw new Error(`no sitemap for ${host}`); } }),
    store: createMemoryStore(),
    config: { sitemapUrl: "https://csarko.sh/sitemap.xml" },
    now: () => NOW,
    log,
  };
}

test("weeklyTrend takes the latest snapshot of each week and zero where there is none", () => {
  const snapshots = [
    { date: "2026-10-12", visits7: 181 },
    { date: "2026-10-11", visits7: 170 },
    { date: "2026-10-04", visits7: 150 },
    { date: "2026-09-30", visits7: 140 },
    { date: "2026-09-25", visits7: 130 },
    { date: "2026-07-25", visits7: 99 },
  ];
  const trend = weeklyTrend(snapshots, "visits7", TODAY);
  assert.equal(trend.length, 12);
  assert.deepEqual(trend.slice(-2), [150, 181], "10-04 outranks 09-30 in the week ending 10-05, and 10-12 outranks 10-11");
  assert.equal(trend[9], 130, "the week ending 09-28");
  assert.equal(trend[0], 99, "the first of the twelve weeks is 07-21 to 07-27");
  assert.deepEqual(trend.slice(1, 9), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(weeklyTrend([], "visits7", TODAY), new Array(12).fill(0));
  assert.deepEqual(weeklyTrend([{ date: TODAY, visits7: null }], "visits7", TODAY).at(-1), 0, "a null counter reads as zero");
});

test("snapshotAgo finds the snapshot seven days back or the nearest older within a week", () => {
  const snapshots = [{ date: "2026-10-05" }, { date: "2026-10-03" }, { date: "2026-09-20" }];
  assert.equal(snapshotAgo(snapshots, TODAY, 7).date, "2026-10-05");
  assert.equal(snapshotAgo(snapshots.slice(1), TODAY, 7).date, "2026-10-03");
  assert.equal(snapshotAgo(snapshots.slice(2), TODAY, 7), null);
});

test("kpis assembles the four cards from the sources and the trend from the snapshots", async () => {
  const deps = fakes();
  await deps.store.writeSnapshot("2026-10-05", { visits7: 150, searchClicks7: 3, impressions7: 200, outbound7: 12 });
  await deps.store.writeSnapshot("2026-10-12", { visits7: 181, searchClicks7: 6, impressions7: 300, outbound7: 30 });
  const q = createQueries(deps);
  const body = await q.kpis();
  assert.equal(body.app, "csarko.sh");
  assert.equal(body.at, "2026-10-12T15:30:00.000Z");
  assert.deepEqual(body.kpis.map((k) => [k.key, k.label, k.value, k.prev, k.unit]), [
    ["visits", "Visits, 7 days", 181, 150, ""],
    ["search", "Search clicks, 28 days", 6, 4, ""],
    ["impressions", "Impressions, 28 days", 300, 90, ""],
    ["outbound", "Outbound clicks, 7 days", 34, 17, ""],
  ]);
  for (const k of body.kpis) assert.equal(k.trend.length, 12);
  assert.deepEqual(body.kpis[0].trend.slice(-2), [150, 181]);
  assert.deepEqual(body.kpis[1].trend.slice(-2), [3, 6]);
  assert.deepEqual(body.kpis[3].trend.slice(-2), [12, 30]);
  assert.equal(body.kpis[3].value, 34, "out-* and link-* clicks summed, not visitors");
  assert.deepEqual(body.kpis[0].trend.slice(0, 10), new Array(10).fill(0));
  assert.equal(body.health.status, "warning", "one sitemap URL is not indexed and a 404 path has 7 hits");
  assert.match(body.health.note, /1 of 3 pages not indexed/);
  assert.equal(body.notConfigured, undefined);
});

test("kpis with no credentials has null values, zero trends and a notConfigured hint, never a throw", async () => {
  const deps = fakes({ visitsOn: false, gscOn: false });
  const body = await createQueries(deps).kpis();
  assert.deepEqual(body.kpis.map((k) => k.value), [null, null, null, null]);
  assert.deepEqual(body.kpis[0].trend, new Array(12).fill(0));
  assert.deepEqual(body.notConfigured, { visits: "VISITS_DATASET", outbound: "VISITS_DATASET", search: "GSC_SA_KEY" });
  assert.equal(body.health.status, "good");
  assert.match(body.health.note, /unknown: lighthouse, indexing, 404s, sitemap fetch/);
});

test("the visits queries have the contract's shapes", async () => {
  const q = createQueries(fakes());
  const visits = await q.visits(7);
  assert.equal(visits.days, 7);
  assert.equal(visits.from, "2026-10-05T16:00:00Z");
  assert.equal(visits.current.visits, 181);
  assert.equal(visits.previous.visits, 150);
  assert.equal(visits.current.pageviews, null);
  assert.equal(visits.current.perDay.length, 7);
  assert.equal(visits.dayLabel, "utc");
  assert.equal(visits.label, undefined, "only days=1 carries a label");
  assert.equal((await q.visits(1)).label, "last 24 hours");
  assert.equal((await q.visits(7, "America/Los_Angeles")).dayLabel, "America/Los_Angeles", "the zone the days were cut in");

  const pages = await q.pages(7);
  assert.deepEqual(pages.rows.map((r) => [r.path, r.inSitemap]), [["/", true], ["/research/stylized-shader-looks", true], ["/games", true], ["/docs/old-slug", false], ["/wp-login.php", false], ["apps.csarko.sh/ide-arkos", true], ["apps.csarko.sh/nope", false], ["donate.csarko.sh/arkos", null]], "a page on another of our hosts is checked against that host's sitemap, null when it cannot be read");

  assert.deepEqual([pages.rows[1].engagedMedian, pages.rows[1].reached], [120, 0.4], "engaged time and the share read pass through");

  const referrers = await q.referrers(7);
  assert.equal(referrers.groups.length, 10);
  assert.equal(referrers.campaigns[0].campaign, "substack");
  assert.deepEqual(referrers.paths, [{ from: "/", to: "/games", visitors: 12 }], "the site's own edges pass through");

  const events = await q.events(7);
  assert.deepEqual(events.rows[0], { name: "out-linkedin", kind: "out", visitors: 18, clicks: 20 });
  assert.deepEqual(events.rows.map((r) => r.kind), ["out", "out", "play", "read", "watch", "out", "other"]);
  assert.equal(events.outboundRate, 0.2, "distinct visitors who clicked out over home visitors");

  const journeys = await q.journeys(7);
  assert.equal(journeys.rows[0].source.host, "github.com", "journeys pass through");

  const audience = await q.audience(7);
  assert.deepEqual(Object.keys(audience), ["countries", "sizes", "browsers", "systems", "languages", "themes", "viewports", "touch", "timezones"]);
  assert.equal(audience.countries[0].name, "US");
});

test("a visits query without a dataset says which variable is missing", async () => {
  const q = createQueries(fakes({ visitsOn: false }));
  const visits = await q.visits(30);
  assert.equal(visits.current, null);
  assert.equal(visits.dayLabel, "utc");
  assert.deepEqual(visits.notConfigured, { visits: "VISITS_DATASET" });
  assert.deepEqual((await q.pages(7)).notConfigured, { visits: "VISITS_DATASET" });
});

test("eventKindOf reads the prefix, counts an unnamed link out as out, and calls anything else other", () => {
  assert.equal(eventKindOf("out-github"), "out");
  assert.equal(eventKindOf("nav-film"), "nav");
  assert.equal(eventKindOf("link-example.com"), "out");
  assert.equal(eventKindOf("toc-rail"), "toc");
  assert.equal(eventKindOf("next-ground-fog-without-the-wall"), "next");
  assert.equal(eventKindOf("section-0"), "section");
  assert.equal(eventKindOf("start-webgpu-vs-webgl2"), "start");
  assert.equal(eventKindOf("filter-rendering"), "filter");
  for (const [name, kind] of [["get-ide-arkos", "get"], ["download-lib-visits", "download"], ["promo-ide-arkos", "promo"], ["tokens-app-macstats", "tokens"], ["release-ide-arkos", "release"], ["source-ide-arkos", "source"], ["app-ide-arkos", "app"], ["tier-context", "tier"], ["pay-arkos", "pay"], ["tipped", "tipped"], ["back", "back"]]) {
    assert.equal(eventKindOf(name), kind, `${name} on the apps and donate pages`);
  }
  assert.equal(eventKindOf("app-lib-visits"), "app", "an app card's link to its page is its own kind since 2026-11-01");
  for (const [name, kind] of [["lead-day-hike", "lead"], ["close-ide-arkos", "close"], ["after-the-last-trail", "after"], ["top-ide-arkos", "top"], ["term", "term"], ["crumb-home", "crumb"], ["author-home", "author"], ["nav-home", "nav"], ["series-webgpu-vs-webgl2", "series"], ["end-ground-fog-without-the-wall", "end"]]) {
    assert.equal(eventKindOf(name), kind, `${name} on a doc page since 2026-11-13`);
  }
});

test("search ends on Google's last finished day, with the lag note, per-day rows for every day, totals, previous, tops, indexed and sitemap", async () => {
  const search = await createQueries(fakes()).search(7);
  assert.equal(search.lag, "Search Console runs 2 to 3 days behind");
  assert.deepEqual([search.from, search.to], ["2026-10-05", "2026-10-11"], "through yesterday, not today");
  assert.equal(search.perDay.length, 7);
  assert.equal(search.perDay[0].day, "2026-10-05");
  assert.deepEqual(search.totals, { clicks: 6, impressions: 300, ctr: 0.02, position: (18.2 * 120 + 22 * 80 + 15 * 100) / 300 });
  assert.deepEqual(search.previous, { clicks: 4, impressions: 90 });
  assert.equal(search.queries[0].query, "stylized shader");
  assert.deepEqual(search.pages[0], { page: "https://csarko.sh/research/stylized-shader-looks", clicks: 2, impressions: 30 });
  assert.deepEqual(search.indexed, { indexed: 2, total: 3, missing: ["https://csarko.sh/research/stylized-shader-looks"] });
  assert.deepEqual(search.sitemap, { lastDownloaded: "2026-10-11T03:00:00Z", errors: 0, warnings: 0 });
  const off = await createQueries(fakes({ gscOn: false })).search(7);
  assert.equal(off.perDay, null);
  assert.deepEqual(off.notConfigured, { search: "GSC_SA_KEY" });
});

test("reach reports each source and the GitHub traffic hint without a token; YouTube is the Film page's", async () => {
  const deps = fakes({ youtubeOn: true });
  await deps.store.appendManual("substack", { at: "2026-10-01T00:00:00Z", value: 12 });
  const reach = await createQueries(deps).reach(7);
  assert.equal(reach.youtube, undefined, "the channel moved to the Film page (2026-11-16)");
  assert.equal(reach.github[0].traffic, null);
  assert.deepEqual(reach.notConfigured, { githubTraffic: "GITHUB_TOKEN" });
  assert.deepEqual(reach.hn, { mentions: 0, items: [] });
  assert.deepEqual(reach.substack.series, [{ at: "2026-10-01T00:00:00Z", value: 12 }]);
});

test("channel reports the YouTube channel with its prev from the snapshot a week back", async () => {
  const deps = fakes({ youtubeOn: true });
  await deps.store.writeSnapshot("2026-10-05", { youtube: { subscribers: 35, views: 1000 } });
  const channel = await createQueries(deps).channel(7);
  assert.equal(channel.youtube.subscribers, 40);
  assert.deepEqual(channel.youtube.prev, { subscribers: 35, views: 1000 });
  const off = await createQueries(fakes()).channel(7);
  assert.equal(off.youtube, null);
  assert.deepEqual(off.notConfigured, { youtube: "YOUTUBE_KEY" });
});

test("an address that now leads to the store is no 404 for the visits it had as a page", async () => {
  const deps = fakes();
  const paths = ["/projects", "/apps/", "/games", "/film", "/projects/nope", "apps.csarko.sh/projects"];
  deps.visits.pages = async () => paths.map((path) => ({ path, visitors: 9, pageviews: null, engagedMedian: 1, reached: null }));
  deps.sitemap.urls = async () => ["https://csarko.sh/"];
  const q = createQueries(deps);
  const pages = await q.pages(7);
  assert.deepEqual(pages.rows.map((r) => r.inSitemap), [null, null, null, null, false, false], "not judged, on csarko.sh alone and for those addresses alone");
  assert.deepEqual((await q.health(7)).notFound.map((n) => n.path), ["/projects/nope", "apps.csarko.sh/projects"]);
});

test("health reads Lighthouse from the latest snapshot, or runs it once when there is none", async () => {
  const deps = fakes({ psiOn: true });
  const q = createQueries(deps);
  const first = await q.health(7);
  assert.equal(first.lighthousePerformance, 97, "no snapshot yet: live run");
  assert.equal(first.lighthouseAt, "2026-10-12T15:00:00Z");
  assert.equal(first.up, true);
  assert.equal(first.ttfbMs, 120);
  assert.equal(first.certDaysLeft, 70);
  assert.equal(first.lastDeployAt, "2026-10-11T20:00:00Z");
  assert.deepEqual(first.notFound, [{ path: "/docs/old-slug", visitors: 7 }, { path: "/wp-login.php", visitors: 2 }, { path: "apps.csarko.sh/nope", visitors: 1 }]);
  assert.equal(first.sitemapFetchedAt, "2026-10-11T03:00:00Z");
  assert.deepEqual(first.indexed, { indexed: 2, total: 3 });
  assert.equal(first.indexedAt, "2026-10-12T15:30:00.000Z", "no snapshot yet: inspected live, now");
  assert.equal(first.overall.status, "warning");

  await deps.store.writeSnapshot("2026-10-12", {
    at: "2026-10-12T10:00:00.000Z",
    lighthousePerformance: 91,
    indexed: { indexed: 1, total: 3, missing: ["https://csarko.sh/games", "https://csarko.sh/research/stylized-shader-looks"] },
  });
  deps.psi.performance = async () => { throw new Error("must not run"); };
  deps.gsc.indexedOf = async () => { throw new Error("must not inspect on a request once a snapshot holds the result"); };
  const second = await q.health(7);
  assert.equal(second.lighthousePerformance, 91);
  assert.equal(second.lighthouseAt, "2026-10-12T10:00:00.000Z");
  assert.deepEqual(second.indexed, { indexed: 1, total: 3 }, "the snapshot's inspection, not a live one");
  assert.equal(second.indexedAt, "2026-10-12T10:00:00.000Z");
  assert.match(second.overall.note, /2 of 3 pages not indexed/);

  const search = await q.search(28);
  assert.deepEqual(search.indexed, { indexed: 1, total: 3, missing: ["https://csarko.sh/games", "https://csarko.sh/research/stylized-shader-looks"] }, "search reads the same stored result");
  assert.equal(search.indexedAt, "2026-10-12T10:00:00.000Z");
});

test("snapshot writes today's document with every counter and is idempotent for the day", async () => {
  const deps = fakes({ youtubeOn: true, githubToken: true, psiOn: true });
  const q = createQueries(deps);
  const doc = await q.snapshot();
  assert.equal(doc.date, TODAY);
  assert.equal(doc.at, "2026-10-12T15:30:00.000Z");
  assert.equal(doc.visits7, 181);
  assert.equal(doc.pageviews7, null);
  assert.equal(doc.searchClicks28, 6);
  assert.equal(doc.impressions28, 300);
  assert.equal(doc.searchClicks7, 6);
  assert.equal(doc.outbound7, 34);
  assert.deepEqual(doc.youtube, { subscribers: 40, views: 1200 });
  assert.deepEqual(doc.github, { "csarkosh/game-dayhike": { stars: 3, views14: 20, uniques14: 9, clones14: 2 } });
  assert.equal(doc.lighthousePerformance, 97);
  assert.deepEqual(doc.indexed, { indexed: 2, total: 3, missing: ["https://csarko.sh/research/stylized-shader-looks"] }, "the sitemap is inspected here, once a day");
  assert.equal(doc.up, true);
  assert.equal(doc.ttfbMs, 120);
  assert.equal(doc.notConfigured, undefined);
  const again = await q.snapshot();
  assert.equal((await deps.store.listSnapshots("2026-01-01", "2026-12-31")).length, 1);
  assert.deepEqual(again, doc);

  const partial = await createQueries(fakes({ visitsOn: false })).snapshot();
  assert.equal(partial.visits7, null);
  assert.equal(partial.outbound7, null);
  assert.deepEqual(partial.notConfigured, { visits: "VISITS_DATASET", events: "VISITS_DATASET", youtube: "YOUTUBE_KEY", lighthouse: "PSI_KEY" });
});

test("manual appends with the time and the store caps the series", async () => {
  const deps = fakes();
  const q = createQueries(deps);
  const r = await q.manual("substack", 12);
  assert.deepEqual(r, { ok: true, at: "2026-10-12T15:30:00.000Z" });
  for (let i = 0; i < 450; i += 1) await deps.store.appendManual("substack", { at: "x", value: i });
  assert.equal((await deps.store.getManual("substack")).length, 400);
});

/* ---- the Films card (YouTube Analytics, 2026-11-01) ---- */

/** A YouTube Analytics fake that counts its calls and can be made to fail. */
function fakeAnalytics() {
  const state = { calls: 0, fail: null };
  const call = (value) => { state.calls += 1; if (state.fail) throw new Error(state.fail); return value; };
  return {
    state,
    configured: true,
    async totals() { return call(new Map([["C1XsDuJE4MQ", { views: 70, estimatedMinutesWatched: 40, averageViewDuration: 41, averageViewPercentage: 74, subscribersGained: 2, likes: 5, shares: 1, comments: 0 }]])); },
    async daily(id, start, end) { return call([{ day: end, views: 10 }]); },
    async retention() { return call([{ ratio: 0.01, watch: 1, relative: 0.5 }]); },
    async sources() { return call([{ source: "SHORTS", views: 60, minutes: 30 }]); },
    async external() { return call([]); },
  };
}

test("films reads the snapshot's part and makes no YouTube call; live once an hour before the first", async () => {
  const deps = fakes();
  const yta = fakeAnalytics();
  let t = NOW;
  const q = createQueries({ ...deps, youtubeAnalytics: yta, now: () => t });

  const live = await q.films(7);
  assert.equal(live.days, 7);
  assert.equal(live.to, "2026-10-09", "three days back");
  assert.equal(live.at, "2026-10-12T15:30:00.000Z");
  assert.equal(live.films[0].slug, "the-last-trail");
  assert.equal(live.films[0].totals.views, 70);
  assert.equal(live.lag, "YouTube Analytics runs 2 to 3 days behind");
  const liveCalls = yta.state.calls;
  assert.ok(liveCalls > 0);
  t += 30 * 60_000;
  await q.films(30);
  assert.equal(yta.state.calls, liveCalls, "the live reports are made once an hour at most");

  await q.snapshot();
  const afterSnapshot = yta.state.calls;
  t += 2 * 3_600_000;
  const read = await q.films(90);
  assert.equal(yta.state.calls, afterSnapshot, "a page load costs no YouTube call once a snapshot holds the part");
  assert.equal(read.days, 90);
  assert.equal(read.at, "2026-10-12T16:00:00.000Z", "the snapshot's time");
  assert.equal(read.errors, undefined);
  assert.equal((await q.films(1)).days, 7, "no day view");
});

test("films without the consent is not configured, never a 500", async () => {
  const off = await createQueries({ ...fakes(), youtubeAnalytics: { configured: false } }).films(7);
  assert.equal(off.films, null);
  assert.deepEqual(off.notConfigured, { films: "YOUTUBE_OAUTH" });
  const absent = await createQueries(fakes()).films(30);
  assert.deepEqual(absent.notConfigured, { films: "YOUTUBE_OAUTH" });
  assert.equal(absent.days, 30);

  const doc = await createQueries({ ...fakes(), youtubeAnalytics: { configured: false } }).snapshot();
  assert.equal(doc.films, undefined);
  assert.equal(doc.notConfigured.films, "YOUTUBE_OAUTH");
});

test("filmKpis sums the films over YouTube's last seven days, with twelve weeks of their days and the channel's subscribers", async () => {
  const deps = fakes({ youtubeOn: true });
  await deps.store.writeSnapshot("2026-10-05", { youtube: { subscribers: 35, views: 1000 } });
  const yta = fakeAnalytics();
  const q = createQueries({ ...deps, youtubeAnalytics: yta, now: () => NOW });
  const week = await q.films(7);
  const k = await q.filmKpis();
  assert.equal(k.app, "film");
  assert.deepEqual(k.kpis.map((x) => x.key), ["views", "engaged", "watch", "subscribers"]);
  const views = k.kpis[0];
  assert.equal(views.value, week.films.reduce((n, f) => n + f.totals.views, 0));
  assert.equal(views.prev, week.films.reduce((n, f) => n + f.prev.views, 0));
  assert.equal(views.trend.length, 12);
  const lastWeek = week.films.reduce((n, f) => n + f.daily.reduce((m, r) => m + r.views, 0), 0);
  assert.equal(views.trend.at(-1), lastWeek, "the last week is the seven days the value counts");
  assert.equal(k.kpis[2].unit, "min");
  assert.equal(k.kpis[3].value, 40);
  assert.equal(k.kpis[3].prev, 35);
  assert.deepEqual(k.health, { status: "good", note: "YouTube Analytics through 2026-10-09" });

  const off = await createQueries({ ...fakes(), youtubeAnalytics: { configured: false } }).filmKpis();
  assert.deepEqual(off.kpis.map((x) => x.value), [null, null, null, null]);
  assert.deepEqual(off.notConfigured, { subscribers: "YOUTUBE_KEY", views: "YOUTUBE_OAUTH", engaged: "YOUTUBE_OAUTH", watch: "YOUTUBE_OAUTH" });
  assert.equal(off.health.status, "warning");
  assert.ok(off.kpis.every((x) => x.trend.length === 12));
});

test("a failed films step keeps the last good part with its age, and the rest of the day is still written", async () => {
  const deps = fakes();
  const yta = fakeAnalytics();
  let t = NOW;
  const q = createQueries({ ...deps, youtubeAnalytics: yta, now: () => t });
  const first = await q.snapshot();
  assert.equal(first.films.at, "2026-10-12T15:30:00.000Z");
  assert.equal(first.errors, undefined);

  // The next day the consent has been revoked.
  t += 86_400_000;
  yta.state.fail = "YouTube consent expired or was revoked: run admin/tools/youtube-consent.mjs";
  const second = await q.snapshot();
  assert.equal(second.date, "2026-10-13");
  assert.equal(second.visits7, 181, "the rest of the snapshot is written");
  assert.equal(second.errors.films, yta.state.fail);
  assert.equal(second.films.at, "2026-10-12T15:30:00.000Z", "the last good numbers, with their own time");
  assert.equal(second.films.error, yta.state.fail);
  assert.equal(second.films.films[0].periods["7"].totals.views, 70);

  const answer = await q.films(7);
  assert.equal(answer.at, "2026-10-12T15:30:00.000Z");
  assert.equal(answer.films[0].totals.views, 70);
  assert.deepEqual(answer.errors, { films: yta.state.fail });

  // With no good part to keep, nothing is written and the query says why.
  const fresh = fakes();
  const broken = fakeAnalytics();
  broken.state.fail = "youtube analytics 500: boom";
  const q2 = createQueries({ ...fresh, youtubeAnalytics: broken });
  const doc = await q2.snapshot();
  assert.equal(doc.films, undefined);
  assert.equal(doc.errors.films, "youtube analytics 500: boom");
  const none = await q2.films(7);
  assert.equal(none.films, null);
  assert.deepEqual(none.errors, { films: "youtube analytics 500: boom" });
});

test("health and search read the newest snapshot that holds their parts, not a newer document Modal's job opened (2026-10-30 to 11-01: 33 URLs inspected live, 34 s a load)", async () => {
  const deps = fakes({ psiOn: true });
  await deps.store.writeSnapshot("2026-10-11", {
    at: "2026-10-11T11:00:00.000Z",
    lighthousePerformance: 93,
    indexed: { indexed: 3, total: 3, missing: [] },
  });
  // Today's document, opened by Modal's job before the snapshot ran (or on a day it failed).
  await deps.store.writeSnapshot("2026-10-12", { finance: { modal: { at: "2026-10-12T10:50:00Z", rows: [] } } });
  deps.psi.performance = async () => { throw new Error("must not run Lighthouse on a request"); };
  deps.gsc.indexedOf = async () => { throw new Error("must not inspect on a request"); };
  const q = createQueries(deps);
  const health = await q.health(7);
  assert.equal(health.lighthousePerformance, 93);
  assert.equal(health.lighthouseAt, "2026-10-11T11:00:00.000Z");
  assert.deepEqual(health.indexed, { indexed: 3, total: 3 });
  assert.equal(health.indexedAt, "2026-10-11T11:00:00.000Z");
  const search = await q.search(28);
  assert.equal(search.indexedAt, "2026-10-11T11:00:00.000Z");
});
