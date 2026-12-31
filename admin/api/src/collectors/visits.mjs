/**
 * The site's own analytics: lib-visits rows in BigQuery through Log Analytics
 * (`csarko_visits._AllLogs`), and GoatCounter's history in `csarko_history`
 * for windows that reach before the cutover. Each query is a saved SQL file
 * under `queries/`, with `@start`, `@end`, `@prev_start`, `@prev_end` as
 * string parameters the SQL casts to TIMESTAMP; one job a query, cached five
 * minutes by name and window. History rows are merged in code (summed by
 * day, path or name), each query reading one dataset.
 *
 * A query shares SQL with the others through a fragment: `{{bot}}` in a file is
 * replaced by `queries/_bot.sql` (the bot and crawler test all six visits
 * queries run over a page load) before the job is sent, so the rule is written
 * once. `renderSql` is that step, for the tests and for running a file by hand.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UpstreamError } from "../http.mjs";
import { assistantOf, classifyReferrer } from "../referrers.mjs";
import { FILMS } from "../films.mjs";

const LIVE_TABLE = /`csarko-sh\.csarko_visits\._AllLogs`/g;
const HISTORY_TABLE = /`csarko-sh\.csarko_history\.goatcounter_history`/g;
const FRAGMENT = /\{\{([a-z][a-z0-9-]*)\}\}/g;

/**
 * A saved SQL file as BigQuery gets it, but for the table names: every `{{name}}` replaced by
 * the fragment `_<name>.sql` beside it, without the comment lines that head the fragment (they
 * explain it to a reader of the file, and a query's first line stays its own). A fragment
 * holds no fragment of its own; a name with no file throws.
 */
export function renderSql(name, queriesDir = join(process.cwd(), "queries")) {
  const sql = readFileSync(join(queriesDir, `${name}.sql`), "utf8");
  return sql.replace(FRAGMENT, (_, fragment) => readFileSync(join(queriesDir, `_${fragment}.sql`), "utf8").replace(/^(--.*\n)+/, "").trim());
}

/**
 * Runs a saved SQL file by name with string parameters, its table names
 * rewritten to the configured datasets, as plain rows; cached `ttlMs` by
 * name and parameters. The arkos collector runs its files through this too,
 * and the games collector with `tables` of its own ([pattern, table] pairs).
 */
export function createRunner({ bigquery, projectId, dataset, historyDataset, cache, ttlMs = 300_000, queriesDir = join(process.cwd(), "queries"), tables = [[LIVE_TABLE, `\`${projectId}.${dataset}._AllLogs\``], [HISTORY_TABLE, `\`${projectId}.${historyDataset}.goatcounter_history\``]] }) {
  const sqlOf = (name) => tables.reduce((sql, [pattern, table]) => sql.replace(pattern, table), renderSql(name, queriesDir));

  return async function run(name, params) {
    const key = `visits:${name}:${JSON.stringify(params)}`;
    return cache.get(key, ttlMs, async () => {
      try {
        const [rows] = await bigquery.query({ query: sqlOf(name), params, useLegacySql: false });
        return rows.map(plainRow);
      } catch (error) {
        throw new UpstreamError(`BigQuery ${name} failed: ${error?.message ?? error}`, { cause: error });
      }
    });
  };
}

/** A source no visit has, for a group filter that matched none: pages.sql then keeps no visit. */
const NO_SOURCE = "\u0000none";
/** The YouTube ids of Cyrus's own films, the videos events.sql counts a click to (films.json). */
const OWN_VIDEOS = FILMS.map((f) => f.videoId).filter(Boolean);

