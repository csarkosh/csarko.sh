/**
 * The routes, as one request handler over injected dependencies so the
 * whole surface is tested without a socket:
 *
 *   GET  /health                       200, no auth: a liveness probe. Not `/healthz`:
 *                                      Google's frontend answers that exact path itself
 *                                      with its own 404 (seen 2026-10-13), never the app.
 *   GET  /admin/kpis                   the index card
 *   GET  /admin/query/<name>?days=N[&tz=Zone]   one of the saved queries; `tz` the reader's zone, UTC when absent
 *   POST /admin/manual/<key>           { value } appended to the hand-entered series
 *   POST /admin/snapshot               the daily ledger write (admin token or the scheduler's OIDC token)
 *   GET  /film/admin/kpis              the Film page's index card
 *   GET  /film/admin/query/<name>?days=N  films or channel, the Film page's two queries
 *   GET  /arkos/admin/kpis             Arkos IDE's index card
 *   GET  /arkos/admin/query/<name>?days=N[&who=users|me|all]   one of Arkos's four queries
 *   GET  /games/admin/kpis             the Games page's index card
 *   GET  /games/admin/query/people?days=N[&tz=Zone]   who played the games, and on what
 *   POST /games/admin/manual/mark      { value: { id, mark } }: a browser is the owner's, is not, or unsaid
 *   GET  /finance/admin/kpis           the finance page's index card
 *   GET  /finance/admin/query/<name>?range=month|last|90|13m   one of the ten finance queries
 *   POST /finance/admin/manual/<key>   { value } appended to a finance series (claude-subscription)
 *   POST /finance/admin/refresh        rewrites the finance page's views (admin token or the scheduler's OIDC token)
 *
 * Arkos IDE is served under the prefix `/arkos`, the Games page under `/games`,
 * the Film page under `/film` and the finance page under `/finance`, so that each one's `api` in apps.json
 * is `<service>/<prefix>` and the shell's two routes hold for it. Every prefix
 * goes through the same checks in the same order; only the route table differs.
 *
 * Order of the checks, and why: the origin first, so somebody else's page
 * gets a 403 and no CORS headers; the preflight next, since it carries no
 * token; then 503 while the allowlist is empty, because then nothing
 * can be compared; the rate limit before the token compare, so a flood
 * costs a map lookup rather than a constant-time compare each; then auth,
 * then the route. Every answer is JSON with `cache-control: no-store`.
 */

import { bearerOf, audiencesFor } from "./auth.mjs";
import { answer, fail, failureOf, readBody, parseDays, parseTz, isAllowedOrigin, corsHeaders, preflightHeaders } from "./http.mjs";
import { clientIpOf } from "./limiter.mjs";
import { isQueryName, isFilmQueryName, isManualKey } from "./queries.mjs";
import { REFERRER_GROUPS } from "./referrers.mjs";
import { isArkosQueryName, parseWho } from "./arkos-queries.mjs";
import { isFinanceQueryName, isFinanceManualKey, parseRange } from "./finance-queries.mjs";
import { parseGameMark } from "./games-queries.mjs";
import { savedId, SAVED_SLUGS } from "./saved.mjs";

const MAX_BODY_BYTES = 1024;

const ARKOS_PREFIX = "/arkos";
const FILM_PREFIX = "/film";
const FINANCE_PREFIX = "/finance";
const GAMES_PREFIX = "/games";
/** The routes Cloud Scheduler calls with its OIDC token: the daily snapshot and the hourly finance views. */
const SCHEDULED = ["/admin/snapshot", `${FINANCE_PREFIX}/admin/refresh`];

