/**
 * The saved queries, the index's KPIs and the daily snapshot: each
 * one asks the collectors it needs and shapes the answer for the page
 * (`admin/CONTRACT.md`). Nothing here talks to the network directly; the
 * collectors do, through the shared cache, so this file is tested with
 * fakes. The snapshot also runs the finance step when `finance`
 * (finance-queries.mjs) is given, merging its part into the day's document, and
 * the films step when `youtubeAnalytics` is (films.mjs, the Films card).
 *
 * Two conventions keep a half-configured service useful. A source whose
 * credential is missing yields `null` for its part of the answer and a
 * `notConfigured: { <part>: "<ENV NAME>" }` hint, never a 500, so the page
 * can say which secret to add. A source that is configured but fails yields
 * `null` and an `errors: { <part>: "<message>" }` entry when the answer has
 * other parts worth showing; a query with one source throws, which the route
 * turns into a 500.
 */

import * as gscMap from "./collectors/gsc.mjs";
import { groupReferrers } from "./referrers.mjs";
import { pathsOf, normalizePath, NotASitemap } from "./collectors/sitemap.mjs";
import { assessHealth } from "./health.mjs";
import { addDays, isoDate, hourlyRange, dailyRangeThrough } from "./time.mjs";
import { ANALYTICS_LAG } from "./collectors/youtube-analytics.mjs";
import { collectFilms, filmsAnswer, filmsDays, isFilmsPart } from "./films.mjs";
import { HOUR } from "./cache.mjs";

export const QUERY_NAMES = ["visits", "pages", "referrers", "events", "journeys", "audience", "places", "search", "reach", "health"];
/**
 * The Film page's queries, served under `/film` (app.mjs): the films and the YouTube channel moved
 * off the csarko.sh page to a top-level page of their own (Cyrus, 2026-11-16).
 */
export const FILM_QUERY_NAMES = ["films", "channel"];
export const FILM_APP = "film";
export const MANUAL_KEYS = ["substack"];
export const APP_NAME = "csarko.sh";
export const TREND_WEEKS = 12;

// toc, doc, next, series and end are a doc page's own links (its contents, a link in its text to
// another doc, a next question in its What next section (Keep reading until 2026-11-13), a part of
// its series and the next question after the author box); section is a section read for 5 s
// (2026-10-23). Since 2026-11-13 a doc page also sends lead, close and after (the link to its
// project in the opening, in What next and after the author box, each -<project slug>; top, its pill under the title, since 2026-11-15), term (a
// definition tapped open), crumb (crumb-home, the trail's Home link) and author (author-home, the
// author box's links to the home page). On an app's page (apps.csarko.sh, 2026-11-01): get (the bar's
// Install or Download pill), download (a release button), promo (the promo card), tokens (Buy me
// tokens), release and source (the footer's version and GitHub), each -<slug>; on donate.csarko.sh:
// tier (a tier picked), pay (the Stripe button), tipped (the thanks page, the tip made) and back.
const EVENT_KINDS = ["out", "play", "watch", "read", "nav", "start", "filter", "toc", "doc", "next", "series", "end", "section", "lead", "close", "after", "top", "term", "crumb", "author", "get", "download", "promo", "tokens", "release", "source", "app", "tier", "pay", "tipped", "back"];
/** The kind of an event name from its prefix: `out-github` is an outbound click, `read-<slug>` a read to the end; `link-<host>` (an unnamed link out) is `out` too. */
export function eventKindOf(name) {
  const prefix = String(name).split("-")[0];
  if (prefix === "link") return "out";
  return EVENT_KINDS.includes(prefix) ? prefix : "other";
}
/** Outbound clicks, the count: every out-* and link-* row's clicks summed (the KPI and the snapshot's `outbound7`). */
const outboundOf = (rows) => rows.filter((r) => eventKindOf(r.name) === "out").reduce((n, r) => n + (r.clicks ?? r.visitors), 0);

export function isQueryName(name) {
  return QUERY_NAMES.includes(name);
}

export function isFilmQueryName(name) {
  return FILM_QUERY_NAMES.includes(name);
}

