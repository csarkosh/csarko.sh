/**
 * try.js: the page for the first tries on phones. It signs in step by step as the real pages will, tries
 * what only a real phone can show, and notes how each try ended. It goes away when the tries are done.
 */

import { COPIES, TERMS_VERSION } from './copies.js';
import { SWITCHES, guessCountry, placeOf, recordStart } from './countries.js';

// None on the site's default address. There the page stands in for a game, which is on another address too.
const copy = Object.values(COPIES).find(({ origin }) => origin === location.origin);
const STAND_IN = 'https://csarko-accounts-test.web.app/try';

const WHY = {
  late: 'That took too long. Please sign in again.',
  cancelled: 'Nothing happened. You can try again.',
  refused: "That didn't work. Please sign in again.",
  down: "Google isn't answering right now. Try again in a minute.",
};

const at = (id) => document.getElementById(id);
const show = (id, on = true) => { at(id).hidden = !on; };
const say = (text) => { at('say').textContent = text; };
const rest = (ms) => new Promise((done) => { setTimeout(done, ms); });

// The sign-in under way, in this tab's own storage: it outlives the trip to Google and a reload. Its `asked`
// counts the calls since the last answer, and `left` says that the person left for another app meanwhile.
const TRIP = 'try.trip';
const trip = () => JSON.parse(sessionStorage.getItem(TRIP)) ?? {};
const keepTrip = (changes) => sessionStorage.setItem(TRIP, JSON.stringify({ ...trip(), ...changes }));
const endTrip = () => sessionStorage.removeItem(TRIP);
const GAME = 'try.game'; // set in a tab that a game has opened

let signingIn = false;
// Left before this page could begin: it opened unseen, or it was put to sleep on its way here.
const leftOnTheWay = () => document.hidden || Date.now() - performance.timeOrigin > 45_000;

/** One call to the service. Without an answer the status is 0. */
async function ask(path, body = {}, options = {}) {
  const from = performance.now();
  let answer;
  try {
    const response = await fetch(path, {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30_000), ...options,
    });
    answer = { ...await response.json(), status: response.status };
  } catch (error) {
    answer = { status: 0, error: error.name };
  }
  const how = [answer.status || 'no answer', answer.error].filter(Boolean).join(' ');
  at('asked').textContent += `${path}: ${how}, ${((performance.now() - from) / 1000).toFixed(1)} s\n`;
  return answer;
}

/**
 * The same, asked once more where the service says so: after "again" it has cleared a second session cookie,
 * and after "signed out" the cookie may have changed while the first call was on its way.
 */
async function call(path, body = {}) {
  const answer = await ask(path, body);
  if (answer.status === 409 && answer.error === 'again') return ask(path, body);
  if (answer.status === 401) return ask(path, { ...body, again: true });
  return answer;
}

// Without cookies, or a second session cookie that stays would keep the note about it from arriving.
const note = (row, result) => ask('/api/try/note', { row, result }, { credentials: 'omit' });

const COUNTS = 'try.counts';
const counts = () => JSON.parse(localStorage.getItem(COUNTS)) ?? {};

/** Notes a try that is done several times, and counts it on this phone. */
async function count(row, result) {
  const all = counts();
  all[row] = { ...all[row], [result]: (all[row]?.[result] ?? 0) + 1 };
  localStorage.setItem(COUNTS, JSON.stringify(all));
  showCounts();
  await note(row, result);
}

function showCounts() {
  const { game = {}, leave = {} } = counts();
  at('game-results').textContent = `Still there: ${game.there ?? 0}. Started over: ${game.over ?? 0}.`;
  at('leave-results').textContent = `Signed in at once: ${leave.first ?? 0}. After asking again: ${leave.second ?? 0}. `
    + `The answer got lost: ${(leave.lost ?? 0) + (leave.tap ?? 0)}.`;
}

const hasMark = () => document.cookie.split('; ').some((each) => each.startsWith(`${copy.hintCookie}=`));
const when = (date) => new Date(date).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });

