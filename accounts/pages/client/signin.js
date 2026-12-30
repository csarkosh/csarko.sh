/**
 * signin.js: the page that leads to Google. Before the button is pressed it asks the service only, in a browser
 * with a mark, whether somebody is signed in, and sends who is on to the account page. Over a title's offer it tells
 * them instead how the title stands for them. A tab that the window over a title has opened goes on to Google without
 * a press.
 */

import './back.js';
import { call } from './call.js';
import { codeWay } from './code.js';
import { keepStart } from './form.js';
import {
  at, change, copy, doubtful, formFirst, here, isBusy, isSignedIn, listed, named, offered, onPress, opened, say, slim,
  tell, watchMark, withTitle,
} from './page.js';
import {
  forgetHere, google, inApp, keepWhy, keeps, offerElsewhere, readTrip, takeLeft, takeWhy,
} from './start.js';
import { titleOf } from './titles.js';

const WHY = ['cancelled', 'late', 'down', 'refused'];

const query = new URLSearchParams(location.search);
// What a window left for this tab. Only the bare address takes it: no address that says anything begins a sign-in.
const left = !slim && !location.search ? takeLeft() : null;
// The tab is that window's also when it is loaded anew: what was left stays with this entry of its history, from
// which nothing begins by itself.
if (left) history.replaceState({ left }, '');
const opener = history.state?.left ?? null;
// In the store's window, why its sign-in did not work out is in this tab's storage.
const said = query.get('why') ?? (slim ? takeWhy() : null);
const why = WHY.includes(said) ? said : null;

function broughtTrip() {
  try {
    return readTrip();
  } catch {
    return null; // Storage is refused, which is said below.
  }
}

// Only somebody who comes back from a sign-in that did not work out goes on with it, and a tab that a window opened,
// at its bare address: there, Back from Google ends. The box keeps what this tab last chose, also after Back.
const tabTrip = broughtTrip();
const trip = why || (!location.search && tabTrip?.tab) ? tabTrip : null;
// A sign-in that the store's window began is said there.
if (!slim && why && tabTrip?.from) {
  keepWhy(why);
  location.replace(`${copy.store}/#signin`);
  await new Promise(() => {});
}
const inAddress = named(query, 'title');
// What this page is for, where its address does not say it.
const brought = left ?? trip ?? opener;
const { title, chapter } = !inAddress.title && brought ? brought : inAddress;
// "Already bought it?": to see a purchase, and else to buy it.
const have = query.get('have') === '1';
const again = (goal) => (['delete', 'download'].includes(goal) ? goal : null);
const cookies = keeps();

// A sign-in that began at a buy page goes back to it.
if (trip?.goal === 'buy' && trip.title) {
  location.replace(here(`${withTitle(`/buy/${trip.title}`, 'title', { chapter })}${chapter ? '&' : '?'}why=${why}`));
  await new Promise(() => {});
}

// A page that the browser kept was drawn for somebody who was not signed in: it shows nothing of that while page.js
// loads it again.
addEventListener('pageshow', (event) => {
  if (!event.persisted || !isSignedIn()) return;
  at('ready').hidden = true;
  at('loading').hidden = false;
});

// Over a title's offer, a browser that has paid may own the title with nobody signed in: there is nothing to sign in
// for, and the window closes.
const paidFor = (list) => offered && list?.some((entry) => entry.title === title && entry.state === 'owned');

// Whether somebody is signed in, and since when. A mark alone is also that of a browser that has only paid, so the
// service is asked where there is one.
let since = null;
let person = null;
let purchases = [];
let unsure = false; // the service could not say who is signed in
if (isSignedIn()) {
  at('loading').hidden = false;
  opened();
  const { status, body } = await call('/api/me');
  if (status === 200 && body.person) {
    since = body.signedInAt;
    person = body.person;
    purchases = body.purchases ?? [];
    if (person.country === null) await formFirst();
  } else if (paidFor(body.purchases)) {
    tell({ cs: 'close' });
    await new Promise(() => {});
  } else unsure = status !== 200 && status !== 401;
  // The service is woken as the page opens, so that a press does not wait for it to start.
// Not with the offer of a title: only the buy page counts as opened.
} else call('/api/me', {}, { wake: true });
// To delete the account or download it, somebody who is signed in signs in once more, in a way it has. Where that did
// not work out, the reason is said here and it can be tried again.
const fresh = again(query.get('fresh')) ?? (person && again(brought?.goal));
const goal = fresh ?? brought?.goal ?? (have && title ? 'have' : 'profile');

/**
 * Over a title's offer, for somebody who is signed in: how the title stands for them, with the way back to it and the
 * way to another account. It does not come back.
 */
