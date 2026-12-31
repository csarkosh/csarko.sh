/**
 * pad.js: a controller steers what is on screen: the store page, the menu of the account's mark, the window, and in the
 * window's frame the account pages. account.js loads it from its own copy once there is a controller, and the pages of
 * the window load the same file from theirs; accounts/CONTRACT.md says what a title sees of it. It follows the games'
 * own menus: the D-pad or left stick moves to the nearest control that way, Cross or A presses, Circle, B or Options
 * goes back, and left and right change a select or a slider.
 *
 * Each document reads the controller itself. The page around the window never tells the frame what to press: the
 * frame says `{ cs: 'pad' }` to it while it reads a controller, and `{ cs: 'pad', up: true }` to hand the focus to
 * the X.
 *
 * While the menu or the window is open, and until the buttons that were down at its closing are let go, the title
 * behind reads its controllers at rest. The build makes one file of it for each language, and fills in the copy.
 */

const copy = __COPY__;
const NEEDS = __NEEDS__;

// Milliseconds: a direction that is held moves again after the first, then every second one.
const HELD = 380;
const AGAIN = 140;
// The site's time and standard curve for what crosses space.
const GLIDE = { duration: 300, easing: 'cubic-bezier(.2,0,0,1)' };
// Pixels a second of the right stick pushed all the way.
const SPEED = 1200;
const WAYS = ['up', 'down', 'left', 'right'];
const CONTROLS = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])';
// The inputs that a press changes or sends. Every other is for typing.
const PRESSED = 'button submit reset checkbox radio range file';

const framed = location.origin === copy.origin && parent !== window && !!document.querySelector('[data-slim]');
const front = !framed && location.origin === copy.store && location.pathname === '/';
const around = copy[new URLSearchParams(location.search).get('at')];
const tell = (message) => {
  if (around) parent.postMessage(message, around);
};

const root = document.documentElement;
const rect = (element) => element.getBoundingClientRect();
/** What `selector` finds in the shadow root of an element, where there is one. */
const inner = (element, selector) => element?.shadowRoot?.querySelector(selector);
/** Sends an event of its own at `target`, and gives whether what heard it has taken it over. */
const taken = (target, name) => (
  !target.dispatchEvent(new CustomEvent(name, { bubbles: true, cancelable: true }))
);

// The browser's own reading, which this keeps for itself.
const own = navigator.getGamepads;
function pads() {
  try {
    return [...own.call(navigator)];
  } catch {
    return [];
  }
}
const isDown = (button) => button.pressed || button.value > 0.5;

// ---- the title behind hears nothing ------------------------------------------------

const rest = (pad) => pad && {
  id: pad.id, index: pad.index, mapping: pad.mapping, connected: pad.connected,
  vibrationActuator: pad.vibrationActuator, axes: pad.axes.map(() => 0),
  buttons: pad.buttons.map(() => ({ pressed: false, touched: false, value: 0 })),
};
const atRest = () => [...own.call(navigator)].map(rest);
let hushed = false;
// What stood on `navigator` itself before.
let stood = null;
let wasOpen = false;
// The buttons that were down at the closing, until each is let go.
let owed = [];

const hush = (on) => {
  if (on === hushed) return;
  if (on) {
    stood = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, writable: true, value: atRest });
  } else {
    delete navigator.getGamepads;
    if (stood) Object.defineProperty(navigator, 'getGamepads', stood);
  }
  hushed = on;
};

const downNow = () => pads().flatMap((pad) => (
  pad ? pad.buttons.flatMap((button, i) => (isDown(button) ? [pad.index * 100 + i] : [])) : []
));

// ---- what is on screen -------------------------------------------------------------

const windowHost = () => document.querySelector('cs-window');
/** An element of the open window. */
const part = (name) => inner(windowHost(), name);

