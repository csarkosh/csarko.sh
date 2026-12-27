/**
 * account.js: the script that every title loads from the account site, as /v1/account.js. So far it has two calls.
 * `mark` draws the circle that says whether somebody is signed in here, with a menu at it that leads to the account
 * pages in a new tab and signs out. `mark` and `note` tell the activity record what was opened, for how long and how
 * far somebody got, while the cookie says that their record is on. It all goes by that cookie, so the script asks a
 * server nothing but to sign out, when somebody says so, and it stores nothing. The build makes one file of it and
 * pages/client/mark.js, and fills in the copy that it is of.
 */

import { draw, drawing, isSomebody, markIn, moved, shape } from '../pages/client/mark.js';

const { origin, hintCookie } = __COPY__;
const MOST_MINUTES = 24 * 60;
// The no-break space has the line break between its two sentences.
const FAILED = "That didn't work. Try\xa0again in a moment.";
// Every event of a press. None of them on the menu's layer is the title's.
const PRESSES = 'click auxclick dblclick contextmenu pointerdown pointermove pointerup pointercancel mousedown '
  + 'mousemove mouseup touchstart touchmove touchend touchcancel';

// The times and curves are those of the site's --md-* tokens, which a title does not have. `all: initial` keeps the
// title's lettering out of the button and of the menu, so what must come from the title is named: its colours,
// whether it is shown and whether it can be pressed. What sets the box of the mark's element is marked important, as
// a title's own rules for elements would otherwise change it. The menu's colours are those of the games unless the
// slot has others. Its layer covers the whole window, so that a press beside the box only closes it, and where a
// browser has no top layer the z-index holds it up.
const STYLE = `:host { display: block !important; width: 44px !important; height: 44px !important; margin: 0 !important;
  padding: 0 !important; border: 0 !important; }
.c, .layer { all: initial; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.c { box-sizing: border-box; display: grid; place-items: center; width: 44px; height: 44px;
  color: var(--acct-ink, inherit); visibility: inherit; pointer-events: inherit; font-family: system-ui, sans-serif;
  cursor: pointer; touch-action: manipulation; }
.c svg { grid-area: 1/1; border-radius: 50%; transition: transform 150ms cubic-bezier(.2, 0, 0, 1); }
.c svg, .box { animation: in 200ms cubic-bezier(.05, .7, .1, 1); }
.c .gone, [inert] { animation: out 150ms cubic-bezier(.3, 0, .8, .15) forwards; }
.ground { fill: var(--acct-ground, none); }
.c:hover svg { transform: scale(1.08); }
.c:focus-visible svg { outline: 2px solid; outline-offset: 3px; }
.layer { position: fixed; inset: 0; z-index: 2147483647; visibility: inherit; direction: ltr; }
.layer[hidden] { display: none; }
.box { --_s: .8; position: absolute; box-sizing: border-box; display: grid; width: 228px; padding: 6px;
  border: 1px solid var(--acct-menu-edge, #ffffff2e); border-radius: 14px;
  background: var(--acct-menu-ground, #101014f0); color: var(--acct-menu-ink, #fff);
  box-shadow: 0 12px 32px var(--acct-menu-shadow, #00000080); font: 500 15px/20px system-ui, sans-serif; }
p { margin: 0; padding: 10px 12px 8px; color: var(--acct-menu-muted, #ffffffb8);
  font: 13px/18px system-ui, sans-serif; text-wrap: balance; }
.box button { all: unset; display: flex; align-items: center; justify-content: space-between; height: 44px;
  padding: 0 12px; border-radius: 9px; cursor: pointer; }
.box:not(:hover) p + button, .box button:hover { background: var(--acct-menu-lit, #ffffff1a); }
.box :focus-visible { outline: 2px solid; outline-offset: -2px; }
.box [aria-disabled] { opacity: .5; }
.box svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round;
  stroke-linejoin: round; opacity: .6; }
@keyframes in { from { opacity: 0; scale: var(--_s, 1); } }
@keyframes out { to { opacity: 0; scale: var(--_s, 1); } }
@media (prefers-reduced-motion) { * { animation-duration: 0s !important; transition: none !important; } }
`;

// Held weakly, so that a title which makes a new slot for each pause does not fill the memory.
// A WeakRef to each element that was put into a slot.
const marks = new Set();
// A browser without WeakRef holds the element itself, and gets the mark all the same.
const weakly = (element) => (window.WeakRef ? new WeakRef(element) : { deref: () => element });
// The element of each slot.
const placed = new WeakMap();
// What each element shows: a letter, or null for nobody.
const letters = new WeakMap();

// What was given to `mark`.
const titles = new Set();
// One stay on the page of one account with its record on, or null: `said` is what the cookie said, `id` names it,
// `ran` is the time the page was seen, `since` when it was last seen to be there, or null, and `told` has the
// minutes told of each title that was told as opened.
let visit = null;

