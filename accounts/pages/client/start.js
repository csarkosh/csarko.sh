/**
 * start.js: how a sign-in begins, and the trip: what this tab keeps of one sign-in from before it leaves for
 * Google until its end, so that a page that the phone has thrown away can go on after a reload.
 */

import { call } from './call.js';
import { at, copy, isSignedIn, onPress, rest, say } from './page.js';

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

const FORM_KEPT = `${copy.prefix}form`;

// What was typed on the buy page, kept in this tab until the payment is there: the address and the form.
export function keptForm() {
  try {
    return JSON.parse(sessionStorage.getItem(FORM_KEPT));
  } catch {
    return null;
  }
}

export function keepForm(held) {
  try {
    if (held) sessionStorage.setItem(FORM_KEPT, JSON.stringify(held));
    else sessionStorage.removeItem(FORM_KEPT);
  } catch {
    // Storage is refused: it is typed again.
  }
}

const SEEN = `${copy.prefix}seen`;
const GO = `${copy.prefix}go`;
/** Where client/code.js keeps a code that is on its way, with the address it was sent to. */
export const CODE = `${copy.prefix}code`;

/**
 * Takes away what this site keeps in the browser about who used it, at every sign-out and deletion: the next to
 * use it may be somebody else.
 */
export function forgetHere() {
  endTrip();
  try {
    for (const key of [FORM_KEPT, CODE]) sessionStorage.removeItem(key);
    localStorage.removeItem(SEEN);
  } catch {
    // Storage is refused, so nothing is kept.
  }
}

/** The accounts that signed in here, or that somebody said yes to here. Where storage is refused, none. */
function seen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN)) ?? [];
  } catch {
    return [];
  }
}

export const isNoted = (number) => seen().includes(number);

export function note(number) {
  try {
    localStorage.setItem(SEEN, JSON.stringify([...new Set([...seen(), number])]));
  } catch {
    // Storage is refused: it is asked again each time.
  }
}

/** That the next buy page of `title` in this tab goes on to the payment by itself. */
export const keepGo = (title) => sessionStorage.setItem(GO, title);

export function takeGo(title) {
  try {
    const held = sessionStorage.getItem(GO);
    sessionStorage.removeItem(GO);
    return held === title;
  } catch {
    return false;
  }
}

// Inside another app's own browser Google signs nobody in.
export const inApp = navigator.userAgent.includes('; wv)')
  || (navigator.userAgent.includes('AppleWebKit') && !navigator.userAgent.includes('Safari/'));

/** Fills in the block that says where to open the page instead, `address`, and makes its button copy it. */
export function offerElsewhere(address) {
  at('address').value = address;
  onPress(at('copy'), async () => {
    say('copy-says');
    try {
      // At once: some browsers copy only while the press is being handled.
      await navigator.clipboard.writeText(at('address').value);
      await say('copy-says', 'copied');
    } catch {
      at('address').focus();
      at('address').select();
      await say('copy-says', 'select');
    }
  });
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
 * Since when somebody is signed in here, or null for nobody; false where the service does not say. `known` is
 * that where it is known already.
 */
export async function signedInSince(known) {
  if (known !== undefined) return known;
  if (!isSignedIn()) return null;
  const { status, body } = await call('/api/me');
  if (status === 200) return body.person ? body.signedInAt : null;
  return status === 401 ? null : false;
}

/** The value that this browser keeps of one sign-in, and the hash of it that the service is told. */
export async function newKept() {
  const kept = base64url(crypto.getRandomValues(new Uint8Array(32)));
  return { kept, keptHash: base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(kept)))) };
}

/**
 * Leaves for Google. Comes back only if it cannot, with what stands in the way: 'cookies', 'slow-down',
 * 'trouble', or, where the goal needs somebody signed in, 'signed-out' or 'other-account'. Null where the page is
 * still there. `number` is that of the account such a goal is for. `before` is since when somebody is signed in
 * here as it leaves, or null for nobody; it is asked if not given.
 */
export async function begin({ goal, keep, title, chapter, number, before }) {
  if (!keeps()) return 'cookies';
  const since = await signedInSince(before);
  if (since === false) return 'trouble';
  const { kept, keptHash } = await newKept();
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
