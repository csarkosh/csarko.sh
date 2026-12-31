(() => {
  var d = document, root = d.documentElement, secs = {}, parts = [...d.querySelectorAll('[data-seen]')];
  addEventListener('load', () => {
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
