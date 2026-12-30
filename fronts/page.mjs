/**
 * page.mjs: the front pages of games.csarko.sh and films.csarko.sh. A page wears the site's head, colours
 * and type, under a clear bar with the account's mark, over a landscape of its own (look/), and ends with the
 * account site's legal links. Everything but the landscape is written at build time, so it is whole without
 * scripts and without the account site.
 */

import { BAR_CSS, cardLink, escapeHtml, FILM_NOTICE, filmPoster, preview, projectItem, standaloneShell, WARNING_ICON } from '../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { isOnSale, priceText, titleOf } from '../accounts/titles.mjs';

const SITE = 'https://csarko.sh/';

// In the order of the bar, which is the same on both. `kind` is the projects a page lists.
export const PAGES = {
  games: { name: 'Games', lead: "Horror games to play in your browser, alone or with a friend. Whatever is in there already knows you're coming.", kind: 'game' },
  films: { name: 'Films', lead: "Short horror films for when the house has gone quiet. They end in minutes. The feeling doesn't.", kind: 'film' },
};

/** What a card says its title costs; `title` is null for a project that names none. */
export function priceLine(title, copy) {
  if (!title || title.cents === null || !isOnSale(title, copy)) return 'Free';
  return `Free to start, ${priceText(title, true)} for all of it`;
}

// Keeps a number apart from the words around it, so that a translation leaves it as it is.
const number = (value) => `<span translate="no">${value}</span>`;

/**
 * The line of facts of a card, or nothing: how long a game takes and when the project came out, its date
 * written in `lang`. Each part is a whole text of its own, and the line wraps only between them.
 */
export function factsLine({ playtime, released }, lang = 'en') {
  const parts = [];
  if (playtime) {
    const [from, to] = playtime;
    parts.push(to === undefined ? `About ${number(from)} min` : `${number(from)} to ${number(to)} min`);
  }
  if (released) {
    const date = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(released))
      .replace(/\s(?=г\.$)/, '&nbsp;'); // The Russian word for the year never stands alone on a line.
    parts.push(`Released <time datetime="${released}" translate="no">${date}</time>`);
  }
  return parts.length ? `<p class="facts">${parts.map((part) => `<span>${part}</span>`).join(' ')}</p>` : '';
}

// The colours these pages have and the site has none for: the shadow under the menu of the account's mark,
// and the dancer's teal, which stays whatever the accent is.
const OWN_COLOURS = {
  dark: { 'menu-shadow': 'rgba(0, 0, 0, 0.5)', dancer: '#7dd3c0' },
  light: { 'menu-shadow': 'rgba(18, 48, 42, 0.16)', dancer: '#0a735f' },
};

/** The site's colour blocks, each with these pages' own colours of its theme. */
function withOwnColours(theme) {
  return Object.entries(OWN_COLOURS).reduce((out, [scheme, colours]) => {
    const start = `color-scheme: ${scheme};`;
    if (out.split(start).length !== 2) throw new Error(`the theme has no block, or more than one, for ${scheme}`);
    const own = Object.entries(colours).map(([name, colour]) => `\n      --${name}: ${colour};`).join('');
    return out.replace(start, () => `${start}${own}`);
  }, theme);
}

// How wide a card's picture is, for the browser to pick a file by (the grids of LAYOUT).
const SIZES = {
  game: '(max-width: 640px) calc(50vw - 32px), (max-width: 900px) calc(50vw - 37px), (max-width: 1120px) calc(25vw - 32px), 249px',
  film: '(max-width: 640px) 120px, 240px',
};

/**
 * The finished <picture> of /projects as a card here frames it. /projects gives a phone its wide picture, and
 * a card here is tall at every width. A game without a tall picture keeps its own, cropped by the frame.
 */
export function fitPicture(picture, kind) {
  if (kind === 'game' && !picture.startsWith('<picture class="portrait">')) return picture;
  return picture
    .replace(/\s*<source media="[^"]*\(max-width: 640px\)"[^>]*>/g, '')
    .replace(/sizes="[^"]*"/g, `sizes="${SIZES[kind]}"`);
}

