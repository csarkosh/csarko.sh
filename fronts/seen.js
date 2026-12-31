// What a visit to the store holds besides the view of it (lib-visits, `visits.send`), so that a report such as
// "I cannot see which card is highlighted" can be understood from the counts: whether the browser recolours the page,
// whether a controller is used, and which sections and cards were in use. It keeps nothing, and where the visitor
// has switched the counter off there is no `visits` and nothing is sent.
const tell = (name, data) => window.visits?.send(name, data);

/** Who else has a hand in the page's colours: the system's high contrast, an extension, the browser, or no one. */
function darkened() {
  const root = document.documentElement;
  if (matchMedia('(forced-colors: active)').matches) return 'contrast';
  if (root.matches('[data-darkreader-mode], [data-darkreader-scheme]')) return 'extension';
  // Chrome's automatic dark theme gives a light element's `canvas` another colour than white. The page itself is
  // left alone (`only light`), so the element asks for plain `light`.
  const probe = document.createElement('div');
  probe.style.cssText = 'display: none; background-color: canvas; color-scheme: light;';
  root.append(probe);
  const ground = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return ground === 'rgb(255, 255, 255)' ? 'no' : 'browser';
}

// The script for a controller (accounts/script/pad.js) sets `window.byPad` at every press of one.
let told = false;
for (const type of ['pointerdown', 'keydown']) {
  addEventListener(type, (event) => { if (event.isTrusted) window.byPad = false; }, true);
}

// A section counts once it has been the one on screen for 5 seconds, a card once the keyboard or a controller has
// been on it for 2, each once.
const LONG = { section: 5, card: 2 };
const secs = new Map();
function stay(kind, at, by) {
  if (!at) return;
  const n = (secs.get(at) ?? 0) + 1;
  secs.set(at, n);
  if (n === LONG[kind]) tell('seen', { at, by });
}

addEventListener('load', () => {
  tell('display', { dark: darkened() });
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const padded = window.byPad === true;
    if (padded && !told) {
      told = true;
      tell('controller', { std: [...navigator.getGamepads()].some((pad) => pad?.mapping === 'standard') });
    }
    stay('section', document.querySelector('.app-bar [aria-current]')?.hash.slice(1));
    const link = document.activeElement?.closest('.card .stretch');
    if (link && (padded || link.matches(':focus-visible'))) stay('card', link.closest('.card').id, padded ? 'controller' : 'keyboard');
  }, 1000);
});
