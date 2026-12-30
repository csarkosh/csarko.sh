/**
 * app.mjs: the shell of the service, which settles who may call a route before the route runs.
 *
 * A route is { method, path, who, signedIn, strict, limit, maxBytes, run(call) }. `who` is one of:
 *   page      the account pages' own calls: their origin only, a JSON body
 *   title     calls from games. and films.: those two origins by name, a JSON body
 *   provider  the way back from a sign-in provider, a query, or a provider's message: `call.raw`, the body as it came
 *   machine   another program: a JSON body
 * The route checks for itself who a provider or a machine is.
 *
 * `signedIn: true` means somebody signed in. 'either' lets in a session with either half: somebody signed in,
 * or a checkout that it holds, paid or not. Where neither is asked for, an ended session counts as none,
 * except with `strict`, where it is 401.
 *
 * The order of the checks: health, route, method, origin, limit, body, person, run. The browser's
 * own rules are not enough for the origin, because all csarko.sh addresses count as one site.
 */

import { Refusal, callerOf, edgeOf, readBytes, send } from './http.mjs';
import { kindOf } from './log.mjs';

const MAX_BODY_BYTES = 10_240;

const PREFLIGHT = {
  'access-control-allow-methods': 'POST',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '600',
};

function jsonObject(text) {
  if (text === '') return {};
  let value = null;
  try {
    value = JSON.parse(text);
  } catch {
    // Refused below, like any other body that is no object.
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Refusal(400, 'bad-request');
  return value;
}

export function createApp({ copy, routes, limits, readPerson = async () => null, log }) {
  // Null where there is no origin to check. A kind that is not listed here is open to nobody.
  const origins = { page: [copy.origin], title: [copy.games, copy.films, copy.store], provider: null, machine: null };

  // `headers` go out with whatever the answer turns out to be, a refusal or a crash included.
  async function answer(req, here, path, query, headers) {
    if (here.length === 0) throw new Refusal(404, 'not-found');

    if (req.method === 'OPTIONS' && here.some((route) => route.who === 'title')) {
      if (!headers['access-control-allow-origin']) throw new Refusal(403, 'forbidden');
      Object.assign(headers, PREFLIGHT);
      return { status: 204 };
    }

    const route = here.find((each) => each.method === req.method);
    if (!route) throw new Refusal(405, 'wrong-method');

    const allowed = origins[route.who];
    if (allowed !== null && !allowed?.includes(req.headers.origin)) throw new Refusal(403, 'forbidden');

    const caller = callerOf(req);
    if (route.limit && !limits.allow(route.limit, { caller, edge: edgeOf(req) })) throw new Refusal(429, 'slow-down');

    const raw = await readBytes(req, route.maxBytes ?? MAX_BODY_BYTES);
    // A provider's body is left as it came, for the route that checks a signature over it.
    const body = route.who === 'provider' ? {} : jsonObject(raw.toString('utf8'));

    let found = null;
    // Never for a provider or a machine: a planted cookie must not stop Google's return.
    if (route.who === 'page' || route.who === 'title') {
      try {
        // `again` says that the caller was told "signed out" once already, and asks once more.
        found = await readPerson(req, path, { again: body.again === true });
      } catch (error) {
        // Someone whose session has ended must still be able to sign in again.
        if (route.signedIn || route.strict || !(error instanceof Refusal) || error.status !== 401) throw error;
      }
    }
    if (route.signedIn === true && !found?.person) throw new Refusal(401, 'signed-out');
    if (route.signedIn === 'either' && !found) throw new Refusal(401, 'signed-out');

    return route.run({
      body,
      ...(route.who === 'provider' && { raw }),
      query: new URLSearchParams(query),
      person: found?.person ?? null,
      session: found?.session ?? null,
      // As orders.mjs takes it.
      viewer: { number: found?.person?.number ?? null, holds: found?.session?.holds ?? [] },
      caller,
      headers: req.headers,
      path,
    });
  }

  return async function app(req, res) {
    // Split by hand: a path is matched as it arrives, and no request target can make this throw. On the way
    // Hosting decodes letters and slashes in it, and makes a GET of a HEAD.
    const [path, ...rest] = req.url.split('?');
    if (req.method === 'GET' && path === '/health') {
      send(res, { body: { ok: true } });
      return;
    }

    const here = routes.filter((route) => route.path === path);
    const { origin } = req.headers;
    const headers = here.some((route) => route.who === 'title') && origins.title.includes(origin)
      ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'Origin' }
      : {};

    try {
      let result;
      try {
        result = await answer(req, here, path, rest.join('?'), headers);
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        result = { status: error.status, body: { error: error.code, ...error.extra }, cookies: error.cookies };
      }
      send(res, result, headers);
    } catch (error) {
      // Only a matched route can get here, so the path is one of the service's own.
      log.line('crash', { severity: 'ERROR', route: path, ...kindOf(error) });
      send(res, { status: 500, body: { error: 'trouble' } }, headers);
    }
  };
}