// What these pages have besides the rules of every page and of the bar. The words over the landscape are in
// --text. A card has no box: its picture, its words and one link over all of it.
const CSS = `
    .app-name { display: grid; place-items: center; flex: none; width: 44px; height: 44px; margin: 0 0 0 -6px; padding: 0; border: 0;
      background: none; cursor: pointer; touch-action: manipulation; }
    .app-name img { box-shadow: 0 0 0 0 var(--accent-soft); transition: box-shadow var(--md-duration-short3) var(--md-easing-standard); }
    .app-name:hover img { box-shadow: 0 0 0 4px var(--accent-soft); }
    .app-name:active img { box-shadow: 0 0 0 3px var(--dancer); }
    .app-name:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 6px; }
    /* The mark's box is there from the first paint, so the bar does not move when account.js draws in it. */
    /* Its menu, which account.js draws beside it, wears the page's colours too. */
    .mark { flex: none; width: 44px; height: 44px; margin: 0 -8px 0 auto; color: var(--text);
      --acct-menu-ground: var(--surface); --acct-menu-edge: var(--border); --acct-menu-ink: var(--text);
      --acct-menu-muted: var(--muted); --acct-menu-lit: var(--accent-soft); --acct-menu-shadow: var(--menu-shadow); }
    .hero { position: relative; margin-top: -68px; min-height: clamp(560px, 78vh, 720px); }
    .hero .wrap { position: relative; z-index: 1; padding-top: 104px; }
    .hero h1 { margin: 0; font-size: clamp(2.52rem, 6.14vw, 5.04rem); line-height: .95; }
    .hero .lead { margin: 18px 0 0; max-width: 28em; font-size: 1.15rem; line-height: 1.45; color: var(--text); }
    .cards { padding-block: 24px 72px; }
    .card, .card:hover, .card:focus-within { padding: 0; border: 0; border-radius: 0; background: none; transform: none; }
    .card .stretch::before { border-radius: 6px; }
    .project-media { flex: none; overflow: hidden; border-radius: 6px; background: var(--surface-2); line-height: 0; }
    .project-media picture { display: block; height: 100%; }
    .project-media img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .project-body { display: flex; flex-direction: column; min-width: 0; }
    .project-kicker { margin: 0 0 4px; font-size: .875rem; font-weight: 700; color: var(--accent); }
    .project-title { margin: 0 0 8px; line-height: 1.1; letter-spacing: -0.01em; font-weight: 800; overflow-wrap: break-word; }
    .project-desc { font-size: .93rem; line-height: 1.42; }
    .project-desc p { margin: 0; }
    /* A dot before every fact, and the one at the start of a line cut away, so that none is left hanging. */
    .facts { margin: 10px 0 0 -1em; clip-path: inset(0 0 0 1em); font-size: .8125rem; color: var(--muted); }
    .facts > span { position: relative; display: inline-block; padding-left: 1em; white-space: nowrap; }
    .facts > span::before { content: "·"; position: absolute; left: .3em; }
    .price { margin: 12px 0 0; font-size: .93rem; font-weight: 700; color: var(--text); }
    .card-links { margin-top: 8px; }
    .card-link { display: block; font-size: .93rem; font-weight: 700; color: var(--accent); }
    /* The arrow stays with the last word where a narrow card breaks the line. */
    .card-link .last { white-space: nowrap; }
    .card-link svg { width: 14px; height: 14px; margin-left: 2px; vertical-align: -.1em; }
    /* As tall as the price line it takes the place of, so that nothing below moves. */
    .yours { display: inline-block; padding: 0 10px; border: 1px solid var(--accent-border); border-radius: 999px;
      background: var(--accent-soft); color: var(--accent); font-size: .8125rem; line-height: 1.5;
      animation: yours var(--md-duration-short4) var(--md-easing-emphasized-decelerate); }
    @keyframes yours { from { opacity: 0; } }
    @media (prefers-reduced-motion: no-preference) {
      .project-media { transition: transform var(--md-duration-short4) var(--md-easing-standard); }
      .card:hover .project-media, .card:focus-within .project-media { transform: translateY(-6px); }
    }
    footer { padding-block: 8px 20px; }
    .legal { display: flex; flex-wrap: wrap; gap: 0 20px; }
    .legal a { display: inline-flex; align-items: center; min-height: 44px; color: var(--muted);
      transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .legal a:hover { color: var(--text); }
    @media (max-width: 640px) {
      /* The landscape stands below the words here, never behind them. */
      .hero { min-height: 0; padding-bottom: 330px; }
      .hero .wrap { padding-top: 88px; }
      .hero .lead { font-size: 1.04rem; }
    }
    /* The page's own font has no Cyrillic, and the face that stands in while it loads has no real bold. */
    :root:lang(ru) { --sans: "Alegreya Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    /* Other languages run longer: their lines may wrap, and their words break, where the English never needs to. */
    :root:not([lang="en"]) .facts > span { white-space: normal; }
    :root:not([lang="en"]) .project-body { overflow-wrap: break-word; hyphens: auto; }
    /* Titles stay English, so another language's rules must not divide them. */
    :root:not([lang="en"]) .project-title { hyphens: manual; }
    /* Korean breaks between its words, not within them. */
    :root:lang(ko) body { word-break: keep-all; }
    @media (max-width: 360px) {
      :root:not([lang="en"]) .app-bar .wrap { gap: 6px; }
      :root:not([lang="en"]) .app-bar ul a { padding: 0 8px; }
    }`;

