/**
 * account.js: the script that every title loads from the account site, as /v1/account.js. So far it draws the
 * mark: the circle that says whether somebody is signed in here, and leads to the account pages in a new tab. It
 * goes by the cookie alone, so it asks no server, and it stores nothing. The build makes one file of it and
 * pages/client/mark.js, and fills in the copy that it is of.
 */

import { draw, drawing, isSomebody, markIn } from '../pages/client/mark.js';

const { origin, hintCookie } = __COPY__;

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

const read = () => markIn(document.cookie, hintCookie);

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

/** Draws each mark that shows something else than the cookie now says. */
function look() {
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

/** Puts the mark into `slot`, an empty box of 44 by 44 px on the title's screen. */
export function mark(title, slot) {
  // Not in a frame, nor in an app built on Electron, where there is no new tab to open.
  if (window.top !== window || navigator.userAgent.includes('Electron/')) return;
  if (placed.get(slot)?.parentNode === slot) return;
  const element = markFor(title);
  placed.set(slot, element);
  marks.add(weakly(element));
  slot.append(element);
  look();
}

addEventListener('focus', look);
document.addEventListener('visibilitychange', look);