export function createVisits({ bigquery, projectId, dataset, historyDataset, historyUntil, cache, now = Date.now, log = console, ttlMs = 300_000, queriesDir = join(process.cwd(), "queries") }) {
  const run = createRunner({ bigquery, projectId, dataset, historyDataset, cache, ttlMs, queriesDir });

  const wantsHistory = (bound) => Boolean(historyDataset && historyUntil && Date.parse(bound) < Date.parse(historyUntil));
  const hist = (name, params) => run(name, { ...params, until: historyUntil });
  const win = (range) => ({ start: range.start, end: range.end, prev_start: range.prevStart, prev_end: range.prevEnd });
  // The sources (`name|target`, as pages.sql builds them) in the range and the range before whose
  // group, as the Visitors card counts it (an assistant's tag is the assistant's), is in `groups`.
  const sourcesOf = async (range, groups) => {
    const want = new Set(groups);
    const rows = [...(await run("referrers", { start: range.start, end: range.end })), ...(await run("referrers", { start: range.prevStart, end: range.prevEnd }))];
    const keys = rows.filter((r) => r.kind === "referrer" && want.has(classifyReferrer(assistantOf(r.target) ?? r.name ?? ""))).map((r) => `${r.name ?? ""}|${r.target ?? ""}`);
    return [...new Set(keys)];
  };

  return {
    get configured() {
      return Boolean(bigquery && dataset);
    },

    // Visits a day, the days cut in `tz` (the reader's zone). The collector's visit hash rolls at
    // UTC midnight, so in any other zone a browser on the site across that moment is two visits on
    // one day; GoatCounter's history is hourly, so it re-cuts exactly in a whole-hour zone.
    async visits(range, tz = "UTC") {
      const live = await run("visits", { ...win(range), tz });
      const rows = wantsHistory(range.prevStart) ? [...live, ...(await hist("history-visits", { ...win(range), tz }))] : live;
      // Every date the window touches in `tz`, zeros included: the dashboard lines the
      // previous window up with the current one by index, and both span the same dates.
      // Readers come from lib-visits' rows alone (GoatCounter kept no engaged time), so a window
      // that reaches before the cutover counts them since the cutover (`readersSince`), and a day
      // wholly before it has `readers: null`.
      const shape = (w, from, to) => {
        const byDay = new Map();
        const readersByDay = new Map();
        for (const r of rows) if (r.win === w) byDay.set(r.day, (byDay.get(r.day) ?? 0) + Number(r.visits));
        for (const r of live) if (r.win === w) readersByDay.set(r.day, (readersByDay.get(r.day) ?? 0) + Number(r.readers ?? 0));
        const since = wantsHistory(from) ? historyUntil : null;
        const sinceDay = since ? zoneDate(Date.parse(since), tz) : null;
        const readersOf = (day) => readersByDay.get(day) ?? (sinceDay && day < sinceDay ? null : 0);
        const perDay = zoneDates(from, to, tz).map((day) => ({ day, visits: byDay.get(day) ?? 0, readers: readersOf(day), pageviews: null }));
        const counted = perDay.filter((d) => d.readers !== null);
        return {
          visits: perDay.reduce((n, d) => n + d.visits, 0),
          readers: counted.length ? counted.reduce((n, d) => n + d.readers, 0) : null,
          readersSince: since,
          pageviews: null,
          perDay,
        };
      };
      return { current: shape("current", range.start, range.end), previous: shape("previous", range.prevStart, range.prevEnd) };
    },

    // Each path's visitors, the range before's, where visits landed and went on, and how far they
    // got (pages.sql). GoatCounter's history has visitors alone: a range before the cutover adds
    // them to `visitors` (and the range before's to `previous`), and leaves the rest live-only.
    // `filters` (2026-11-21) keeps the visits from `countries` (ISO codes) that arrived from
    // `groups` (referrers.mjs's groups), either list empty for all; a filtered answer is live rows
    // alone, since the history knows neither a visit's country nor its referrer.
    async pages(range, { countries = [], groups = [], networks = [] } = {}) {
      const filtered = countries.length > 0 || groups.length > 0 || networks.length > 0;
      const sources = groups.length ? await sourcesOf(range, groups) : ["*"];
      const live = await run("pages", { ...win(range), countries: countries.length ? countries : ["*"], networks: networks.length ? networks.map(String) : ["*"], sources: sources.length ? sources : [NO_SOURCE] });
      const nul = (v) => (v === null || v === undefined ? null : Number(v));
      const rows = live.map((r) => ({ path: r.path, title: r.title ?? "", visitors: Number(r.visitors), previous: Number(r.previous ?? 0), pageviews: null, landed: Number(r.landed ?? 0), onward: Number(r.onward ?? 0), engagedMedian: nul(r.engaged_median), depthMedian: nul(r.depth_median), lcp: nul(r.lcp_p75), reached: nul(r.reached) }));
      if (filtered) return rows.filter((r) => r.visitors > 0);
      const blank = { pageviews: null, landed: 0, onward: 0, engagedMedian: null, depthMedian: null, lcp: null, reached: null };
      const history = wantsHistory(range.start) ? (await hist("history-pages", { start: range.start, end: range.end })).map((r) => ({ path: r.path, title: r.title ?? "", visitors: Number(r.visitors), previous: 0, ...blank })) : [];
      const before = wantsHistory(range.prevStart) ? (await hist("history-pages", { start: range.prevStart, end: range.prevEnd })).map((r) => ({ path: r.path, title: r.title ?? "", visitors: 0, previous: Number(r.visitors), ...blank })) : [];
      if (!history.length && !before.length) return rows;
      // Live rows first, so a path's engaged time and the rest come from them; one seen only before is left out.
      return sumBy([...rows, ...history, ...before], "path", "visitors", "previous").filter((r) => r.visitors > 0);
    },

    // A visit that came with no external referrer but with an assistant's tag (ChatGPT sends no
    // referrer and tags its links utm_source=chatgpt.com; referrers.sql hands the tag over as the
    // referrer row's `target`) is reported under that assistant's host, so it groups as "ai" and
    // not as direct. An assistant's tag is a source, never a campaign of the site's: it is left
    // out of `campaigns`, so the visit shows once.
    async referrers(range) {
      const live = await run("referrers", { start: range.start, end: range.end });
      const all = wantsHistory(range.start) ? [...live, ...(await hist("history-referrers", { start: range.start, end: range.end }))] : live;
      const of = (kind) => all.filter((r) => r.kind === kind);
      return {
        referrers: sumBy(of("referrer").map((r) => ({ name: assistantOf(r.target) ?? r.name ?? "", visitors: Number(r.visitors) })), "name", "visitors"),
        campaigns: of("campaign").filter((r) => assistantOf(r.name) === null).map((r) => ({ campaign: r.name, visitors: Number(r.visitors) })),
        paths: of("internal").map((r) => ({ from: r.name, to: r.target, visitors: Number(r.visitors) })),
      };
    },

    // Each name with its distinct visits and its clicks (events.sql); GoatCounter's history has one
    // count a name, which stands for both. "(home)" and "(outbound)" are lifted out: the home page's
    // visitors, and the distinct visits that clicked any out-* or link-* (summed from the history's
    // out-* rows, the closest it has).
    async events(range) {
      // Only clicks to Cyrus's own destinations count (events.sql): his films' videos among them.
      const live = await run("events", { start: range.start, end: range.end, own_videos: OWN_VIDEOS });
      const liveRows = live.map((r) => ({ name: r.name, visitors: Number(r.visitors), clicks: Number(r.clicks) }));
      const historyRows = wantsHistory(range.start) ? (await hist("history-events", { start: range.start, end: range.end })).map((r) => ({ name: r.name, visitors: Number(r.visitors), clicks: Number(r.visitors) })) : [];
      const rows = sumBy([...liveRows, ...historyRows], "name", "visitors", "clicks");
      const lifted = (name) => rows.find((r) => r.name === name)?.visitors ?? 0;
      const outboundVisitors = lifted("(outbound)") + historyRows.filter((r) => r.name.startsWith("out-")).reduce((n, r) => n + r.visitors, 0);
      return { rows: rows.filter((r) => !r.name.startsWith("(")), homeVisitors: lifted("(home)"), outboundVisitors };
    },

    // The visitors most recently seen, as journeys (journeys.sql), consecutive ones of the same visitor
    // stitched back together. lib-visits rows only: GoatCounter's history holds no visit's
    // sequence, so nothing before the cutover can be shown.
    async journeys(range) {
      const rows = await run("journeys", { start: range.start, end: range.end });
      return stitchJourneys(rows.map(journeyOf));
    },

    // Where the visitors are, one row a city (places.sql), and the visits with no place apart: every
    // one before the collector had its city database (lib-visits v0.6.0, 2026-11-21).
    async places(range) {
      const rows = await run("places", { start: range.start, end: range.end });
      const placed = rows.filter((r) => r.country);
      const unplaced = rows.filter((r) => !r.country).reduce((n, r) => n + Number(r.visitors), 0);
      return {
        rows: placed.map((r) => ({ city: r.city ?? null, region: r.region ?? null, country: String(r.country), lat: num(r.lat), lon: num(r.lon), visitors: Number(r.visitors) })),
        unplaced,
      };
    },

    async audience(range) {
      const rows = await run("audience", { start: range.start, end: range.end });
      const out = { countries: [], sizes: [], browsers: [], systems: [], languages: [], themes: [], viewports: [], touch: [], timezones: [], networks: [], netkinds: [], connections: [], rtts: [] };
      for (const r of rows) {
        if (!out[r.dim]) continue;
        // A network is `asn|owner`: the owner is its name, the number its id (an owner's name has commas).
        if (r.dim === "networks") {
          const [asn, ...org] = String(r.name).split("|");
          out.networks.push({ name: org.join("|") || `AS${asn}`, asn: Number(asn), visitors: Number(r.visitors) });
        } else out[r.dim].push({ name: String(r.name), visitors: Number(r.visitors) });
      }
      return out;
    },
  };
}

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const flag = (v) => v === true || v === "true";
const maxOf = (a, b) => (a === null ? b : b === null ? a : Math.max(a, b));
/** The only pages with a `data-read-end` marker, so the only ones whose `read` means anything. */
const READ_PATH = /^\/research\/[^/]+$/;
const STITCH_GAP_MS = 30 * 60_000;
/** Away this long between two pages, the visitor came back rather than went on: the step is marked `back`. */
const RETURN_GAP_SECS = 30 * 60;
const secondsFrom = (startedMs, stamp) => Math.max(0, Math.round((Date.parse(stamp) - startedMs) / 1000));

