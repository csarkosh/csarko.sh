/**
 * bought.js: "It's yours", or what stands before it. It asks the service what has become of the purchase, and asks
 * again while it is on its way.
 */

import { backToGame } from './back.js';
import { call } from './call.js';
import { codeWay } from './code.js';
import {
  at, copy, formFirst, linkSignIn, named, onPress, rest, say, view, withTitle,
} from './page.js';
import { keepForm, takeGoal } from './start.js';
import { titleOf } from './titles.js';

const query = new URLSearchParams(location.search);
const from = named(query, 'title');
const title = titleOf(from.title, copy.name);
const id = query.get('s');
// Seconds between two looks, the last one over and over, for ten minutes; after them, when the page is looked at.
const PAUSES = [1, 2, 4, 8, 15];
const LONGEST = 10 * 60;

// The purchase made with a typed address, as the last answer had it.
let typed = null;

/** Draws the address of a purchase in the state `name`: under its heading, or after the line about the bank. */
function draw(name) {
  const block = at('purchase');
  if (!typed) {
    block.hidden = true;
    return;
  }
  const heading = document.querySelector(`[data-view="${name}"] h1`);
  // What the bank is doing is read first. The way back to the game stays last. Nothing that stands in its place
  // already is moved: a move takes the focus away, and this is drawn at every look.
  if (name === 'bank') {
    if (block.nextElementSibling !== at('back')) at('back').before(block);
  } else if (heading.nextElementSibling !== block) heading.after(block);
  block.hidden = false;
  at('their-address').textContent = typed.address;
  // "It's yours" names the receipt already.
  at('receipt-to').hidden = name === 'yours';
  // A receipt does not follow a change of the address: there are three changes to begin with.
  at('receipt-here').hidden = typed.changes < 3;
  at('receipt-was').hidden = !(typed.changes < 3);
  if (typed.confirmed) at('change-form').hidden = true;
  // With the change open, neither what opens it nor a code for the address as it was stands above it.
  const changing = !at('change-form').hidden;
  at('change').hidden = typed.confirmed || changing;
  at('keep-off').hidden = typed.keep;
  // Before the title is open this browser has nothing to sign out of.
  at('keep-on').hidden = !typed.keep || name !== 'yours';
  at('send-code').hidden = name !== 'yours' || typed.confirmed || changing || !at('code-block').hidden;
}

const redraw = () => draw(at('purchase').closest('[data-view]').dataset.view);

// The code takes the place of the button that asked for it.
const codes = codeWay({
  show: () => { at('send-code').hidden = true; },
  hide: () => { at('send-code').hidden = false; },
  changed: () => typed && !typed.confirmed && changeIt(),
});

async function sendCode() {
  say('change-says');
  const why = await codes.ask({
    goal: title ? 'have' : 'profile', keep: typed.keep, title: from.title, chapter: from.chapter,
    address: typed.address, shown: typed.address,
  });
  if (why) await say('change-says', why);
}

/** The way back to the game, in the state `name`. */
function backIn(name) {
  const section = document.querySelector(`[data-view="${name}"]`);
  if (at('back').parentNode !== section) section.append(at('back'));
  // Beside "Try again" it is the quiet one.
  at('leave').classList.toggle('quiet', name === 'unlocking');
}

async function changeIt() {
  say('change-says');
  if (!typed.changes) {
    await say('change-says', 'no-more');
    return;
  }
  at('change-form').hidden = false;
  redraw();
  at('new-address').value = typed.address;
  at('new-address').focus();
}

async function saveIt() {
  say('change-says');
  const { status, body } = await call('/api/address', { order: typed.order, address: at('new-address').value.trim() });
  if (status === 200) {
    typed = { ...typed, ...body };
    at('change-form').hidden = true;
    // A code for the address of before is not wanted any more.
    if (!at('code-block').hidden) codes.close();
    redraw();
    await say('change-says', 'saved');
    at('change').focus();
    return;
  }
  const names = { address: 'bad-address', 'no-mail': 'no-mail', 'no-more': 'no-more' };
  const why = names[body.error] ?? (['locked', 'confirmed'].includes(body.error) ? 'locked' : null);
  await say('change-says', why ?? (status === 429 ? 'slow-down' : 'trouble'));
}

