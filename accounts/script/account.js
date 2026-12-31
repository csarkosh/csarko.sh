/**
 * account.js: the script that every title loads from the account site, as /v1/account.js. accounts/CONTRACT.md says
 * what each call does.
 *
 * `mark` draws the circle that says whether somebody is signed in here, with a menu at it that leads to the account
 * pages and signs out. They open in a window over the page, which is window.js, or in a new tab. `mark` and `note`
 * tell the activity record what was opened, for how long and how far somebody got, while the cookie says that their
 * record is on. `open` says whether a title is owned and gives the pass to its paid files, `buy` and `signIn` lead to
 * the account pages and watch for what comes of it.
 *
 * It runs inside every title, so none of its calls throws, nothing it waits for is waited for without end, and it
 * does nothing on its own as the title loads but draw and note. What it keeps in the browser's storage starts with
 * the copy's prefix. The build makes one file of it and pages/client/mark.js, and fills in the copy that it is of.
 */

import { draw, drawing, isSomebody, markIn, moved, shape } from '../pages/client/mark.js';

// The build writes here what the script knows of its copy: origin, hintCookie, prefix, cents and zones.
__COPY__
// Milliseconds: what a question to the service may take, which is under the 8 seconds of `open` and `start`, and
// for how long a paid file may bring nothing.
const SOON = 7500;
const STALL = 30_000;
const HOUR = 3_600_000;
// The seconds that a kept ticket must have left to be given out without asking.
const SPARE = 21_600;
// Which phones use the same tab from the start: a pattern over the browser's name for itself, once
// accounts/test/phones.md names a kind. Until then every browser is tried with a new tab.
const SAME_TAB = null;
const MOST_MINUTES = 1440;
// What it says. The build writes the words of one language in the places, those of script/words.mjs.
const FAILED = __FAILED__;
const ASK = __ASK__;
const SIGN_IN = __SIGN_IN__;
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
.c, .layer { all: initial; color-scheme: inherit; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.c { box-sizing: border-box; display: grid; place-items: center; width: 44px; height: 44px;
  color: var(--acct-ink, inherit); visibility: inherit; pointer-events: inherit; font-family: system-ui, sans-serif;
  cursor: pointer; touch-action: manipulation; }
.c svg { grid-area: 1/1; border-radius: 50%; transition: transform .15s cubic-bezier(.2, 0, 0, 1); }
.c svg, .box { animation: in .2s cubic-bezier(.05, .7, .1, 1); }
.c .gone, [inert] { animation: out .15s cubic-bezier(.3, 0, .8, .15) forwards; }
.ground { fill: var(--acct-ground, none); }
.c:hover svg { transform: scale(1.08); }
.c:focus-visible svg { outline: 3px solid; outline-offset: 3px; }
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
.box :focus-visible { outline: 3px solid; outline-offset: -2px; }
.box [aria-disabled] { opacity: .5; }
.box [aria-label]::after { content: "↗︎"; opacity: .6; }
@keyframes in { from { opacity: 0; scale: var(--_s, 1); } }
@keyframes out { to { opacity: 0; scale: var(--_s, 1); } }
@media(prefers-reduced-motion) { * { animation-duration: 0s !important; transition: none !important; } }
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

// window.js, once it has come from the copy. It is asked for where it may soon be wanted, and until it is there, and
// where it cannot be, the account pages open in a new tab.
let overlay = null;
const fetchOverlay = () => import('./window.js').then((module) => overlay = module, () => {});

const uri = encodeURIComponent;
const make = (tag, properties) => Object.assign(document.createElement(tag), properties);
const post = (path, body, signal) => fetch(origin + path, { method: 'POST', credentials: 'include', body, signal });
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
    root.append(make('style', { textContent: STYLE }));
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
      button.ariaLabel = button.title = letter === null ? SIGN_IN : __YOUR_ACCOUNT__;
    }
  }

  // A page that the browser only builds ahead, before anybody goes there, is not opened yet.
  if (document.prerendering) return;
  // pad.js, which lets a controller steer the menu and the window, comes once there is a controller. Not asked on a
  // page that is only built ahead: to ask for the controllers would end that.
  try {
    if (navigator.getGamepads().some(Boolean)) import('./pad.js').catch(() => {});
  } catch {
    // The page's own rules keep the controllers from it.
  }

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
  box.style.cssText = `left:${(x - all.x) / k}px;top:${(y - all.y) / k}px;
transform-origin:${x < circle.x ? 'right' : 'left'} ${y < circle.y ? 'bottom' : 'top'}`;
}

