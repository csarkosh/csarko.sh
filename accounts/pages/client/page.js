/**
 * page.js: what the scripts of the pages with states do with the page itself: show one of its states, say one of the
 * sentences that stand in it, work on what is pressed, one press at a time, and carry along the title and chapter
 * that somebody came from. For a page of the window, under /w, it also talks to the page around the window.
 */

import { copyOf } from './copies.js';
import { placeOf } from './place.js';
import { isSomebody, markIn } from './mark.js';
import { TITLES, chapterOk, playUrl, titleOf } from './titles.js';

export const at = (id) => document.getElementById(id);
/** Several of a thing named in one sentence, joined as the page's language joins them. */
export const listed = (names) => new Intl.ListFormat(document.documentElement.lang).format(names);
export const rest = (ms) => new Promise((done) => { setTimeout(done, ms); });

// Every script has arrived, so the line that is there for when one does not is not wanted.
at('stuck').hidden = true;

const main = at('top');
export const copy = copyOf(main.dataset.copy);
export const place = placeOf({
  language: navigator.language, zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
});
export const gpc = navigator.globalPrivacyControl === true;

const mark = () => markIn(document.cookie, copy.hintCookie);
/** Whether this browser has a mark, which every page of the domain may read. */
export const hasMark = () => mark() !== null;
/** Whether the mark has a letter: somebody signed in, or a browser that has paid. /api/me says which. */
export const isSignedIn = () => isSomebody(mark());

/**
 * Runs `run` when the mark is not what it was: somebody signed in or out in another tab. It is looked at once a
 * second, and when the page is looked at again. `run` gives false where this is not the moment, and is asked again.
 */
export function watchMark(run) {
  const now = () => JSON.stringify(mark());
  let seen = now();
  let running = false;
  const look = async () => {
    const found = now();
    if (running || found === seen) return;
    running = true;
    try {
      if (await run() !== false) seen = found;
    } finally {
      running = false;
    }
  };
  setInterval(look, 1000);
  addEventListener('focus', look);
  document.addEventListener('visibilitychange', look);
}

// ---- a page of the window -----------------------------------------------------

/**
 * Whether this is a page under /w, which the window on the store page or of a title shows in a frame. Its address says
 * which of the three sites is around it, and which title that is.
 */
export const slim = 'slim' in main.dataset;
// The pages that the window has, by the address of the whole page of each.
const TWINS = { '/': '/w', '/signin': '/w/signin', '/finish': '/w/finish' };
const wholePath = (pathname) => pathname.replace(/^\/w(?=\/|$)/, '') || '/';

// One that was opened by itself is the whole page.
if (slim && window.parent === window) {
  const query = new URLSearchParams(location.search);
  query.delete('at');
  location.replace(`${wholePath(location.pathname)}${String(query) ? `?${query}` : ''}`);
  await new Promise(() => {});
}

const around = new URLSearchParams(location.search);
/** The site around the window, 'games', 'films' or 'store', or null: a name, whose address comes from the copy. */
export const site = ['games', 'films', 'store'].find((name) => name === around.get('at')) ?? null;
const inside = named(around, 'back').title ?? named(around, 'title').title;
/** Whether the window is that of the store page, which itself goes to Google and is come back to. */
export const onStore = slim && site === 'store';
/**
 * Whether this is the window that a title's offer opens for somebody who says they have bought it: it signs in to
 * that title, and never shows the account.
 */
export const offered = slim && !onStore && Boolean(inside) && around.get('have') === '1';

/** `address`, one of this site's, as this page goes to it: the whole pages stay, and the window keeps to its own. */
export function here(address) {
  if (!slim) return address;
  const url = new URL(address, location.origin);
  const whole = wholePath(url.pathname);
  // Over a title's offer, the sign-in stands for the account: it says how that title stands.
  const account = offered && whole === '/';
  const twin = TWINS[account ? '/signin' : whole];
  // Where the window has no such page, it shows the account.
  const to = twin ?? TWINS[offered ? '/signin' : '/'];
  const query = new URLSearchParams(twin && !account ? url.search : '');
  if (site) query.set('at', site);
  if (inside && !query.has('back') && !query.has('title')) query.set(to === TWINS['/'] ? 'back' : 'title', inside);
  if (offered) {
    query.set('have', '1');
    const chapter = around.get('chapter');
    if (chapter && !query.has('chapter')) query.set('chapter', chapter);
  }
  return String(query) ? `${to}?${query}` : to;
}

