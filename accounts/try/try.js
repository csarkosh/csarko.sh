/**
 * try.js: the page for the first tries on phones. It tries what only a real phone can show, beside the real
 * pages, which do the signing in, and notes how each try ended. It goes away when the tries are done.
 */

import { COPIES } from '/client/copies.js';
import { guessCountry, placeOf } from '/client/countries.js';

// None on the site's default address. There the page stands in for a game, which is on another address too.
// Only the name counts: a local copy may listen on another port than copies.js says.
const copy = Object.values(COPIES).find(({ origin }) => new URL(origin).hostname === location.hostname);
const STAND_IN = 'https://csarko-accounts-test.web.app/try';

const at = (id) => document.getElementById(id);
const show = (id, on = true) => { at(id).hidden = !on; };
const say = (text) => { at('say').textContent = text; };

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

/** The same, asked once more after "again": the service has cleared a second session cookie by then. */
async function call(path) {
  const answer = await ask(path);
  return answer.status === 409 && answer.error === 'again' ? ask(path) : answer;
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
  at('leave-results').textContent = `Signed in: ${leave.in ?? 0}. Had to sign in once more: ${leave.again ?? 0}.`;
}

const hasMark = () => document.cookie.split('; ').some((each) => each.startsWith(`${copy.hintCookie}=`));
const when = (date) => new Date(date).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });

/**
 * Says who is signed in here, and notes it, since whether a sign-in is still there after eight days is one of
 * the tries.
 */
async function visit() {
  const { status, sessions, signedIn } = await call('/api/try');
  const mark = hasMark();
  if (status !== 200) say(`The service answered ${status || 'nothing'}. Load this page again.`);
  else if (!signedIn) {
    const why = sessions ? 'A cookie came, but its sign-in is over.' : 'This browser sent no cookie.';
    say(`You are not signed in here. ${why}`);
  } else {
    say(`You are signed in, since ${when(signedIn.since)} and until ${when(signedIn.until)}. Your account number is `
      + `${signedIn.number}. The mark for the games is ${mark ? 'there' : 'missing'}.`);
  }
  const nobody = sessions ? 'session-over' : 'no-cookie';
  await note('visit', status !== 200 ? 'no-answer' : signedIn ? 'signed-in' : nobody);
  if (signedIn) await note('cookies', mark ? 'both' : 'session-only');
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
  // The service cannot name this one. A page can, and the real pages do before their first call.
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

const place = placeOf({ language: navigator.language, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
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
    const tab = window.open(`${COPIES.test.origin}/signin?title=noisefloor`, '_blank');
    say(tab ? 'Paused. Finish in the other tab, then come back here.' : 'The browser opened no tab.');
  });
}

// A phone has no console to look at.
const broken = (error) => say(`Something broke on this page: ${error?.message ?? error}`);
addEventListener('error', (event) => broken(event.error ?? event.message));
addEventListener('unhandledrejection', (event) => broken(event.reason));

// Not beside the calls for the second cookies, which it would take an answer from.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && copy && !at('cookies').disabled) visit();
});

at('stand-in').href = STAND_IN;
onPress('cookies', checkCookies);
onPress('address', showAddress);
onPress('game-there', () => count('game', 'there'));
onPress('game-over', () => count('game', 'over'));
onPress('leave-in', () => count('leave', 'in'));
onPress('leave-again', () => count('leave', 'again'));

if (copy) {
  showCounts();
  show('tries');
  show('closing', copy.name === 'test');
  await visit();
} else standIn();