// The marks of account.js, each made reachable by a title's own menu: the focus that is given to the element goes to
// its button, and a click on the element is a press of it.
const watched = new WeakSet();
const changes = new MutationObserver(() => wake());
function watch(span) {
  if (watched.has(span) || !inner(span, '.layer')) return;
  watched.add(span);
  span.tabIndex = 0;
  changes.observe(span.shadowRoot, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  span.addEventListener('click', (event) => {
    if (event.composedPath()[0] !== span) return;
    event.stopPropagation();
    inner(span, 'button').click();
  });
}
// The marks as last looked for. A title's slot may stand in a shadow root, so every one of those is looked into.
let marks = [];
function search(within) {
  for (const each of within.querySelectorAll('*')) {
    if (each.matches('span[lang]')) watch(each);
    if (watched.has(each)) marks.push(each);
    else if (each.shadowRoot) search(each.shadowRoot);
  }
}
const find = () => {
  marks = [];
  search(document);
};

const openLayer = () => marks.map((span) => span.isConnected && inner(span, '.layer:not([hidden])')).find(Boolean);

/** What the controller steers: 'frame', 'window', 'menu', 'front', or null for nothing. */
const surface = () => {
  if (framed) return document.hasFocus() ? 'frame' : null;
  return (windowHost() && 'window') || (openLayer() && 'menu') || (front ? 'front' : null);
};

/** The element that has the focus, inside its shadow roots, or null. */
const focused = () => {
  let found = document.activeElement;
  while (found?.shadowRoot?.activeElement) found = found.shadowRoot.activeElement;
  return found === document.body ? null : found;
};

const seen = (element) => element.getClientRects().length > 0 && !element.disabled && !element.closest('[inert]')
  && getComputedStyle(element).visibility !== 'hidden';

/** The controls of what is steered, in the order of the document. */
function controls(where) {
  if (where === 'menu') return [...openLayer().querySelectorAll('button')].filter(seen);
  const own = [...document.querySelectorAll(CONTROLS)].filter((element) => !watched.has(element) && seen(element));
  if (where !== 'front') return own;
  const circles = marks.map((span) => inner(span, 'button'));
  // What stands off the page for a screen reader alone is no control to see.
  return [...own, ...circles].filter((element) => {
    const box = rect(element);
    return box.right > 0 && box.bottom + scrollY > 0;
  });
}

const barOf = (element) => element.closest('.app-bar') ?? element.getRootNode().host?.closest('.app-bar');

/** Where a control stands. A card's link lies over its whole card, and a box to check goes by its label. */
const boxOf = (element) => rect(element.matches('.stretch') ? element.closest('li')
  : element.matches('input') && element.closest('label') || element);

/** Where the bar that stays at the top of the store page ends. */
const barEnd = () => (front ? rect(document.querySelector('.app-bar')).bottom : 0);

/** Whether the middle of a control is on screen and clear of the bar, or will be once a scroll under way has ended. */
const inSight = (element) => {
  if (front && barOf(element)) return true;
  const box = rect(element);
  const middle = (box.top + box.bottom) / 2 - (gliding ? aim - scrollY : 0);
  return middle > barEnd() && middle < innerHeight;
};

// ---- moving ------------------------------------------------------------------------

/**
 * The one to move to from the box `from`, `way`, or nothing: the nearest one that lies that way, where what is off to
 * a side counts twice. Nothing is off to a side of what spans it, or of what it spans, so that a link in a sentence is
 * not passed over for a wide button further on. To a side only what is level with `from` counts.
 */
const nearest = (from, list, way) => {
  const flat = way === 'left' || way === 'right';
  const size = flat ? 'height' : 'width';
  const sign = way === 'up' || way === 'left' ? -1 : 1;
  let found = null;
  let least = Infinity;
  for (const [element, box] of list) {
    const x = box.x + box.width / 2 - from.x - from.width / 2;
    const y = box.y + box.height / 2 - from.y - from.height / 2;
    const along = (flat ? x : y) * sign;
    const over = Math.abs(flat ? y : x) * 2 - Math.abs(from[size] - box[size]);
    const cost = along + Math.max(0, over);
    if (along >= 4 && cost < least && (!flat || (box.top < from.bottom && box.bottom > from.top))) {
      found = element;
      least = cost;
    }
  }
  return found;
};

const still = () => matchMedia('(prefers-reduced-motion)').matches;
// What appears here fades in.
const arrive = (element) => element.animate({ opacity: [0, 1] }, still() ? 0 : 150);

let gliding = 0;
let aim = 0;
const room = () => root.scrollHeight - innerHeight;
const scrolled = (y) => scrollTo({ top: y, behavior: 'instant' });
/** Scrolls to `to`, eased, or at once under Reduce Motion. */
const glide = (to) => {
  cancelAnimationFrame(gliding);
  aim = Math.max(0, Math.min(to, room()));
  if (still()) {
    scrolled(aim);
    return;
  }
  const from = scrollY;
  // An animation of nothing, for the browser's own reading of the curve.
  const run = root.animate(null, GLIDE);
  const move = () => {
    const part = run.effect.getComputedTiming().progress;
    scrolled(part === null ? aim : from + (aim - from) * part);
    gliding = part === null ? 0 : requestAnimationFrame(move);
  };
  gliding = requestAnimationFrame(move);
};

/** Brings a control into sight, clear of the bar that stays at the top and of the window's X. */
const reveal = (element) => {
  if (front && barOf(element)) return;
  const box = boxOf(element);
  const above = barEnd() + (framed ? 60 : 16);
  const below = innerHeight - 16;
  // Of a card that is taller than the room, its foot is shown, where the link is.
  const top = Math.max(box.top, box.bottom - below + above);
  if (top < above) glide(scrollY + top - above);
  else if (box.bottom > below) glide(scrollY + box.bottom - below);
};

// ---- the focus and its ring --------------------------------------------------------

// Whether the last thing done here was done by a controller: then the control in focus wears a ring.
let byPad = framed;
// The element that `ring` has last looked at, and its own outline where it was given one.
let ringed = null;
let outline = null;

const unring = () => {
  if (outline !== null) ringed.style.outline = outline;
  ringed = outline = null;
};

/** The page's own ring, and where the browser shows none for this focus, the same as a style of the element. */
const ring = (element) => {
  if (element === ringed) return;
  unring();
  ringed = element;
  if (!element || element.tagName === 'IFRAME' || element.matches(':focus-visible')) return;
  outline = element.style.outline;
  element.style.outline = '2px solid var(--accent,currentColor)';
};

const focusOn = (element) => {
  element.focus({ preventScroll: true, focusVisible: true });
  if (element.tagName !== 'IFRAME') reveal(element);
};

// ---- a press that the browser would not let through --------------------------------

let note = null;
let noted = null;

const unsay = () => {
  note?.remove();
  note = noted = null;
};

/** Says at a control that it takes a click, a tap or a key, and leaves the focus on it. */
const say = (element) => {
  unsay();
  noted = element;
  note = Object.assign(document.createElement('span'), { role: 'status', style: 'display:block;font-size:.875rem' });
  // After the whole of a sentence or a label that the control stands in.
  (element.closest('p,label') ?? element).after(note);
  // The words come after their place, so that they are read out.
  note.textContent = NEEDS;
  arrive(note);
};

// ---- a select's list ---------------------------------------------------------------

// A page cannot open or walk the browser's own list, so a controller has one of the page's: a copy of the select that
// shows its lines, over the page.
let list = null;
// The select that the open list is of.
let picked = null;

const shutList = () => {
  if (!list) return;
  // Taken out once the key that shut it has done its own work, so that Tab goes on from the select.
  setTimeout(list.remove.bind(list));
  list = null;
  focusOn(picked);
};

const changed = (element) => {
  for (const type of ['input', 'change']) element.dispatchEvent(new Event(type, { bubbles: true }));
};

const choose = () => {
  const at = list.selectedIndex;
  shutList();
  if (at >= 0 && at !== picked.selectedIndex) {
    picked.selectedIndex = at;
    changed(picked);
  }
};

const openList = (select) => {
  const at = rect(select);
  const room = innerHeight - at.bottom;
  // It opens downwards, or upwards where there is more room.
  const [side, from, most] = room < 240 && at.top > room
    ? ['bottom', innerHeight - at.top, at.top] : ['top', at.bottom, room];
  const box = select.cloneNode(true);
  box.removeAttribute('id');
  Object.assign(box, { size: 8, selectedIndex: select.selectedIndex, onclick: choose });
  box.style.cssText = `position:fixed;z-index:9;height:auto;padding:4px;left:${at.left}px;width:${at.width}px;`
    + `max-height:${most - 12}px;${side}:${from}px`;
  document.body.append(box);
  [list, picked] = [box, select];
  box.focus({ focusVisible: true });
  arrive(box);
};

/** A step through the lines of a select, past those that cannot be chosen. */
const walk = (select, step) => {
  let next = select.selectedIndex + step;
  while (select.options[next]?.disabled) next += step;
  if (select.options[next]) select.selectedIndex = next;
};

/** The open list has the controller: up and down walk it, Cross chooses, Circle shuts it as it was. */
const inList = (way, press, back) => {
  if (back) shutList();
  else if (press) choose();
  else if (way === 'up' || way === 'down') walk(list, way === 'down' ? 1 : -1);
};

// ---- what the buttons do -----------------------------------------------------------

/** Left and right on a select or a slider change its value. */
const adjust = (element, way) => {
  const step = way === 'right' ? 1 : way === 'left' ? -1 : 0;
  if (!step) return false;
  if (element.tagName === 'SELECT') walk(element, step);
  else if (element.type === 'range') element[step > 0 ? 'stepUp' : 'stepDown']();
  else return false;
  changed(element);
  return true;
};

/**
 * Where no control that is seen has the focus: the store page's first card on screen or below it; in the window the
 * control that comes after a heading which has the focus, else the first one on screen; and else the first of all.
 */
const land = (where) => {
  const all = controls(where);
  const had = focused();
  const first = all.find(where === 'front'
    ? (element) => element.matches('.stretch') && boxOf(element).bottom > 100
    : had && !all.includes(had) ? (element) => had.compareDocumentPosition(element) & 4 : inSight) ?? all[0];
  if (first) focusOn(first);
};

// The control that had the focus in the frame.
let last = null;

function move(way, where) {
  const all = controls(where);
  const had = focused();
  // The menu is steered from its own lines alone.
  if (!had || (where === 'menu' && !all.includes(had))) {
    land(where);
    return;
  }
  if (all.includes(had) && adjust(had, way)) return;
  const bar = front && barOf(had);
  const items = all.filter((element) => element !== had).map((element) => {
    const box = boxOf(element);
    // Seen from the page, the bar that stays at the top stands at the page's head, not over what is on screen.
    if (front && !bar && barOf(element)) box.y -= scrollY;
    return [element, box];
  }).filter(([, box]) => !front || (box.top < innerHeight * 1.5 && box.bottom > -innerHeight / 2));
  const to = nearest(boxOf(had), items, way);
  if (to) {
    focusOn(to);
    return;
  }
  if (where === 'menu' || (way !== 'up' && way !== 'down')) return;
  const from = gliding ? aim : scrollY;
  if (way === 'up' ? from > 1 : from < room() - 1) glide(from + (way === 'up' ? -0.4 : 0.4) * innerHeight);
  else if (framed && way === 'up') {
    had.blur();
    tell({ cs: 'pad', up: true });
  }
}

/** A browser counts no press of a controller as the visitor's own, which a new tab asks for. */
const unheard = () => navigator.userActivation?.isActive === false;

const press = (where) => {
  const element = focused();
  // Nothing is pressed unseen: a first press goes to what is on screen.
  if (!controls(where).includes(element) || !inSight(element)) {
    land(where);
    return;
  }
  if (element.tagName === 'SELECT') openList(element);
  else if (element.tagName === 'TEXTAREA' || (element.tagName === 'INPUT' && !PRESSED.includes(element.type))) {
    element.focus();
  } else if (framed && unheard() && taken(element, 'cs-tab')) say(element);
  else if (element.target === '_blank' && unheard()) {
    // On the store page a film or a game opens in this tab.
    element.target = '_self';
    element.click();
    element.target = '_blank';
  } else if (where === 'menu' && element.ariaLabel && unheard()) {
    // The line's name says that it opens a tab, as it does where the window cannot come.
    element.parentNode.querySelector('p').textContent = NEEDS;
  } else element.click();
};

const back = (where) => {
  if (where === 'menu') openLayer().click();
  // A page closes what it has open over itself, and else the window goes.
  else if (where === 'frame' && !taken(document, 'cs-back')) {
    (focused() ?? document.body).dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', bubbles: true, cancelable: true,
    }));
  }
};

