/**
 * window.js: the window over the store page or a title that holds the account site's pages for it, under /w, in a
 * frame. account.js loads it from its own copy as its menu opens, and as a title asks what is owned, so that it is there
 * at the press; accounts/CONTRACT.md says what a title sees of it.
 *
 * It is a <dialog> at the root of the document, in a shadow root of its own, so that a title's rules and its slot
 * leave it as it is. While it is open the title hears no press and no key, and the page behind stands still. The
 * build makes one file of it for each language, and fills in the copy that it is of, the site's colours and times,
 * and the words.
 */

const { origin, games, films, store } = __COPY__;
const THEME = __TOKENS__;
// Milliseconds without a word from the frame until the window says so, and gives the whole page instead.
const SLOW_AFTER = 10_000;
// Every event of a press, and the wheel. None of them on the window is the title's.
const PRESSES = 'click auxclick dblclick contextmenu pointerdown pointermove pointerup pointercancel mousedown '
  + 'mousemove mouseup touchstart touchmove touchend touchcancel wheel';

// Under 600 px it is a sheet from the bottom. --vh is the height that is seen, and --vb what an on-screen keyboard
// covers. The frame is as tall as its page says, up to what fits, and scrolls inside from there.
const STYLE = `:host { display: contents !important; }
dialog { all: initial; color-scheme: inherit; }
dialog[open] { box-sizing: border-box; display: block; position: fixed; inset: 0 0 var(--vb, 0px); margin: auto;
  width: 480px; height: fit-content; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius);
  background: var(--surface); color: var(--text); box-shadow: 0 24px 72px var(--scrim);
  font: 500 16px/1.5 system-ui, sans-serif; direction: ltr;
  animation: in var(--md-duration-medium2) var(--md-easing-emphasized-decelerate); }
dialog::backdrop { background: var(--scrim); -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px);
  animation: dim var(--md-duration-medium2) var(--md-easing-emphasized-decelerate); }
dialog.out[open] { animation: out var(--md-duration-short4) var(--md-easing-emphasized-accelerate) forwards; }
dialog.out::backdrop { animation: clear var(--md-duration-short4) var(--md-easing-emphasized-accelerate) forwards; }
.sheet { position: relative; }
button { all: unset; box-sizing: border-box; position: absolute; z-index: 1; top: 12px; right: 12px; display: grid;
  place-items: center; width: 44px; height: 44px; border: 1px solid transparent; border-radius: 50%;
  background: var(--surface-2); color: var(--text); font: 400 28px/1 system-ui, sans-serif; cursor: pointer;
  -webkit-tap-highlight-color: transparent; }
button:focus-visible, a:focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
.wait { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 4px; padding: 0 24px; color: var(--muted); text-align: center; text-wrap: balance; }
p { margin: 0; }
a { display: inline-flex; align-items: center; min-height: 44px; color: var(--accent); text-decoration: underline; }
iframe { position: relative; display: block; width: 100%; height: var(--h, 320px);
  max-height: calc(var(--vh, 100vh) - 50px); border: 0; color-scheme: dark light; opacity: 0; pointer-events: none;
  transition: opacity var(--md-duration-short4) var(--md-easing-emphasized-decelerate),
  height var(--md-duration-medium2) var(--md-easing-standard); }
.ready iframe { opacity: 1; pointer-events: auto; }
.ready .wait { display: none; }
@keyframes in { from { opacity: 0; translate: 0 16px; scale: .96; } }
@keyframes out { to { opacity: 0; translate: 0 8px; scale: .96; } }
@keyframes dim { from { opacity: 0; } }
@keyframes clear { to { opacity: 0; } }
@media (max-width: 599px) {
  dialog[open] { width: 100%; margin: auto 0 0; border-width: 1px 0 0; border-radius: 20px 20px 0 0;
    padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
  iframe { max-height: calc(var(--vh, 100vh) - 21px - env(safe-area-inset-bottom)); }
  @keyframes in { from { translate: 0 100%; } }
  @keyframes out { to { translate: 0 100%; } }
}
`;

// The window that is open, or null.
let shown = null;
// The keys that went down while a window was open, which are its own until they are up.
const held = new Set();
// Whether the last thing done here was a press with a pointer.
let pointed = false;
// Set once the rules of the page have kept the frame out: from then on the account pages open in a tab.
let refused = false;