/**
 * One journeys.sql row as the API's journey (the shape is in admin/CONTRACT.md under `journeys`).
 * `steps` are the visit's views in order; a page loaded again within two seconds, or by a reload
 * (`nt='reload'`), is the same step with the larger engaged time and depth. `at` is seconds from the
 * first view; `left` is when the visitor left that page, in the same seconds: the next step's `at`,
 * else the exit click's time, else `at + secs` when the page sent a leave, else null. `read` is the
 * leave's reached-the-end (journeys.sql: the flag and a scroll depth of 50 or more), and only on a
 * /research/<slug> page (null elsewhere). `exit` is the last
 * outbound click when it came on or after the last view, else { kind: "left" }. `source.assistant`
 * is the assistant's host when the first view had no external referrer and its tag names one
 * (ChatGPT's utm_source=chatgpt.com), the host referrers() counts the visit under. `engaged` sums the
 * known `secs` (null with none). `suspect` marks a visit that looks like automation: a UTC clock, no
 * leave and no vitals from any page. `reader` is visits.sql's reader: 5 or more engaged seconds on
 * one page, 2 or more paths, or a click (here the exit click, the only one a journey keeps).
 * `stitched` is 0 here; stitchJourneys() counts the visits it joined onto this one. The steps are
 * taken in time order whatever order the row holds them (the query keeps the latest 40, newest
 * first). A step reached 30 minutes or more after the page before was last seen (its `at` plus
 * its engaged seconds) is marked `back`: the visitor came back, which the visitor hash across days
 * makes one journey of; `returns` counts those steps.
 */