// The window: the X, the link of a frame that takes too long, and the frame, which steers itself.
// The frame's window, once it has said that it reads a controller.
let hears = null;

const inWindow = (way, pressed, goBack) => {
  const shadow = windowHost().shadowRoot;
  const cross = part('button');
  const frame = part('iframe');
  const link = part('a');
  const inside = shadow.activeElement === frame;
  // The frame that has the focus reads the controller itself.
  if (inside && hears === frame.contentWindow) return;
  if (goBack) {
    cross.click();
    return;
  }
  const chain = [cross, link, frame].filter(Boolean);
  const at = chain.indexOf(shadow.activeElement);
  if (way === 'up' || way === 'down') {
    const next = at < 0 ? cross : chain[at + (way === 'down' ? 1 : -1)];
    if (next) focusOn(next);
  } else if (pressed && shadow.activeElement === link && unheard()) say(link);
  else if (pressed && !inside) (shadow.activeElement ?? cross).click();
};

addEventListener('message', (event) => {
  if (event.data?.cs !== 'pad' || event.origin !== copy.origin) return;
  const frame = part('iframe');
  if (!frame || event.source !== frame.contentWindow) return;
  const first = hears !== event.source;
  hears = event.source;
  const cross = part('button');
  if (event.data.up) focusOn(cross);
  // The focus that a controller brought to the X goes on into a frame that can take it.
  else if (first && byPad && windowHost().shadowRoot.activeElement === cross) frame.focus();
});

