/**
 * stray.mjs: the page that every address nobody has on games.csarko.sh is rewritten to. The old address
 * game.csarko.sh redirects there with its path since 2026-12-27; its rule below only matters if it should
 * ever serve pages again. The page was Day Hike's while the root was that game's. One function decides where
 * to send the visitor, and the page holds that function's own text, so what is tested is what is shipped.
 */

const FRONT = 'https://games.csarko.sh/';

/**
 * The old address keeps its path, under Day Hike. So do an invitation (/party/) and a hike's own address
 * (/game/) from without its folder, as the old address's links are when it redirects here. Anything else is
 * no page, and leads to the front page. The function goes into the page as its own text, so it can use
 * nothing from outside itself.
 */
export function strayTarget({ host, pathname, search }) {
  if (host === 'game.csarko.sh' || pathname.startsWith('/party/') || pathname.startsWith('/game/')) {
    return `https://games.csarko.sh/dayhike${pathname}${search}`;
  }
  return 'https://games.csarko.sh/';
}

/**
 * The page as it is shipped. `theme` is the site's colour blocks and `fonts` its font rules. Without scripts its refresh leads to the
 * front page, and so it does for an unknown address under /home/, where the page's headers forbid the script.
 */
export function strayPage(theme, fonts = '') {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <meta name="color-scheme" content="dark light" />
    <title>Games · csarko.sh</title>
    <meta http-equiv="refresh" content="0;url=${FRONT}" />
    <style>
    ${fonts}
    ${theme}
    html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font-family: var(--sans); font-variant-numeric: lining-nums; }
    body { display: flex; align-items: center; justify-content: center; text-align: center; }
    p { margin: 0; padding: 20px; }
    a { color: var(--accent); }
    </style>
    <script>
${strayTarget.toString()}
location.replace(strayTarget(location));
    </script>
  </head>
  <body>
    <p>Find Day Hike and the other games at <a href="${FRONT}">${FRONT}</a></p>
  </body>
</html>
`;
}