export function journeyOf(row) {
  const r = plainRow(row);
  const started = Date.parse(r.started);
  const steps = [];
  let lastStampMs = started;
  const ordered = [...(r.steps ?? [])].map(plainRow).sort((a, b) => (Date.parse(a.stamp) || 0) - (Date.parse(b.stamp) || 0));
  for (const s of ordered) {
    lastStampMs = Math.max(lastStampMs, Date.parse(s.stamp) || started);
    const step = {
      path: s.path,
      title: s.title ?? "",
      at: secondsFrom(started, s.stamp),
      left: null,
      secs: num(s.secs),
      depth: num(s.depth),
      read: READ_PATH.test(s.path ?? "") ? flag(s.reached) : null,
      nav: s.nt ?? null,
      // A controller scrolls without the input that ends the browser's reading, which then runs on.
      lcp: flag(s.pad) ? null : num(s.lcp),
      cls: num(s.cls),
      inp: num(s.inp),
      back: false,
      seen: s.seen ?? [],
    };
    if (s.host) step.host = s.host;
    const prev = steps[steps.length - 1];
    if (prev && prev.path === step.path && prev.host === step.host && (step.at - prev.at <= 2 || step.nav === "reload")) {
      prev.secs = maxOf(prev.secs, step.secs);
      prev.depth = maxOf(prev.depth, step.depth);
      prev.read = prev.read === null ? null : prev.read || step.read;
      prev.lcp = prev.lcp ?? step.lcp;
      prev.cls = prev.cls ?? step.cls;
      prev.inp = prev.inp ?? step.inp;
      prev.seen = [...new Set([...prev.seen, ...step.seen])];
      continue;
    }
    steps.push(step);
  }
  const src = plainRow(r.source ?? {});
  const source = { kind: src.rk === "external" ? "external" : src.rk === "internal" ? "internal" : "direct" };
  if (source.kind === "external") source.host = src.rh ?? "(unknown)";
  if (source.kind === "internal" && src.rp) source.path = src.rp;
  if (src.campaign) source.campaign = src.campaign;
  // The same reading as referrers(): no external referrer and an assistant's tag is that assistant's
  // visit. `kind` stays the view's own (the stitching reads it); `assistant` is the host to show.
  const assistant = source.kind === "external" ? null : assistantOf(src.campaign);
  if (assistant) source.assistant = assistant;
  const d = plainRow(r.device ?? {});
  const device = { browser: d.bn ?? null, version: d.bv === null || d.bv === undefined ? null : String(d.bv), os: d.os ?? null, viewport: [num(d.vw), num(d.vh)], screen: [num(d.sw), num(d.sh)], dpr: num(d.dpr), darkened: r.dark ?? null, controller: flag(r.pad), tz: d.tz ?? null, theme: d.th ?? null, touch: flag(d.tp), lang: d.lg ?? null };
  const click = r.last_click ? plainRow(r.last_click) : null;
  let exit = { kind: "left" };
  // The raw stamps: a rounded `at` would call a click half a second after the last view earlier than it.
  if (click && Date.parse(click.stamp) >= lastStampMs) {
    let host = null;
    try { host = new URL(click.u).host.replace(/^www\./, ""); } catch { /* a path-only url keeps no host */ }
    exit = { kind: "click", event: click.ev ?? null, url: click.u ?? null, host };
  }
  steps.forEach((s, i) => {
    if (i + 1 < steps.length) s.left = steps[i + 1].at;
    else if (exit.kind === "click") s.left = Math.max(s.at, secondsFrom(started, click.stamp));
    else if (s.secs !== null) s.left = s.at + s.secs;
    if (i > 0) s.back = s.at - (steps[i - 1].at + (steps[i - 1].secs ?? 0)) >= RETURN_GAP_SECS;
  });
  const nw = r.network ? plainRow(r.network) : null;
  const network = nw && (nw.an !== null && nw.an !== undefined || nw.nk) ? { asn: num(nw.an), org: nw.ao ?? null, kind: nw.nk ?? null } : null;
  const cn = r.connection ? plainRow(r.connection) : null;
  const connection = cn ? { ect: cn.ect ?? null, rtt: num(cn.rtt), downlink: num(cn.dl), saveData: flag(cn.sd) } : null;
  const pl = r.place ? plainRow(r.place) : null;
  const place = pl?.cc ? { city: pl.ct ?? null, region: pl.rg ?? null, country: String(pl.cc) } : null;
  return { started: r.started, source, device, place, network, connection, steps, exit, engaged: engagedOf(steps), stitched: 0, returns: steps.filter((s) => s.back).length, suspect: suspectOf(device, steps), reader: readerOf(steps, exit) };
}