// ---- reading -----------------------------------------------------------------------

let running = 0;
// What was steered at the last look.
let under = front ? 'front' : null;
let before = [];
let held = null;
let due = 0;
let then = 0;
let arriving = false;
// When the frame says again that it reads a controller.
let retell = 0;

const wayOf = (pad, down) => {
  const way = WAYS.find((_, i) => down[12 + i]);
  if (way) return way;
  const [x = 0, y = 0] = pad.axes;
  if (!(Math.hypot(x, y) > 0.6)) return null;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
};

/** Lets the title hear again once nothing is open and what was down at the closing is up. */
const sync = () => {
  if (framed) return;
  if (windowHost() || openLayer()) {
    hush(true);
    wasOpen = true;
    return;
  }
  if (!hushed) return;
  const down = downNow();
  if (wasOpen) owed = down;
  wasOpen = false;
  owed = owed.filter((each) => down.includes(each));
  if (!owed.length) hush(false);
};

function look(now) {
  sync();
  const connected = pads().filter((pad) => pad?.connected);
  const pad = connected.find((each) => each.mapping === 'standard')
    ?? connected.find((each) => each.axes.length >= 4 && each.buttons.length >= 10);
  if (!pad) return false;
  const down = pad.buttons.map(isDown);
  const way = wayOf(pad, down);
  const where = surface();
  // A button that was down as a surface opened counts only after it was let go, and so does a direction.
  if (where !== under) {
    under = where;
    before = down;
    held = way;
    due = Infinity;
    shutList();
    arriving = true;
  }
  // Said over and over: the page around may not have been reading when it was first said.
  if (framed && now >= retell) {
    retell = now + 250;
    tell({ cs: 'pad' });
  }
  const pressed = (i) => down[i] === true && before[i] !== true;
  // Cross or A, and Circle, B or Options.
  const accept = pressed(0);
  const goBack = pressed(1) || pressed(9);
  before = down;
  let step = null;
  if (way !== held) {
    held = step = way;
    due = now + HELD;
  } else if (way && now >= due) {
    step = way;
    due = now + AGAIN;
  }
  const scroll = pad.axes[3] ?? 0;
  const sliding = Math.abs(scroll) > 0.2;
  if (down.includes(true) || way || sliding) {
    // The store page counts that a controller is used (fronts/seen.js).
    if (front && !byPad) dispatchEvent(new Event('cs-pad'));
    byPad = true;
  }
  const passed = Math.min(50, now - then);
  then = now;
  if (where && byPad) {
    const had = focused();
    if (where === 'frame') {
      // What had the focus here before the X had it takes it again.
      const all = arriving && !had ? controls(where) : [];
      if (all.length) {
        arriving = false;
        focusOn(all.includes(last) ? last : all[0]);
      }
      if (had) last = had;
    }
    if (noted && noted !== had) unsay();
    if (list && (had !== list || !seen(picked))) shutList();
    if (sliding && (where === 'front' || where === 'frame')) scrolled(scrollY + (scroll * SPEED * passed) / 1000);
    if (list) inList(step, accept, goBack);
    else if (where === 'window') inWindow(step, accept, goBack);
    else {
      if (step) move(step, where);
      if (accept) press(where);
      if (goBack) back(where);
    }
    // What has the focus by now, by a move or because the page gave it on.
    ring(surface() === where ? focused() : null);
  } else unring();
  return framed || front || hushed;
}