const make = (tag, properties) => Object.assign(document.createElement(tag), properties);
function on(target, types, run, how) {
  for (const type of types.split(' ')) target.addEventListener(type, run, how);
}
function off(target, types, run) {
  for (const type of types.split(' ')) target.removeEventListener(type, run);
}
const stop = (event) => event.stopPropagation();

// While a window is open every key is its own, wherever the keyboard is: stopped in the capture phase of the
// document, so a title hears it there or on its window, and nowhere else. A key that was down as the window opened
// stays the title's as it comes up.
function keys(event) {
  const { type, key } = event;
  if (type === 'keydown' && !event.repeat) {
    held.delete(key);
    if (shown) held.add(key);
  }
  if (type === 'keyup' ? !held.delete(key) : !shown && !held.has(key)) return;
  event.stopPropagation();
  if (type !== 'keydown') return;
  // A key that is still held after it opened or closed the window presses nothing, in it or behind it.
  if (event.repeat && (key === 'Enter' || key === ' ')) event.preventDefault();
  else if (shown && key === 'Escape') {
    event.preventDefault();
    if (!event.repeat) shown.close();
  }
}

/** A constructed style sheet, which a page's own rules on styles do not stop, where the browser has them. */
function dress(root) {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(THEME + STYLE);
    root.adoptedStyleSheets = [sheet];
  } catch {
    root.append(make('style', { textContent: THEME + STYLE }));
  }
}

// Only an address that is as safe as the account site's own is one to go to.
function goes(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === new URL(origin).protocol;
  } catch {
    return false;
  }
}

/**
 * Whether the window can be shown here: on games., films. or store., in a browser that has modal dialogs, on a page
 * that is not cut off from other origins.
 */
export function fits() {
  return !refused && !window.crossOriginIsolated && [games, films, store].includes(location.origin)
    && Boolean(window.HTMLDialogElement?.prototype.showModal);
}

/** Closes the window that is open, if one is. */
export function shut() {
  shown?.close();
}

/**
 * What resolves once a window that is open to sign in to `title` has gone, or null. Its page closes it by itself once
 * it has seen that the title is owned, after anything that it still has to ask.
 */
export function closed(title) {
  return shown?.title === title && shown.have ? shown.gone : null;
}

/**
 * Opens the window for `title`: the account page where `what.view`, else the ways to sign in, with `what.have` for
 * somebody who says they have bought it, at `what.chapter`; with `what.finish`, the page where what Google answered
 * to the store page is taken, which ends on the account. `redraw` is run once a second while it is open.
 * Gives what resolves once the window is closed and gone, or null where none can be shown.
 */
