/**
 * page.mjs: the front pages of games.csarko.sh and films.csarko.sh. A page wears the site's head, colours,
 * type and cards, as /projects does, under a bar of its own with the account's mark, over the account site's
 * legal links. Everything on it is written at build time, so it is whole without scripts and without the
 * account site.
 */

import { cardLink, escapeHtml, FILM_NOTICE, filmPoster, preview, projectItem, PROJECTS_CSS, standaloneShell, WARNING_ICON } from '../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { isOnSale, priceText, titleOf } from '../accounts/titles.mjs';

const SITE = 'https://csarko.sh/';

// `kind` is the projects a page lists, `other` the page its bar leads to.
export const PAGES = {
  games: { name: 'Games', lead: 'Horror games that run in your browser. Nothing to install.', kind: 'game', other: 'films' },
  films: { name: 'Films', lead: 'Short horror films.', kind: 'film', other: 'games' },
};

/** What a card says its title costs; `title` is null for a project that names none. */
export function priceLine(title, copy) {
  if (!title || title.cents === null || !isOnSale(title, copy)) return 'Free';
  return `Free to start, ${priceText(title, true)} for all of it`;
}

// What these pages have besides the rules of every page and of the cards. The bar and the legal links look
// as on the account pages.
const CSS = `
    .app-bar { border-bottom: 1px solid var(--border); }
    .app-bar .wrap { display: flex; align-items: center; gap: 20px; height: 60px; }
    .app-name { display: inline-flex; align-items: center; min-height: 44px; font-family: var(--mono); font-weight: 500;
      font-size: 15px; letter-spacing: -0.01em; }
    .app-bar ul { display: flex; margin: 0 0 0 auto; padding: 0; list-style: none; }
    .app-bar ul a, .legal a { display: inline-flex; align-items: center; min-height: 44px; color: var(--muted);
      transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .app-bar ul a { font-size: 14px; }
    .app-bar ul a:hover, .legal a:hover { color: var(--text); }
    /* The mark's box is there from the first paint, so the bar does not move when account.js draws in it. */
    .mark { flex: none; width: 44px; height: 44px; margin-right: -8px; color: var(--text); }
    footer { padding-block: 8px 20px; }
    .legal { display: flex; flex-wrap: wrap; gap: 0 20px; }
    .price { margin: 14px 0 0; font-size: 14px; font-weight: 600; color: var(--text); }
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
  return `      <li class="card${media ? ' project-card' : ''}" id="${project.slug}">
${media ? `${media}\n` : ''}        <div class="project-body">
${project.status === 'in-development' ? `          <p class="project-kicker">${escapeHtml(project.kicker)}</p>\n` : ''}          <h2 class="project-title">${project.titleHtml}</h2>
${film ? `          <p class="film-notice">${WARNING_ICON}${escapeHtml(FILM_NOTICE)}</p>\n` : ''}          <div class="project-desc prose">
            <p>${escapeHtml(project.description)}</p>
          </div>
          <p class="price">${escapeHtml(priceLine(title, copy))}</p>
${link ? `          <div class="card-links">${link}</div>\n` : ''}        </div>
      </li>`;
}

/**
 * The page of `which` ('games' or 'films') for the copy of accounts it is used with. `projects` are those of
 * docs/, in their order; the page takes those of its kind. `pictures` has each one's finished <picture> by its
 * slug, `theme` the site's colour blocks and `analytics` the visits scripts.
 */
export function frontPage(which, { projects, copy, theme, pictures, analytics = '' }) {
  const { name, lead, kind, other } = PAGES[which];
  const url = `${copy[which]}/`;
  const listed = projects.filter((project) => project.kind === kind);
  // The games page's files stand under /home/, since the games have the root of their host.
  const script = which === 'games' ? '/home/front.js' : '/front.js';
  return standaloneShell({
    title: `${name} · csarko.sh`,
    ogTitle: name,
    description: lead,
    canonical: url,
    extraMeta: `  <script type="module" src="${script}"></script>\n`,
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
    theme,
    name: 'csarko.sh',
    nameHref: SITE,
    links: [[PAGES[other].name, `${copy[other]}/`, false]],
    barEnd: `<span class="mark" id="mark" data-title="${which}"></span>`,
    footer: `<nav class="legal" aria-label="Legal and support">
        <a href="${copy.origin}/terms">Terms</a> <a href="${copy.origin}/privacy">Privacy</a> <a href="${copy.origin}/refunds">Refunds</a>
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