function tick(now) {
  let more = false;
  try {
    more = !document.hidden && look(now);
    if (more) running = requestAnimationFrame(tick);
  } finally {
    // Also where something threw: nothing is left in the browser's place.
    if (!more) {
      running = 0;
      under = undefined;
      if (!windowHost() && !openLayer()) hush(false);
    }
  }
}

/** Reads once a frame while there is a controller, the page is seen and there is something to steer. */
const wake = () => {
  sync();
  if (!running && !document.hidden && pads().some(Boolean) && (framed || front || hushed)) {
    running = requestAnimationFrame(tick);
  }
};

/** A pointer or a key: the ring goes, and keys take over from where the focus stands. */
const byHand = (event) => {
  if (!event.isTrusted) return;
  byPad = false;
  unring();
  unsay();
  const { key } = event;
  if (!list?.contains(event.target)) shutList();
  // The open list takes the keys of one: Enter and Tab choose, and Escape shuts it as it was.
  else if (key === 'Tab') choose();
  else if (key === 'Enter' || key === 'Escape') {
    event.preventDefault();
    (key === 'Enter' ? choose : shutList)();
  }
};

addEventListener('pointerdown', byHand, true);
addEventListener('keydown', byHand, true);
addEventListener('gamepadconnected', wake);
document.addEventListener('visibilitychange', wake);
// The window is an element of the root.
changes.observe(root, { childList: true });
if (!framed) {
  // A title makes its marks when it likes, and one may be pressed as soon as it is there.
  addEventListener('click', find, true);
  setInterval(find, 1000);
}
find();
wake();
