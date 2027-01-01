/**
 * page.mjs: the front page of games and films, store.csarko.sh. It wears the site's head, colours and type, under
 * a clear bar with the account's mark, has a section each for games and films with a landscape of its own (look/),
 * and ends with the account site's legal links. Everything but the landscapes is written at build time, so it is
 * whole without scripts and without the account site.
 */

import { BAR_CSS, cardLink, escapeHtml, FILM_NOTICE, filmPoster, preview, projectItem, standaloneShell, WARNING_ICON } from '../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { isOnSale, priceText, titleOf } from '../accounts/titles.mjs';

const SITE = 'https://csarko.sh/';

// The page's sections, in the order of the bar. `kind` is the projects a section lists, and `place` its
// landscape of look/.
export const PAGES = {
  games: { name: 'Games', lead: "Horror games to play in your browser, alone or with a friend.", kind: 'game', place: 'harbor' },
  films: { name: 'Films', lead: "Short horror films I've created with AI.", kind: 'film', place: 'drivein' },
};

// The page's own words.
export const STORE = {
  name: 'Games and films',
  title: 'Games and films by Cyrus Sarkosh',
  description: `${PAGES.games.lead} ${PAGES.films.lead}`,
};

/** What a card says its title costs; `title` is null for a project that names none. */
export function priceLine(title, copy) {
  if (!title || title.cents === null || !isOnSale(title, copy)) return 'Free';
  return `Free to start, ${priceText(title, true)} for all of it`;
}

// Keeps a number apart from the words around it, so that a translation leaves it as it is.
const number = (value) => `<span translate="no">${value}</span>`;

/** What a card's tags are: a game's genres, a film's own tags. */
const tagsOf = (project) => (project.kind === 'game' ? project.genres : project.tags) ?? [];

/**
 * The facts of a card, a line each, or nothing: when the project came out, its date written in `lang`, and
 * how long a game takes, about, or a film runs, exactly. Each label and each value is a whole text of its own.
 */
export function factLines({ released, playtime, runtime }, lang = 'en') {
  const lines = [];
  if (released) {
    const date = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(released))
      .replace(/\s(?=г\.$)/, '&nbsp;'); // The Russian word for the year never stands alone on a line.
    lines.push(['Release date:', `<time datetime="${released}" translate="no">${date}</time>`]);
  }
  if (playtime) lines.push(['Play time:', `~${number(playtime.join('-'))} min`]);
  if (runtime) lines.push(['Length:', number(runtime)]);
  return lines.length ? `<dl class="facts">${lines.map(([label, value]) => `<div><dt>${label}</dt> <dd>${value}</dd></div>`).join('')}</dl>` : '';
}

// The colours the page has and the site has none for: the shadow under the menu of the account's mark,
// the dancer's teal, which stays whatever the accent is, and the black below a game's cover.
const OWN_COLOURS = {
  dark: { 'menu-shadow': 'rgba(0, 0, 0, 0.5)', dancer: '#7dd3c0', 'cover-ground': '#050607' },
  light: { 'menu-shadow': 'rgba(18, 48, 42, 0.16)', dancer: '#0a735f', 'cover-ground': '#050607' },
};

/** The site's colour blocks, each with the page's own colours of its theme. */
function withOwnColours(theme) {
  return Object.entries(OWN_COLOURS).reduce((out, [scheme, colours]) => {
    // The light block says `only light`: a browser that darkens light pages by itself leaves this one alone.
    const start = `color-scheme: ${scheme === 'light' ? 'only light' : scheme};`;
    if (out.split(start).length !== 2) throw new Error(`the theme has no block, or more than one, for ${scheme}`);
    const own = Object.entries(colours).map(([name, colour]) => `\n      --${name}: ${colour};`).join('');
    return out.replace(start, () => `${start}${own}`);
  }, theme);
}

// How wide a card's picture is, for the browser to pick a file by (`.project-media`). A film's is wider than its
// frame, which cuts it at the sides.
const SIZES = { game: '(max-width: 640px) 128px, 212px', film: '(max-width: 640px) 170px, 310px' };

/**
 * A finished <picture> (fronts/pictures.json) as a card frames it. It gives a phone the wide picture, and a card
 * is tall at every width. A game without a tall picture keeps its own, cropped by the frame.
 */