async function standing() {
  const states = purchases.filter((entry) => entry.title === title).map((entry) => entry.state);
  if (states.includes('owned')) {
    tell({ cs: 'close' });
    await new Promise(() => {});
  }
  for (const each of document.querySelectorAll('[data-title]')) each.textContent = titleOf(title, copy.name).name;
  if (person?.email) at('have-email').textContent = person.email;
  else if (person) at('have-number').querySelector('.number').textContent = person.number;
  at('have-email').hidden = !person?.email;
  at('have-number').hidden = !person || Boolean(person.email);
  await say('have-says', (unsure && 'trouble') || (states.includes('processing') ? 'bank' : 'none'));

  onPress(at('have-back'), () => tell({ cs: 'close' }));
  let warned = false;
  onPress(at('have-other'), async () => {
    const doubts = doubtful(purchases);
    if (!warned && doubts.length) {
      warned = true;
      at('doubt-address').textContent = listed([...new Set(doubts.map((entry) => entry.address))]);
      await change(() => { at('have-doubt').hidden = false; });
      return;
    }
    const { status } = await call('/api/signout');
    if (status !== 200 && status !== 401) {
      await say('have-says', status === 429 ? 'slow-down' : 'trouble');
      return;
    }
    forgetHere();
    location.reload();
  }, 'have-says');
  // Somebody signed in, or out, in another tab: the page is drawn anew for them.
  watchMark(() => {
    if (isBusy()) return false;
    location.reload();
    return true;
  });

  // The title may come to be owned while this stands, by a payment made elsewhere or one that the bank still works
  // on: the window closes then.
  const owned = async () => {
    const { body } = await call('/api/me');
    if (body.purchases?.some((entry) => entry.title === title && entry.state === 'owned')) tell({ cs: 'close' });
    else setTimeout(owned, 8_000);
  };
  setTimeout(owned, 8_000);

  await change(() => {
    at('loading').hidden = true;
    at('heading').hidden = true;
    at('have-heading').hidden = false;
    at('have').hidden = false;
  });
  opened();
  return new Promise(() => {});
}

if (offered && !fresh && (person || unsure)) await standing();
// Anywhere else, somebody who is signed in is never offered a way to sign in, whatever brought them here: the account
// page is theirs. Only to delete or download does one sign in once more, and nobody else can do that.
if (Boolean(person) !== Boolean(fresh)) {
  location.replace(here(person ? withTitle('/', 'back', { title, chapter }) : '/'));
  await new Promise(() => {});
}

at('keep').checked = (left ?? tabTrip ?? opener)?.keep ?? keepStart();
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

// A tab that a window opened says so to where its sign-in ends, also when it takes a second try.
const tab = opener ? true : trip?.tab;

async function withGoogle() {
  say('start-says');
  const number = fresh ? left?.number ?? person.number : trip?.number;
  const way = { goal, keep: at('keep').checked, title, chapter, number, tab };
  let held = await google(way);
  if (held === 'signed-out' || held === 'other-account') {
    // A plain sign-in instead. Where somebody is signed in, since when is asked anew.
    const before = held === 'signed-out' ? null : undefined;
    held = await google({ ...way, goal: 'profile', number: undefined, before });
  }
  // The address is offered only where there is a field for one.
  if (held === 'blocked' && at('email-way') && !at('email-way').hidden) held = 'blocked-email';
  if (held) await say('start-says', held);
}
onPress(at('google'), withGoogle, 'start-says');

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
    goal, keep: at('keep').checked, title, chapter, before: since, tab,
    ...(fresh ? { number: person.number, shown: person.email } : {
      address: at('email-address').value.trim(), shown: at('email-address').value.trim(), number: trip?.number,
    }),
  };
  let why = await codes.ask(way);
  // As with Google: a plain sign-in instead, where the delete or download it was for is not to be had.
  if (!fresh && (why === 'signed-out' || why === 'other-account')) {
    why = await codes.ask({ ...way, goal: 'profile', number: undefined, before: undefined });
  }
  if (why === 'signed-out') location.replace(here('/'));
  else if (why) await say('start-says', why);
}, 'start-says');
codes.resume();

// In a window: somebody signed in, or out, or paid, in another tab.
if (slim) watchMark(async () => {
  if (!isSignedIn() && !fresh) return true;
  if (isBusy()) return false;
  const { status, body } = await call('/api/me');
  if (status === 200 && body.person) {
    if (body.signedInAt !== since) location.replace(here(withTitle('/', 'back', { title, chapter })));
  } else if (paidFor(body.purchases)) tell({ cs: 'close' });
  else if (fresh && (status === 200 || status === 401)) location.replace(here('/'));
  return true;
});

if (left && !inApp) {
  at('loading').hidden = false;
  opened();
  await withGoogle();
}

await change(() => {
  at('loading').hidden = true;
  at('ready').hidden = false;
});
opened();