// Ends this browser's session at the service. Every circle on the page then goes by the cookie. Where another site has
// put a second session cookie in the way, the service clears it and answers 409, and one more call does it. A 409 to
// that call too is "unconfirmed": the account pages have a question to ask first, and nothing has ended.
async function signOut() {
  if (leaving) return;
  leaving = true;
  shown.out.ariaDisabled = true;
  // So that a second failure is a change too, and is read out.
  if (shown.line.textContent === FAILED) shown.line.textContent = '';
  const call = (again) => post('/api/out', '{}', AbortSignal.timeout?.(10_000))
    .then((answer) => (answer.status !== 409 ? answer.ok : again ? call() : ASK), () => false);
  const done = await call(1);
  leaving = false;
  if (done === true) {
    // The circle has its new name before it is given the focus.
    look();
    close();
  } else if (shown?.out.isConnected) {
    shown.out.ariaDisabled = null;
    shown.line.textContent = done || FAILED;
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
function menuOf(root, button, title, how) {
  const layer = make('div', { className: 'layer', hidden: true, popover: 'manual' });
  const box = make('div', { className: 'box', id: 'm', role: 'group', ariaLabel: __ACCOUNT__ });
  const line = make('p', { ariaLive: 'polite' });
  const go = item('');
  const out = item(__SIGN_OUT__);
  layer.append(box);
  // The title's own page stays where it is, also where no tab opens.
  on(go, 'click', () => {
    close();
    const somebody = isSomebody(read());
    // A front page may open the window itself, to keep it in its address.
    if (how?.window?.(somebody) || overlay?.show(title, { view: somebody }, look)) return;
    window.open(`${origin}${somebody ? '/?back=' : '/signin?title='}${uri(title)}`, '_blank');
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
    const name = somebody ? __VIEW_PROFILE__ : SIGN_IN;
    go.textContent = name;
    // The line says that a tab opens, with an arrow, and no longer does once the window has come.
    go.ariaLabel = __AWAY__.replace('%', name);
    fetchOverlay().then(() => {
      if (overlay?.fits()) go.ariaLabel = null;
    });
    line.textContent = somebody ? __SIGNED_IN__ : __SIGNED_OUT__;
    out.ariaDisabled = leaving || null;
    box.replaceChildren(line, go, somebody ? out : '');
    let before = document.activeElement;
    while (before?.shadowRoot?.activeElement) before = before.shadowRoot.activeElement;
    box.inert = false;
    layer.hidden = false;
    try {
      layer.showPopover();
    } catch {
      // A fixed box over the page does.
    }
    button.ariaExpanded = true;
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

function markFor(title, how) {
  const element = make('span', { lang: __LANG__ });
  // Focus given to the element goes to its button: so a title that steers its menus by a controller reaches the circle.
  const root = element.attachShadow({ mode: 'open', delegatesFocus: true });
  dress(root);
  const button = make('button', { type: 'button', className: 'c', ariaExpanded: 'false' });
  button.setAttribute('aria-controls', 'm');
  root.append(button);
  const opens = menuOf(root, button, title, how);
  // A press on the mark is the mark's alone: a title may start on any press, or cancel touches.
  on(button, 'click pointerdown mousedown touchstart touchend', stop, { passive: true });
  keepFocus(button);
  on(button, 'keydown keypress', (event) => {
    if (event.key === 'Enter' || event.key === ' ') stop(event);
  });
  // A click with no press counted comes from the keyboard, or from a screen reader.
  on(button, 'click', (event) => {
    if (shown?.button === button) close();
    else opens(event.detail === 0);
  });
  return element;
}

/**
 * Puts the mark into `slot`, an empty box of 44 by 44 px on the title's screen, and notes the title as opened. A
 * front page may give `how.window`, which is asked first at a press of the menu's line, with true for the account page
 * and false for the ways to sign in: true back says that the page has opened the window itself.
 */
export function mark(title, slot, how) {
  if (apart()) return;
  titles.add(title);
  if (placed.get(slot)?.parentNode !== slot) {
    const element = markFor(title, how);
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

// The paid files. A pass is kept in storage as `{ files, ticket, ends, letter, n }`, by the letter and counter of
// the mark that it was given under.
const keptAt = (title) => `${prefix}pass.${title}`;
// What the names of a title's caches start with. A release, the first folder of a file's name, has one of its own.
const shelves = (title) => `${prefix}files.${title}.`;
// Of each title: the pass in hand, the renewal under way, the last state heard and the number of the question
// that it answered.
const held = new Map();
const renewing = new Map();
const known = new Map();
const heard = new Map();
let asks = 0;

function keptPass(title) {
  try {
    return JSON.parse(localStorage.getItem(keptAt(title)));
  } catch {
    // Storage is refused, or what is there is no pass.
  }
}

function keepPass(title, pass) {
  try {
    // To remove takes the name alone, and passes over what else it is given.
    localStorage[pass ? 'setItem' : 'removeItem'](keptAt(title), JSON.stringify(pass));
  } catch {
    // Storage is refused: it asks each time.
  }
}

async function removeFiles(title, but) {
  try {
    for (const name of await caches.keys()) {
      if (name.startsWith(shelves(title)) && name !== but) await caches.delete(name);
    }
  } catch {
    // There is no Cache Storage here.
  }
}

// One call of a title to the service: its answer, or the number of a refusal, or 0 where none came in time. A 401,
// and the 409 for a second session cookie, are asked once more with `again` before they count.
async function call(path, body) {
  const halt = new AbortController();
  const timer = setTimeout(() => halt.abort(), SOON);
  const send = async (more) => {
    const answer = await post(path, JSON.stringify({ ...body, ...more }), halt.signal);
    return answer.ok ? await answer.json() : answer.status;
  };
  try {
    const first = await send();
    return first === 401 || first === 409 ? await send({ again: true }) : first;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

// What the service says of a title now, as `{ state, started }`, with the pass in hand and in storage set by it.
// Where it says nothing, a kept ticket still counts for as long as it lasts. `start: true` starts the purchase.
async function ask(title, more) {
  const turn = ++asks;
  const mark = read();
  const got = mark ? await call('/api/open', { title, ...more }) : 401;
  // An answer to a question from before the newest answer changes nothing. That of pass.start() always counts,
  // and what was asked before it came does not.
  if (turn <= heard.get(title) && !more.start) return { state: known.get(title), started: held.has(title) };
  if (got === 401 || got?.state) heard.set(title, more.start ? asks : turn);
  let state = 'down';
  let started = false;
  if (got === 401 || got?.state === 'not-owned' || (got?.state === 'owned' && !got.started)) {
    // No pass: signed out, not owned, or owned and not started. Only the last keeps the files on the device.
    state = got === 401 ? 'signed-out' : got.state;
    held.delete(title);
    keepPass(title);
    if (state !== 'owned') removeFiles(title);
  } else {
    let pass = null;
    if (got?.ticket) {
      pass = { files: got.files, ticket: got.ticket, ends: got.ends, letter: mark.letter, n: mark.n };
      keepPass(title, pass);
    } else {
      const kept = keptPass(title);
      if (kept?.letter === mark.letter && kept.ends > Date.now() / 1000) pass = kept;
    }
    if (pass) {
      held.set(title, pass);
      state = 'owned';
      started = true;
    }
  }
  known.set(title, state);
  return { state, started };
}

// One new ticket for all who wait for one, unless a newer one than `sent` is in hand already.
function renew(title, sent) {
  if (held.get(title) !== sent) return null;
  let one = renewing.get(title);
  if (!one) {
    one = ask(title, {}).finally(() => renewing.delete(title));
    renewing.set(title, one);
  }
  return one;
}

const addressOf = (pass, name) => pass.files + encodeURI(name).replace(/[?#]/g, uri);
const failed = (name, status) => Object.assign(new Error(`${name}: ${status}`), { status });
const responseOf = (file) => new Response(file, {
  headers: { 'content-type': file.type || 'application/octet-stream', 'content-length': file.size },
});

// One request for a paid file: `{ file }` with all of it, or `{ status, broke }`, where 0 is that nothing whole
// came and `broke` that the body stopped half way.
async function bring(url, cache, tell) {
  const halt = new AbortController();
  let timer;
  let broke = false;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => halt.abort(), STALL);
  };
  try {
    wait();
    const answer = await fetch(url, { cache, signal: halt.signal });
    if (!answer.ok) return { status: answer.status };
    broke = true;
    const parts = [];
    let total = 0;
    for (const reader = answer.body.getReader(); ;) {
      wait();
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      total += value.length;
      tell(total);
    }
    return { file: new Blob(parts, { type: answer.headers.get('content-type') ?? '' }) };
  } catch {
    return { status: 0, broke };
  } finally {
    clearTimeout(timer);
  }
}

// Beside the title, which does not wait for it. The first file of a release takes those of the one before.
async function keep(title, shelf, cache, key, file) {
  try {
    await removeFiles(title, shelf);
    await cache.put(key, responseOf(file));
  } catch {
    // No room: it is fetched again.
  }
}

// A paid file of the title, from the device where it has come before. It is asked for twice at most.
async function paidFile(title, name, tell) {
  const shelf = shelves(title) + (name.includes('/') ? name.split('/')[0] : '');
  const key = addressOf(held.get(title), name);
  let cache = null;
  try {
    cache = await caches.open(shelf);
    const hit = await cache.match(key);
    if (hit) {
      tell(Number(hit.headers.get('content-length')));
      return hit;
    }
  } catch {
    // There is no Cache Storage here.
  }
  let status = 0;
  for (let second = false; ; second = true) {
    const pass = held.get(title);
    if (!pass) throw failed(name, status);
    if (second) tell(0);
    // Where it is kept here, the browser's own cache is left out, or every file would lie there twice.
    const got = await bring(`${addressOf(pass, name)}?${pass.ticket}`, cache ? 'no-store' : 'default', tell);
    if (got.file) {
      if (cache) keep(title, shelf, cache, key, got.file);
      return responseOf(got.file);
    }
    status = got.status;
    if (second) throw failed(name, status);
    if (!got.broke) await renew(title, pass);
  }
}

function passOf(title, { state, started }) {
  let starting = null;
  const has = () => (pass.state === 'owned' && pass.started ? held.get(title) : null);
  const pass = {
    state,
    started,
    url(name) {
      const now = has();
      return now ? `${addressOf(now, name)}?${now.ticket}` : null;
    },
    // The person goes into the paid part now.
    async start() {
      // What was opened as not owned has nothing to start, and nothing is asked.
      if (state !== 'owned') return 'not-owned';
      if (pass.started && held.has(title)) return pass.state;
      starting ??= ask(title, { start: true }).then((said) => {
        pass.started = said.started;
        pass.state = said.state === 'owned' && !said.started ? 'down' : said.state;
        return pass.state;
      }).catch(() => 'down').finally(() => { starting = null; });
      return starting;
    },
    async fetch(name, how) {
      if (!has()) throw failed(name, 0);
      return paidFile(title, name, (bytes) => {
        try {
          how?.progress?.(bytes);
        } catch {
          // The title's own mistake is not a file that did not come.
        }
      });
    },
  };
  return pass;
}

/** Whether this browser owns `title`, with the pass to its paid files. `fresh` asks past what is kept. */
export async function open(title, how) {
  try {
    // A title that asks may soon offer itself for sale, with a way to sign in that wants the window at the press.
    if (!apart()) fetchOverlay();
    const mark = read();
    const kept = keptPass(title);
    if (!how?.fresh && mark && kept?.letter === mark.letter && kept.n === mark.n
      && kept.ends - Date.now() / 1000 >= SPARE) {
      held.set(title, kept);
      known.set(title, 'owned');
      return passOf(title, { state: 'owned', started: true });
    }
    return passOf(title, await ask(title, how?.fresh ? { fresh: true } : {}));
  } catch {
    return passOf(title, { state: 'down', started: false });
  }
}

/** The ids of the titles that are owned here, for the front pages. */
export async function owned() {
  const got = read() ? await call('/api/owned', {}) : null;
  return got?.titles ?? [];
}

/** What the title costs, as it is shown to this browser, or '' for a title without a price. No server is asked. */
export function price(title) {
  if (!cents[title]) return '';
  let us = false;
  try {
    // Without the city, for the states that are listed as a whole.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.replace('America/', '').replace(/^(Indiana|Kentucky|North_Dakota)\/.*/, '$1');
    us = new Intl.Locale(navigator.language).region === 'US' && zones.split(' ').includes(zone);
  } catch {
    // A browser that does not say where it is gets the longer form.
  }
  return `${us ? '$' : 'US$'}${(cents[title] / 100).toFixed(2)}`;
}

// What is waited for after `buy` or `signIn`, for each title: what `changed` was last told and the mark as it was
// at the last look. The tab that was opened is never asked anything.
const waiting = new Map();
let ticking = null;
let listening = false;

const markNow = () => JSON.stringify(read());
// What counts as a change: the purchase, and who is signed in. A browser that is only paying is nobody yet.
function sightOf(state) {
  const mark = read();
  if (state === 'owned') return state;
  return isSomebody(mark) ? `${mark.letter} ${state}` : '';
}

async function check(title) {
  const wait = waiting.get(title);
  if (!wait) return;
  wait.due = true;
  if (wait.busy) return;
  wait.busy = true;
  while (wait.due && waiting.get(title) === wait) {
    wait.due = false;
    wait.mark = markNow();
    const said = await ask(title, {});
    const sight = sightOf(said.state);
    if (waiting.get(title) !== wait || said.state === 'down' || sight === wait.was) continue;
    wait.was = sight;
    wait.told = true;
    if (said.state === 'owned') {
      waiting.delete(title);
      // A window that was to sign in to it goes by itself: it has gone before the title hears.
      await overlay?.closed(title);
    }
    try {
      wait.changed?.(passOf(title, said));
    } catch {
      // The title's own mistake.
    }
  }
  wait.busy = false;
}

// The mark is looked at once a second, for an hour at most.
function tick() {
  let more = false;
  for (const [title, wait] of waiting) {
    if (Date.now() >= wait.until) continue;
    more = true;
    if (markNow() !== wait.mark) check(title);
  }
  if (more) return;
  clearInterval(ticking);
  ticking = null;
}

// Somebody who closes the other tab right after paying has changed no cookie, so coming back asks the service,
// also after the cookie is watched no longer.
function cameBack() {
  if (document.visibilityState === 'hidden') return;
  for (const title of waiting.keys()) check(title);
}

// To an account page: in the window that `inWindow` opens, where it gives one, else in a new tab beside the title,
// or else this page goes there.
function goTo(title, path, changed, inWindow) {
  const shut = inWindow?.();
  // A window needs no click. Without one, a browser that did not count the press as a click opens no tab.
  if (!shut && navigator.userActivation?.isActive === false) return 'blocked';
  const wait = {
    changed, was: sightOf(known.get(title) ?? 'not-owned'), mark: markNow(), until: Date.now() + HOUR,
  };
  waiting.set(title, wait);
  ticking ??= setInterval(tick, 1000);
  if (!listening) {
    listening = true;
    on(window, 'focus pageshow', cameBack);
    on(document, 'visibilitychange', cameBack);
  }
  if (shut) {
    // Where nothing was told while the window was open, `changed` runs as it closes.
    shut.then(() => {
      if (wait.told) return;
      wait.was = null;
      check(title);
    });
    return 'panel';
  }
  const url = origin + path;
  try {
    if (!SAME_TAB?.test(navigator.userAgent) && window.open(url, '_blank')) return 'tab';
  } catch {
    // No tab can be opened here.
  }
  location.assign(url);
  return 'here';
}

/** Starts buying. To be called inside the click. `host` is left alone. */
export function buy(title, how) {
  const chapter = how?.chapter ? `?chapter=${uri(how.chapter)}` : '';
  return goTo(title, `/buy/${uri(title)}${chapter}`, how?.changed);
}

/** The same for somebody who has bought it already. */
export function signIn(title, how) {
  const chapter = how?.chapter ? `&chapter=${uri(how.chapter)}` : '';
  return goTo(title, `/signin?title=${uri(title)}${chapter}&have=1`, how?.changed,
    () => overlay?.show(title, { have: true, chapter: how?.chapter }, look));
}

if (!apart()) {
  on(document, 'keydown keypress keyup', keys, true);
  on(window, 'focus pagehide gamepadconnected', look);
  on(document, 'visibilitychange', look);
  // Somebody has gone to a page that was built ahead. `visibilitychange` comes while it still counts as that.
  on(document, 'prerenderingchange', look);
  // A visit of somebody whose record is on begins now.
  look();
}