// The menu that is open.
let shown = null;
// While a sign-out is under way.
let leaving = false;
// The keys that are down and are the menu's.
const taken = new Set();

const make = (tag, properties) => Object.assign(document.createElement(tag), properties);
const item = (textContent) => make('button', { type: 'button', textContent });
function on(target, types, run, how) {
  for (const type of types.split(' ')) target.addEventListener(type, run, how);
}
const stop = (event) => event.stopPropagation();
const cancel = (event) => event.preventDefault();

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
    if (!element) marks.delete(ref);
    else if (letters.get(element) !== letter) {
      letters.set(element, letter);
      const button = element.shadowRoot.querySelector('button');
      draw(button, drawing(letter));
      button.ariaLabel = button.title = letter === null ? 'Sign in' : 'Your account';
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

// A press with a pointer moves no focus, so the title keeps the keyboard on whatever element of its own had it.
// The click still comes. A long press by touch would give a button the focus with no `mousedown` before it.
function keepFocus(element) {
  on(element, 'mousedown', cancel);
  on(element, 'pointerdown', (event) => {
    if (event.pointerType === 'touch') cancel(event);
  });
}

// The circle's place, whether it is shown, the window and the cookie. An open menu closes when any of it changes.
function ground(button) {
  const { x, y } = button.getBoundingClientRect();
  return JSON.stringify([x, y, getComputedStyle(button).visibility, innerWidth, innerHeight, read()]);
}

function close() {
  if (!shown) return;
  const { root, button, layer, box, before } = shown;
  shown = null;
  button.ariaExpanded = 'false';
  if (root.activeElement) before?.focus({ preventScroll: true });
  // It cannot be pressed while it leaves. Its layer takes presses until it has gone, so that the title gets none.
  box.inert = true;
  moved(box).then(() => {
    if (shown?.layer === layer) return;
    layer.hidden = true;
    try {
      layer.hidePopover();
    } catch {
      // There is no top layer, or it has left it already.
    }
  });
}

// 6 px under the circle with their right edges together. Where that would leave the window, the left edges go
// together, or the menu goes above, or beside the circle, and it is never nearer an edge than 8 px.
// It is all measured on the screen, where the layer is the window. Under a title's `zoom` the box's sizes and its style
// are in another unit, `k` of the screen's.
function place({ button, layer, box }) {
  const circle = button.getBoundingClientRect();
  const all = layer.getBoundingClientRect();
  const k = all.width / layer.offsetWidth, width = box.offsetWidth * k, height = box.offsetHeight * k;
  const fit = (from, size, end) => Math.max(8, Math.min(from, end - 8 - size));
  let x = fit(circle.right - width < 8 ? circle.x : circle.right - width, width, all.width);
  let y = circle.bottom + 6;
  if (y + height > all.height - 8) y = circle.y - 6 - height;
  if (y < 8) {
    y = fit(circle.y, height, all.height);
    x = circle.x - 6 - width < 8 ? fit(circle.right + 6, width, all.width) : circle.x - 6 - width;
  }
  // It grows from the corner that is at the circle.
  box.style.cssText = `left:${(x - all.x) / k}px;top:${(y - all.y) / k}px;`
    + `transform-origin:${x < circle.x ? 'right' : 'left'} ${y < circle.y ? 'bottom' : 'top'}`;
}

// Ends this browser's session at the service. Every circle on the page then goes by the cookie. Where another site has
// put a second session cookie in the way, the service clears it and answers 409, and one more call does it.
async function signOut() {
  if (leaving) return;
  leaving = true;
  shown.out.ariaDisabled = 'true';
  // So that a second failure is a change too, and is read out.
  if (shown.line.textContent === FAILED) shown.line.textContent = '';
  const call = (again) => fetch(`${origin}/api/out`, {
    method: 'POST', credentials: 'include', body: '{}', signal: AbortSignal.timeout?.(10_000),
  }).then((answer) => (again && answer.status === 409 ? call() : answer.ok), () => false);
  const done = await call(1);
  leaving = false;
  if (done) {
    // The circle has its new name before it is given the focus.
    look();
    close();
  } else if (shown?.out.isConnected) {
    shown.out.ariaDisabled = null;
    shown.line.textContent = FAILED;
    place(shown);
  }
}

// While a menu is open these keys are its own: what is typed on it or on its mark, and Tab, the arrows and Esc
// wherever the keyboard is. They are stopped in the capture phase of the document, so a title hears them there or on
// its window, and nowhere else.
function keys(event) {
  const { type, key } = event;
  const own = shown && event.composedPath().includes(shown.root);
  const steps = /^(Arrow|Tab$)/.test(key) && !(event.altKey || event.ctrlKey || event.metaKey);
  // Whose a key is, is settled as it goes down: one that was down before the menu opened stays the title's.
  if (type === 'keydown' && !event.repeat) {
    taken.delete(key);
    if (own || (shown && (steps || key === 'Escape'))) taken.add(key);
  }
  if (!own && !taken.has(key)) return;
  event.stopPropagation();
  if (type === 'keyup') taken.delete(key);
  if (type !== 'keydown') return;
  if (shown && key === 'Escape') {
    cancel(event);
    close();
  } else if (shown && steps) {
    cancel(event);
    const lines = [...shown.box.querySelectorAll('button')];
    const at = lines.indexOf(shown.root.activeElement);
    const back = /Up|Left/.test(key) || event.shiftKey;
    const next = at < 0 ? -back : (at + (back ? -1 : 1)) % lines.length;
    lines.at(next).focus({ focusVisible: true });
  } else if (event.repeat) {
    // A key that is still held after it opened or closed the menu presses nothing, in it or on its mark.
    cancel(event);
  }
}

// The menu of a mark: a layer over the window with a box on it. It gives back what opens it, with the keyboard on
// its first line where `byKey`.
function menuOf(root, button, title) {
  const layer = make('div', { className: 'layer', hidden: true, popover: 'manual' });
  const box = make('div', { className: 'box', id: 'm', role: 'group', ariaLabel: 'Account' });
  const line = make('p', { ariaLive: 'polite' });
  const go = item('');
  const out = item('Sign out');
  const away = shape('svg', { viewBox: '0 0 14 14', 'aria-hidden': 'true' },
    shape('path', { d: 'M5 2.5H2.5v9h9V9M8 2.5h3.5V6M11.5 2.5 6.5 7.5' }));
  layer.append(box);
  // The title's own page stays where it is, also where no tab opens.
  on(go, 'click', () => {
    close();
    const page = isSomebody(read()) ? '/?back=' : '/signin?title=';
    window.open(`${origin}${page}${encodeURIComponent(title)}`, '_blank');
  });
  on(out, 'click', signOut);
  on(layer, PRESSES, stop, { passive: true });
  keepFocus(layer);
  on(layer, 'contextmenu', cancel);
  // A press beside the box, which the circle's place is too. Closed at its end, so that no part of it gets through.
  on(layer, 'click auxclick', (event) => {
    if (event.target === layer) close();
  });
  root.append(layer);

  return (byKey) => {
    close();
    look();
    const somebody = isSomebody(read());
    // The circle's name, which `look` has just brought up to the cookie, is what the first line says.
    go.ariaLabel = `${button.title}, opens in a new tab`;
    go.replaceChildren(button.title, away);
    line.textContent = somebody ? "You're signed in." : "You're not signed in.";
    out.ariaDisabled = leaving ? 'true' : null;
    box.replaceChildren(line, go, ...(somebody ? [out] : []));
    let before = document.activeElement;
    while (before?.shadowRoot?.activeElement) before = before.shadowRoot.activeElement;
    box.inert = false;
    layer.hidden = false;
    try {
      layer.showPopover();
    } catch {
      // A fixed box over the page does.
    }
    button.ariaExpanded = 'true';
    const menu = { root, button, layer, box, line, out, before };
    place(menu);
    shown = menu;
    if (byKey) go.focus();
    // Looked at in every frame: a title hides, moves or drops a slot with no event, and a cookie changes with none.
    const found = ground(button);
    const watch = () => {
      if (shown !== menu) return;
      let still = ground(button) === found;
      for (let node = button; still && node; node = node.parentNode || node.host) still = !node.inert;
      if (still) requestAnimationFrame(watch);
      else {
        look();
        close();
      }
    };
    requestAnimationFrame(watch);
  };
}

function markFor(title) {
  const element = make('span');
  const root = element.attachShadow({ mode: 'open' });
  dress(root);
  const button = make('button', { type: 'button', className: 'c', ariaExpanded: 'false' });
  button.setAttribute('aria-controls', 'm');
  root.append(button);
  const open = menuOf(root, button, title);
  // A press on the mark is the mark's alone: a title may start on any press, or cancel touches.
  on(button, 'click pointerdown mousedown touchstart touchend', stop, { passive: true });
  keepFocus(button);
  on(button, 'keydown keypress', (event) => {
    if (event.key === 'Enter' || event.key === ' ') stop(event);
  });
  // A click with no press counted comes from the keyboard, or from a screen reader.
  on(button, 'click', (event) => {
    if (shown?.button === button) close();
    else open(event.detail === 0);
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
    on(document, 'prerenderingchange', () => note(title, chapter), { once: true });
    return;
  }
  look();
  if (visit) tell(chapter === 'finished' ? { title, kind: 'finished' } : { title, kind: 'chapter', chapter });
}

if (!apart()) {
  on(document, 'keydown keypress keyup', keys, true);
  on(window, 'focus pagehide', look);
  on(document, 'visibilitychange', look);
  // Somebody has gone to a page that was built ahead. `visibilitychange` comes while it still counts as that.
  on(document, 'prerenderingchange', look);
  // A visit of somebody whose record is on begins now.
  look();
}