/**
 * Goes on to `address`, one of this site's. In the window the page takes the place of the one before it: an entry in
 * the history there would be one of the page around too, whose Back is to close the window.
 */
export function go(address) {
  location[slim ? 'replace' : 'assign'](here(address));
}

/** Says something to the page around the window, at the address of this copy's site and to nobody else. */
export function tell(message) {
  if (slim && site) window.parent.postMessage(message, copy[site]);
}

/** The title whose play link `url` is, or null. */
function playedAt(url) {
  return TITLES.find((title) => {
    if (title.kind === 'front' || !title.copies.includes(copy.name)) return false;
    const at = new URL(playUrl(title, copy));
    return at.origin === url.origin && at.pathname === url.pathname;
  }) ?? null;
}

/**
 * Where a link to `url` leads from the window: 'window' for another of its pages; 'top' into a title, in place of the
 * store page; 'close' for the title that the window is over, which closing it gets back to; and 'tab' anywhere else.
 */
function leadsTo(url) {
  if (url.origin === location.origin && Object.hasOwn(TWINS, wholePath(url.pathname))) return 'window';
  const title = playedAt(url);
  if (title && onStore) return 'top';
  return title && title.id === inside ? 'close' : 'tab';
}

function follow(event) {
  const link = event.target.closest('a[href]');
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const url = new URL(link.href);
  const way = leadsTo(url);
  if (way === 'top') link.target = '_top';
  else if (way === 'tab') {
    link.target = '_blank';
    link.rel = 'noopener';
  } else {
    event.preventDefault();
    if (way === 'window') go(url);
    else tell({ cs: 'close' });
  }
}

/** pad.js, which lets a controller steer the page, once there is a controller. */
function pads() {
  try {
    if (navigator.getGamepads().some(Boolean)) import('/v1/pad.js').catch(() => {});
  } catch {
    // The rules of the frame keep the controllers from it.
  }
}

// What has a question or a panel open over the page, which a controller's Circle closes before the window.
const backs = [];
/** `run` closes what it has open and gives true, or gives false where it has nothing open. */
export const onBack = (run) => { backs.push(run); };

/** Says when something is shown, and from then on how tall it is. */
function measured() {
  let shown = false;
  let told = 0;
  const measure = () => {
    const height = Math.ceil(document.body.getBoundingClientRect().height);
    if (height !== told) tell({ cs: 'size', height });
    told = height;
  };
  const show = () => {
    measure();
    if (!shown) tell({ cs: 'ready' });
    shown = true;
  };
  new ResizeObserver(() => { if (shown) measure(); }).observe(document.body);
  // A state that only says to wait is not yet something to show.
  new MutationObserver(() => {
    const state = '[data-view]:not([hidden], [data-view="loading"], [data-view="working"])';
    if (main.querySelector(`${state}, #ready:not([hidden]), #have:not([hidden])`)) {
      show();
    }
  }).observe(main, { subtree: true, attributeFilter: ['hidden'] });
  // A wait that is long is shown as it is: the page is there.
  setTimeout(show, 4_000);
}

if (slim) {
  measured();
  document.addEventListener('click', follow);
  addEventListener('gamepadconnected', pads);
  pads();
  // Events of pad.js. Circle first closes what the page has open.
  document.addEventListener('cs-back', (event) => {
    if (!busy && backs.some((run) => run())) event.preventDefault();
  });
  // A press of a controller opens no tab: pad.js says so at the control instead of pressing it.
  document.addEventListener('cs-tab', (event) => {
    const link = event.target.closest('a[href]');
    if (link && leadsTo(new URL(link.href)) === 'tab') event.preventDefault();
  });
  // Escape closes the window, but not while a press is being worked on, and not where a control has used the key.
  addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.repeat && !event.isComposing && !busy) {
      tell({ cs: 'close' });
    }
  });
}

// ------------------------------------------------------------------------------

let shown = main.querySelector('[data-view]:not([hidden])')?.dataset.view ?? null;
export const isShown = (name) => name === shown;

let open = shown !== null;
/** Says that the page has shown itself. Until then there is nothing to ease from, and a change is done at once. */
export const opened = () => { open = true; };

