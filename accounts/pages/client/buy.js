/**
 * buy.js: the buy page. It asks what this browser is offered, then shows who pays, or the way to sign in, and leads
 * to the payment. Its title is the last part of its address.
 */

import { backToGame } from './back.js';
import { call } from './call.js';
import { isUsBrowser } from './place.js';
import { keepStart, wireForm } from './form.js';
import {
  at, change, copy, formFirst, onPress, opened, place, rest, say, withTitle,
} from './page.js';
import {
  begin, inApp, isNoted, keepForm, keeps, keptForm, note, offerElsewhere, readTrip, takeGo,
} from './start.js';
import { chapterOk, priceText, titleOf } from './titles.js';

const title = titleOf(location.pathname.split('/').pop(), copy.name);
const query = new URLSearchParams(location.search);
const chapter = chapterOk(title, query.get('chapter')) ? query.get('chapter') : null;
const why = ['cancelled', 'late', 'down', 'refused'].includes(query.get('why')) ? query.get('why') : null;
const have = query.get('have') === '1';
// What sent a new person here straight from the form, kept in this tab and never in an address.
const go = takeGo(title.id);

let person = null;
let offered = {}; // whether an address can pay, and what this browser has bought with one
const form = wireForm('email-form');
const address = at('email-address');
let answered = null; // the address about which "Did you mean?" has had its answer
const cookies = keeps();
const about = { title: title.id, chapter };
const toBought = () => withTitle('/bought', 'title', about);

/** Which of the buttons stand there, or none. `signIn` leaves the way to sign in where nothing else is. */
function ways(name, { signIn } = {}) {
  // While the offer is waited for, the ways to pay keep their room, unseen, so that nothing under them moves.
  const stand = name === 'ways' || name === 'loading';
  signIn ??= stand;
  return change(() => {
    at('buttons').toggleAttribute('data-wait', name === 'loading');
    at('loading').hidden = name !== 'loading';
    at('ways').hidden = !stand;
    at('have-line').hidden = !signIn;
    at('mail').hidden = name !== 'mail';
    // The form has the line right above its own button.
    at('refund-top').hidden = name === 'mail';
    at('bought-here').hidden = name !== 'bought';
    at('account').hidden = name !== 'account';
    at('is-you').hidden = name !== 'ask';
    at('elsewhere').hidden = name !== 'elsewhere';
    at('again').hidden = name !== 'limit';
  });
}

// With sales off, somebody who is signed out can still sign in to what was bought.
async function off() {
  await ways(null, { signIn: !person });
  await say('start-says', 'off');
}

// Who has no address is named by the number, in the page's words.
function shownAs({ email, number }) {
  if (email) return email;
  at('numbered').querySelector('span').textContent = number;
  return at('numbered').textContent;
}

// The tabs of a browser go one after another from the checkout until the page is left: each then holds what the
// one before it was given.
const oneTab = (run) => (navigator.locks ? navigator.locks.request(`${copy.prefix}pay`, run) : run());

/** On to the payment page `url`. */
async function leaveFor(url) {
  // Until the page is left, or a browser that keeps it for Back would keep the next tab waiting.
  const left = new Promise((done) => { addEventListener('pagehide', done, { once: true }); });
  location.assign(url);
  await Promise.race([left, rest(10_000)]);
}

async function pay() {
  const answer = await oneTab(async () => {
    const made = await call('/api/checkout', { ...about, number: person.number });
    if (!made.body.url) return made;
    await leaveFor(made.body.url);
    return null;
  });
  if (!answer) return;
  const { status, body } = answer;
  if (body.state === 'owned' || body.state === 'processing') location.assign(toBought());
  else if (body.state === 'support') {
    await ways(null);
    await say('start-says', 'support');
  } else if (body.error === 'sales-off' || body.error === 'not-found') await off();
  else if (body.error === 'closed') await say('start-says', 'closed');
  else if (body.error === 'other-account' || status === 401) {
    await load();
    // Where nobody is signed in any more, the ways to sign in say enough.
    await say('why', status === 401 ? null : 'other-account');
  } else await say('start-says', status === 429 ? 'slow-down' : 'trouble');
}

