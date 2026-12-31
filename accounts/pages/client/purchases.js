/**
 * purchases.js: what was paid for, on the first page. It comes only once the service has said that there is
 * something to list: an entry for each payment, the refund button and the two screens of a refund, and all
 * that a browser has which only paid.
 *
 * `hooks` are the first page's own: `paid(body)` shows a new answer for a browser that only paid, `reload()`
 * asks and shows afresh, `settings(wanted, where)` saves a setting of the account, `over()` is for a browser
 * that is signed out, `leave(name)` for a sign-out, `save(data)` stores a download.
 */

import { call } from './call.js';
import { codeWay } from './code.js';
import { isUsBrowser } from './place.js';
import { at, copy, onBack, onPress, place, say, view } from './page.js';
import { titleOf } from './titles.js';

// Days and times are written in the page's language: every one on a page is written by these two.
const DAY = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'long' });
const TIME = new Intl.DateTimeFormat(document.documentElement.lang, { timeStyle: 'short' });
// How many places Stripe's smallest unit has, where it is not two.
const PLACES = {
  bif: 0, clp: 0, djf: 0, gnf: 0, jpy: 0, kmf: 0, krw: 0, mga: 0, pyg: 0, rwf: 0, vnd: 0, vuv: 0, xaf: 0, xof: 0,
  xpf: 0, bhd: 3, jod: 3, kwd: 3, omr: 3, tnd: 3,
};

const day = (iso) => DAY.format(new Date(iso));
const time = (iso) => TIME.format(new Date(iso));

function money({ amount, currency }) {
  const places = PLACES[currency] ?? 2;
  const text = new Intl.NumberFormat('en-US', {
    style: 'currency', currency, minimumFractionDigits: places, maximumFractionDigits: places,
  }).format(amount / 10 ** places);
  return currency === 'usd' && !isUsBrowser(place) ? `US${text}` : text;
}

let hooks;
let current = null; // the answer that is drawn
let drawn = null; // what of it stands on the page, as text
let chosen = null; // the entry that a refund was asked of
let says = 0; // a name for each entry's own place to say things

const codes = codeWay({
  show: () => {},
  hide: () => {},
  changed: ({ address }) => {
    const entry = current.purchases.find((each) => each.address === address && !each.confirmed);
    return entry && changeIt(at('paid-list').querySelector(`[data-order="${entry.order}"]`), entry);
  },
});

/** A copy of the entry for one purchase, filled in. */
function entryOf(entry) {
  const node = at('purchase-entry').content.firstElementChild.cloneNode(true);
  const part = (name) => node.querySelector(`[data-part="${name}"]`);
  const put = (name, text) => { part(name).textContent = text; };
  const only = (name, shown) => { part(name).hidden = !shown; };
  const where = node.querySelector('.say');
  says += 1;
  where.id = `purchase-says-${says}`;
  node.dataset.order = entry.order;

  const owned = entry.state === 'owned';
  const failed = owned && entry.refund === 'failed' && Boolean(entry.withdrawnAt);
  const open = entry.state === 'owned' || entry.state === 'processing';
  const started = owned && !failed && entry.startEnds && Boolean(entry.startedAt);
  put('name', entry.name);
  // The sentence with its day, or the price alone, or the day alone of a title that was given.
  put('price', entry.gift ? day(entry.givenAt) : entry.paidAt ? '' : money(entry.paid));
  put('paid-amount', entry.gift ? '' : money(entry.paid));
  put('paid-day', entry.paidAt ? day(entry.paidAt) : '');
  only('paid-on', entry.paidAt);
  only('bought-with', entry.address && entry.state !== 'failed');
  put('address', entry.address ?? '');
  put('number', entry.number ?? '');
  only('soon', entry.soon);
  only('open', entry.play);
  if (entry.play) part('play').href = entry.play;
  only('full', entry.full);
  if (entry.full) part('full').href = entry.full;
  // What is not open says what happened to it. What the buyer cancelled says so, and that says enough.
  only('refunded', entry.state === 'refunded' && !entry.withdrawnAt);
  only('disputed', entry.state === 'disputed');
  only('too-many', entry.state === 'too-many');
  only('unpaid', entry.state === 'failed');
  only('processing', entry.state === 'processing');
  only('failed', failed);
  only('began', !failed && !started && entry.refundUntil);
  only('ends-early', entry.startEnds);
  only('started', started);
  only('cancelled', entry.state === 'refunded' && entry.withdrawnAt);
  if (entry.paidAt) put('paid-date', day(entry.paidAt));
  if (entry.startedAt) put('started-date', day(entry.startedAt));
  if (entry.withdrawnAt) put('cancelled-date', day(entry.withdrawnAt));
  only('cancel', owned && (entry.refundUntil || failed));
  only('change', open && entry.address && !entry.confirmed);
  // Signing in by a code is for a browser where nobody is signed in.
  only('send-code', owned && entry.address && !current.person);

  onPress(part('cancel'), () => cancel(entry));
  onPress(part('change'), () => changeIt(node, entry));
  onPress(part('change-form'), () => saveIt(node, entry), where.id);
  onPress(part('send-code'), () => sendCode(where.id, entry), where.id);
  return node;
}

