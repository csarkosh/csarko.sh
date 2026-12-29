/**
 * page.mjs: the front pages of games.csarko.sh and films.csarko.sh. A page wears the site's head, colours,
 * type and cards, as /projects does, under a bar of its own with the account's mark, over the account site's
 * legal links. Everything on it is written at build time, so it is whole without scripts and without the
 * account site.
 */

import { cardLink, escapeHtml, FILM_NOTICE, filmPoster, preview, projectItem, PROJECTS_CSS, standaloneShell, WARNING_ICON } from '../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { isOnSale, priceText, titleOf } from '../accounts/titles.mjs';

const SITE = 'https://csarko.sh/';

// In the order of the bar, which is the same on both. `kind` is the projects a page lists.
export const PAGES = {
  games: { name: 'Games', lead: 'Horror games that run in your browser. Nothing to install.', kind: 'game' },
  films: { name: 'Films', lead: 'Short horror films.', kind: 'film' },
};

/** What a card says its title costs; `title` is null for a project that names none. */
export function priceLine(title, copy) {
  if (!title || title.cents === null || !isOnSale(title, copy)) return 'Free';
  return `Free to start, ${priceText(title, true)} for all of it`;
}

// The shadow under the menu of the account's mark, for which the site has no token of its own.
const MENU_SHADOW = { dark: 'rgba(0, 0, 0, 0.5)', light: 'rgba(10, 11, 14, 0.16)' };

/** The site's colour blocks, each with the shadow of its theme. */
function withShadow(theme) {
  return Object.entries(MENU_SHADOW).reduce((out, [scheme, shadow]) => {
    const start = `color-scheme: ${scheme};`;
    if (out.split(start).length !== 2) throw new Error(`the theme has no block, or more than one, for ${scheme}`);
    return out.replace(start, `${start}\n      --menu-shadow: ${shadow};`);
  }, theme);
}

// What these pages have besides the rules of every page and of the cards. The legal links look as on the
// account pages, and the page you are on is lit in the bar like a checked chip on /projects.
const CSS = `
    .app-bar { border-bottom: 1px solid var(--border); }
    .app-bar .wrap { display: flex; align-items: center; gap: 12px; height: 60px; }
    .app-name { display: grid; place-items: center; width: 44px; height: 44px; margin: 0 0 0 -6px; padding: 0; border: 0;
      background: none; cursor: pointer; touch-action: manipulation; }
    .app-name img { display: block; border-radius: 7px; box-shadow: 0 0 0 0 var(--accent-soft);
      transition: box-shadow var(--md-duration-short3) var(--md-easing-standard); }
    .app-name:hover img { box-shadow: 0 0 0 4px var(--accent-soft); }
    .app-name:active img { box-shadow: 0 0 0 3px var(--accent); }
    @media print { canvas { display: none; } }
    .app-name:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 6px; }
    .app-bar ul { display: flex; gap: 4px; margin: 0; padding: 0; list-style: none; }
    .app-bar ul a, .legal a { display: inline-flex; align-items: center; min-height: 44px; color: var(--muted);
      transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .app-bar ul a { position: relative; isolation: isolate; padding: 0 14px; font-size: 14px; font-weight: 500; }
    .app-bar ul a:hover, .legal a:hover, .app-bar [aria-current] { color: var(--text); }
    /* Smaller than the link, which is as tall as a finger needs. */
    .app-bar [aria-current]::before { content: ""; position: absolute; inset: 6px 0; z-index: -1; border-radius: 999px;
      background: var(--accent-soft); border: 1px solid var(--accent-border); }
    /* The mark's box is there from the first paint, so the bar does not move when account.js draws in it. */
    /* Its menu, which account.js draws beside it, wears the page's colours too. */
    .mark { flex: none; width: 44px; height: 44px; margin: 0 -8px 0 auto; color: var(--text);
      --acct-menu-ground: var(--surface); --acct-menu-edge: var(--border); --acct-menu-ink: var(--text);
      --acct-menu-muted: var(--muted); --acct-menu-lit: var(--accent-soft); --acct-menu-shadow: var(--menu-shadow); }
    footer { padding-block: 8px 20px; }
    .legal { display: flex; flex-wrap: wrap; gap: 0 20px; }
    .price { margin: 14px 0 0; font-size: 14px; font-weight: 600; color: var(--text); }
    /* As tall as the price line it takes the place of, so that nothing below moves. */
    .yours { display: inline-block; padding: 0 10px; border: 1px solid var(--accent-border); border-radius: 999px;
      background: var(--accent-soft); color: var(--accent); font-size: 13px; line-height: 1.5;
      animation: yours var(--md-duration-short4) var(--md-easing-emphasized-decelerate); }
    @keyframes yours { from { opacity: 0; } }
    @media (max-width: 640px) {
      /* The parts of a card are ordered by hand here (PROJECTS_CSS): the price stands before the link. */
      .project-card .price { order: 6; }
      /* A phone is given the landscape picture, but the <img> names the size of the tall one: without this a
         card is tall until its picture arrives, and everything below it then jumps. */
      .project-media .portrait img { aspect-ratio: auto 360 / 202; }
    }`;

