// What a visit to the store holds besides the view of it (lib-visits, `visits.send`), so that a report such as
// "I cannot see which card is highlighted" can be understood from the counts: whether a controller is used, and which
// sections and cards were in use. Who recolours the page is told by site-quality's display.js, put ahead of this. It keeps nothing, and where the visitor
// has switched the counter off there is no `visits` and nothing is sent.
const tell = (name, data) => window.visits?.send(name, data);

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
