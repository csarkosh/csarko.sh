/**
 * legal.mjs: /terms, /privacy and /refunds, from the texts in ../legal/. A text begins with its title and a line
 * {date: …}: the day it came into force, or "draft" until it is approved. A draft says so, and a search engine is
 * told to leave it out. What people agree to is the date in the terms, so TERMS_VERSION has to be the same.
 */

import { renderMarkdown } from '../../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { TERMS_VERSION } from '../copies.mjs';
import { START_ENDS_REFUND, SWITCHES, allCountries, mayHaveAccount } from '../countries.mjs';
import { accountPage } from './shell.mjs';

const DESCRIPTIONS = {
  terms: 'The terms for the games and films of csarko.sh and for the account: who can have one, what buying a title '
    + 'gives you, and where to get help.',
  privacy: 'What csarko.sh knows about you, why, for how long, who else gets it, and how to see it, delete it or '
    + 'switch it off.',
  refunds: 'How to get your money back for a game or film of csarko.sh: for any reason until you start the paid part, '
    + 'and later if something is wrong with it.',
};
export const LEGAL = Object.keys(DESCRIPTIONS);

const SUPPORT = '<a href="mailto:support@csarko.sh">support@csarko.sh</a>';
const DATE = /^\{date: (.*)\}\n/m;
const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

const CSS = `
    main > .fine { margin-bottom: 20px; }
    main h2 { margin: 48px 0 12px; font-size: 1.35rem; line-height: 1.25; letter-spacing: -0.02em; }
    main h3 { margin: 32px 0 8px; font-size: 1.05rem; line-height: 1.4; font-weight: 600; }
    main :is(h2, h3) { scroll-margin-top: 20px; text-wrap: balance; }
    main :is(ul, ol) { margin: 0 0 16px; padding-left: 22px; }
    main li { margin: 0 0 10px; color: var(--prose); text-wrap: pretty; overflow-wrap: anywhere; }
    main li::marker { color: var(--muted); }
    strong { font-weight: 600; color: var(--text); }
    main code { font-family: var(--mono); font-size: .9em; color: var(--text); white-space: nowrap; }
    /* The arrow stands in room of its own behind the link, or a line could break before it. */
    main a.external { padding-right: .8em; }
    main a.external::after { content: "\\2197"; content: "\\2197" / ""; position: absolute; margin-left: 2px;
      font-size: .72em; }
    .contents { margin: 24px 0 0; border: 1px solid var(--border-strong); border-radius: var(--radius);
      background: var(--surface); }
    .contents summary { display: flex; align-items: center; justify-content: space-between; min-height: 48px;
      padding: 0 16px; border-radius: inherit; font-weight: 600; cursor: pointer; }
    .contents summary::-webkit-details-marker { display: none; }
    .contents summary::after { content: ""; width: 8px; height: 8px; margin: -4px 4px 0 0; border: solid var(--muted);
      border-width: 0 2px 2px 0; transform: rotate(45deg);
      transition: transform var(--md-duration-short4) var(--md-easing-standard); }
    .contents[open] summary::after { transform: translateY(4px) rotate(225deg); }
    .contents summary:focus-visible, .scroll:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .contents ul { margin: 0; padding: 0 16px 10px; list-style: none; }
    .contents li { margin: 0; }
    .contents a { display: flex; align-items: center; min-height: 44px; }
    .scroll { margin: 0 0 16px; border: 1px solid var(--border-strong); border-radius: var(--radius);
      background: var(--surface); overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 15px; line-height: 1.5; }
    th, td { padding: 12px 14px; text-align: left; vertical-align: top; color: var(--prose); }
    th { font-size: 14px; font-weight: 600; color: var(--text); }
    td { border-top: 1px solid var(--border); }
    blockquote { margin: 0; padding: 20px 20px 4px; border: 1px solid var(--border-strong);
      border-radius: var(--radius); background: var(--surface); }
    /* On a phone each row is a block of its own, or three columns would leave a word or two to a line. */
    @media (max-width: 480px) {
      thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      table, tbody, tr, td { display: block; }
      tr + tr { border-top: 1px solid var(--border); }
      tr { padding: 12px 14px; }
      td { padding: 0; border: 0; }
      td + td { margin-top: 6px; }
      td:first-child { color: var(--text); font-weight: 600; }
    }`;

/** The day a text came into force, as it is written, or "draft". */
function dateOf(text, file) {
  const date = DATE.exec(text)?.[1];
  const day = /^\d{4}-\d\d-\d\d$/.test(date) && new Date(`${date}T00:00:00Z`);
  if (date !== 'draft' && !(day && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date))) {
    throw new Error(`${file} needs a line {date: draft}, or one with a day such as {date: 2027-01-31}`);
  }
  return date;
}

const since = (date) => (date === 'draft'
  ? '<p class="fine" data-draft>Draft, not in force yet.</p>'
  : `<p class="fine">In force since <time datetime="${date}">${DAY.format(new Date(`${date}T00:00:00Z`))}</time>.</p>`);

/** Countries by the names the forms use, in the order of those names. */
function named(codes) {
  const names = new Intl.DisplayNames('en', { type: 'region' });
  return [...codes].map((code) => names.of(code)).sort((a, b) => a.localeCompare(b, 'en'));
}

function contents(sections) {
  const lines = sections.map(({ id, text }) => `<li><a href="#${id}">${text}</a></li>`).join('\n');
  return `<details class="contents">
<summary>On this page</summary>
<nav aria-label="On this page"><ul>
${lines}
</ul></nav>
</details>\n`;
}

function article(text, file, date) {
  const { title, html, rail } = renderMarkdown(text.replace(DATE, ''), file);
  // Those that are open for accounts while no switch closes one.
  const open = named(allCountries().filter((code) => mayHaveAccount(code, SWITCHES)));
  const starting = named(START_ENDS_REFUND);
  const body = html
    .replace(/<div class="section-head">([\s\S]*?)<\/div>/g, '$1')
    .replace(/<a class="anchor" href="#[^"]*">([\s\S]*?)<\/a>/g, '$1')
    .replaceAll('{support}', SUPPORT)
    .replaceAll('{countries}', open.join(', '))
    .replaceAll('{number of countries}', open.length)
    .replaceAll('{countries where starting counts}', starting.join(', '))
    .replaceAll('{number of countries where starting counts}', starting.length);
  const left = /\{[^}]*\}/.exec(body);
  if (left) throw new Error(`${file}: nothing is known by the name ${left[0]}`);
  const first = body.indexOf('<h2');
  return {
    title,
    main: `<h1>${title}</h1>
${since(date)}
${body.slice(0, first)}${rail.length > 8 ? contents(rail) : ''}${body.slice(first)}`,
  };
}

/** A page for each name, as { name, html }. `texts` holds each one's Markdown by its name. */
export function legalPages({ copy, theme, texts, scripts, version = TERMS_VERSION }) {
  return LEGAL.map((name) => {
    const file = `accounts/legal/${name}.md`;
    const date = dateOf(texts[name], file);
    if (name === 'terms' && date !== version) {
      throw new Error(`${file} is dated ${date}, but TERMS_VERSION in accounts/copies.mjs says ${version}`);
    }
    const { title, main } = article(texts[name], file, date);
    return {
      name,
      html: accountPage({
        title,
        description: DESCRIPTIONS[name],
        path: `/${name}`,
        noindex: date === 'draft',
        copy,
        theme,
        scripts,
        main,
        controls: false,
        css: CSS,
      }),
    };
  });
}