/** The reader rule in visits.sql: a page engaged 5 s or more, two or more paths, or a click. */
const READER_SECS = 5;
const readerOf = (steps, exit) => exit.kind === "click" || steps.some((s) => s.secs >= READER_SECS) || new Set(steps.map((s) => s.path)).size >= 2;

const engagedOf = (steps) => {
  const timed = steps.filter((s) => s.secs !== null);
  return timed.length ? timed.reduce((n, s) => n + s.secs, 0) : null;
};
// Headless browsers do send leaves and vitals, so the tell is a UTC clock with no engaged second on any page.
const suspectOf = (device, steps) => device.tz === "UTC" && !steps.some((s) => s.secs > 0);
const sameDevice = (a, b) => a.browser === b.browser && a.version === b.version && a.os === b.os && a.tz === b.tz && String(a.viewport) === String(b.viewport);
const STITCH_MAX = 3;   // visits joined onto one, at most
const STEP_CAP = 40;    // journeys.sql's cap on steps a visit
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Consecutive journeys of one visitor joined back into one. The collector's visit hash rolls at
 * UTC midnight, so a visit under way then shows up as two: the second starts from one of the
 * site's own pages (source.kind 'internal', source.path the page the first one ended on), on the
 * same device (browser, version, os, viewport, tz), its first view on a later UTC date than the
 * first one's last view, within 30 minutes of when the first one left its last page (`left`,
 * else `at`). Of several candidates the nearest wins; a suspect journey never joins; a journey
 * takes at most three others and forty steps. The second's steps go onto the first with `at` and
 * `left` moved by the real gap between the two starts, the first's last step now left at the
 * second's first `at`; the first takes the second's exit, adds its engaged seconds and counts it
 * in `stitched`. Takes and gives journeys newest first.
 */