export function fitPicture(picture, kind) {
  if (kind === 'game' && !picture.startsWith('<picture class="portrait">')) return picture;
  return picture
    .replace(/\s*<source media="[^"]*\(max-width: 640px\)"[^>]*>/g, '')
    .replace(/sizes="[^"]*"/g, `sizes="${SIZES[kind]}"`);
}

// What the page has besides the rules of every page and of the bar. The words over the landscape are in
// --text. A card is laid out as Steam's are (Cyrus, 2026-12-30): the tall picture at its left, the words, the tags
// and the facts beside it, and a darker foot with where to play it and the price. One link lies over all of it.
const CSS = `
    .app-name { display: grid; place-items: center; flex: none; width: 44px; height: 44px; margin: 0 0 0 -6px; padding: 0; border: 0;
      background: none; cursor: pointer; touch-action: manipulation; }
    .app-name img { box-shadow: 0 0 0 0 var(--accent-soft); transition: box-shadow var(--md-duration-short3) var(--md-easing-standard); }
    .app-name:hover img { box-shadow: 0 0 0 4px var(--accent-soft); }
    .app-name:active img { box-shadow: 0 0 0 3px var(--dancer); }
    .app-name:focus-visible { outline: 3px solid var(--text); outline-offset: 3px; border-radius: 6px; }
    /* The mark's box is there from the first paint, so the bar does not move when account.js draws in it. */
    /* Its menu, which account.js draws beside it, wears the page's colours too. */
    .mark { flex: none; width: 44px; height: 44px; margin: 0 -8px 0 auto; color: var(--text);
      --acct-menu-ground: var(--surface); --acct-menu-edge: var(--border); --acct-menu-ink: var(--text);
      --acct-menu-muted: var(--muted); --acct-menu-lit: var(--accent-soft); --acct-menu-shadow: var(--menu-shadow); }
    .hero { position: relative; margin-top: -68px; min-height: clamp(560px, 78vh, 720px); }
    .hero .wrap { position: relative; z-index: 1; padding-top: 104px; }
    .hero h2 { margin: 0; font-size: clamp(2.52rem, 6.14vw, 5.04rem); line-height: .95; font-weight: 900; letter-spacing: -0.02em; text-wrap: balance;
      overflow-wrap: anywhere; }
    .hero .lead { margin: 18px 0 0; max-width: 28em; font-size: 1.15rem; line-height: 1.45; color: var(--text); }
    .cards { padding-block: 24px 72px; }
    .project-list { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
    .card { flex-direction: row; padding: 0; overflow: hidden; border-radius: 6px; }
    .card .stretch::before { border-radius: 5px; }
    /* What the keyboard or a controller is on has to be seen from across a room: the ring goes around the whole card,
       in the colour of the words. pad.js gives a link an outline of its own where the browser shows none. */
    a:focus-visible, button:focus-visible { outline: 3px solid var(--text); }
    .card:has(.stretch:is(:focus-visible, [style*="outline"])) { outline: 4px solid var(--text); outline-offset: 3px; }
    .card .stretch:is(:focus-visible, [style*="outline"]) { outline: none !important; }
    .project-media { position: relative; flex: none; width: 212px; background: var(--surface-2); }
    /* The picture takes its own shape at least, and fills the card's height where the words are taller. */
    .project-media picture { display: block; aspect-ratio: var(--shape); }
    .project-media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .project-body { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .card-words { flex: 1; display: flex; flex-direction: column; gap: 12px; padding: 18px 20px 16px; }
    .card-words > * { margin: 0; }
    .project-kicker { font-size: .875rem; font-weight: 700; color: var(--accent); }
    .project-title { font-size: 1.42rem; line-height: 1.1; letter-spacing: -0.01em; font-weight: 800; overflow-wrap: break-word; }
    .project-desc { font-size: .93rem; line-height: 1.42; }
    .project-desc p { margin: 0; }
    .card-tags { display: flex; align-items: baseline; gap: 12px; }
    .tags-label, .facts dt { font-size: .75rem; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
    .tags-label { flex: none; hyphens: manual; }
    .card .tags { z-index: auto; gap: 5px; position: static; }
    .tags li { padding: 2px 9px; border: 0; border-radius: 3px; font-size: .8125rem; color: var(--text); }
    .facts { display: grid; gap: 3px; margin-top: auto; }
    .facts div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
    .facts dd { margin: 0; font-size: .875rem; font-weight: 700; color: var(--text); }
    .card-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 16px; min-height: 48px; padding: 8px 20px;
      background: var(--surface-2); }
    .price { margin: 0 0 0 auto; font-size: 1.04rem; font-weight: 700; color: var(--text); }
    .card-link { display: block; font-size: .93rem; font-weight: 700; color: var(--accent); }
    /* What is not out yet says so in a banner over the whole card (Cyrus, 2026-12-31). */
    .card.soon { padding-top: 44px; }
    .soon-banner { position: absolute; inset: 0 0 auto; display: grid; place-items: center; height: 44px; margin: 0; padding: 0 12px;
      background: var(--accent); color: var(--on-accent); font-size: 1.04rem; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    /* A card that leads nowhere yet does not lift under the pointer. */
    .card:not(:has(.stretch)):hover { border-color: var(--border); background: var(--surface); transform: none; }
    /* The arrow stays with the last word where a narrow card breaks the line. */
    .card-link .last { white-space: nowrap; }
    .card-link svg { width: 14px; height: 14px; margin-left: 2px; vertical-align: -.1em; }
    /* A price has a row of its own, and the pill that takes its place is as tall, so that nothing below moves. */
    .card[data-paid] .price { flex-basis: 100%; text-align: right; }
    .yours { display: inline-block; padding: 0 10px; border: 1px solid var(--accent-border); border-radius: 999px;
      background: var(--accent-soft); color: var(--accent); font-size: .8125rem; line-height: 1.5;
      animation: yours var(--md-duration-short4) var(--md-easing-emphasized-decelerate); }
    @keyframes yours { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .card:hover, .card:focus-within { transform: none; } }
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
      /* The picture has its tags and facts beside it, the words below them take the whole width, and the foot ends
         the card: its parts stand in one grid. */
      .card:has(.project-media) { display: grid; grid-template-columns: 128px minmax(0, 1fr); grid-template-rows: repeat(4, auto) 1fr repeat(3, auto); column-gap: 14px; }
      .card:has(.project-media) :is(.project-body, .card-words) { display: contents; }
      .project-media { width: 128px; grid-area: 1 / 1 / 6 / 2; }
      .card:has(.project-media) .card-words > * { grid-column: 2; margin: 14px 14px 0 0; }
      .card:has(.project-media) .film-notice { grid-area: 6 / 1 / 7 / 3; margin: 14px 14px 0; }
      .card:has(.project-media) .project-desc { grid-area: 7 / 1 / 8 / 3; margin: 14px; }
      .card:has(.project-media) .card-foot { grid-area: 8 / 1 / 9 / 3; }
      .card-foot { padding-inline: 14px; }
      .project-title { font-size: 1.15rem; }
      .tags-label { position: absolute; clip-path: inset(50%); }
      .facts { align-self: start; }
    }
    /* The page's own font has no Cyrillic, and the face that stands in while it loads has no real bold. */
    :root:lang(ru) { --sans: "Alegreya Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    /* Other languages run longer: their lines may wrap, and their words break, where the English never needs to. */
    :root:not([lang="en"]) .project-body { overflow-wrap: break-word; hyphens: auto; }
    /* Titles stay English, so another language's rules must not divide them. */
    :root:not([lang="en"]) .project-title { hyphens: manual; }
    /* Korean breaks between its words, not within them. */
    :root:lang(ko) body { word-break: keep-all; }
    @media (max-width: 360px) {
      :root:not([lang="en"]) .app-bar .wrap { gap: 6px; }
      :root:not([lang="en"]) .app-bar ul a { padding: 0 8px; }
    }`;