/** A checkout with a typed address and on to its page. Gives the answer that stopped it, or null. */
function toPayment(more) {
  return oneTab(async () => {
    for (let again = true; ; again = false) {
      const made = await call('/api/checkout', { ...about, ...more });
      // What the browser held had ended, and its cookies went with that answer: once more, as a new browser.
      if (made.status === 401 && again) continue;
      if (made.status !== 200 || made.body.state) return made;
      const paying = await call('/api/pay', { id: made.body.id });
      if (paying.body.url) {
        await leaveFor(paying.body.url);
        return null;
      }
      // Another tab's checkout took this one's place: once more.
      if (!again || paying.body.error !== 'again') return paying;
    }
  });
}

// The sentence for what stopped a payment by email.
async function stopped({ status, body }, where) {
  if (body.state === 'owned' || body.state === 'processing') return location.assign(toBought());
  if (body.state === 'support') {
    await ways(null);
    return say('start-says', 'support');
  }
  if (body.error === 'sales-off') return off();
  // The sentence names Google, so its button stands there with it.
  if (body.error === 'resting') return others('resting');
  if (body.error === 'cookies') return say('start-says', 'cookies');
  if (body.error === 'closed') {
    if (where === 'form-says') form.refuse(true);
    return say(where, 'closed');
  }
  if (body.error === 'not-listed') {
    at('not-listed').textContent = body.number;
    return say('form-says', 'not-listed');
  }
  if (body.error === 'address') return say(where, 'bad-address');
  if (body.error === 'no-mail') return say(where, 'no-mail');
  return say(where, status === 429 ? 'slow-down' : 'trouble');
}

// The ways to pay, out of the form or the account. What was typed stays in this tab, and a reload does not bring the
// form back over them.
async function others(why) {
  const held = keptForm();
  if (held) keepForm({ ...held, shut: true });
  say('start-says', why);
  await ways('ways');
  at(inApp ? 'open-instead' : 'google').focus();
}

/** What is in the email form, kept for a page that the phone throws away. */
function remember() {
  keepForm({ address: address.value, keep: at('keep-email').checked, form: form.chosenSoFar(), title: title.id });
}

/** Shows the email form, with what was in it in this tab. */
async function mail(held = keptForm()) {
  form.fill(held?.form);
  address.value = held?.address ?? address.value;
  at('keep-email').checked = held?.keep ?? at('keep').checked;
  at('near').hidden = true;
  remember();
  await ways('mail');
}

async function send() {
  say('form-says');
  at('near').hidden = true;
  const typed = address.value.trim();
  address.value = typed;
  if (!keeps()) return say('start-says', 'cookies');
  // Fetched for the first send: without it the address goes as it was typed.
  const near = await import('./near.js').catch(() => null);
  const meant = typed !== answered && near?.nearMiss(typed);
  if (meant) return near.question(at, typed, meant);
  remember();
  const answer = await toPayment({ address: typed, form: form.values(), keep: at('keep-email').checked });
  if (!answer) return undefined;
  // This page is older than the terms. What was typed is kept.
  if (answer.body.error === 'terms') return location.reload();
  return stopped(answer, 'form-says');
}

/** Another purchase with the address of the last one. */
async function paySame() {
  say('start-says');
  if (!keeps()) return say('start-says', 'cookies');
  const { paid } = offered;
  const answer = await toPayment({ same: paid.order });
  if (!answer) return undefined;
  const { error } = answer.body;
  // The test copy's sentence stands in the form.
  if (error === 'not-listed') {
    await mail({ address: paid.address });
    return stopped(answer, 'form-says');
  }
  // The terms have changed, so they are agreed to again; or the purchase is not there to go by any more.
  if (error === 'terms') return mail({ address: paid.address });
  if (error === 'not-found') return ways('ways');
  return stopped(answer, 'start-says');
}