function fill(list, entries) {
  at(list).replaceChildren(...entries.map(entryOf));
}

/** Puts what `answer` lists on the page. What stands there already stays, with what is open in it. */
export function draw(answer, given) {
  hooks = given;
  current = answer;
  const { person, purchases, own } = answer;
  const text = JSON.stringify([person?.number, person?.email, answer.browsers, purchases, own]);
  if (text === drawn) return;
  drawn = text;
  const here = person ? purchases.filter((entry) => entry.here) : purchases;
  const elsewhere = person ? purchases.filter((entry) => !entry.here) : [];
  fill('bought-list', person ? here : []);
  fill('elsewhere-list', elsewhere);
  fill('paid-list', person ? [] : here);
  at('no-purchases').hidden = here.length > 0;
  // With something under the next heading, "Nothing here yet" would not be true.
  at('mine').hidden = !here.length && elsewhere.length > 0;
  at('elsewhere').hidden = !elsewhere.length;
  at('refund-first').hidden = !purchases.some((entry) => entry.refundUntil);
  at('paid-none').hidden = purchases.length > 0;
  question(false);
  at('browsers').hidden = !answer.browsers;
  if (own) at('own-record').checked = own.record;
  if (!person) codes.resume();
}

/** Keeps nothing of what was listed. */
export function clear() {
  current = null;
  drawn = null;
  chosen = null;
  for (const list of ['bought-list', 'elsewhere-list', 'paid-list']) at(list).replaceChildren();
  at('no-purchases').hidden = false;
  at('elsewhere').hidden = true;
  at('mine').hidden = false;
  at('refund-first').hidden = true;
  question(false);
  at('browsers').hidden = true;
  for (const each of document.querySelectorAll('[data-refund]')) each.textContent = '';
}

/** Opens the change of the address of `entry`, a purchase that is listed apart from the account's own. */
export function change(entry) {
  return changeIt(document.querySelector(`#elsewhere-list [data-order="${entry.order}"]`), entry);
}

// ---- a refund ------------------------------------------------------------------

const putRefund = (name, text) => {
  for (const each of document.querySelectorAll(`[data-refund="${name}"]`)) each.textContent = text;
};

async function cancel(entry) {
  chosen = entry;
  const address = entry.address ?? current.person?.email ?? null;
  putRefund('name', entry.name);
  putRefund('paid', money(entry.paid));
  putRefund('address', address ?? '');
  // Another payment for the title that opens it here keeps it open.
  const stays = current.purchases.some((each) => each.order !== entry.order && each.title === entry.title
    && each.state === 'owned' && (each.here || !entry.here));
  at('locks').hidden = stays;
  at('stays-open').hidden = !stays;
  // After a refund that failed, the confirmation of the first press stands: no other is sent.
  at('refund-to').hidden = Boolean(entry.withdrawnAt) || !address;
  at('refund-receipt').hidden = Boolean(entry.withdrawnAt || address);
  say('refund-says');
  await view('refund');
}

onPress(at('refund-now'), async () => {
  say('refund-says');
  const { status, body } = await call('/api/refund', { order: chosen.order });
  if (status === 200) {
    const sent = body.purchases.find((entry) => entry.order === chosen.order)?.withdrawnAt;
    if (!sent) return hooks.reload();
    putRefund('date', day(sent));
    putRefund('time', time(sent));
    return view('refunded');
  }
  if (status === 401) return hooks.over();
  // The paid part was started meanwhile, or the time is up: the list says which.
  if (status === 403 || status === 404) return hooks.reload();
  return say('refund-says', status === 429 ? 'slow-down' : 'trouble');
}, 'refund-says');

for (const button of document.querySelectorAll('[data-back]')) onPress(button, () => hooks.reload());

// ---- the address that was typed ------------------------------------------------

