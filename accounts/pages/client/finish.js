/**
 * finish.js: where Google's answer ends up. It hands the answer to the service, which signs the person in or,
 * for somebody new, asks for the form that makes the account.
 */

import { call } from './call.js';
import { TERMS_VERSION } from './copies.js';
import { SWITCHES, guessCountry, mayHaveAccount, recordStart } from './countries.js';
import {
  at, change, gpc, isShown, isSignedIn, linkSignIn, onPress, place, say, view, withTitle,
} from './page.js';
import { begin, endTrip, finishTrip, keepTrip, readTrip } from './start.js';

const query = new URLSearchParams(location.search);
// The two values of this sign-in leave the address bar before anything else can go wrong.
history.replaceState(null, '', location.pathname);

let trip;

/** The trip of this tab, with what Google's answer brought. */
function carried() {
  const held = readTrip();
  if (!held || !query.has('a')) return held;
  const brought = { ...held, a: query.get('a'), v: query.get('v'), answeredAt: Date.now() };
  keepTrip(brought);
  return brought;
}

// ---- the form ---------------------------------------------------------------

const country = at('country');
const yes = at('form').querySelector('[value="yes"]');
const howAsked = () => recordStart(country.value, { place, gpc, switches: SWITCHES });

/** A country without accounts is said so, and the browser itself keeps the form from being sent. */
function refuse(closed) {
  say('country-says', closed ? 'closed' : null);
  country.setCustomValidity(closed ? at('country-says').querySelector('[data-say="closed"]').textContent : '');
}

// A refusal of the record stays while the form does: no country brings the switch up on again.
let refused = false;
at('form').addEventListener('change', ({ target }) => {
  if (target === at('record')) refused = !target.checked;
  else if (target.name === 'record') refused = target.value === 'no';
});

/** What the chosen country brings with it. */
function chosen() {
  say('form-says');
  refuse(country.value !== '' && !mayHaveAccount(country.value, SWITCHES));
  at('record').checked = !refused;
  yes.checked = false;
  at('form').querySelector('[value="no"]').checked = false;
  change(() => {
    const how = howAsked();
    at('record-switch').hidden = how !== 'on';
    at('record-ask').hidden = how !== 'ask';
  });
}

function showForm(email) {
  // A browser may bring back what was in it before a reload.
  at('form').reset();
  refused = false;
  country.value = guessCountry(place) ?? '';
  at('email').textContent = email ?? '';
  at('who').hidden = !email;
  chosen();
  return view('form');
}

// ---- the call ---------------------------------------------------------------

async function done(next) {
  if (trip.before !== null) {
    const { status, body } = await call('/api/me');
    // Still the sign-in from before: the answer with the new cookies got lost, and they with it.
    if (status === 200 && body.signedInAt === trip.before) return view('late');
  }
  if (!isSignedIn()) return view('cookies');
  finishTrip(trip.goal);
  return location.replace(next);
}

async function send(form) {
  const { a, v, kept } = trip;
  const { status, body } = await call('/api/finish', { id: a, v, kept, form }, { patient: true });
  if (body.done) return done(body.next);
  if (body.new) return showForm(body.email);
  if (body.error === 'late') return location.replace('/signin?why=late');
  if (body.error === 'not-listed') {
    at('number').textContent = body.number;
    return view('not-listed');
  }
  if (body.error === 'other-account') return view('other-account');
  // A country that was chosen while the form was on its way was not asked about.
  if (body.error === 'closed' && form) return country.value === form.country ? refuse(true) : undefined;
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

country.addEventListener('change', chosen);

onPress(at('form'), () => {
  say('form-says');
  const how = howAsked();
  const record = (how === 'on' && at('record').checked) || (how === 'ask' && yes.checked);
  return send({ country: country.value, agreed: at('agreed').checked, terms: TERMS_VERSION, record, gpc, place });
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

async function arrive() {
  try {
    trip = carried();
    // Google's answer is kept for a page that the phone has thrown away, not for later.
    if (trip?.a && Date.now() - trip.answeredAt > 10 * 60_000) {
      // The way back to /signin keeps the title and chapter of this sign-in.
      linkSignIn(trip);
      endTrip();
      trip = null;
    }
  } catch {
    return view('cookies');
  }
  if (trip) linkSignIn(trip);
  if (!trip?.a) return isSignedIn() ? location.replace('/') : view('late');
  return send();
}

await arrive();