export function stitchJourneys(journeys) {
  const out = [];
  for (const j of [...journeys].sort((a, b) => Date.parse(a.started) - Date.parse(b.started))) {
    const startedMs = Date.parse(j.started);
    let onto = null;
    let nearest = Infinity;
    if (j.source.kind === "internal" && j.source.path && j.steps.length && !j.suspect) {
      for (const a of out) {
        const last = a.steps[a.steps.length - 1];
        if (!last || a.suspect || last.path !== j.source.path || !sameDevice(a.device, j.device)) continue;
        if (a.stitched >= STITCH_MAX || a.steps.length + j.steps.length > STEP_CAP) continue;
        const aStarted = Date.parse(a.started);
        if (utcDay(aStarted + last.at * 1000) === utcDay(startedMs)) continue;
        const gap = startedMs - (aStarted + (last.left ?? last.at) * 1000);
        if (gap < -2000 || gap > STITCH_GAP_MS || gap >= nearest) continue;
        nearest = gap;
        onto = a;
      }
    }
    if (!onto) {
      out.push({ ...j, steps: j.steps.map((s) => ({ ...s })) });
      continue;
    }
    const gap = Math.round((startedMs - Date.parse(onto.started)) / 1000);
    onto.steps[onto.steps.length - 1].left = gap + j.steps[0].at;
    for (const s of j.steps) onto.steps.push({ ...s, at: s.at + gap, left: s.left === null ? null : s.left + gap });
    onto.exit = j.exit;
    onto.place = j.place ?? onto.place;
    onto.network = j.network ?? onto.network;
    onto.connection = j.connection ?? onto.connection;
    onto.device = { ...onto.device, darkened: j.device.darkened ?? onto.device.darkened, controller: onto.device.controller || j.device.controller };
    onto.engaged = onto.engaged === null && j.engaged === null ? null : (onto.engaged ?? 0) + (j.engaged ?? 0);
    onto.stitched += 1 + j.stitched;
    onto.returns += j.returns;
    onto.suspect = suspectOf(onto.device, onto.steps);
    onto.reader = readerOf(onto.steps, onto.exit) || onto.reader || j.reader;
  }
  return out.reverse();
}

/** Rows with the same `key` folded into one, their `field` (and any `more` fields) summed, highest `field` first. */
export function sumBy(rows, key, field, ...more) {
  const map = new Map();
  for (const r of rows) {
    const k = r[key];
    const seen = map.get(k);
    if (seen) for (const f of [field, ...more]) seen[f] += r[f];
    else map.set(k, { ...r });
  }
  return [...map.values()].sort((a, b) => b[field] - a[field]);
}

/** The UTC dates (`YYYY-MM-DD`) that the instants [from, to) touch, oldest first. */
export function utcDates(from, to) {
  return zoneDates(from, to, "UTC");
}

/** The calendar date (`YYYY-MM-DD`) of an instant in `tz`. */
export function zoneDate(ms, tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

/** The dates (`YYYY-MM-DD`) in `tz` that the instants [from, to) touch, oldest first. */
export function zoneDates(from, to, tz) {
  const first = zoneDate(Date.parse(from), tz);
  const last = zoneDate(Date.parse(to) - 1, tz);
  const out = [];
  // Walked as UTC dates: only the labels are wanted, and a UTC day is always 24 hours.
  for (let t = Date.parse(`${first}T00:00:00Z`); ; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push(day);
    if (day >= last) return out;
  }
}

/** BigQuery wraps dates, timestamps and big numbers in objects with `value`; the API wants plain values. */
export function plainRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) out[k] = v !== null && typeof v === "object" && "value" in v ? v.value : v;
  return out;
}