// A game's cover carries its title, so the heading is there for a screen reader alone. A film's poster has none.
// `on` is the section whose cards a layout is for.
const LAYOUT = {
  games: (on) => `
    /* Where the words are taller than a cover, the frame goes on in black below it, as Steam's does. */
    ${on}.project-media { --shape: 2 / 3; background: var(--cover-ground); }
    /* Only so tall that no letter of the cover's title is cut off at the sides. */
    ${on}.project-media img { max-height: 340px; }
    @media (max-width: 640px) { ${on}.project-media img { max-height: 205px; } }
    ${on}.project-media ~ .project-body .project-title { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
    @media (max-width: 1120px) { ${on}.project-list { grid-template-columns: minmax(0, 1fr); } }`,
  films: (on) => `
    ${on}.project-media { --shape: 3 / 4; }
    ${on}.project-media img { object-position: center var(--focus, 50%); }
    ${on}.film-notice { display: flex; align-items: flex-start; gap: 8px; color: var(--warning); font-size: .875rem; font-weight: 700; line-height: 1.4; }
    ${on}.film-notice svg { width: 16px; height: 16px; flex: none; margin-top: 1px; }
    @media (max-width: 1120px) { ${on}.project-list { grid-template-columns: minmax(0, 1fr); } }`,
};

