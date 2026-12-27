/**
 * account.js: the script that every title loads from the account site, as /v1/account.js. So far it has two calls.
 * `mark` draws the circle that says whether somebody is signed in here, and leads to the account pages in a new tab.
 * `mark` and `note` tell the activity record what was opened, for how long and how far somebody got, while the
 * cookie says that their record is on. It all goes by that cookie, so the script asks a server nothing and waits for
 * none, and it stores nothing. The build makes one file of it and pages/client/mark.js, and fills in the copy that
 * it is of.
 */

import { draw, drawing, isSomebody, markIn } from '../pages/client/mark.js';

const { origin, hintCookie } = __COPY__;
const MOST_MINUTES = 24 * 60;

// The times and curves are those of the site's --md-* tokens, which a title does not have. `all: initial` keeps the
// title's lettering out of the button, so what must come from the title is named: its colour, whether it is shown
// and whether it can be pressed. Under reduced motion the drawing that goes is named too, as its own rule would
// otherwise count for more. What sets the box of the mark's element is marked important, as a title's own rules for
// elements would otherwise change it.
const STYLE = `
:host { display: block !important; width: 44px !important; height: 44px !important; margin: 0 !important;
  padding: 0 !important; border: 0 !important; }
button { all: initial; box-sizing: border-box; display: grid; place-items: center; width: 44px; height: 44px;
  color: var(--acct-ink, inherit); visibility: inherit; pointer-events: inherit; font-family: system-ui, sans-serif;
  cursor: pointer; touch-action: manipulation; user-select: none; -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent; }
svg { grid-area: 1 / 1; border-radius: 50%; animation: appear 200ms cubic-bezier(0.05, 0.7, 0.1, 1);
  transition: transform 150ms cubic-bezier(0.2, 0, 0, 1); }
.gone { animation: leave 150ms cubic-bezier(0.3, 0, 0.8, 0.15) forwards; }
.ground { fill: var(--acct-ground, none); }
button:hover svg { transform: scale(1.08); }
button:focus-visible svg { outline: 2px solid currentColor; outline-offset: 3px; }
@keyframes appear { from { opacity: 0; } }
@keyframes leave { to { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { svg, .gone { animation-duration: 0s; transition-duration: 0s; } }
`;

// Held weakly, so that a title which makes a new slot for each pause does not fill the memory.
const marks = new Set(); // a WeakRef to each element that was put into a slot
// A browser without WeakRef holds the element itself, and gets the mark all the same.
const weakly = (element) => (window.WeakRef ? new WeakRef(element) : { deref: () => element });
const placed = new WeakMap(); // the element of each slot
const letters = new WeakMap(); // what each element shows: a letter, or null for nobody

const titles = new Set(); // what was given to `mark`
// One stay on the page of one account with its record on, or null: `said` is what the cookie said, `id` names it,
// `ran` is the time the page was seen, `since` when it was last seen to be there, or null, and `told` has the
// minutes told of each title that was told as opened.
let visit = null;

const read = () => markIn(document.cookie, hintCookie);

// In a frame, or in an app built on Electron, where there is no new tab to open, the script does nothing.
const apart = () => window.top !== window || navigator.userAgent.includes('Electron/');

/** 16 random bytes in base64url. */
const newId = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
  .replaceAll('+', '-').replaceAll('/', '_').slice(0, 22);

// A call that outlives the page, with the session's cookie. Nobody reads its answer, and where it cannot be made
// nothing is told.
function tell(what) {
  try {
    navigator.sendBeacon?.(`${origin}/api/note`, JSON.stringify({ ...what, visit: visit.id }));
  } catch {
    // The title goes on as it was.
  }
}

/** A constructed style sheet, which a page's own rules on styles do not stop, where the browser has them. */
function dress(root) {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = STYLE;
    root.append(style);
  }
}

/**
 * Goes by the cookie as it is now: draws each mark that shows something else, ends the visit where the cookie says
 * something else than it did, and tells what is new of the visit. `event` is what made it look, if an event did.
 */