async function rememberHere() {
  say('change-says');
  const { status } = await call('/api/keep');
  if (status !== 200) {
    await say('change-says', 'trouble');
    return;
  }
  typed = { ...typed, keep: true };
  redraw();
}

/** The sentence for too many tries, at the end of the state `name`, or gone. */
async function tooMany(name, met) {
  if (name) document.querySelector(`[data-view="${name}"]`).append(at('slow-says'));
  await say('slow-says', met ? 'slow-down' : null);
}

/** Shows what an answer says. True while there is more to wait for. */
async function show({ status, body }) {
  if (body.form) await formFirst();
  if (status === 404) {
    // Without a checkout the address is from somebody who has nothing yet: the buy page has the rest.
    if (!id && title) {
      location.replace(withTitle(`/buy/${title.id}`, 'title', { chapter: from.chapter }));
    } else await view('elsewhere');
    return false;
  }
  const { state, days } = body;
  if (status !== 200) {
    at('not-working').hidden = status === 429;
    // With a checkout it goes on asking where it stands, and without one it has no more to say.
    if (!id) await view('trouble');
    await tooMany(id ? 'unlocking' : 'trouble', status === 429);
    return Boolean(id);
  }
  await tooMany(null, false);
  typed = body.address ? body : null;
  // The payment is there or on its way: what was typed for it is done with.
  if (state === 'owned' || state === 'processing') keepForm(null);
  if (state === 'owned') {
    at('days-start').hidden = days !== 'until-start';
    at('days-all').hidden = days !== 'all';
    backIn('yours');
    if (typed) codes.resume();
    draw('yours');
    await view('yours');
    return false;
  }
  if (state === 'processing') {
    backIn('bank');
    draw('bank');
    await view('bank');
  } else if (state === 'open-page') {
    backIn('unlocking');
    await view('unlocking');
  } else if (['refunded', 'disputed', 'too-many'].includes(state)) {
    await say('locked-says', state);
    await view('locked');
    return false;
  } else {
    await view('nothing');
    return false;
  }
  return true;
}

// It has stopped asking by itself, and there is more to wait for.
let waiting = false;

async function watch() {
  waiting = false;
  for (let waited = 0, turn = 0; ; turn += 1) {
    const answer = await call('/api/bought', id ? { id } : { title: title?.id });
    if (!await show(answer)) return;
    if (waited >= LONGEST) break;
    const pause = PAUSES[Math.min(turn, PAUSES.length - 1)];
    waited += pause;
    await rest(pause * 1000);
  }
  waiting = true;
  at('slow').hidden = false;
}

// Not waited for by a press, which would keep every other button off for as long as it looks.
const again = () => { if (waiting && !document.hidden) watch(); };
addEventListener('focus', again);
document.addEventListener('visibilitychange', again);

takeGoal();
linkSignIn(from);
// The ways to sign in and to the account from a purchase stay whole pages of this site: both say what they are for.
const signIn = new URL(document.querySelector('a[data-sign-in]').href);
signIn.searchParams.set('have', '1');
document.querySelector('a[data-sign-in]').href = signIn.pathname + signIn.search;
document.getElementById('me').href = `/?back=${title?.id ?? ''}`;
if (title) {
  const buy = withTitle(`/buy/${title.id}`, 'title', { chapter: from.chapter });
  for (const link of document.querySelectorAll('a[data-buy]')) link.href = buy;
  backToGame(at('leave'), title, from.chapter);
} else at('back').hidden = true;
onPress(at('change'), changeIt);
onPress(at('send-code'), sendCode, 'change-says');
onPress(at('change-form'), saveIt, 'change-says');
onPress(at('remember'), rememberHere, 'change-says');
onPress(at('again'), async () => {
  await view('working');
  watch();
});
onPress(at('look-again'), () => {
  at('slow').hidden = true;
  again();
});
// Stripe sends a buyer here only after the payment.
if (id) {
  backIn('unlocking');
  await view('unlocking');
}
if (title || id) await watch();
else await view('elsewhere');
