/**
 * page.js: what the scripts of the pages with states do with the page itself: show one of its states, say one of the
 * sentences that stand in it, work on what is pressed, one press at a time, and carry along the title and chapter
 * that somebody came from.
 */

import { copyOf } from './copies.js';
import { placeOf } from './place.js';
import { isSomebody, markIn } from './mark.js';
import { chapterOk, titleOf } from './titles.js';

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
  location.replace(`/finish?answers=${encodeURIComponent(location.pathname + location.search)}`);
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