function look(event) {
  const found = read();
  const letter = isSomebody(found) ? found.letter : null;
  for (const ref of marks) {
    const element = ref.deref();
    if (!element) {
      marks.delete(ref);
    } else if (letters.get(element) !== letter) {
      letters.set(element, letter);
      const button = element.shadowRoot.querySelector('button');
      draw(button, drawing(letter));
      const name = letter === null ? 'Sign in' : 'Your account';
      button.setAttribute('aria-label', name);
      button.title = name;
    }
  }

  // A page that the browser only builds ahead, before anybody goes there, is not opened yet.
  if (document.prerendering) return;

  // Looked at first, so that nothing of one account, or from before it was changed, is told for another.
  const said = JSON.stringify(found);
  if (visit?.said !== said) {
    visit = null;
    try {
      if (isSomebody(found) && found.record) visit = { said, id: newId(), ran: 0, since: null, told: new Map() };
    } catch {
      // Without a name for the visit nothing is told. The title goes on as it was.
    }
  }
  if (!visit) return;
  const at = performance.now();
  if (visit.since !== null) visit.ran += at - visit.since;
  // A page that is being left may still count as seen.
  const seen = event?.type !== 'pagehide' && document.visibilityState === 'visible';
  visit.since = seen ? at : null;
  for (const title of titles) {
    if (visit.told.has(title)) continue;
    visit.told.set(title, 0);
    tell({ title, kind: 'open' });
  }
  if (seen) return;
  const minutes = Math.min(Math.round(visit.ran / 60_000), MOST_MINUTES);
  for (const [title, before] of visit.told) {
    if (minutes <= before) continue;
    visit.told.set(title, minutes);
    tell({ title, kind: 'minutes', minutes });
  }
}

function markFor(title) {
  const element = document.createElement('span');
  const root = element.attachShadow({ mode: 'open' });
  dress(root);
  const button = document.createElement('button');
  button.type = 'button';
  root.append(button);
  // A press on the mark is the mark's alone: a title may start on any press, or cancel touches.
  for (const type of ['click', 'pointerdown', 'mousedown', 'touchstart', 'touchend']) {
    button.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
  }
  // A press with a pointer moves no focus, so the title keeps the keyboard on whatever element of its own had it.
  // The click still comes. A long press by touch would give the button the focus with no `mousedown` before it.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') event.preventDefault();
  });
  for (const type of ['keydown', 'keypress']) {
    button.addEventListener(type, (event) => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
  }
  // The title's own page stays where it is, also where no tab opens.
  button.addEventListener('click', () => {
    const page = isSomebody(read()) ? '/?back=' : '/signin?title=';
    window.open(`${origin}${page}${encodeURIComponent(title)}`, '_blank');
  });
  return element;
}

/** Puts the mark into `slot`, an empty box of 44 by 44 px on the title's screen, and notes the title as opened. */
export function mark(title, slot) {
  if (apart()) return;
  titles.add(title);
  if (placed.get(slot)?.parentNode !== slot) {
    const element = markFor(title);
    placed.set(slot, element);
    marks.add(weakly(element));
    slot.append(element);
  }
  look();
}

/** Says that a chapter of a title was reached. The chapter "finished" is the end of the title. */
export function note(title, chapter) {
  if (apart()) return;
  // A title may note a chapter as it loads, so what comes while its page is only built ahead is told at the visit.
  if (document.prerendering) {
    document.addEventListener('prerenderingchange', () => note(title, chapter), { once: true });
    return;
  }
  look();
  if (visit) tell(chapter === 'finished' ? { title, kind: 'finished' } : { title, kind: 'chapter', chapter });
}

if (!apart()) {
  addEventListener('focus', look);
  addEventListener('pagehide', look);
  document.addEventListener('visibilitychange', look);
  // Somebody has gone to a page that was built ahead. `visibilitychange` comes while it still counts as that.
  document.addEventListener('prerenderingchange', look);
  // A visit of somebody whose record is on begins now.
  look();
}