/**
 * Changes what stands on the page: `run` does it, and the browser eases from before to after. It runs a moment
 * later than it is asked for, so it goes by what holds then.
 */
export async function change(run) {
  if (!open || document.hidden || !document.startViewTransition) {
    run();
    return;
  }
  const moving = document.startViewTransition(run);
  moving.ready.catch(() => {}); // The next change cuts this one short.
  await moving.updateCallbackDone;
}

function showView() {
  for (const each of main.querySelectorAll('[data-view]')) each.hidden = each.dataset.view !== shown;
}

/** Shows one state of the page. One that takes the place of another begins at its heading, as a new page would. */
export async function view(name) {
  if (name === shown) return;
  shown = name;
  if (!open) {
    showView();
    opened();
    return;
  }
  await change(() => {
    showView();
    scrollTo({ top: 0, behavior: 'instant' });
    main.querySelector(`[data-view="${shown}"] h1`).focus({ preventScroll: true });
  });
}

const said = new Map(); // The sentence that each place says, by their names.
export const saying = (id) => said.get(id) ?? null;

/** Says one of the sentences that stand in a place, or none of them. */
export async function say(id, name = null) {
  if ((said.get(id) ?? null) === name) return;
  said.set(id, name);
  await change(() => {
    for (const each of at(id).querySelectorAll('[data-say]')) each.hidden = each.dataset.say !== said.get(id);
  });
}

let busy = false;
export const isBusy = () => busy;

/**
 * Runs `run` when a button or a switch is pressed, or a form is sent. One press is worked on at a time: until it
 * is done its button looks off, and any other press does nothing. One that takes long says so in the place
 * `where`, where nothing is said there yet, and every button looks off.
 */
export function onPress(target, run, where = null) {
  target.addEventListener(target.tagName === 'FORM' ? 'submit' : 'click', async (event) => {
    if (event.type === 'submit' || busy) event.preventDefault();
    if (busy) return;
    const button = event.submitter ?? target;
    busy = true;
    button.setAttribute('aria-disabled', 'true');
    // Not 1,000: the tests make every wait of that length short.
    const slow = where && setTimeout(() => {
      main.dataset.slow = '';
      // What stands there is newer than the press: its answer, or a warning about a choice made since.
      if (!saying(where)) say(where, 'moment');
    }, 1_200);
    try {
      await run();
    } finally {
      busy = false;
      button.removeAttribute('aria-disabled');
      clearTimeout(slow);
      delete main.dataset.slow;
      if (saying(where) === 'moment') say(where);
    }
  });
}

// Enter that is held down presses once, and not also what comes to have the focus by that.
addEventListener('keydown', (event) => {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
});

/** The title and chapter that an address names, as their ids. What this copy does not know is null. */
export function named(query, name) {
  const title = titleOf(query.get(name), copy.name);
  const chapter = query.get('chapter');
  return { title: title?.id ?? null, chapter: title && chapterOk(title, chapter) ? chapter : null };
}

/** `address` with a title and chapter in its query, the title under `name`. */
export function withTitle(address, name, { title, chapter }) {
  const query = String(new URLSearchParams({ ...(title && { [name]: title }), ...(chapter && { chapter }) }));
  return query ? `${address}?${query}` : address;
}

/** Every link to /signin on the page takes the title and chapter with it. */
export function linkSignIn(from) {
  for (const link of main.querySelectorAll('a[data-sign-in]')) link.href = withTitle('/signin', 'title', from);
}

/** An account that a payment made asks for its form before anything else on a page. Never comes back. */
export function formFirst() {
  location.replace(here(`/finish?answers=${encodeURIComponent(location.pathname + location.search)}`));
  return new Promise(() => {});
}

/**
 * The purchases of /api/me that a signed-out browser reaches only by a code to an address that nobody has signed in
 * with yet, on another account than the one signed in: a slip in that address is found before, or not at all.
 */
export const doubtful = (purchases = []) => purchases.filter((entry) => entry.address && !entry.confirmed
  && !entry.here && ['owned', 'processing'].includes(entry.state));

/** Saves the answer as a file that can be read. */
export function saveFile(data) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = 'csarko-sh-account.json';
  link.click();
  // Not at once, or some browsers save nothing.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

// A page that the browser has kept since it was left knows nothing of what has happened meanwhile.
addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
