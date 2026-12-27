/**
 * start.js: how a sign-in begins, and the trip: what this tab keeps of one sign-in from before it leaves for
 * Google until its end, so that a page that the phone has thrown away can go on after a reload.
 */

import { call } from './call.js';
import { copy, isSignedIn, rest } from './page.js';

const TRIP = `${copy.prefix}trip`;
const GOAL = `${copy.prefix}goal`;

/** The trip of this tab, or null. These two throw where the browser refuses storage. */
export const readTrip = () => JSON.parse(sessionStorage.getItem(TRIP));
export const keepTrip = (trip) => sessionStorage.setItem(TRIP, JSON.stringify(trip));

export function endTrip() {
  try {
    sessionStorage.removeItem(TRIP);
  } catch {
    // Storage is refused, so there is no trip.
  }
}

/** A sign-in is done: its trip is over, and what it was for is left for the page that comes next. */
export function finishTrip(goal) {
  sessionStorage.setItem(GOAL, goal);
  endTrip();
}

/** What the sign-in that was just finished in this tab was for, given once; or null. */
export function takeGoal() {
  try {
    const goal = sessionStorage.getItem(GOAL);
    sessionStorage.removeItem(GOAL);
    return goal;
  } catch {
    return null;
  }
}

/** Whether this browser keeps a cookie and this tab's storage, which a sign-in needs both. */
export function keeps() {
  const probe = `${copy.prefix}probe`;
  document.cookie = `${probe}=1; Path=/; SameSite=Lax`;
  const cookie = document.cookie.split('; ').includes(`${probe}=1`);
  document.cookie = `${probe}=; Path=/; Max-Age=0; SameSite=Lax`;
  try {
    sessionStorage.setItem(probe, '1');
    sessionStorage.removeItem(probe);
  } catch {
    return false;
  }
  return cookie;
}

const base64url = (bytes) => btoa(String.fromCharCode(...bytes))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/**
 * Leaves for Google. Comes back only if it cannot, with what stands in the way: 'cookies', 'slow-down',
 * 'trouble', or, where the goal needs somebody signed in, 'signed-out' or 'other-account'. Null where the page is
 * still there. `number` is that of the account such a goal is for. `before` is since when somebody is signed in
 * here as it leaves, or null for nobody; it is asked if not given.
 */
export async function begin({ goal, keep, title, chapter, number, before }) {
  if (!keeps()) return 'cookies';
  let since = before;
  if (since === undefined) {
    since = null;
    if (isSignedIn()) {
      const { status, body } = await call('/api/me');
      if (status === 200) since = body.signedInAt;
      else if (status !== 401) return 'trouble';
    }
  }
  const kept = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const keptHash = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(kept))));
  const sent = { provider: 'google', keptHash, goal, keep, title, chapter, number };
  const { status, body } = await call('/api/start', sent);
  if (status === 429) return 'slow-down';
  if (status === 401) return 'signed-out';
  if (body.error === 'other-account') return body.error;
  if (status !== 200) return 'trouble';
  keepTrip({ kept, goal, keep, title, chapter, number, before: since });
  location.assign(body.url);
  await rest(10_000);
  return null;
}