function changeIt(node, entry) {
  const where = node.querySelector('.say').id;
  say(where);
  if (!entry.changes) return say(where, 'no-more');
  const form = node.querySelector('[data-part="change-form"]');
  const input = node.querySelector('[data-part="new-address"]');
  form.hidden = false;
  input.value = entry.address;
  input.focus();
  return undefined;
}

async function saveIt(node, entry) {
  const where = node.querySelector('.say').id;
  say(where);
  const typed = node.querySelector('[data-part="new-address"]').value.trim();
  const { status, body } = await call('/api/address', { order: entry.order, address: typed });
  if (status === 200) {
    // A code for the address of before is not wanted any more.
    if (!at('code-block').hidden) codes.close();
    Object.assign(entry, body);
    // The number is the new address's, which only the list says.
    const { body: listed } = await call('/api/me');
    Object.assign(entry, listed.purchases?.find((each) => each.order === entry.order));
    node.querySelector('[data-part="address"]').textContent = entry.address;
    node.querySelector('[data-part="number"]').textContent = entry.number ?? '';
    node.querySelector('[data-part="change-form"]').hidden = true;
    await say(where, 'saved');
    node.querySelector('[data-part="change"]').focus();
    return undefined;
  }
  const names = { address: 'bad-address', 'no-mail': 'no-mail', 'no-more': 'no-more' };
  const why = names[body.error] ?? (['locked', 'confirmed'].includes(body.error) ? 'locked' : null);
  if (status === 401) return hooks.over();
  return say(where, why ?? (status === 429 ? 'slow-down' : 'trouble'));
}

async function sendCode(where, entry) {
  say(where);
  const why = await codes.ask({
    goal: 'profile', keep: isUsBrowser(place), title: titleOf(entry.title, copy.name)?.id, address: entry.address,
    shown: entry.address,
  });
  if (why === 'signed-out') await hooks.over();
  else if (why) await say(where, why);
}

onPress(at('forget-browsers'), async () => {
  if (await hooks.settings({ forget: 'browsers' }, 'record-says')) await say('record-says', 'forgotten');
}, 'record-says');

// ---- what is this browser's own ------------------------------------------------

async function ownSettings(wanted, told) {
  say('own-says');
  const { status, body } = await call('/api/settings', wanted);
  if (status === 401) return hooks.over();
  if (status !== 200) {
    at('own-record').checked = current.own.record;
    return say('own-says', 'trouble');
  }
  await hooks.paid(body);
  return say('own-says', told);
}

onPress(at('own-record'), () => {
  const record = at('own-record').checked;
  return ownSettings({ record }, record ? 'on' : 'off');
}, 'own-says');
onPress(at('own-forget'), () => ownSettings({ forget: true }, 'forgotten'), 'own-says');

onPress(at('own-download'), async () => {
  say('own-out-says');
  const { status, body } = await call('/api/download');
  if (status === 401) return hooks.over();
  if (status !== 200) return say('own-out-says', status === 429 ? 'slow-down' : 'trouble');
  hooks.save(body);
  return say('own-out-says', 'downloaded');
}, 'own-out-says');

async function signOut() {
  say('own-out-says');
  const { status } = await call('/api/signout');
  if (status === 200) return hooks.leave('out');
  question(false);
  return say('own-out-says', 'trouble');
}

// Nobody has signed in with it yet, so a slip in the address is found before the way back depends on it.
const unconfirmed = () => current.purchases.find((entry) => entry.address && !entry.confirmed);

/** While it stands, there is no second "Sign out" above it. */
function question(stands) {
  at('unconfirmed').hidden = !stands;
  at('own-links').hidden = stands;
}

onPress(at('own-out'), async () => {
  const entry = unconfirmed();
  if (!entry) return signOut();
  at('unconfirmed-address').textContent = entry.address;
  question(true);
  at('unconfirmed-change').focus();
  return undefined;
}, 'own-out-says');
onPress(at('unconfirmed-out'), signOut, 'own-out-says');
// A controller's Circle goes back from the view of a refund, and takes the question about the address away.
onBack(() => {
  const keep = [...document.querySelectorAll('[data-back]')].find((each) => each.getClientRects().length);
  if (keep) keep.click();
  else if (at('unconfirmed').getClientRects().length) {
    question(false);
    at('own-out').focus();
  } else return false;
  return true;
});
onPress(at('unconfirmed-change'), () => {
  const entry = unconfirmed();
  question(false);
  const node = at('paid-list').querySelector(`[data-order="${entry.order}"]`);
  return changeIt(node, entry);
});
