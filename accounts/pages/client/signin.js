/**
 * signin.js: the page that leads to Google. Before the button is pressed it asks the service only, in a browser
 * with a mark, whether somebody is signed in.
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
// To delete the account or download it, somebody who is signed in signs in once more, in a way it has.
const fresh = ['delete', 'download'].includes(query.get('fresh')) ? query.get('fresh') : null;
const goal = fresh ?? trip?.goal ?? (have && title ? 'have' : 'profile');
const cookies = keeps();

// A sign-in that began at a buy page goes back to it.
if (trip?.goal === 'buy' && trip.title) {
  location.replace(`${withTitle(`/buy/${trip.title}`, 'title', { chapter })}${chapter ? '&' : '?'}why=${why}`);
  await new Promise(() => {});
}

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
if (fresh && !person) {
  location.replace('/');
  await new Promise(() => {});
}
const somebody = since !== null;
// A phone can ask for the way back twice. Then the second is late though the first has signed the person in.
const signedIn = why === 'late' && somebody && (!trip || since !== trip.before);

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
at('here').hidden = !somebody || Boolean(fresh);
at('here').querySelector('a').href = withTitle('/', 'back', { title, chapter });
// Somebody is signed in, and no sign-in of theirs is under way: the reason is an old one, come back to with Back.
// Firefox can give the page the trip of that time again, which began while nobody was signed in.
// Not "late": whether that sign-in was done all the same is looked at above.
const old = why !== 'late' && (tabTrip?.before ?? null) === null && somebody;
say('why', signedIn || old ? null : why);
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
    at('no-google').hidden = true;
    if (at('email-way')) at('email-way').hidden = true;
  },
  hide: () => {
    at('ways').hidden = false;
    at('no-google').hidden = false;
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