/** Says who is signed in here, and gives the answer. */
async function showState() {
  const answer = await call('/api/try');
  const { sessions, signedIn } = answer;
  if (answer.status !== 200) say(`The service answered ${answer.status || 'nothing'}. Load this page again.`);
  else if (!signedIn) {
    const why = sessions ? 'A cookie came, but its sign-in is over.' : 'This browser sent no cookie.';
    say(`You are not signed in here. ${why}`);
  } else {
    say(`You are signed in, since ${when(signedIn.since)} and until ${when(signedIn.until)}. Your account number is `
      + `${signedIn.number}. The mark for the games is ${hasMark() ? 'there' : 'missing'}.`);
  }
  return answer;
}

/** The same with a note, since whether a sign-in is still there after eight days is one of the tries. */
async function visit() {
  const { status, sessions, signedIn } = await showState();
  const nobody = sessions ? 'session-over' : 'no-cookie';
  await note('visit', status !== 200 ? 'no-answer' : signedIn ? 'signed-in' : nobody);
  return signedIn;
}

// ---- signing in -------------------------------------------------------------

const base64url = (bytes) => btoa(String.fromCharCode(...bytes))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

async function start() {
  at('google').disabled = true;
  const kept = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const keptHash = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(kept))));
  const [{ status, error, url }, { signedIn }] = await Promise.all([
    call('/api/start', { provider: 'google', goal: 'profile', keep: at('keep').checked, keptHash }),
    call('/api/try'),
  ]);
  if (status !== 200) {
    say(status === 429 ? 'Too many tries from this network. Wait a minute, or an hour if that does not help.'
      : `Signing in could not start: ${status || 'no answer'} ${error}.`);
    at('google').disabled = false;
    return;
  }
  endTrip();
  keepTrip({ kept, late: at('late').checked, before: signedIn?.since ?? null });
  location.assign(url);
}