async function load() {
  await ways('loading');
  const { status, body } = await call('/api/offer', { title: title.id });
  if (status !== 200) {
    // A limit, or no answer: neither says that buying is off, and the press asks again.
    await ways('limit');
    return say('start-says', status === 429 ? 'slow-down' : 'trouble');
  }
  if (body.person?.form) return formFirst();
  if (body.state === 'owned' || body.state === 'processing') return location.replace(toBought());
  offered = body;
  person = body.person;
  if (!body.selling) return off();
  if (body.state === 'support') {
    await ways(null);
    return say('start-says', 'support');
  }
  if (!person) return signedOutWays();
  if (have) say('why', 'hasnt');
  at('who').textContent = shownAs(person);
  at('who-asked').textContent = shownAs(person);
  return ways(isNoted(person.number) ? 'account' : 'ask');
}

// Where nobody is signed in: the address of the last purchase here, else the form as this tab left it, else
// the ways to pay.
function signedOutWays() {
  if (offered.paid) {
    at('paid-address').textContent = offered.paid.address;
    return ways('bought');
  }
  const held = keptForm();
  if (held?.title === title.id && !held.shut && offered.email && cookies) return mail(held);
  return ways('ways');
}

// The box as this tab last left it, also after coming back from Google without a sign-in.
function kept() {
  try {
    return readTrip()?.keep ?? keepStart();
  } catch {
    return keepStart(); // Storage is refused, which begin says.
  }
}

if (isUsBrowser(place)) {
  at('price').textContent = priceText(title, true);
  // Unseen but in its room: the page has been painted by now.
  at('currency').style.visibility = 'hidden';
}
at('keep').checked = kept();
at('have').href = `${withTitle('/signin', 'title', about)}&have=1`;
// The way to the account from a purchase names its title too, which keeps it a whole page of this site.
document.getElementById('me').href = `/?back=${title.id}`;
offerElsewhere(`${location.origin}/buy/${title.id}${chapter ? `?chapter=${chapter}` : ''}`);
backToGame(at('leave'), title, chapter);

onPress(at('google'), async () => {
  say('start-says');
  const held = await begin({ goal: 'buy', keep: at('keep').checked, ...about });
  if (held) await say('start-says', held);
}, 'start-says');
// Inside another app's own browser Google signs nobody in; an address pays there all the same.
at('google').hidden = inApp;
at('open-instead').hidden = !inApp;
onPress(at('open-instead'), () => ways('elsewhere'));
onPress(at('with-email'), async () => {
  say('start-says');
  if (!cookies) return say('start-says', 'cookies');
  if (!offered.email) return say('start-says', 'resting');
  await mail();
  return address.focus();
});
onPress(at('email-form'), send, 'form-says');
// The question goes with the press, so the keyboard goes on to the button under it.
const goOn = () => {
  at('send').focus();
  return send();
};
onPress(at('near-use'), () => {
  address.value = at('near-use-address').textContent;
  answered = address.value;
  return goOn();
}, 'form-says');
onPress(at('near-keep'), () => {
  answered = address.value.trim();
  return goOn();
}, 'form-says');
address.addEventListener('input', () => { at('near').hidden = true; say('form-says'); });
for (const type of ['input', 'change']) at('email-form').addEventListener(type, remember);
onPress(at('again'), () => {
  say('start-says');
  return load();
}, 'start-says');
onPress(at('pay-same'), paySame, 'start-says');
for (const id of ['other-email', 'other', 'not-me', 'other-ways']) onPress(at(id), () => others());
onPress(at('pay'), pay, 'start-says');
onPress(at('yes'), async () => {
  note(person.number);
  await ways('account');
  at('pay').focus();
});

say('why', why);
if (!cookies) say('start-says', 'cookies');
await load();
// The page shows who pays from here on.
at('buttons').dataset.ready = '';
opened();
// As a press of the button, so that nothing else is pressed while it is on its way.
if (go && person && !at('account').hidden) at('pay').click();