// The bar that stays, the page's heading that is not seen, and the second landscape, which fades in from the
// cards above it.
const STORE_CSS = `
    /* The bar stays at the top of the window, bare over the landscape there, with a ground once the page is scrolled. */
    .app-bar { position: sticky; top: 0; z-index: 10; }
    .app-bar::before { content: ""; position: absolute; inset: 0; z-index: -1; border-bottom: 1px solid var(--border); background: var(--nav-bg);
      -webkit-backdrop-filter: saturate(140%) blur(12px); backdrop-filter: saturate(140%) blur(12px); opacity: 0;
      transition: opacity var(--md-duration-short4) var(--md-easing-standard); }
    .app-bar.stuck::before { opacity: 1; }
    /* Without scripts the page cannot tell whether it is scrolled, so the ground is always there. */
    @media (scripting: none) { .app-bar::before { opacity: 1; } }
    /* Until the page's script runs, or where it never comes, a browser that can tell by itself does. */
    @supports (animation-timeline: scroll()) {
      .app-bar:not(.ready)::before { animation: ground var(--md-easing-standard) both; animation-timeline: scroll(); animation-range: 0 1px; }
    }
    @keyframes ground { to { opacity: 1; } }
    /* The room for the bar above a place a link leads to is kept by what is under the bar. Kept by the whole page,
       it would also scroll the page for a link of the bar that the keyboard comes to. */
    html { scroll-padding-top: 0; }
    :is(main, footer), :is(main, footer) * { scroll-margin-top: 92px; }
    .app-bar ul a { transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .sr-only { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    #films .hero { margin-top: 0; }
    #films .scene { -webkit-mask-image: linear-gradient(transparent, var(--bg) 150px); mask-image: linear-gradient(transparent, var(--bg) 150px); }
    @media print {
      .app-bar { position: static; }
      .app-bar::before { display: none; }
    }`;

// Paper gets no landscape (SCENE_CSS), so the room it took goes too.
const PRINT = `
    @media print {
      canvas { display: none; }
      .hero { min-height: 0; margin-top: 0; padding-bottom: 0; }
      .hero .wrap { padding-top: 24px; }
      .card { break-inside: avoid; }
    }`;

/**
 * `picture` is the project's finished <picture>, or nothing. The first card's is near the first screen.
 */
function card(project, copy, picture, first, lang) {
  const film = project.kind === 'film';
  // The picture's frame, with the finished one in the place of its plain <img>.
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
  const facts = factLines(project, lang);
  const tags = tagsOf(project);
  // A price is marked off from the words around it, for a translation and for front.js.
  const shown = escapeHtml(price).replace(/\$[\d.]+/, '<span class="amount" translate="no">$&</span>');
  const soon = project.status === 'coming-soon';
  return `      <li class="card${media ? ' project-card' : ''}${soon ? ' soon' : ''}" id="${project.slug}"${paid}>
${soon ? '        <p class="soon-banner">Coming soon</p>\n' : ''}${media ? `${media}\n` : ''}        <div class="project-body">
          <div class="card-words">
${project.status === 'in-development' ? `            <p class="project-kicker">${escapeHtml(project.kicker)}</p>\n` : ''}            <h3 class="project-title" id="${project.slug}-title">${project.titleHtml}</h3>
${film ? `            <p class="film-notice">${WARNING_ICON}${escapeHtml(FILM_NOTICE)}</p>\n` : ''}            <div class="project-desc prose">
              <p>${escapeHtml(project.description)}</p>
            </div>
${tags.length ? `            <div class="card-tags"><span class="tags-label" id="${project.slug}-tags">Tags</span> <ul class="tags" role="list" aria-labelledby="${project.slug}-tags">${tags.map((tag) => `<li>${escapeHtml(tag)}</li>`).join('')}</ul></div>\n` : ''}${facts ? `            ${facts}\n` : ''}          </div>
          <div class="card-foot">
${link ? `            <div class="card-links">${link}</div>\n` : ''}            <p class="price">${shown}</p>
          </div>
        </div>
      </li>`;
}