export function createApp({ config, queries, arkos = null, finance = null, games = null, saver = null, limiter, adminAuth, oidc, now = Date.now, log = console }) {
  const readersMissingLogged = { done: false };

  /** Saves a dashboard answer for the page to show first next time (saved.mjs), then answers it. */
  async function answerSaved(res, prefix, path, search, body, cors) {
    if (saver !== null) await saver.save(savedId(SAVED_SLUGS[prefix], path, search), body);
    return answer(res, 200, body, cors);
  }

  return function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    if (path === "/health") {
      if (req.method !== "GET" && req.method !== "HEAD") return fail(res, 405, "method not allowed", { allow: "GET, HEAD" });
      return answer(res, 200, { ok: true, at: new Date(now()).toISOString() });
    }
    const isArkos = arkos !== null && path.startsWith(`${ARKOS_PREFIX}/admin/`);
    const isFinance = finance !== null && path.startsWith(`${FINANCE_PREFIX}/admin/`);
    const isFilm = path.startsWith(`${FILM_PREFIX}/admin/`);
    const isGames = games !== null && path.startsWith(`${GAMES_PREFIX}/admin/`);
    if (!path.startsWith("/admin/") && !isArkos && !isFinance && !isFilm && !isGames) return fail(res, 404, "not found");

    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin, config.allowedOrigins)) return fail(res, 403, "origin not allowed");
    const cors = corsHeaders(origin);
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...preflightHeaders(origin), "cache-control": "no-store" });
      return res.end();
    }

    if (!adminAuth || !adminAuth.enabled) {
      if (!readersMissingLogged.done) {
        readersMissingLogged.done = true;
        log.error("admin: ADMIN_EMAILS is empty (or FIREBASE_PROJECT unset), so nobody may read /admin/* and every route answers 503");
      }
      return fail(res, 503, "admin readers not configured", cors);
    }

    if (!limiter.allow(clientIpOf(req.headers["x-forwarded-for"], req.socket?.remoteAddress))) {
      return fail(res, 429, "too many requests", { ...cors, "retry-after": "1" });
    }

    void (async () => {
      try {
        const token = bearerOf(req.headers.authorization);
        let authorized = (await adminAuth.verify(token)) !== null;
        if (!authorized && SCHEDULED.includes(path) && req.method === "POST" && oidc) {
          authorized = (await oidc.verify(token, audiencesFor(req, config.serviceUrl))) !== null;
        }
        if (!authorized) return fail(res, 401, "unauthorized", cors);
        if (isArkos) await routeArkos(req, res, path.slice(ARKOS_PREFIX.length), url.searchParams, cors);
        else if (isFilm) await routeFilm(req, res, path.slice(FILM_PREFIX.length), url.searchParams, cors);
        else if (isFinance) await routeFinance(req, res, path.slice(FINANCE_PREFIX.length), url.searchParams, cors);
        else if (isGames) await routeGames(req, res, path.slice(GAMES_PREFIX.length), url.searchParams, cors);
        else await route(req, res, path, url.searchParams, cors);
      } catch (error) {
        // The cause goes to the log, where it can be read later; the page gets the message.
        log.error(`admin: ${req.method} ${path} failed`, error);
        const { status, message } = failureOf(error);
        fail(res, status, message, cors);
      }
    })();
  };

  async function route(req, res, path, search, cors) {
    if (path === "/admin/kpis") {
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      return answerSaved(res, "", path, search, await queries.kpis(), cors);
    }

    const query = /^\/admin\/query\/([a-z]+)$/.exec(path);
    if (query !== null) {
      if (!isQueryName(query[1])) return fail(res, 404, "no such query", cors);
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      const days = parseDays(search.get("days"));
      if (days === null) return fail(res, 400, "days must be 1, 7, 30 or 90", cors);
      const tz = parseTz(search.get("tz"));
      if (tz === null) return fail(res, 400, "tz must be an IANA time zone", cors);
      // The What they read card's filters (2026-11-21): `country=US,GB`, `from=search,ai` and `net=7922,15169`. A
      // filtered answer is not saved: the saved answer is the card's first draw at its defaults.
      if (query[1] === "pages" && (search.get("country") || search.get("from") || search.get("net"))) {
        const filters = parsePageFilters(search);
        if (filters === null) return fail(res, 400, "country must be ISO codes, from referrer groups and net AS numbers, comma-separated", cors);
        return answer(res, 200, await queries.pages(days, tz, filters), cors);
      }
      return answerSaved(res, "", path, search, await queries[query[1]](days, tz), cors);
    }

    const manual = /^\/admin\/manual\/([a-z]+)$/.exec(path);
    if (manual !== null) {
      if (!isManualKey(manual[1])) return fail(res, 404, "no such manual series", cors);
      if (req.method !== "POST") return fail(res, 405, "method not allowed", { ...cors, allow: "POST, OPTIONS" });
      const value = parseManualValue(await readBody(req, MAX_BODY_BYTES));
      if (value === null) return fail(res, 400, "body must be JSON { value: number } with a finite, non-negative value", cors);
      return answer(res, 200, await queries.manual(manual[1], value), cors);
    }

    if (path === "/admin/snapshot") {
      if (req.method !== "POST") return fail(res, 405, "method not allowed", { ...cors, allow: "POST, OPTIONS" });
      return answer(res, 200, await queries.snapshot(), cors);
    }

    return fail(res, 404, "not found", cors);
  }

  /** The Film page's two routes, `path` with the prefix taken off: the index card and its two queries (csarko.sh's source answers both). */
  async function routeFilm(req, res, path, search, cors) {
    if (path === "/admin/kpis") {
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      return answerSaved(res, FILM_PREFIX, path, search, await queries.filmKpis(), cors);
    }

    const query = /^\/admin\/query\/([a-z]+)$/.exec(path);
    if (query !== null) {
      if (!isFilmQueryName(query[1])) return fail(res, 404, "no such query", cors);
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      const days = parseDays(search.get("days"));
      if (days === null) return fail(res, 400, "days must be 1, 7, 30 or 90", cors);
      return answerSaved(res, FILM_PREFIX, path, search, await queries[query[1]](days), cors);
    }

    return fail(res, 404, "not found", cors);
  }

  /** Arkos's two routes, `path` with the prefix taken off: the index card and the queries, nothing else. */
  async function routeArkos(req, res, path, search, cors) {
    if (path === "/admin/kpis") {
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      return answerSaved(res, ARKOS_PREFIX, path, search, await arkos.kpis(), cors);
    }

    const query = /^\/admin\/query\/([a-z]+)$/.exec(path);
    if (query !== null) {
      if (!isArkosQueryName(query[1])) return fail(res, 404, "no such query", cors);
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      const days = parseDays(search.get("days"));
      if (days === null) return fail(res, 400, "days must be 1, 7, 30 or 90", cors);
      const who = parseWho(search.get("who"));
      if (who === null) return fail(res, 400, "who must be users, me or all", cors);
      return answerSaved(res, ARKOS_PREFIX, path, search, await arkos[query[1]](days, who), cors);
    }

    return fail(res, 404, "not found", cors);
  }

  /** The Games page's three routes, `path` with the prefix taken off: the index card, the people and the mark. */
  async function routeGames(req, res, path, search, cors) {
    if (path === "/admin/kpis") {
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      return answerSaved(res, GAMES_PREFIX, path, search, await games.kpis(), cors);
    }

    if (path === "/admin/query/people") {
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      const days = parseDays(search.get("days"));
      if (days === null) return fail(res, 400, "days must be 1, 7, 30 or 90", cors);
      const tz = parseTz(search.get("tz"));
      if (tz === null) return fail(res, 400, "tz must be an IANA time zone", cors);
      return answerSaved(res, GAMES_PREFIX, path, search, await games.people(days, tz), cors);
    }

    if (path === "/admin/manual/mark") {
      if (req.method !== "POST") return fail(res, 405, "method not allowed", { ...cors, allow: "POST, OPTIONS" });
      const value = parseGameMark(await readBody(req, MAX_BODY_BYTES));
      if (value === null) return fail(res, 400, 'body must be JSON { value: { id, mark } } with mark "me", "not" or null', cors);
      return answer(res, 200, await games.mark(value), cors);
    }

    return fail(res, 404, "not found", cors);
  }

  /** The finance page's three routes, `path` with the prefix taken off: the index card, the ten queries (each taking `range`) and the manual series. */
  async function routeFinance(req, res, path, search, cors) {
    if (path === "/admin/kpis") {
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      return answer(res, 200, await finance.kpis(), cors);
    }

    const query = /^\/admin\/query\/([a-z]+)$/.exec(path);
    if (query !== null) {
      if (!isFinanceQueryName(query[1])) return fail(res, 404, "no such query", cors);
      if (req.method !== "GET") return fail(res, 405, "method not allowed", { ...cors, allow: "GET, OPTIONS" });
      const range = parseRange(search.get("range"));
      if (range === null) return fail(res, 400, "range must be month, last, 90 or 13m", cors);
      return answer(res, 200, await finance[query[1]](range), cors);
    }

    if (path === "/admin/refresh") {
      if (req.method !== "POST") return fail(res, 405, "method not allowed", { ...cors, allow: "POST, OPTIONS" });
      return answer(res, 200, await finance.refreshViews(), cors);
    }

    const manual = /^\/admin\/manual\/([a-z-]+)$/.exec(path);
    if (manual !== null) {
      if (!isFinanceManualKey(manual[1])) return fail(res, 404, "no such manual series", cors);
      if (req.method !== "POST") return fail(res, 405, "method not allowed", { ...cors, allow: "POST, OPTIONS" });
      const value = parseManualValue(await readBody(req, MAX_BODY_BYTES));
      if (value === null) return fail(res, 400, "body must be JSON { value: number } with a finite, non-negative value", cors);
      return answer(res, 200, await finance.manual(manual[1], value), cors);
    }

    return fail(res, 404, "not found", cors);
  }
}

/** The number in `{ "value": n }`, or null when the body is anything else. */
export function parseManualValue(body) {
  if (body === null) return null;
  try {
    const parsed = JSON.parse(body);
    const value = parsed?.value;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
    return value;
  } catch {
    return null;
  }
}

/** The pages filters from `country`, `from` and `net` (AS numbers), each a comma-separated list (at most 50), or null when one names something it cannot be. */
export function parsePageFilters(search) {
  const list = (k) => String(search.get(k) ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const countries = list("country").map((c) => c.toUpperCase());
  const groups = list("from");
  const networks = list("net");
  if (countries.length > 50 || groups.length > REFERRER_GROUPS.length || networks.length > 50) return null;
  if (!countries.every((c) => /^[A-Z]{2}$/.test(c)) || !groups.every((g) => REFERRER_GROUPS.includes(g)) || !networks.every((n) => /^\d{1,10}$/.test(n))) return null;
  return { countries: [...new Set(countries)], groups: [...new Set(groups)], networks: [...new Set(networks.map(Number))] };
}