export function show(title, what, redraw) {
  if (shown) return shown.gone;
  if (!fits()) return null;
  const at = location.origin === films ? 'films' : location.origin === store ? 'store' : 'games';
  const account = what.view || what.finish;
  const query = new URLSearchParams();
  query.set('at', at);
  query.set(account ? 'back' : 'title', title);
  if (what.chapter) query.set('chapter', what.chapter);
  if (what.have) query.set('have', '1');
  const address = `${origin}/w${what.finish ? '/finish' : what.view ? '' : '/signin'}?${query}`;
  query.delete('at');
  const whole = `${origin}/${account ? '' : 'signin'}?${query}`;

  let before = document.activeElement;
  while (before?.shadowRoot?.activeElement) before = before.shadowRoot.activeElement;
  const name = what.view ? __VIEW_PROFILE__ : __SIGN_IN__;
  const host = make('cs-window', { lang: __LANG__ });
  const root = host.attachShadow({ mode: 'open' });
  dress(root);
  const dialog = make('dialog', { ariaLabel: name });
  const sheet = make('div', { className: 'sheet' });
  const cross = make('button', { type: 'button', ariaLabel: __CLOSE__, textContent: '\u00d7' });
  const wait = make('div', { className: 'wait', ariaLive: 'polite' });
  const frame = make('iframe', { title: name, allow: 'clipboard-write; gamepad', src: address });
  wait.append(make('p', { textContent: __WAIT__ }));
  sheet.append(cross, wait, frame);
  dialog.append(sheet);
  root.append(dialog);

  const slow = setTimeout(() => {
    const link = make('a', { href: whole, target: '_blank', rel: 'noopener', textContent: __WHOLE__ });
    wait.replaceChildren(make('p', { textContent: __SLOW__ }), link);
  }, SLOW_AFTER);
  const beat = setInterval(redraw, 1000);
  const view = window.visualViewport;
  const fit = () => {
    // A page that is zoomed by the fingers has as much room as before.
    const zoomed = !view || view.scale > 1.01;
    // A title's CSS `zoom` on its root element is not the window's, which keeps its own size.
    dialog.style.zoom = 1 / (Number(getComputedStyle(document.documentElement).zoom) || 1);
    dialog.style.setProperty('--vh', `${zoomed ? innerHeight : view.height}px`);
    dialog.style.setProperty('--vb', `${zoomed ? 0 : Math.max(0, innerHeight - view.height - view.offsetTop)}px`);
  };
  const hear = (event) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return;
    const said = event.data?.cs;
    if (said === 'ready') {
      clearTimeout(slow);
      dialog.classList.add('ready');
    } else if (said === 'size') {
      frame.style.setProperty('--h', `${Number(event.data.height)}px`);
    } else if (said === 'close') {
      // The key that closed it went down in the frame, and may come up here.
      for (const key of ['Escape', 'Enter', ' ']) held.add(key);
      close();
    } else if (said === 'leave' && at === 'store' && goes(event.data.url)) {
      // The store page goes to Google itself, and is come back to.
      location.assign(event.data.url);
    }
  };
  // A page that names what may stand in a frame of it, and not the account site: the whole page, in a tab.
  const kept = (event) => {
    // A rule that is only reported keeps nothing out.
    if (event.disposition === 'report' || event.effectiveDirective !== 'frame-src'
      || !event.blockedURI.startsWith(origin)) return;
    refused = true;
    window.open(whole, '_blank');
    close();
  };
  // The browser may have kept the page with its window, which it comes back to from another one.
  const back = (event) => {
    if (event.persisted) close();
  };

  const page = document.documentElement.style;
  // Each side by itself: a title may have set one of the two alone.
  const styled = ['overflow-x', 'overflow-y', 'scrollbar-gutter']
    .map((each) => [each, page.getPropertyValue(each), page.getPropertyPriority(each)]);
  let finish;
  const gone = new Promise((resolve) => { finish = resolve; });
  let closing = false;
  const end = () => {
    clearInterval(beat);
    off(window, 'message', hear);
    off(window, 'resize', fit);
    off(window, 'pageshow', back);
    off(document, 'securitypolicyviolation', kept);
    if (view) off(view, 'resize scroll', fit);
    dialog.close();
    host.remove();
    for (const [property, value, priority] of styled) page.setProperty(property, value, priority);
    shown = null;
    if (before?.isConnected) before.focus?.({ preventScroll: true });
    redraw();
    finish();
  };
  function close() {
    if (closing) return gone;
    closing = true;
    clearTimeout(slow);
    // It cannot be pressed while it leaves, and the page behind takes no press until it has gone.
    sheet.inert = true;
    dialog.classList.add('out');
    // A page that is not looked at draws nothing, and so would never be done with it.
    if (document.hidden) end();
    else Promise.allSettled(dialog.getAnimations({ subtree: true }).map((each) => each.finished)).then(end);
    return gone;
  }

  // A press beside it closes it, where it began beside it too.
  const beside = (event) => {
    const box = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < box.left || event.clientX > box.right
      || event.clientY < box.top || event.clientY > box.bottom);
  };
  let began = false;
  on(dialog, 'pointerdown', (event) => { began = beside(event); });
  // The second press of a double press on what opened it closes nothing.
  on(dialog, 'click', (event) => {
    if (began && event.detail < 2 && beside(event)) close();
  });
  on(dialog, PRESSES, stop, { passive: true });
  on(cross, 'click', close);
  // Back on Android, and Escape where the browser does not send the key.
  on(dialog, 'cancel', (event) => {
    event.preventDefault();
    close();
  });
  on(dialog, 'close', close);
  on(window, 'message', hear);
  on(window, 'resize', fit);
  on(window, 'pageshow', back);
  on(document, 'securitypolicyviolation', kept);
  if (view) on(view, 'resize scroll', fit);

  document.exitPointerLock?.();
  if (innerWidth > document.documentElement.clientWidth) page.setProperty('scrollbar-gutter', 'stable');
  page.setProperty('overflow', 'hidden', 'important');
  shown = { title, have: what.have, gone, close };
  document.documentElement.append(host);
  fit();
  dialog.showModal();
  // The browser draws a ring around the X that it gives the focus: after a press with a pointer there is none.
  if (pointed) {
    cross.blur();
    cross.focus({ focusVisible: false });
  }
  return gone;
}

on(document, 'keydown keypress keyup', keys, true);
on(document, 'pointerdown keydown', (event) => { pointed = event.type === 'pointerdown'; }, true);