/**
 * The page for the copy of accounts it is used with. `projects` are those of docs/, in their order. `pictures` has
 * each one's finished <picture> by its slug, `theme` the site's colour blocks, `scene` the addresses of the
 * landscapes' scripts, in the order of the sections, and `analytics` the visits scripts. Dates are written in `lang`.
 */
export function frontPage({ projects, copy, theme, pictures, scene, analytics = '', lang = 'en' }) {
  const url = `${copy.store}/`;
  const { name, title, description } = STORE;
  const sections = Object.entries(PAGES)
    .map(([id, page]) => ({ id, ...page, listed: projects.filter((project) => project.kind === page.kind) }));
  // A landscape with its heading, and the cards under it. `top` is the page's first section.
  const part = ({ id, name: heading, lead, place, listed }, top) => `    <header class="hero">
      <div class="scene" data-scene data-place="${place}" aria-hidden="true"></div>
      <div class="wrap">
        <h2 id="${id}-heading" data-calm>${heading}</h2>
        <p class="lead" data-calm>${lead}</p>
      </div>
    </header>
    <div class="wrap cards">
    <ul class="project-list" role="list">
${listed.map((project, i) => card(project, copy, pictures.get(project.slug), top && i === 0, lang)).join('\n')}
    </ul>
    </div>`;
  const lists = sections.map(({ listed }) => ({
    '@type': 'ItemList',
    itemListElement: listed.map((project, i) => ({ '@type': 'ListItem', position: i + 1, item: projectItem(project) })),
  }));
  return standaloneShell({
    title,
    ogTitle: title,
    description,
    canonical: url,
    // A second landscape is below the first screen: its script does not take the line from what is on it.
    extraMeta: ['/front.js', ...scene]
      .map((src, i) => `  <script type="module"${i > 1 ? ' fetchpriority="low"' : ''} src="${src}"></script>\n`).join(''),
    extraCss: BAR_CSS + CSS + STORE_CSS + sections.map(({ id }) => LAYOUT[id](`#${id} `)).join('') + PRINT,
    compact: true,
    sky: true,
    graph: [{
      '@type': 'CollectionPage',
      '@id': `${url}#page`,
      url,
      name,
      description,
      isPartOf: { '@type': 'WebSite', '@id': `${SITE}#website`, name: 'csarko.sh', url: SITE },
      mainEntity: lists,
    }],
    theme: withOwnColours(theme),
    name: 'csarko.sh',
    // front.js has him dance (dance/show.js).
    nameAction: 'csarko.sh: make the logo dance',
    logo: '/logo.svg',
    // A link leads to its section, and the page's script marks the one on screen; the first until then.
    links: sections.map(({ id, name: label }, i) => [label, `#${id}`, false, '', i === 0 && 'true']),
    barEnd: '<span class="mark" id="mark" data-title="store"></span>',
    footer: `<nav class="legal" aria-label="Legal and support">
        <a href="${copy.origin}/terms">Terms</a> <a href="${copy.origin}/privacy">Privacy</a>
        <a href="${copy.origin}/terms#support">Support</a>
      </nav>`,
    main: `  <main id="top" tabindex="-1">
    <h1 class="sr-only">${name}</h1>
${sections.map((section, i) => `    <section id="${section.id}" aria-labelledby="${section.id}-heading">
${part(section, i === 0)}
    </section>`).join('\n')}
    <template id="yours"><span class="yours">Yours</span></template>
  </main>`,
    analytics,
  });
}
