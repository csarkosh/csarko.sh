/**
 * signin.js: the page that leads to Google. It asks the service nothing before the button is pressed, except
 * after a late answer, to see whether the sign-in was done all the same.
 */

import { call } from './call.js';
import { isUsBrowser } from './countries.js';
import { at, change, isSignedIn, named, onPress, opened, place, say, withTitle } from './page.js';
import { begin, keeps, readTrip } from './start.js';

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
const goal = trip?.goal ?? 'profile';
const cookies = keeps();

// A phone can ask for the way back twice. Then the second is late though the first has signed the person in.
let signedIn = false;
if (why === 'late' && isSignedIn()) {
  at('loading').hidden = false;
  opened();
  const { status, body } = await call('/api/me');
  signedIn = status === 200 && (!trip || body.signedInAt !== trip.before);
}

// Inside another app's own browser Google signs nobody in.
const agent = navigator.userAgent;
const inApp = agent.includes('; wv)') || (agent.includes('AppleWebKit') && !agent.includes('Safari/'));

at('keep').checked = tabTrip ? tabTrip.keep : isUsBrowser(place);
at('ways').hidden = inApp;
at('elsewhere').hidden = !inApp;
at('address').value = `${location.origin}${withTitle('/signin', 'title', { title, chapter })}`;
at('here').hidden = !isSignedIn();
at('here').querySelector('a').href = withTitle('/', 'back', { title, chapter });
// Somebody is signed in, and no sign-in of theirs is under way: the reason is an old one, come back to with Back.
// Firefox can give the page the trip of that time again, which began while nobody was signed in.
// Not "late": whether that sign-in was done all the same has been asked above, and a mark alone can be out of date.
const old = why !== 'late' && (tabTrip?.before ?? null) === null && isSignedIn();
say('why', signedIn || old ? null : why);
say('start-says', cookies ? null : 'cookies');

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

onPress(at('google'), async () => {
  say('start-says');
  const way = { goal, keep: at('keep').checked, title, chapter, number: trip?.number };
  let held = await begin(way);
  if (held === 'signed-out' || held === 'other-account') {
    // A plain sign-in instead. Where somebody is signed in, since when is asked anew.
    const before = held === 'signed-out' ? null : undefined;
    held = await begin({ ...way, goal: 'profile', number: undefined, before });
  }
  if (held) await say('start-says', held);
}, 'start-says');

await change(() => {
  at('loading').hidden = true;
  at('ready').hidden = false;
});
opened();