/** The films' `key` summed over every film in a films answer (its totals, or its prev). */
const filmsSum = (answer, which, key) => (answer?.films ?? []).reduce((n, f) => n + Number(f?.[which]?.[key] ?? 0), 0);

/**
 * Twelve weekly sums of `key` over every film's daily rows, the last week ending on `through`
 * (YouTube's last finished day) and each week before it seven days earlier; a day with no row is 0.
 */
export function filmsWeekly(answer, key, through, weeks = TREND_WEEKS) {
  const byDay = new Map();
  for (const f of answer?.films ?? []) for (const r of f.daily ?? []) byDay.set(r.day, (byDay.get(r.day) ?? 0) + Number(r[key] ?? 0));
  const out = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const end = addDays(through, -7 * i);
    let n = 0;
    for (let d = 0; d < 7; d += 1) n += byDay.get(addDays(end, -d)) ?? 0;
    out.push(n);
  }
  return out;
}

export function isManualKey(key) {
  return MANUAL_KEYS.includes(key);
}

/**
 * Twelve weekly values from daily snapshots: for each of the last twelve
 * weeks ending today, the `field` of the latest snapshot in that week. The
 * snapshot's 7-day counters are rolling, so the snapshot taken on a week's
 * last day is that week's total; an earlier one is the closest we have, and
 * a week with no snapshot is zero, not missing, so the sparkline keeps its
 * twelve slots.
 */
export function weeklyTrend(snapshots, field, today, weeks = TREND_WEEKS) {
  const out = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const weekEnd = addDays(today, -7 * i);
    const weekStart = addDays(weekEnd, -6);
    let pick = null;
    for (const s of snapshots) if (s.date >= weekStart && s.date <= weekEnd && (pick === null || s.date > pick.date)) pick = s;
    const value = pick === null ? 0 : Number(pick[field]);
    out.push(Number.isFinite(value) ? value : 0);
  }
  return out;
}

/** The snapshot of `daysAgo` days back, or the nearest older one within a week, or null. */
export function snapshotAgo(snapshots, today, daysAgo = 7) {
  const target = addDays(today, -daysAgo);
  const floor = addDays(target, -6);
  let pick = null;
  for (const s of snapshots) if (s.date <= target && s.date >= floor && (pick === null || s.date > pick.date)) pick = s;
  return pick;
}

/** How far back a card looks for the newest snapshot holding its part. */
export const NEWEST_DAYS = 31;

