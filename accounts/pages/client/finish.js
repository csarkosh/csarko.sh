/**
 * finish.js: where Google's answer ends up. It hands the answer to the service, which signs the person in or,
 * for somebody new, asks for the form that makes the account.
 */

import { call } from './call.js';
import { wireForm } from './form.js';
import {
  at, change, doubtful, isShown, isSignedIn, linkSignIn, listed, onPress, saveFile, say, view, withTitle,
} from './page.js';
import {
  begin, endTrip, finishTrip, forgetHere, keepGo, keepTrip, note, readTrip,
} from './start.js';

const query = new URLSearchParams(location.search);
// Where an account that has no answers yet was on its way to.
const asked = query.get('answers');
// The two values of this sign-in leave the address bar before anything else can go wrong.
history.replaceState(null, '', location.pathname);

let trip;
let after = null; // where to go once that form is answered
let shownFor = null; // the account that the form is for
let mine = null; // what /api/me said of it, once something but the form was pressed
let warned = false; // whether an address that is in doubt has been named

/** `address` where it is a page that sends somebody here, else the first page. */
function onward(address) {
  const url = new URL(address, location.origin);
  const known = url.origin === location.origin && /^\/(buy\/[a-z0-9-]+|bought)?$/.test(url.pathname);
  return known ? url.pathname + url.search : '/';
}

/** The trip of this tab, with what Google's answer brought. */
function carried() {
  const held = readTrip();
  if (!held || !query.has('a')) return held;
  const brought = { ...held, a: query.get('a'), v: query.get('v'), answeredAt: Date.now() };
  keepTrip(brought);
  return brought;
}

// ---- the form ---------------------------------------------------------------

const form = wireForm('form');
const country = at('country');

function showForm(email, goal) {
  const kind = ['buy', 'answers'].includes(goal) ? goal : 'account';
  at('paid').hidden = kind !== 'answers';
  // An account that a payment made can be left and deleted before its form is answered.
  at('not-yours').hidden = kind !== 'answers';
  for (const words of at('make').children) words.hidden = words.dataset.for !== kind;
  at('bought-before').hidden = goal !== 'have';
  form.fill();
  at('email').textContent = email ?? '';
  at('who').hidden = !email;
  return view('form');
}

/** The form of the account `number`, which a payment made, on the way to `next`. */
async function askFirst(next, number) {
  after = next;
  // In the address, so that a page that the phone has thrown away still knows where its owner was going.
  history.replaceState(null, '', `/finish?${new URLSearchParams({ answers: next })}`);
  // Only the answer to a sign-in for a purchase says the number.
  shownFor = number ?? (await call('/api/me')).body.person?.number;
  return showForm(null, 'answers');
}

async function answer(sent) {
  const { status, body } = await call('/api/answers', { form: sent, number: shownFor });
  if (status === 200) return location.replace(after);
  // Another account is signed in by now: / shows who is.
  if (body.error === 'other-account') return location.replace('/');
  if (body.error === 'closed') return country.value === sent.country ? form.refuse(true) : undefined;
  if (status === 401) return view('gone');
  // This page is older than the terms. The next page sends back here.
  if (body.error === 'terms') return location.reload();
  return say('form-says', 'trouble');
}

// ---- the way out ------------------------------------------------------------

/** The account that the form is for, or null where the page has said or done what there is instead. */
async function account() {
  if (mine) return mine;
  const { status, body } = await call('/api/me');
  if (status === 401 || (status === 200 && !body.person)) await view('gone');
  else if (status !== 200) await say('end-says', 'trouble');
  // Another account is signed in by now: / shows who is.
  else if (body.person.number !== shownFor) location.replace('/');
  else mine = body;
  return mine;
}

/** True where an address was just named, so that the press is made once more with it looked at. */
async function named(me) {
  const entries = doubtful(me.purchases);
  if (warned || !entries.length) return false;
  warned = true;
  at('doubt-address').textContent = listed([...new Set(entries.map((entry) => entry.address))]);
  await change(() => { at('doubt').hidden = false; });
  return true;
}

/** What an answer that is no success leads to. */
async function refused({ status, body }) {
  if (body.error === 'not-fresh') return say('end-says', 'stale');
  if (body.error === 'other-account') return location.replace('/');
  if (status === 401) return view('gone');
  return say('end-says', status === 429 ? 'slow-down' : 'trouble');
}

async function left(name) {
  forgetHere();
  await view(name);
}

onPress(at('form-out'), async () => {
  say('end-says');
  const me = await account();
  if (!me || await named(me)) return undefined;
  const answer = await call('/api/signout');
  return answer.status === 200 ? left('out') : refused(answer);
}, 'end-says');