/** `picture` is the project's finished <picture>, or nothing. */
function card(project, copy, picture) {
  const film = project.kind === 'film';
  // The frame that /projects gives a picture, with the finished one in the place of its plain <img>.
  const media = picture ? (film ? filmPoster : preview)(project, '        ')
    .replace(/(-->\n)[\s\S]*(\n\s*<!-- \/generated:)/, (_, open, close) => `${open}${picture}${close}`) : '';
  const title = project.account === undefined ? null : titleOf(project.account, copy.name);
  const link = cardLink(project);
  const price = priceLine(title, copy);
  // front.js goes by this, for a card with a price.
  const paid = price === 'Free' ? '' : ` data-paid="${title.id}"`;
  return `      <li class="card${media ? ' project-card' : ''}" id="${project.slug}"${paid}>
${media ? `${media}\n` : ''}        <div class="project-body">
${project.status === 'in-development' ? `          <p class="project-kicker">${escapeHtml(project.kicker)}</p>\n` : ''}          <h2 class="project-title">${project.titleHtml}</h2>
${film ? `          <p class="film-notice">${WARNING_ICON}${escapeHtml(FILM_NOTICE)}</p>\n` : ''}          <div class="project-desc prose">
            <p>${escapeHtml(project.description)}</p>
          </div>
          <p class="price">${escapeHtml(price)}</p>
${link ? `          <div class="card-links">${link}</div>\n` : ''}        </div>
      </li>`;
}

/**
 * The page of `which` ('games' or 'films') for the copy of accounts it is used with. `projects` are those of
 * docs/, in their order; the page takes those of its kind. `pictures` has each one's finished <picture> by its
 * slug, `theme` the site's colour blocks and `analytics` the visits scripts.
 */
export function frontPage(which, { projects, copy, theme, pictures, analytics = '' }) {
  const { name, lead, kind } = PAGES[which];
  const url = `${copy[which]}/`;
  const listed = projects.filter((project) => project.kind === kind);
  // The games page's files stand under /home/, since the games have the root of their host.
  const own = which === 'games' ? '/home/' : '/';
  return standaloneShell({
    title: `${name} · csarko.sh`,
    ogTitle: name,
    description: lead,
    canonical: url,
    extraMeta: `  <script type="module" src="${own}front.js"></script>\n`,
    extraCss: PROJECTS_CSS + CSS,
    compact: true,
    graph: [{
      '@type': 'CollectionPage',
      '@id': `${url}#page`,
      url,
      name,
      description: lead,
      isPartOf: { '@type': 'WebSite', '@id': `${SITE}#website`, name: 'csarko.sh', url: SITE },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: listed.map((project, i) => ({ '@type': 'ListItem', position: i + 1, item: projectItem(project) })),
      },
    }],
    theme: withShadow(theme),
    name: 'csarko.sh',
    // front.js has him dance (dance/show.js).
    nameAction: 'csarko.sh: make the logo dance',
    logo: `${own}logo.svg`,
    links: Object.entries(PAGES).map(([page, { name }]) => [name, `${copy[page]}/`, false, '', page === which]),
    barEnd: `<span class="mark" id="mark" data-title="${which}"></span>`,
    footer: `<nav class="legal" aria-label="Legal and support">
        <a href="${copy.origin}/terms">Terms</a> <a href="${copy.origin}/privacy">Privacy</a>
        <a href="${copy.origin}/terms#support">Support</a>
      </nav>`,
    main: `  <main id="top" class="wrap docs-index" tabindex="-1">
    <header class="doc-header">
      <h1>${name}</h1>
      <p class="lead">${lead}</p>
    </header>
    <ul class="project-list" role="list">
${listed.map((project) => card(project, copy, pictures.get(project.slug))).join('\n')}
    </ul>
  </main>`,
    analytics,
  });
}