export function createQueries({ visits, gsc, youtube, youtubeAnalytics = null, github, hn, psi, uptime, hosting, sitemap, sitemapFor, store, config, finance = null, now = Date.now, log = console }) {
  /**
   * `{ <field>: { value, at } }` for each field: the newest snapshot of the last NEWEST_DAYS that
   * holds it, read by those fields and `at` alone (absent fields are left out). Not the latest
   * document: Modal's job opens each day's document ten minutes before the snapshot fills it, and a
   * day whose snapshot failed holds Modal's part alone, so the newest document may carry none of the
   * snapshot's own parts. Health and Search then inspected the sitemap's 33 URLs live and Films
   * asked YouTube, 27 to 54 s a load (2026-10-30 to 11-01).
   */
  async function newestWith(...fields) {
    const today = isoDate(now());
    const docs = await store.listSnapshots(addDays(today, -NEWEST_DAYS), today, { fields: [...fields, "at"] });
    const out = {};
    for (const f of fields) {
      const d = docs.findLast((x) => x[f] !== undefined && x[f] !== null);
      if (d !== undefined) out[f] = { value: d[f], at: d.at ?? null };
    }
    return out;
  }

  /** Runs one part of an answer, reporting a missing credential or a failure instead of throwing. */
  async function part(hints, name, envName, configured, fn) {
    if (!configured) {
      hints.notConfigured[name] = envName;
      return null;
    }
    try {
      return await fn();
    } catch (error) {
      log.error(`admin: ${name} failed`, error);
      hints.errors[name] = error instanceof Error ? error.message : String(error);
      return null;
    }
  }

  const hints = () => ({ notConfigured: {}, errors: {} });
  const withHints = (body, h) => ({
    ...body,
    ...(Object.keys(h.notConfigured).length > 0 ? { notConfigured: h.notConfigured } : {}),
    ...(Object.keys(h.errors).length > 0 ? { errors: h.errors } : {}),
  });

  /** A Search Console range ending on the last day Google has finished, not today (see time.mjs). */
  async function searchRange(days, nowMs = now()) {
    return dailyRangeThrough(days, await gsc.completeThrough(isoDate(nowMs)));
  }

  /** Every report the Films card needs (films.mjs), as of `t`. */
  const films = (t) => collectFilms({ analytics: youtubeAnalytics, youtube, today: isoDate(t), at: new Date(t).toISOString(), log });

  // Before the first snapshot holds a films part, the query makes the reports itself, once an
  // hour at most (the reports are cached an hour too); a failure is not kept.
  let liveFilms = null;
  function filmsLive() {
    const t = now();
    if (liveFilms === null || t - liveFilms.t >= HOUR) {
      const promise = films(t);
      liveFilms = { t, promise };
      promise.catch(() => { if (liveFilms?.promise === promise) liveFilms = null; });
    }
    return liveFilms.promise;
  }

  /**
   * The snapshot's films step: today's reports, or, when they fail, the last good part again
   * with the error and its own `at`, so the card keeps its numbers and says how old they are
   * instead of going blank. Null (nothing written) when there is no part to keep.
   */
  async function filmsStep(h, t) {
    if (!youtubeAnalytics.configured) {
      h.notConfigured.films = "YOUTUBE_OAUTH";
      return null;
    }
    try {
      return await films(t);
    } catch (error) {
      log.error("admin: films failed", error);
      const message = error instanceof Error ? error.message : String(error);
      h.errors.films = message;
      const last = (await newestWith("films")).films?.value;
      return isFilmsPart(last) ? { ...last, error: message, failedAt: new Date(t).toISOString() } : null;
    }
  }

  // Pages csarko.sh had that now redirect to the store (firebase.json): visits from before are no 404s.
  const MOVED_PATHS = new Set(["/projects", "/apps", "/games", "/film"]);

  const requireVisits = () => (visits.configured ? null : { notConfigured: { visits: "VISITS_DATASET" } });

  async function sitemapPaths(h) {
    const urls = await part(h, "sitemap", "SITEMAP_URL", true, () => sitemap.urls());
    return urls === null ? null : pathsOf(urls);
  }

  /**
   * Whether a pages row's path is in its host's sitemap: csarko.sh's for a plain path, and for
   * a path named with another of our hosts (`apps.csarko.sh/ide-arkos`) that host's own
   * sitemap, fetched through `sitemapFor(host)` when the server gives one; null when it cannot
   * be read, or for an address that moved to the store, as the contract says.
   */
  async function inSitemapOf(rows, h) {
    const paths = await sitemapPaths(h);
    const hosts = new Map();
    const hostPaths = async (host) => {
      if (!hosts.has(host)) {
        hosts.set(host, (async () => {
          if (typeof sitemapFor !== "function") return null;
          try { return pathsOf(await sitemapFor(host).urls()); } catch (error) {
            // A host that has no sitemap is not a failure, only a host whose paths are not judged.
            if (!(error instanceof NotASitemap)) log.error(`admin: sitemap of ${host} failed`, error);
            return null;
          }
        })());
      }
      return hosts.get(host);
    };
    return Promise.all(rows.map(async (r) => {
      const path = String(r.path);
      if (path.startsWith("/")) {
        const bare = normalizePath(path);
        return paths === null || (MOVED_PATHS.has(bare) && !paths.has(bare)) ? null : paths.has(bare);
      }
      const slash = path.indexOf("/");
      const host = slash < 0 ? path : path.slice(0, slash);
      const own = await hostPaths(host);
      return own === null ? null : own.has(normalizePath(slash < 0 ? "/" : path.slice(slash)));
    }));
  }

  async function notFoundOf(rows, h) {
    const paths = await sitemapPaths(h);
    if (paths === null) return null;
    // Each row against its own host's sitemap; a row whose host's sitemap could not be read is
    // not called a 404.
    const inSitemap = await inSitemapOf(rows, h);
    return rows.filter((r, i) => r.visitors > 0 && inSitemap[i] === false).map((r) => ({ path: r.path, visitors: r.visitors }));
  }

  const queries = {
    // The perDay rows are cut on the reader's days (`tz`, the page's zone; `dayLabel` names it,
    // "utc" for UTC), and days=1 is the last 24 hours, not a calendar day.
    async visits(days, tz = "UTC") {
      const range = hourlyRange(days, now());
      const head = { days, from: range.start, to: range.end, dayLabel: tz === "UTC" ? "utc" : tz, ...(days === 1 ? { label: "last 24 hours" } : {}) };
      const empty = requireVisits();
      if (empty) return { ...head, current: null, previous: null, ...empty };
      const { current, previous } = await visits.visits(range, tz);
      return { ...head, current, previous };
    },

    // `filters`: { countries, groups, networks }, the What they read card's (2026-11-21); see visits.pages.
    async pages(days, _tz, filters = {}) {
      const empty = requireVisits();
      if (empty) return { rows: null, ...empty };
      const range = hourlyRange(days, now());
      const h = hints();
      const rows = await visits.pages(range, filters);
      const inSitemap = await inSitemapOf(rows, h);
      return withHints({ rows: rows.map((r, i) => ({ ...r, inSitemap: inSitemap[i] })) }, h);
    },

    async referrers(days) {
      const empty = requireVisits();
      if (empty) return { groups: null, rows: null, campaigns: null, paths: null, ...empty };
      const range = hourlyRange(days, now());
      const r = await visits.referrers(range);
      return { ...groupReferrers(r.referrers.map((x) => ({ name: x.name, count: x.visitors }))), campaigns: r.campaigns, paths: r.paths };
    },

    async events(days) {
      const empty = requireVisits();
      if (empty) return { rows: null, outboundVisitors: null, outboundRate: null, ...empty };
      const range = hourlyRange(days, now());
      const e = await visits.events(range);
      const rows = e.rows.map((r) => ({ name: r.name, kind: eventKindOf(r.name), visitors: r.visitors, clicks: r.clicks }));
      // Distinct visitors who clicked out at all over the home page's, so it cannot pass 100%.
      return { rows, outboundVisitors: e.outboundVisitors, outboundRate: e.homeVisitors > 0 ? Math.min(1, e.outboundVisitors / e.homeVisitors) : null };
    },

    async journeys(days) {
      const empty = requireVisits();
      if (empty) return { rows: null, ...empty };
      return { rows: await visits.journeys(hourlyRange(days, now())) };
    },

    async audience(days) {
      const empty = requireVisits();
      if (empty) return { countries: null, sizes: null, browsers: null, systems: null, languages: null, themes: null, viewports: null, touch: null, timezones: null, networks: null, netkinds: null, connections: null, rtts: null, ...empty };
      return visits.audience(hourlyRange(days, now()));
    },

    // The visitors' cities (2026-11-21): one row a city, and `unplaced`, the visits with none.
    async places(days) {
      const empty = requireVisits();
      if (empty) return { rows: null, unplaced: null, ...empty };
      return visits.places(hourlyRange(days, now()));
    },

    async search(days) {
      const base = { lag: gscMap.GSC_LAG };
      if (!gsc.configured) return { ...base, perDay: null, totals: null, previous: null, queries: null, pages: null, indexed: null, sitemap: null, notConfigured: { search: "GSC_SA_KEY" } };
      const r = await searchRange(days);
      const h = hints();
      const [dateRows, prevRows, queryRows, pageRows, urls, latest] = await Promise.all([
        gsc.query({ startDate: r.startDate, endDate: r.endDate, dimensions: ["date"] }),
        gsc.query({ startDate: r.prevStartDate, endDate: r.prevEndDate, dimensions: ["date"] }),
        gsc.query({ startDate: r.startDate, endDate: r.endDate, dimensions: ["query"], rowLimit: 100 }),
        gsc.query({ startDate: r.startDate, endDate: r.endDate, dimensions: ["page"], rowLimit: 100 }),
        part(h, "sitemap", "SITEMAP_URL", true, () => sitemap.urls()),
        newestWith("indexed"),
      ]);
      const perDay = gscMap.perDayOf(dateRows, r.startDate, r.endDate);
      const prevTotals = gscMap.totalsOf(gscMap.perDayOf(prevRows, r.prevStartDate, r.prevEndDate));
      // The indexing result is the daily snapshot's (see health()); live only before the first snapshot.
      const stored = latest.indexed?.value ?? null;
      const [indexed, sitemapState] = await Promise.all([
        stored ?? (urls === null ? null : part(h, "indexed", "GSC_SA_KEY", true, () => gsc.indexedOf(urls))),
        part(h, "sitemapState", "GSC_SA_KEY", true, () => gsc.sitemap(config.sitemapUrl)),
      ]);
      return withHints({
        ...base,
        from: r.startDate,
        to: r.endDate,
        perDay,
        totals: gscMap.totalsOf(perDay),
        previous: { clicks: prevTotals.clicks, impressions: prevTotals.impressions },
        queries: gscMap.topRowsOf(queryRows, "query"),
        pages: gscMap.topRowsOf(pageRows, "page").map(({ page, clicks, impressions }) => ({ page, clicks, impressions })),
        indexed,
        indexedAt: indexed === null ? null : stored === null ? new Date(now()).toISOString() : latest.indexed.at,
        sitemap: sitemapState,
      }, h);
    },

    async reach() {
      const h = hints();
      const [repos, mentions, series] = await Promise.all([
        part(h, "github", "GITHUB_OWNER", github.enabled, () => github.all()),
        part(h, "hn", "HN", true, () => hn.mentions()),
        store.getManual("substack"),
      ]);
      if (repos !== null && !github.configured) h.notConfigured.githubTraffic = "GITHUB_TOKEN";
      return withHints({ github: repos, hn: mentions, substack: { series } }, h);
    },

    /** The Film page's Channel card: the YouTube channel now, and its subscribers and views in the snapshot a week back. */
    async channel() {
      const h = hints();
      const today = isoDate(now());
      const [snapshots, channel] = await Promise.all([
        store.listSnapshots(addDays(today, -14), today, { fields: ["youtube"] }),
        part(h, "youtube", "YOUTUBE_KEY", youtube.configured, () => youtube.channel()),
      ]);
      const ago = snapshotAgo(snapshots, today, 7);
      const yt = channel === null ? null : { ...channel, prev: ago?.youtube ? { subscribers: ago.youtube.subscribers ?? null, views: ago.youtube.views ?? null } : null };
      return withHints({ youtube: yt }, h);
    },

    async health(days = 7) {
      const h = hints();
      const range = hourlyRange(days, now());
      const [live, latest, lastDeployAt, pageRows, urls, sitemapState] = await Promise.all([
        uptime.check(),
        newestWith("lighthousePerformance", "indexed"),
        part(h, "hosting", "HOSTING_SITE", true, () => hosting.lastDeployAt()),
        part(h, "visits", "VISITS_DATASET", visits.configured, () => visits.pages(range)),
        part(h, "sitemap", "SITEMAP_URL", true, () => sitemap.urls()),
        part(h, "sitemapState", "GSC_SA_KEY", gsc.configured, () => gsc.sitemap(config.sitemapUrl)),
      ]);
      let lighthousePerformance = typeof latest.lighthousePerformance?.value === "number" ? latest.lighthousePerformance.value : null;
      let lighthouseAt = lighthousePerformance === null ? null : latest.lighthousePerformance.at;
      if (latest.lighthousePerformance === undefined) {
        // No snapshot holds a score yet: run Lighthouse once (cached an hour) so the card is not empty on day one.
        const score = await part(h, "lighthouse", "PSI_KEY", psi.configured, () => psi.performance());
        lighthousePerformance = score?.performance ?? null;
        lighthouseAt = score?.at ?? null;
      }
      const notFound = pageRows === null ? null : await notFoundOf(pageRows, h);
      // Indexing comes from the snapshot as well: a URL inspection takes 5 to
      // 7 s, so the sitemap's 33 cost a cold instance a minute when they ran
      // on the request (seen 2026-10-13: 60 s and a 504). The daily job
      // inspects them once; a request inspects live only while no snapshot
      // holds a result, as on day one.
      const stored = latest.indexed?.value ?? null;
      const indexedFull = stored ?? (urls === null ? null : await part(h, "indexed", "GSC_SA_KEY", gsc.configured, () => gsc.indexedOf(urls)));
      const indexed = indexedFull === null ? null : { indexed: indexedFull.indexed, total: indexedFull.total };
      const indexedAt = indexedFull === null ? null : stored === null ? new Date(now()).toISOString() : latest.indexed.at;
      const sitemapFetchedAt = sitemapState?.lastDownloaded ?? null;
      const overall = assessHealth({ ...live, lighthousePerformance, indexed, notFound, sitemapFetchedAt, now: now() });
      return withHints({
        up: live.up,
        status: live.status,
        ttfbMs: live.ttfbMs,
        certDaysLeft: live.certDaysLeft,
        lighthousePerformance,
        lighthouseAt,
        lastDeployAt,
        notFound,
        sitemapFetchedAt,
        indexed,
        indexedAt,
        overall,
      }, h);
    },

    /**
     * The Films card: per film the range's totals against the range before, the daily rows, the
     * retention curve, the traffic sources and External's URLs, and every other upload's totals.
     * Read from the latest snapshot, so a page load makes no YouTube call; live only before the
     * first snapshot holds a films part. A step that failed since keeps the last good numbers,
     * with `errors.films` and their `at`.
     */
    async films(days) {
      const h = hints();
      const empty = { days: filmsDays(days), from: null, to: null, at: null, lag: ANALYTICS_LAG, films: null, others: null };
      if (youtubeAnalytics === null || !youtubeAnalytics.configured) return { ...empty, notConfigured: { films: "YOUTUBE_OAUTH" } };
      const newest = (await newestWith("films")).films?.value;
      let stored = isFilmsPart(newest) ? newest : null;
      if (stored !== null && typeof stored.error === "string") h.errors.films = stored.error;
      if (stored === null) stored = await part(h, "films", "YOUTUBE_OAUTH", true, () => filmsLive());
      return withHints(stored === null ? empty : filmsAnswer(stored, days), h);
    },

    async kpis() {
      const h = hints();
      const today = isoDate(now());
      const range = hourlyRange(7, now());
      const [snapshots, visitsKpi, outbound, search, health] = await Promise.all([
        store.listSnapshots(addDays(today, -7 * TREND_WEEKS + 1), today, { fields: ["visits7", "searchClicks7", "impressions7", "outbound7"] }),
        part(h, "visits", "VISITS_DATASET", visits.configured, async () => {
          const { current, previous } = await visits.visits(range);
          return { value: current.visits, prev: previous.visits };
        }),
        part(h, "outbound", "VISITS_DATASET", visits.configured, async () => {
          const prevRange = { ...range, start: range.prevStart, end: range.prevEnd, prevStart: range.prevStart, prevEnd: range.prevStart };
          const [cur, prev] = await Promise.all([visits.events(range), visits.events(prevRange)]);
          return { value: outboundOf(cur.rows), prev: outboundOf(prev.rows) };
        }),
        part(h, "search", "GSC_SA_KEY", gsc.configured, async () => {
          const daily = await searchRange(28);
          const [cur, prev] = await Promise.all([
            gsc.query({ startDate: daily.startDate, endDate: daily.endDate, dimensions: ["date"] }),
            gsc.query({ startDate: daily.prevStartDate, endDate: daily.prevEndDate, dimensions: ["date"] }),
          ]);
          return { cur: gscMap.totalsOf(gscMap.perDayOf(cur, daily.startDate, daily.endDate)), prev: gscMap.totalsOf(gscMap.perDayOf(prev, daily.prevStartDate, daily.prevEndDate)) };
        }),
        part(h, "health", "SITE_URL", true, () => queries.health(7)),
      ]);
      const kpi = (key, label, value, prev, field) => ({ key, label, value, prev, unit: "", trend: weeklyTrend(snapshots, field, today) });
      return withHints({
        app: APP_NAME,
        at: new Date(now()).toISOString(),
        kpis: [
          kpi("visits", "Visits, 7 days", visitsKpi?.value ?? null, visitsKpi?.prev ?? null, "visits7"),
          kpi("search", "Search clicks, 28 days", search?.cur.clicks ?? null, search?.prev.clicks ?? null, "searchClicks7"),
          kpi("impressions", "Impressions, 28 days", search?.cur.impressions ?? null, search?.prev.impressions ?? null, "impressions7"),
          kpi("outbound", "Outbound clicks, 7 days", outbound?.value ?? null, outbound?.prev ?? null, "outbound7"),
        ],
        health: health?.overall ?? { status: "warning", note: "health check failed" },
      }, h);
    },

    /**
     * The Film page's index card: the films' views, engaged views and watch time over YouTube's last
     * seven finished days against the seven before, each with twelve weeks of the films' daily rows,
     * and the channel's subscribers against the snapshot a week back. Reads the snapshot's films part
     * as the Films card does, so a load makes no YouTube Analytics call once one holds it.
     */
    async filmKpis() {
      const h = hints();
      const today = isoDate(now());
      const [snapshots, channel, week, quarter] = await Promise.all([
        store.listSnapshots(addDays(today, -7 * TREND_WEEKS + 1), today, { fields: ["youtube"] }),
        part(h, "subscribers", "YOUTUBE_KEY", youtube.configured, () => youtube.channel()),
        queries.films(7),
        queries.films(90),
      ]);
      const has = Array.isArray(week.films);
      if (!has && week.notConfigured?.films) for (const key of ["views", "engaged", "watch"]) h.notConfigured[key] = week.notConfigured.films;
      if (week.errors?.films) h.errors.films = week.errors.films;
      const through = week.to ?? quarter.to;
      const trend = (key) => (has && through ? filmsWeekly(quarter, key, through) : Array(TREND_WEEKS).fill(0));
      const kpi = (key, label, field, unit = "") => ({
        key, label, unit,
        value: has ? Math.round(filmsSum(week, "totals", field)) : null,
        prev: has ? Math.round(filmsSum(week, "prev", field)) : null,
        trend: trend(field).map(Math.round),
      });
      const subsAgo = snapshotAgo(snapshots, today, 7)?.youtube?.subscribers;
      const health = !has
        ? { status: "warning", note: week.notConfigured?.films ? `Not configured (${week.notConfigured.films})` : "YouTube Analytics failed" }
        : week.errors?.films
          ? { status: "warning", note: `YouTube Analytics failed; the numbers are from ${week.at ? week.at.slice(0, 10) : "an older snapshot"}` }
          : { status: "good", note: `YouTube Analytics through ${week.to}` };
      return withHints({
        app: FILM_APP,
        at: new Date(now()).toISOString(),
        kpis: [
          kpi("views", "Film views, 7 days", "views"),
          kpi("engaged", "Engaged views, 7 days", "engagedViews"),
          kpi("watch", "Watch time, 7 days", "estimatedMinutesWatched", "min"),
          {
            key: "subscribers",
            label: "Subscribers",
            unit: "",
            value: channel?.subscribers ?? null,
            prev: channel === null ? null : (typeof subsAgo === "number" ? subsAgo : null),
            trend: weeklyTrend(snapshots.map((s) => ({ date: s.date, subscribers: s.youtube?.subscribers ?? 0 })), "subscribers", today),
          },
        ],
        health,
      }, h);
    },

    /** Today's snapshot, every collector once; merged into `snapshots/<date>` so a rerun on the same day refreshes rather than duplicates. */
    async snapshot() {
      const h = hints();
      const t = now();
      const date = isoDate(t);
      const range = hourlyRange(7, t);
      // The films step runs beside the rest (about 22 YouTube Analytics calls, in parallel); its
      // failure is its own (filmsStep) and never stops the day's write.
      const filmsCall = youtubeAnalytics === null ? Promise.resolve(null) : part(h, "films", "YOUTUBE_OAUTH", true, () => filmsStep(h, t));
      const gscTotals = (days) => searchRange(days, t).then((r) => gsc.query({ startDate: r.startDate, endDate: r.endDate, dimensions: ["date"] }).then((rows) => gscMap.totalsOf(gscMap.perDayOf(rows, r.startDate, r.endDate))));
      const [total, evs, s28, s7, channel, repos, score, live, urls] = await Promise.all([
        part(h, "visits", "VISITS_DATASET", visits.configured, () => visits.visits(range)),
        part(h, "events", "VISITS_DATASET", visits.configured, () => visits.events(range)),
        part(h, "search28", "GSC_SA_KEY", gsc.configured, () => gscTotals(28)),
        part(h, "search7", "GSC_SA_KEY", gsc.configured, () => gscTotals(7)),
        part(h, "youtube", "YOUTUBE_KEY", youtube.configured, () => youtube.channel()),
        part(h, "github", "GITHUB_OWNER", github.enabled, () => github.all()),
        part(h, "lighthouse", "PSI_KEY", psi.configured, () => psi.performance()),
        uptime.check(),
        part(h, "sitemap", "SITEMAP_URL", true, () => sitemap.urls()),
      ]);
      // The one place the sitemap's URLs are inspected (5 to 7 s each, in
      // parallel): once a day here, read by health() and search() after.
      const indexed = urls === null ? null : await part(h, "indexed", "GSC_SA_KEY", gsc.configured, () => gsc.indexedOf(urls));
      // The finance step (finance-queries.mjs `snapshotPart`): the day's Cost Explorer calls and
      // GitHub usage, stored under `finance`. Its own sources carry their own hints inside it; a
      // failure of the step as a whole is `errors.finance` and the rest of the day is still written.
      const financePart = finance === null ? null : await part(h, "finance", "AWS_COST_ROLE_ARN", true, () => finance.snapshotPart());
      const filmsPart = await filmsCall;
      const githubDoc = {};
      for (const r of repos ?? []) {
        githubDoc[r.repo] = { stars: r.stars, views14: r.traffic?.views ?? null, uniques14: r.traffic?.uniques ?? null, clones14: r.traffic?.clones ?? null };
      }
      const doc = {
        at: new Date(t).toISOString(),
        visits7: total === null ? null : total.current.visits,
        pageviews7: null,
        searchClicks28: s28?.clicks ?? null,
        impressions28: s28?.impressions ?? null,
        searchClicks7: s7?.clicks ?? null,
        impressions7: s7?.impressions ?? null,
        outbound7: evs === null ? null : outboundOf(evs.rows),
        youtube: channel === null ? null : { subscribers: channel.subscribers, views: channel.views },
        github: githubDoc,
        lighthousePerformance: score?.performance ?? null,
        indexed: indexed === null ? null : { indexed: indexed.indexed, total: indexed.total, missing: indexed.missing },
        up: live.up,
        ttfbMs: live.ttfbMs,
        ...(financePart ?? {}),
        ...(filmsPart ? { films: filmsPart } : {}),
        ...(Object.keys(h.notConfigured).length > 0 ? { notConfigured: h.notConfigured } : {}),
        ...(Object.keys(h.errors).length > 0 ? { errors: h.errors } : {}),
      };
      // The Billing page's views are not refreshed here: the snapshot already takes 50 to 56 s of
      // the service's 60 (2026-11), so the hourly refresh at ten past picks the new day up.
      return store.writeSnapshot(date, doc);
    },

    /** Appends one hand-entered point to `manual/<key>`. */
    async manual(key, value) {
      const at = new Date(now()).toISOString();
      await store.appendManual(key, { at, value });
      return { ok: true, at };
    },
  };

  return queries;
}