onPress(at('form-download'), async () => {
  say('end-says');
  const answer = await call('/api/download', { number: shownFor });
  if (answer.status !== 200) return refused(answer);
  saveFile(answer.body);
  return say('end-says', 'downloaded');
}, 'end-says');

onPress(at('form-delete'), () => change(() => { at('delete-ask').hidden = false; }));

onPress(at('form-delete-now'), async () => {
  say('end-says');
  const me = await account();
  if (!me || await named(me)) return undefined;
  const answer = await call('/api/delete', { number: shownFor, since: me.person.since });
  return answer.status === 200 ? left('deleted') : refused(answer);
}, 'end-says');

// ---- the call ---------------------------------------------------------------

async function done({ next, number, go, form: unanswered }) {
  if (trip.before !== null) {
    const { status, body } = await call('/api/me');
    // Still the sign-in from before: the answer with the new cookies got lost, and they with it.
    if (status === 200 && body.person && body.signedInAt === trip.before) return view('late');
  }
  if (!isSignedIn()) return view('cookies');
  if (number) note(number);
  if (go) keepGo(trip.title);
  finishTrip(trip.goal);
  return unanswered ? askFirst(next, number) : location.replace(next);
}

/** Where a sign-in that took too long is begun again. */
function lateAddress({ goal, title, chapter }) {
  if (goal === 'buy') return `/buy/${title}?${new URLSearchParams({ ...(chapter && { chapter }), why: 'late' })}`;
  if (goal !== 'have') return '/signin?why=late';
  return `/signin?${new URLSearchParams({ title, ...(chapter && { chapter }), have: '1', why: 'late' })}`;
}

async function send(sent) {
  const { a, v, kept } = trip;
  const { status, body } = await call('/api/finish', { id: a, v, kept, form: sent }, { patient: true });
  if (body.done) return done(body);
  if (body.new) return showForm(body.email, body.goal ?? trip.goal);
  if (body.error === 'late') return location.replace(lateAddress(trip));
  if (body.error === 'not-listed') {
    at('number').textContent = body.number;
    return view('not-listed');
  }
  if (body.error === 'other-account') return view('other-account');
  // A country that was chosen while the form was on its way was not asked about.
  if (body.error === 'closed' && sent) return country.value === sent.country ? form.refuse(true) : undefined;
  if (status === 401) {
    endTrip();
    return view('gone');
  }
  // This page is older than the terms.
  if (body.error === 'terms' && !trip.reloaded) {
    keepTrip({ ...trip, reloaded: true });
    return location.reload();
  }
  return isShown('form') ? say('form-says', 'trouble') : view('trouble');
}

// ---- the page ---------------------------------------------------------------

onPress(at('form'), () => {
  say('form-says');
  return after === null ? send(form.values()) : answer(form.values());
}, 'form-says');

for (const button of document.querySelectorAll('[data-try-again]')) {
  onPress(button, async () => {
    await view('working');
    await send();
  });
}

onPress(at('other'), async () => {
  say('start-says');
  const { goal, keep, title, chapter, number } = trip;
  const held = await begin({ goal, keep, title, chapter, number });
  if (held === 'signed-out') {
    endTrip();
    await view('gone');
  } else if (held === 'other-account') {
    // The account this sign-in was for is not the one signed in any more: / shows who is.
    endTrip();
    location.replace(withTitle('/', 'back', trip));
  } else if (held) await say('start-says', held);
}, 'start-says');

// A mark alone is also that of a browser that has only paid.
async function somebody() {
  if (!isSignedIn()) return false;
  const { status, body } = await call('/api/me');
  return status === 200 && Boolean(body.person);
}

async function arrive() {
  if (asked !== null) {
    const { status, body } = await call('/api/me');
    if (status !== 200 || !body.person) return location.replace('/');
    return body.person.country === null
      ? askFirst(onward(asked), body.person.number) : location.replace(onward(asked));
  }
  try {
    trip = carried();
    // Google's answer is kept for a page that the phone has thrown away, not for later.
    if (trip?.a && Date.now() - trip.answeredAt > 10 * 60_000) {
      // The way back to /signin keeps the title and chapter of this sign-in.
      linkSignIn(trip);
      endTrip();
      // A buyer goes back to the buy page, which says that it took too long.
      if (trip.goal === 'buy') return location.replace(lateAddress(trip));
      trip = null;
    }
  } catch {
    return view('cookies');
  }
  if (trip) linkSignIn(trip);
  if (!trip?.a) return await somebody() ? location.replace('/') : view('late');
  return send();
}

await arrive();