// The games stand in a grid of tall pictures; a film's poster stands beside its words.
const LAYOUT = {
  games: `
    .project-list { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 30px 26px; }
    .project-media { width: 100%; aspect-ratio: 2 / 3; }
    .project-kicker { margin-top: 14px; }
    .project-title { margin-top: 14px; font-size: 1.32rem; }
    .project-kicker + .project-title { margin-top: 0; }
    @media (max-width: 900px) { .project-list { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 640px) { .project-list { gap: 28px 16px; } }`,
  films: `
    .project-list { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; }
    .card { flex-direction: row; align-items: flex-start; gap: 18px; }
    .project-media { width: 240px; aspect-ratio: 3 / 4; }
    .project-media img { object-position: center var(--focus, 50%); }
    .project-title { font-size: 1.64rem; }
    .film-notice { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 12px; color: var(--warning); font-size: .875rem; font-weight: 700; line-height: 1.4; }
    .film-notice svg { width: 16px; height: 16px; flex: none; margin-top: 1px; }
    @media (max-width: 900px) { .project-list { grid-template-columns: minmax(0, 1fr); } }
    @media (max-width: 640px) {
      .project-media { width: 120px; }
      .project-title { font-size: 1.15rem; }
    }`,
};

// Paper gets no landscape (SCENE_CSS), so the room it took goes too.
const PRINT = `
    @media print {
      canvas { display: none; }
      .hero { min-height: 0; margin-top: 0; padding-bottom: 0; }
      .hero .wrap { padding-top: 24px; }
      .card { break-inside: avoid; }
    }`;

/** `picture` is the project's finished <picture>, or nothing. The first card's is near the first screen. */
function card(project, copy, picture, first, lang) {
  const film = project.kind === 'film';
  // The frame that /projects gives a picture, with the finished one in the place of its plain <img>.
  const media = picture ? (film ? filmPoster : preview)(project, '        ')
    .replace(/(-->\n)[\s\S]*(\n\s*<!-- \/generated:)/, (_, open, close) => `${open}${first ? picture.replace(' loading="lazy"', '') : picture}${close}`) : '';
  const title = project.account === undefined ? null : titleOf(project.account, copy.name);
  // Every link of a page says the same words, so each takes its card's title into its name.
  const link = cardLink(project)
    .replace('<a ', `<a id="${project.slug}-link" aria-labelledby="${project.slug}-link ${project.slug}-title" `)
    .replace(/(\S+) (<svg[\s\S]*<\/svg>)/, '<span class="last">$1 $2</span>');
  const price = priceLine(title, copy);
  // front.js goes by this, for a card with a price.
  const paid = price === 'Free' ? '' : ` data-paid="${title.id}"`;
  const facts = factsLine(project, lang);
  // A price is marked off from the words around it, for a translation and for front.js.
  const shown = escapeHtml(price).replace(/\$[\d.]+/, '<span class="amount" translate="no">$&</span>');
  return `      <li class="card${media ? ' project-card' : ''}" id="${project.slug}"${paid}>
${media ? `${media}\n` : ''}        <div class="project-body">
${project.status === 'in-development' ? `          <p class="project-kicker">${escapeHtml(project.kicker)}</p>\n` : ''}          <h2 class="project-title" id="${project.slug}-title">${project.titleHtml}</h2>
${film ? `          <p class="film-notice">${WARNING_ICON}${escapeHtml(FILM_NOTICE)}</p>\n` : ''}          <div class="project-desc prose">
            <p>${escapeHtml(project.description)}</p>
          </div>
${facts ? `          ${facts}\n` : ''}          <p class="price">${shown}</p>
${link ? `          <div class="card-links">${link}</div>\n` : ''}        </div>
      </li>`;
}

/**
 * The page of `which` ('games' or 'films') for the copy of accounts it is used with. `projects` are those of
 * docs/, in their order; the page takes those of its kind. `pictures` has each one's finished <picture> by its
 * slug, `theme` the site's colour blocks, `scene` the address of the landscape's script and `analytics` the
 * visits scripts. Dates are written in `lang`.
 */
export function frontPage(which, { projects, copy, theme, pictures, scene, analytics = '', lang = 'en' }) {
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
    extraMeta: `  <script type="module" src="${own}front.js"></script>\n  <script type="module" src="${scene}"></script>\n`,
    extraCss: BAR_CSS + CSS + LAYOUT[which] + PRINT,
    compact: true,
    sky: true,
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
    theme: withOwnColours(theme),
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
    main: `  <main id="top" tabindex="-1">
    <header class="hero">
      <div class="scene" data-scene aria-hidden="true"></div>
      <div class="wrap">
        <h1 data-calm>${name}</h1>
        <p class="lead" data-calm>${lead}</p>
      </div>
    </header>
    <div class="wrap cards">
    <ul class="project-list" role="list">
${listed.map((project, i) => card(project, copy, pictures.get(project.slug), i === 0, lang)).join('\n')}
    </ul>
    </div>
    <template id="yours"><span class="yours">Yours</span></template>
  </main>`,
    analytics,
  });
}
