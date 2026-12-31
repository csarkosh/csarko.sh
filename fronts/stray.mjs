/**
 * stray.mjs: the pages games.csarko.sh has of its own now that the games are listed on the store. Every address
 * nobody has there is rewritten to the stray page. The old address game.csarko.sh redirects there with its path
 * since 2026-12-27; its rule below only matters if it should ever serve pages again. One function decides where
 * to send the visitor, and the page holds that function's own text, so what is tested is what is shipped. The
 * root and /home/ are redirected to the store (site.rules.json), and keep a small page that leads there all the
 * same (leadPage), for the case that a game's deploy from an old tree takes the redirect away.
 */

const FRONT = 'https://store.csarko.sh/#games';

/**
 * The old address keeps its path, under Day Hike. So do an invitation (/party/) and a hike's own address
 * (/game/) from without its folder, as the old address's links are when it redirects here. Anything else is
 * no page, and leads to the store's games. The function goes into the page as its own text, so it can use
 * nothing from outside itself.
 */
export function strayTarget({ host, pathname, search }) {
  if (host === 'game.csarko.sh' || pathname.startsWith('/party/') || pathname.startsWith('/game/')) {
    return `https://games.csarko.sh/dayhike${pathname}${search}`;
  }
  return 'https://store.csarko.sh/#games';
}

// A page that only sends the visitor on. `script` goes before the refresh can be acted on, and `words` stand
// before the plain link, for somebody neither moves.
function onward(theme, to, words, script = '') {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <meta name="color-scheme" content="dark light" />
    <title>Games · csarko.sh</title>
    <meta http-equiv="refresh" content="0;url=${to}" />
    <style>
    ${theme}
    html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font-family: var(--sans); font-variant-numeric: lining-nums; }
    body { display: flex; align-items: center; justify-content: center; text-align: center; }
    p { margin: 0; padding: 20px; }
    a { color: var(--accent); }
    </style>
${script}  </head>
  <body>
    <p>${words} <a href="${to}">${to}</a></p>
  </body>
</html>
`;
}

/** The stray page as it is shipped. `theme` is the site's colour blocks. Without scripts its refresh leads to the store. */
export function strayPage(theme) {
  return onward(theme, FRONT, 'Find Day Hike and the other games at', `    <script>
${strayTarget.toString()}
location.replace(strayTarget(location));
    </script>
`);
}

/** The page of the root and of /home/, which leads to `to`, the store's games. */
export function leadPage(theme, to) {
  return onward(theme, to, 'The games are listed at');
}
