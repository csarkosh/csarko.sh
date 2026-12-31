// display.js: what a visit holds besides the views, on every page of csarko.sh and, put into its script by
// fronts/build.mjs, on the store. `display` says who else has a hand in the page's colours (2026-12-30: an extension
// had darkened the words and not the landscape, and no count showed it). A section marked data-seen, which only the
// home page has, sends `seen` once it has sat across the middle of a visible screen for 5 seconds.
// It keeps nothing; with the counter switched off there is no `visits` and nothing is sent.
// Written short: /research has some 970 bytes of its script budget left for it.
(() => {
  var d = document, root = d.documentElement, secs = {}, parts = [...d.querySelectorAll('[data-seen]')];
  addEventListener('load', () => {
    // Chrome's automatic dark theme gives a light element's `canvas` another colour than white. The page itself is
    // left alone (`only light`), so the element asks for plain `light`.
    var probe = d.createElement('i');
    probe.style.cssText = 'display:none;background:canvas;color-scheme:light';
    root.append(probe);
    var shade = getComputedStyle(probe).backgroundColor;
    probe.remove();
    window.visits?.send('display', { dark: matchMedia('(forced-colors:active)').matches ? 'contrast'
      : root.matches('[data-darkreader-mode],[data-darkreader-scheme]') ? 'extension'
      : shade === 'rgb(255, 255, 255)' ? 'no' : 'browser' });
  });
  if (parts[0]) setInterval(() => {
    var at = !d.hidden && parts.find((p) => p.getBoundingClientRect().bottom > innerHeight / 2);
    if (!at || at.getBoundingClientRect().top > innerHeight / 2) return;
    secs[at.id] = (secs[at.id] || 0) + 1;
    if (secs[at.id] === 5) window.visits?.send('seen', { at: at.id });
  }, 1000);
})();