const place = placeOf({ language: navigator.language, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
const gpc = navigator.globalPrivacyControl === true;

function setRecord() {
  const begins = recordStart(at('country').value.toUpperCase(), { place, gpc, switches: SWITCHES });
  show('record-row', begins !== 'off');
  at('record').checked = begins === 'on';
}

const formFilled = () => ({
  country: at('country').value.toUpperCase(),
  agreed: at('agreed').checked,
  terms: TERMS_VERSION,
  record: at('record').checked,
  gpc,
  place,
});

/** Ends the sign-in that this tab began: at once, after a press on Try again, or with the form. */
async function finish(form) {
  const { a, v, kept, late } = trip();
  for (const id of ['number', 'retry', 'form']) show(id, false);
  if (!a || !v || !kept) {
    if (await visit()) return show('back');
    say('This sign-in began in another tab, or it is over. You can sign in here.');
    show('signin');
    return note('signin', 'no-trip');
  }
  say(late ? 'Signing you in. Go to another app now, and come back after a minute.' : 'Signing you in.');
  signingIn = true;

  // A call without an answer may have done its work all the same. The same call once more tells: "done" where
  // the cookies arrived, "late" where they got lost.
  const body = { id: a, v, kept, ...(form && { form }) };
  let answer;
  for (let tries = 0; tries < 4 && !answer?.status; tries += 1) {
    if (tries) await rest(1_000);
    const asked = (trip().asked ?? 0) + 1;
    keepTrip({ asked });
    answer = await call(late && asked === 1 ? '/api/try/finish' : '/api/finish', body);
  }
  signingIn = false;
  const { asked, before, left } = trip();
  if (answer.done || answer.error === 'late') endTrip();
  // Answered, so whoever leaves from here on does not leave while it signs in. Without an answer the next
  // press goes on with this same try.
  else if (answer.status) keepTrip({ asked: 0, left: false });

  if (answer.done) {
    const { status, signedIn } = await showState();
    show('to-game', Boolean(sessionStorage.getItem(GAME)));
    show('back');
    if (status !== 200) return note('signin', 'unknown');
    if (!signedIn) show('signin');
    // Still the sign-in from before: the new one's answer got lost, and its cookies with it.
    const lost = signedIn?.since === before;
    if (left) await count('leave', !signedIn ? 'tap' : lost ? 'lost' : asked === 1 ? 'first' : 'second');
    await note('signin', !signedIn ? 'no-session' : lost ? 'lost' : 'signed-in');
    const mark = hasMark();
    await note('cookies', signedIn && mark ? 'both' : signedIn ? 'session-only' : mark ? 'mark-only' : 'neither');
  } else if (answer.new) {
    say('One more step.');
    at('email').textContent = answer.email ?? 'an address that Google has not checked';
    at('country').value = guessCountry(place) ?? '';
    setRecord();
    show('form');
    await note('signin', 'new');
  } else if (answer.error === 'not-listed') {
    say('Google signed you in, and this copy does not know you yet.');
    at('own').textContent = answer.number;
    show('number');
    show('retry');
    await note('signin', 'not-listed');
  } else if (answer.error === 'late') {
    say(WHY.late);
    show('signin');
    if (left) await count('leave', 'tap');
    await note('signin', 'late');
  } else {
    say(answer.status ? `The service answered ${answer.status} ${answer.error}.` : 'There was no answer.');
    show(form ? 'form' : 'retry');
    await note('signin', answer.status ? 'refused' : 'no-answer');
  }
}

// ---- the other tries ----------------------------------------------------------

/**
 * A second session cookie, as another site of the domain could set it. The service cannot tell which one is
 * ours: it clears the other and says "again".
 */
async function plant(line, clear) {
  const { status, signedIn } = await call('/api/try');
  if (status !== 200) return 'no-answer';
  if (!signedIn) return 'signed-out';
  const isMine = (answer) => answer.signedIn?.number === signedIn.number;
  const tells = (answer) => answer.status === 200 || answer.status === 409;
  document.cookie = line;
  const first = await ask('/api/try');
  if (isMine(first)) return 'not-taken';
  const both = first.status === 409;
  const second = both ? await ask('/api/try') : first;
  if (both && isMine(second)) return 'cleared';
  // The service cannot name this one. A page can, and the real pages will before their first call.
  document.cookie = clear;
  const last = await ask('/api/try');
  if (!tells(second) || !tells(last)) return 'no-answer';
  if (!isMine(last)) return 'stuck';
  // Without the "again", the first answer knew nobody: the browser had sent the second cookie alone.
  return both ? 'cleared-by-page' : 'took-over';
}

const PLANTED = {
  cleared: 'taken away, and you are still signed in',
  'cleared-by-page': 'taken away by this page, and you are still signed in',
  'not-taken': 'this browser does not send it',
  'took-over': 'sent in place of yours, which is not good',
  stuck: 'still there, or you are no longer signed in, which is not good',
  'signed-out': 'you are not signed in, so sign in first',
  'no-answer': 'the service gave no good answer, so press it again',
};

async function checkCookies() {
  const wide = `Domain=${copy.cookieDomain}; Path=/; Secure`;
  // Each would go by itself after two minutes.
  const kinds = [
    ['ordinary', 'An ordinary second cookie', '__session=planted', 'SameSite=Lax'],
    ['partitioned', 'One set as "Partitioned"', '__session=planted', 'SameSite=None; Partitioned'],
    ['nameless', 'One without a name', '=__session=planted', 'SameSite=Lax'],
  ];
  at('cookies-results').textContent = '';
  for (const [row, words, pair, more] of kinds) {
    const result = await plant(`${pair}; ${wide}; Max-Age=120; ${more}`,
      `${pair.slice(0, pair.lastIndexOf('='))}=; ${wide}; Max-Age=0; ${more}`);
    at('cookies-results').textContent += `${words}: ${PLANTED[result]}.\n`;
    await note(row, result);
  }
}

let callerBefore = null;

async function showAddress() {
  const { status, forwarded = '', caller, hosting, origin } = await call('/api/try');
  if (status !== 200) return;
  const list = forwarded.split(',').map((each) => each.trim()).filter(Boolean);
  const whose = ['the address Hosting called from', 'you, as the service sees it'];
  const lines = list.reverse().map((address, i) => `${address}: ${whose[i] ?? 'the words of the sender'}`).reverse();
  const first = callerBefore === null;
  const same = caller === callerBefore;
  const change = first ? '' : same ? 'It is the same address as before.' : 'It is another address than before.';
  const guess = guessCountry(place);
  at('address-results').textContent = [
    ...lines, change,
    `This browser says ${place.region} and ${place.zone}, so the form fills in ${guess ?? 'no country'}.`,
  ].filter(Boolean).join('\n');
  await note('address', hosting && list.length === 2 && origin === location.origin ? 'as-expected' : 'another-shape');
  if (first) await note('country', guess === 'US' ? 'us' : guess ? 'other' : 'empty');
  else await note('address', same ? 'unchanged' : 'changed');
  callerBefore = caller;
}

async function closeTab() {
  await note('close', 'asked');
  window.close();
  await rest(1_500);
  say('Close this tab to go back to the game.');
  await note('close', 'stayed');
}

// ---- the page -----------------------------------------------------------------

/** Runs `run` on a press, with the button off until it has ended. */
function onPress(id, run) {
  at(id).addEventListener('click', async () => {
    at(id).disabled = true;
    try {
      await run();
    } finally {
      at(id).disabled = false;
    }
  });
}

function standIn() {
  say('This page stands in for a game.');
  show('game');
  // Opened inside the press itself, as a game will have to.
  at('play').addEventListener('click', () => {
    const tab = window.open(`${COPIES.test.origin}/try?from=game`, '_blank');
    say(tab ? 'Paused. Finish in the other tab, then come back here.' : 'The browser opened no tab.');
  });
}

async function open() {
  const query = new URLSearchParams(location.search);
  if (query.get('from') === 'game') sessionStorage.setItem(GAME, 'yes');
  if (query.has('a')) keepTrip({ a: query.get('a'), v: query.get('v'), asked: 0, left: leftOnTheWay() });
  // The two values of a sign-in leave the address bar at once.
  history.replaceState(null, '', location.pathname);
  showCounts();

  if (location.pathname === '/finish') {
    await finish();
  } else if (location.pathname === '/signin') {
    const why = query.get('why');
    const known = Object.hasOwn(WHY, why);
    const late = why === 'late';
    // Also the answer to a way back that is asked for twice, as by a phone that slept through the first answer.
    const { status, signedIn } = late ? await showState() : {};
    if (signedIn) show('back');
    else say(known ? WHY[why] : 'You can sign in here.');
    show('signin');
    // Whoever began here and comes back too late has most likely left for another app, as number 6 asks.
    const { kept, before } = trip();
    const left = status === 200 && (kept || leftOnTheWay());
    if (left && !signedIn) await count('leave', 'tap');
    else if (left && signedIn.since === before) await count('leave', 'lost');
    if (known) await note('signin', why);
  } else {
    show('signin');
    show('tries');
    show('closing', copy.name === 'test');
    await visit();
  }
}

// A phone has no console to look at.
const broken = (error) => say(`Something broke on this page: ${error?.message ?? error}`);
addEventListener('error', (event) => broken(event.error ?? event.message));
addEventListener('unhandledrejection', (event) => broken(event.reason));

document.addEventListener('visibilitychange', () => {
  if (document.hidden && signingIn) keepTrip({ left: true });
  // Not beside the calls for the second cookies, which it would take an answer from.
  else if (!document.hidden && copy && location.pathname === '/try' && !at('cookies').disabled) visit();
});
// Back from Google with the browser's own button: the page is as it was left.
addEventListener('pageshow', (event) => { if (event.persisted) at('google').disabled = false; });

at('google').addEventListener('click', start);
at('country').addEventListener('input', setRecord);
at('form').addEventListener('submit', (event) => {
  event.preventDefault();
  finish(formFilled());
});
at('stand-in').href = STAND_IN;
onPress('retry', () => finish());
onPress('cookies', checkCookies);
onPress('address', showAddress);
onPress('to-game', closeTab);
onPress('game-there', () => count('game', 'there'));
onPress('game-over', () => count('game', 'over'));
onPress('copy-number', async () => {
  await navigator.clipboard.writeText(at('own').textContent);
  at('copy-number').textContent = 'Copied';
});

if (copy) await open();
else standIn();
