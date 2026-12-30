/**
 * signin.js: the page that leads to Google. Before the button is pressed it asks the service only, in a browser
 * with a mark, whether somebody is signed in, and sends who is on to the account page.
 */

import './back.js';
import { call } from './call.js';
import { codeWay } from './code.js';
import { keepStart } from './form.js';
import {
  at, change, formFirst, isSignedIn, named, onPress, opened, say, withTitle,
} from './page.js';
import { begin, inApp, keeps, offerElsewhere, readTrip } from './start.js';

const WHY = ['cancelled', 'late', 'down', 'refused'];

const query = new URLSearchParams(location.search);
const why = WHY.includes(query.get('why')) ? query.get('why') : null;

function broughtTrip() {
  try {
    return readTrip();
  } catch {
    return null; // Storage is refused, which is said below.
  }
}

// Only somebody who comes back from a sign-in that did not work out goes on with it. The box keeps what this tab
// last chose, also after Back.
const tabTrip = broughtTrip();
const trip = why ? tabTrip : null;
const inAddress = named(query, 'title');
const { title, chapter } = !inAddress.title && trip ? trip : inAddress;
// "Already bought it?": to see a purchase, and else to buy it.
const have = query.get('have') === '1';
const again = (goal) => (['delete', 'download'].includes(goal) ? goal : null);
const cookies = keeps();

// A sign-in that began at a buy page goes back to it.
if (trip?.goal === 'buy' && trip.title) {
  location.replace(`${withTitle(`/buy/${trip.title}`, 'title', { chapter })}${chapter ? '&' : '?'}why=${why}`);
  await new Promise(() => {});
}

// A page that the browser kept was drawn for somebody who was not signed in: it shows nothing of that while page.js
// loads it again.
addEventListener('pageshow', (event) => {
  if (!event.persisted || !isSignedIn()) return;
  at('ready').hidden = true;
  at('loading').hidden = false;
});

// Whether somebody is signed in, and since when. A mark alone is also that of a browser that has only paid, so the
// service is asked where there is one.
let since = null;
let person = null;
if (isSignedIn()) {
  at('loading').hidden = false;
  opened();
  const { status, body } = await call('/api/me');
  if (status === 200 && body.person) {
    since = body.signedInAt;
    person = body.person;
    if (person.country === null) await formFirst();
  }
  // The service is woken as the page opens, so that a press does not wait for it to start.
// Not with the offer of a title: only the buy page counts as opened.
} else call('/api/me', {}, { wake: true });
// To delete the account or download it, somebody who is signed in signs in once more, in a way it has. Where that did
// not work out, the reason is said here and it can be tried again.
const fresh = again(query.get('fresh')) ?? (person && again(trip?.goal));
const goal = fresh ?? trip?.goal ?? (have && title ? 'have' : 'profile');
// Somebody who is signed in is never offered a way to sign in, whatever brought them here: the account page is
// theirs. Only to delete or download does one sign in once more, and nobody else can do that.
if (Boolean(person) !== Boolean(fresh)) {
  location.replace(person ? withTitle('/', 'back', { title, chapter }) : '/');
  await new Promise(() => {});
}

at('keep').checked = tabTrip ? tabTrip.keep : keepStart();
// Google signs nobody in inside another app's own browser; a code works there.
at('google').hidden = inApp || Boolean(fresh && !person.ways.includes('google'));
at('elsewhere').hidden = !inApp;
// A copy that never sold anything has no field for an address: there is no account with one.
if (fresh && at('email-way')) {
  at('email-way').hidden = !person.ways.includes('address');
  at('email-label').hidden = true;
  at('email-address').hidden = true;
  at('email-address').required = false;
}
offerElsewhere(`${location.origin}${withTitle('/signin', 'title', { title, chapter })}${have ? '&have=1' : ''}`);
say('why', why);
say('start-says', cookies ? null : 'cookies');

onPress(at('google'), async () => {
  say('start-says');
  const way = { goal, keep: at('keep').checked, title, chapter, number: fresh ? person.number : trip?.number };
  let held = await begin(way);
  if (held === 'signed-out' || held === 'other-account') {
    // A plain sign-in instead. Where somebody is signed in, since when is asked anew.
    const before = held === 'signed-out' ? null : undefined;
    held = await begin({ ...way, goal: 'profile', number: undefined, before });
  }
  if (held) await say('start-says', held);
}, 'start-says');

// The field for a code takes the place of the ways that ask for one.
let wasHidden;
const codes = codeWay({
  show: () => {
    wasHidden = at('email-way')?.hidden;
    at('ways').hidden = true;
    if (at('email-way')) at('email-way').hidden = true;
  },
  hide: () => {
    at('ways').hidden = false;
    if (at('email-way')) at('email-way').hidden = wasHidden;
  },
  changed: () => at('email-address').focus(),
});

if (at('email-way')) onPress(at('email-way'), async () => {
  say('start-says');
  const way = {
    goal, keep: at('keep').checked, title, chapter, before: since,
    ...(fresh ? { number: person.number, shown: person.email } : {
      address: at('email-address').value.trim(), shown: at('email-address').value.trim(), number: trip?.number,
    }),
  };
  let why = await codes.ask(way);
  // As with Google: a plain sign-in instead, where the delete or download it was for is not to be had.
  if (!fresh && (why === 'signed-out' || why === 'other-account')) {
    why = await codes.ask({ ...way, goal: 'profile', number: undefined, before: undefined });
  }
  if (why === 'signed-out') location.replace('/');
  else if (why) await say('start-says', why);
}, 'start-says');
codes.resume();

await change(() => {
  at('loading').hidden = true;
  at('ready').hidden = false;
});
opened();
