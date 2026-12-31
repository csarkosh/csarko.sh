/**
 * shell.mjs: what every page of the account site wears: the site's head, colours and type, the bar with
 * the site's logo, the legal links at the foot and the look of the controls; and the words that more
 * than one page says. All words stand in the pages, hidden until they hold: a script picks among them and
 * writes none of its own.
 */

import { BAR_CSS, standaloneShell } from '../../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { allCountries } from '../countries.mjs';
import { isOnSale } from '../titles.mjs';

const SITE = 'https://csarko.sh/';

const FOOTER = `<nav class="legal" aria-label="Legal and support">
        <a href="/terms">Terms</a> <a href="/privacy">Privacy</a>
        <a href="/terms#support">Support</a>
      </nav>`;

// Whether a copy sells the title or has sold it, which keeps its buy page. Not in titles.mjs: a browser asks nothing
// of it, and that file is on every page.
export const wasSold = (title, copy) => isOnSale(title, copy) || title.offSale.includes(copy.name);

// What a script may have to say, by the name it is called by. The numbers, titles and links that it fills in
// have a place of their own in the page.
export const SENTENCES = {
  cancelled: 'Nothing happened. You can try again.',
  late: 'That took too long. Please sign in again.',
  down: "Signing in isn't working right now. Try again in a minute.",
  refused: "That didn't work. Please sign in again.",
  'slow-down': 'Too many tries from this network. Wait a minute, or an hour if that does not help.',
  cookies: 'Signing in and buying need cookies. Allow them for csarko.sh and try again.',
  trouble: 'Something is not working here right now. Try again in a minute.',
  closed: "Accounts aren't open in your country yet. The free parts work everywhere.",
  'other-account': 'That is a different account. Nothing was changed.',
  moment: 'One moment.',
  'other-tab': 'Finish signing in in the other tab.',
  blocked: 'Your browser blocked the new tab. Allow it and try again.',
  'blocked-email': 'Your browser blocked the new tab. Allow it and try again, or use your email address.',
};

// Last in a page that is nothing without its scripts. CSS alone shows it, for where one of them never arrives:
// page.js hides it at once.
const STUCK = '\n<p id="stuck">This is taking too long. Load the page again.</p>';

export const RECORD = 'Keep a record on my account of what I play and watch here, to make the next ones better';

// `link` is what else the link needs, such as a tab of its own.
export const counted = (link) => (
  `Visits and plays are also counted without your account. See <a href="/privacy"${link}>Privacy</a>.`
);

/** A place for what a script has to say: `words` maps each name to its sentence, all of them hidden. */
export const says = (id, words) => `<div class="say" id="${id}" role="status">
${Object.entries(words).map(([name, sentence]) => `  <p data-say="${name}" hidden>${sentence}</p>`).join('\n')}
</div>`;

/** Those of the sentences above that a place needs. */
export const sentences = (...names) => Object.fromEntries(names.map((name) => [name, SENTENCES[name]]));

/**
 * Where somebody lives, their age and the terms, and the record: what a form that makes an account asks.
 * client/form.js runs it. `away` is what a link in it needs, so that the form stays.
 */
export const formFields = (away) => `<label class="field" for="country">Where do you live?</label>
<span class="select"><select id="country" name="country" autocomplete="country" required>
<option value="">Choose a country</option>
${countryOptions()}
</select></span>
${says('country-says', sentences('closed'))}
<label class="check"><input id="agreed" name="agreed" type="checkbox" required />
<span>I am 18 or older and I agree to the <a href="/terms"${away}>Terms</a></span></label>
<label class="switch-row swap" id="record-switch" hidden><span>${RECORD}</span>
<input class="switch" id="record" type="checkbox" role="switch" checked /></label>
<fieldset class="swap" id="record-ask" hidden>
<legend>${RECORD}?</legend>
<div class="choices">
<label class="choice"><input type="radio" name="record" value="yes" /> Yes</label>
<label class="choice"><input type="radio" name="record" value="no" /> No thanks</label>
</div>
</fieldset>
<p class="fine">${counted(away)}</p>`;

/** One state of a page. A script shows one at a time and moves to its heading. */
export const view = (name, heading, body, { shown = false } = {}) => `
<section data-view="${name}"${shown ? '' : ' hidden'}>
<h1 tabindex="-1">${heading}</h1>
${body}
</section>`;

const CODE_SENT = 'If something here was bought with this address, a code is on its way.';

/** The field for a code by email, and what stands by it, under `said`. client/code.js runs it. */
export const codeBlock = (said, back = 'Change the address') => `<div id="code-block" class="stack" hidden>
<p>${said}</p>
<p><b id="code-address"></b></p>
${says('mail-says', {
    back: 'This address takes no mail. Please check the spelling.',
    nothing: 'Nothing after a minute? Look in spam, check the address, or ask again. Still nothing? Write to '
      + 'support@csarko.sh.',
  })}
<form id="code-form" class="stack">
<label class="field" for="code">Code from the mail</label>
<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required />
<button class="btn" id="code-send">Sign in</button>
${says('code-says', {
    code: 'That is not the code. Please check it.',
    late: 'That code does not work any more. Ask again.',
    'codes-off': 'Codes by email are off for the moment.',
    ...sentences('cookies', 'slow-down', 'moment', 'trouble'),
  })}
</form>
<div class="links">
<button class="text" id="code-again" type="button">Ask again</button>
<button class="text" id="code-change" type="button">${back}</button>
</div>
</div>`;

export const CODE_BLOCK = codeBlock(`${CODE_SENT} Bought it with Google? Go back and use Google.`, 'Go back');
/** On a page that has no Google button. */
export const CODE_BLOCK_ALONE = codeBlock(CODE_SENT);

/** The look of the fields that a code needs, for the pages that have them. */
export const CODE_CSS = `
    #code, input[type="email"] { width: 100%; height: 48px; margin: 0; padding: 0 14px; border: 1px solid var(--faint);
      border-radius: 12px; background: var(--surface); font-size: 1rem; }
    #code-address { overflow-wrap: anywhere; }`;

export const GOOGLE_BUTTON = '<button class="google" id="google" type="button"><span class="google-logo"></span>'
  + 'Continue with Google</button>';

/**
 * Every country, written here and not by the browser: one with other names for countries, or more of them,
 * would offer some that the service refuses. `lang` is the page's, and names and order go by it.
 */
export function countryOptions(lang = 'en') {
  const names = new Intl.DisplayNames(lang, { type: 'region' });
  return allCountries()
    // No page has an em-dash, and one language writes a country's name with one: the shorter dash stands for it.
    .map((code) => ({ code, name: names.of(code).replaceAll('\u2014', '\u2013') }))
    .sort((a, b) => a.name.localeCompare(b.name, lang))
    .map(({ code, name }) => `<option value="${code}">${name.replaceAll('&', '&amp;')}</option>`)
    .join('\n');
}

// Google's colours for its button, from its branding guidelines. The picture is Google's own file.
const GOOGLE = {
  dark: ['#131314', '#8e918f', '#e3e3e3'],
  light: ['#ffffff', '#747775', '#1f1f1f'],
};

/** The site's colours, with those of Google's button. `logos` has the address of its picture for each theme. */
export function withGoogle(theme, logos) {
  return Object.entries(GOOGLE).reduce((out, [scheme, [fill, line, text]]) => {
    const start = `color-scheme: ${scheme === 'light' ? 'only light' : scheme};`;
    if (out.split(start).length !== 2) throw new Error(`the theme has no block, or more than one, for ${scheme}`);
    return out.replace(start, `${start}
      --google-fill: ${fill}; --google-line: ${line}; --google-text: ${text}; --google-logo: url("${logos[scheme]}");`);
  }, theme);
}

// What every page wears.
const CSS = `${BAR_CSS}
    [hidden] { display: none !important; }
    /* The footer stays at the bottom, so that it does not jump when a script shows a state. */
    body { display: grid; grid-template: auto 1fr auto / minmax(0, 1fr); min-height: 100vh; min-height: 100svh; }
    /* The bar is as wide as on the other sites, the column of a page is not. */
    main.wrap, footer .wrap { width: 100%; max-width: 560px; }
    /* As large as a finger needs, with the logo still at the edge of the column. */
    .app-name { display: inline-grid; flex: none; place-items: center; width: 44px; height: 44px; margin-inline: -5px;
      border-radius: 9px; }
    /* Always there, or the bar would move: hidden until client/bar.js finds somebody signed in. */
    .me { display: grid; place-items: center; width: 44px; height: 44px; margin: 0 -8px 0 auto; color: var(--text);
      visibility: hidden; opacity: 0; transition: opacity var(--md-duration-short4) var(--md-easing-standard),
      visibility var(--md-duration-short4) var(--md-easing-standard); }
    .me.on { visibility: visible; opacity: 1; }
    .me:focus-visible { border-radius: 50%; }
    .me svg { grid-area: 1 / 1; border-radius: 50%;
      animation: appear var(--md-duration-short4) var(--md-easing-emphasized-decelerate);
      transition: transform var(--md-duration-short3) var(--md-easing-standard); }
    .me .gone { animation: leave var(--md-duration-short3) var(--md-easing-emphasized-accelerate) forwards; }
    .me:hover svg { transform: scale(1.08); }
    @keyframes appear { from { opacity: 0; } }
    @keyframes leave { to { opacity: 0; } }
    main { padding-block: 40px 56px; }
    footer { padding-block: 8px 20px; }
    .legal { display: flex; flex-wrap: wrap; gap: 0 20px; }
    .legal a { display: inline-flex; align-items: center; min-height: 44px; color: var(--muted);
      transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .legal a:hover { color: var(--text); }

    /* The page's own font has no Cyrillic, and the face that stands in while it loads has no real bold. */
    :root:lang(ru) { --sans: "Alegreya Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    /* Korean breaks between its words, not within them. */
    :root:lang(ko) body { word-break: keep-all; }
    h1 { font-size: clamp(2.1rem, 6vw, 2.7rem); line-height: 1.02; letter-spacing: -0.02em; font-weight: 900;
      margin: 0 0 20px; }
    h1:focus-visible, h2:focus-visible, .group:focus-visible { outline: none; }
    h2 { font-size: 1.15rem; line-height: 1.3; font-weight: 800; margin: 0 0 8px; }
    p { margin: 0 0 16px; color: var(--prose); text-wrap: pretty; overflow-wrap: anywhere; }
    b { font-weight: 700; color: var(--text); }
    .lead { margin: 0 0 24px; font-size: inherit; color: var(--prose); }
    .fine { font-size: .875rem; line-height: 1.6; color: var(--muted); }
    main :is(p, li, td, label) a { color: var(--accent); text-decoration: underline;
      text-decoration-color: var(--accent-underline); text-underline-offset: 3px;
      transition: text-decoration-color var(--md-duration-short3) var(--md-easing-standard); }
    main :is(p, li, td, label) a:hover { text-decoration-color: var(--accent); }

    @media (max-width: 640px) {
      .wrap { padding-inline: 20px; }
    }
    @media (max-width: 480px) {
      main { padding-block: 28px 48px; }
    }`;

// What a page with a landscape wears besides. The scene is behind all of it, from the top of the bar, and the page's
// words stand in a column at its left. Only the heading stands on the picture itself: the far hills are light after
// sunset and reach up behind the rest, which therefore has a ground of its own.
const SCENE_PAGE_CSS = `
    .hero { position: relative; align-self: start; margin-top: -68px;
      min-height: clamp(620px, 100svh - 72px, 860px); }
    .hero main.wrap { position: relative; z-index: 1; max-width: 1120px; padding-block: 84px 8px; }
    .hero main > * { max-width: 400px; }
    .hero h1 { font-size: clamp(2.5rem, 6.1vw, 5rem); line-height: .95; margin-bottom: 20px; }
    .hero :is(#ready, #loading, #stuck, noscript p) { padding: 20px 24px; border-radius: var(--radius);
      background: var(--surface); }
    .hero noscript p { margin: 0; }
    /* The form's room is kept before its script shows it, or a low window would grow as it comes. */
    .hero [data-calm="box"]:has(#email-way) { min-height: 29.25rem; }
    /* It waits unseen for ten seconds and takes no height meanwhile, or the landscape would jump as it goes. It comes
       where the form would be, so it goes back up over the room kept for that. */
    .hero #stuck { position: absolute; }
    .hero [data-calm="box"]:has(#email-way) ~ #stuck { margin-top: -29.25rem; }
    /* Room at the top only for what is said there. */
    .hero .first:not(:has([data-say]:not([hidden]))) { margin: 0; }
    .scened footer { border: 0; }
    .scened footer .wrap { max-width: 1120px; }
    /* On a phone the words take the width, and the landscape has room of its own under them. */
    @media (max-width: 640px) {
      .hero { min-height: 0; padding-bottom: 330px; }
      .hero main > * { max-width: none; }
      .hero main > #stuck { max-width: calc(100% - 40px); }
      .hero :is(#ready, #loading, #stuck, noscript p) { padding: 16px; }
      .hero [data-calm="box"] { min-height: 19rem; }
      .hero [data-calm="box"] ~ #stuck { margin-top: -19rem; }
      .hero [data-calm="box"]:has(#email-way) { min-height: 30.5rem; }
      .hero [data-calm="box"]:has(#email-way) ~ #stuck { margin-top: -30.5rem; }
    }`;

// What a page of the window wears besides. The window around it gives it the frame and the X in its corner, so it
// has no bar, no foot and no height of its own, its ground is the window's and its heading leaves room for the X.
const SLIM_CSS = `
    html { scroll-padding-top: 0; }
    html, body { background: var(--surface); overscroll-behavior: contain; }
    body { display: flow-root; min-height: 0; }
    main.wrap { max-width: none; padding: 18px 20px 20px; }
    h1 { margin-bottom: 20px; padding-right: 48px; font-size: 1.9rem; }
    [data-view="loading"] { min-height: 0; }`;

// And what a page with states or controls wears besides.
const CONTROLS = `
    .number { font-family: var(--mono); font-size: .95em; white-space: nowrap; user-select: all;
      -webkit-user-select: all; }

    /* As tall as the profile that follows it, or the footer would leave and come back. */
    [data-view="loading"] { min-height: 100vh; min-height: 100svh; }
    [data-view], [data-panel], [data-say], .swap {
      animation: appear var(--md-duration-short4) var(--md-easing-emphasized-decelerate); }
    /* change() in client/page.js: what goes fades out, what comes fades in after it, and what that moves glides. */
    main > *, .group, .group > *, .stack > *, footer { view-transition-name: match-element; }
    ::view-transition { pointer-events: none; }
    ::view-transition-group(*) { animation-duration: var(--md-duration-medium2);
      animation-timing-function: var(--md-easing-standard); }
    ::view-transition-old(*), ::view-transition-new(*) { animation-duration: var(--md-duration-short4);
      animation-timing-function: var(--md-easing-standard); }
    ::view-transition-old(*):only-child { animation-duration: var(--md-duration-short2);
      animation-timing-function: var(--md-easing-emphasized-accelerate); }
    ::view-transition-new(*):only-child { animation-delay: var(--md-duration-short2);
      animation-timing-function: var(--md-easing-emphasized-decelerate); }
    /* Room for one line, so that most of what is said moves nothing. */
    .say { min-height: 1.625rem; margin: 12px 0 0; }
    .say p { margin: 0; color: var(--text); font-size: .9375rem; line-height: 1.625rem; }
    .first { min-height: 0; margin: 0 0 20px; }

    button, input, select { font: inherit; color: inherit; }
    button { cursor: pointer; }
    button:disabled, [aria-disabled="true"], [data-held], main[data-slow] :is(button, .switch) { cursor: default;
      opacity: .55; }
    button:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--text);
      outline-offset: 3px; }
    .btn { display: block; width: 100%; min-height: 48px; margin: 0; padding: 11px 16px; border: 1px solid transparent;
      border-radius: 12px; background: var(--accent); color: var(--on-accent); font-size: 1rem; font-weight: 700;
      line-height: 1.5rem; text-align: center;
      transition: background-color var(--md-duration-short3) var(--md-easing-standard),
        border-color var(--md-duration-short3) var(--md-easing-standard),
        opacity var(--md-duration-short3) var(--md-easing-standard); }
    .btn:hover:not(:disabled) { background: var(--accent-hover); }
    .btn.quiet { border-color: var(--faint); background: none; color: var(--text); }
    .btn.quiet:hover:not(:disabled) { border-color: var(--text); background: var(--accent-tint); }
    .btn + .btn { margin-top: 10px; }
    .choices .btn { margin: 0; }
    .text { min-height: 44px; margin: 0; padding: 0; border: 0; background: none; color: var(--text); font-size: .9375rem;
      text-align: left; text-decoration: underline; text-decoration-color: var(--faint); text-underline-offset: 4px;
      transition: text-decoration-color var(--md-duration-short3) var(--md-easing-standard),
        opacity var(--md-duration-short3) var(--md-easing-standard); }
    .text:hover:not(:disabled) { text-decoration-color: var(--text); }
    .google { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; min-height: 48px;
      padding: 0 12px; border: 1px solid var(--google-line); border-radius: 12px; background: var(--google-fill);
      color: var(--google-text); font: 500 .875rem/1.25rem "Google Sans", Roboto, var(--sans);
      transition: opacity var(--md-duration-short3) var(--md-easing-standard); }
    .google-logo { flex: none; width: 20px; height: 20px; background: var(--google-logo) center / 40px 40px no-repeat; }

    .field { display: block; margin: 0 0 8px; font-weight: 700; }
    .select { position: relative; display: block; }
    .select::after { content: ""; position: absolute; right: 18px; top: 50%; width: 8px; height: 8px;
      border: solid var(--muted); border-width: 0 2px 2px 0; transform: translateY(-70%) rotate(45deg);
      pointer-events: none; }
    select, input[readonly] { width: 100%; height: 48px; margin: 0; padding: 0 14px; border: 1px solid var(--faint);
      border-radius: 12px; background: var(--surface); font-size: 1rem; }
    select { appearance: none; -webkit-appearance: none; padding-right: 40px; text-overflow: ellipsis; cursor: pointer;
      }
    option { background: var(--surface); color: var(--text); }
    .check { display: flex; align-items: center; gap: 12px; min-height: 44px; cursor: pointer; }
    .check input, .choice input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--accent);
      cursor: inherit; }
    /* A browser's own empty box is a grey square in the dark theme, which looks switched off for good. */
    .check input { appearance: none; -webkit-appearance: none; display: grid; place-content: center;
      border: 2px solid var(--faint); border-radius: 4px; }
    .check input:checked { border-color: var(--accent); background: var(--accent); }
    .check input:checked::before { content: ""; width: 5px; height: 10px; margin-top: -2px;
      border: solid var(--on-accent); border-width: 0 2px 2px 0; transform: rotate(45deg); }
    fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
    legend { padding: 0; }
    .choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
    .choice { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 0 14px;
      border: 1px solid var(--faint); border-radius: 12px; cursor: pointer;
      transition: border-color var(--md-duration-short3) var(--md-easing-standard),
      background-color var(--md-duration-short3) var(--md-easing-standard); }
    .choice:has(:checked) { border-color: var(--accent); background: var(--accent-soft); }
    .switch-row { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 44px;
      cursor: pointer; }
    .switch { appearance: none; -webkit-appearance: none; position: relative; flex: none; width: 52px; height: 32px;
      margin: 0; border: 2px solid var(--faint); border-radius: 16px; background: var(--surface-2); cursor: inherit;
      transition: background-color var(--md-duration-short4) var(--md-easing-standard),
      border-color var(--md-duration-short4) var(--md-easing-standard); }
    .switch::before { content: ""; position: absolute; left: 6px; top: 6px; width: 16px; height: 16px;
      border-radius: 50%; background: var(--faint);
      transition: transform var(--md-duration-short4) var(--md-easing-standard),
      background-color var(--md-duration-short4) var(--md-easing-standard); }
    .switch:checked { border-color: var(--accent); background: var(--accent); }
    .switch:checked::before { background: var(--on-accent); transform: translateX(20px) scale(1.4); }
    .stack > * + * { margin-top: 20px; }
    .stack > .field + *, .stack > .select + .say, .stack > .btn + .say { margin-top: 8px; }
    .stack > .say + * { margin-top: 8px; }
    .near { margin-top: 12px; }

    .group { padding-block: 24px; border-top: 1px solid var(--border); }
    .group:last-child { padding-bottom: 0; }
    .group p:last-child { margin-bottom: 0; }
    .group .say { margin-top: 6px; margin-bottom: -10px; }
    .btn + .group { margin-top: 32px; }
    .stack + .group, .say + .group { margin-top: 12px; }
    .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 16px;
      min-height: 44px; padding-block: 6px; line-height: 1.5; }
    .rows { margin: 0; }
    .row dt, .row label { color: var(--muted); }
    .row dd { margin: 0; overflow-wrap: anywhere; }
    .pair { display: flex; flex-wrap: wrap; gap: 10px; flex: 0 1 300px; min-width: 0; }
    .pair .select { flex: 1 1 120px; min-width: 0; }
    .pair .btn { flex: 0 1 auto; width: auto; }
    .links { display: flex; flex-wrap: wrap; gap: 0 20px; }
    /* Other languages have longer words than English: one that is wider than its place breaks, where it would
       otherwise widen the page. */
    h1, h2, h3, .btn, .google, .text, .links a, .check, .choice, .switch-row > :first-child, .row dt, .row label, .field, summary {
      min-width: 0; overflow-wrap: anywhere; }
    [data-panel] { margin-top: 16px; padding: 20px; border: 1px solid var(--border-strong);
      border-radius: var(--radius); background: var(--surface); }

    /* Neither seen nor read out for ten seconds. Longhands, as this is a wait and no motion that a token times. */
    #stuck { visibility: hidden; animation-name: stuck; animation-delay: 10s; animation-fill-mode: forwards; }
    @keyframes stuck { to { visibility: visible; } }

    @media (max-width: 480px) {
      .row dt, .row label { flex-basis: 100%; font-size: .875rem; }
      .row label { margin-bottom: 6px; }
      .pair { flex-basis: 100%; }
    }
    /* A browser's own high-contrast colours paint over ours: there the switch is a plain checkbox again. */
    @media (forced-colors: active) {
      .switch { appearance: auto; -webkit-appearance: auto; width: 24px; height: 24px; }
      .switch::before { content: none; }
      .check input { appearance: auto; -webkit-appearance: auto; }
      .check input::before { content: none; }
    }`;

/**
 * A page. `path` is null for the one that answers a missing address. `scripts` holds the page's own script
 * and then every file that one loads, each as its address. `controls` is false for a page that is only read,
 * `waits` for one that lacks nothing but the circle in its bar without its scripts, and `css` is what this page
 * alone needs. `scene` is the address of the script that draws a landscape behind the page, for a page that has one.
 * `slim` is for a page of the window, under /w: the same page without what stands around it.
 */
export function accountPage({
  title, description, path, noindex = false, copy, theme, main, scripts = [], head = '', controls = true,
  waits = controls, css = '', scene = null, slim = false,
}) {
  const canonical = path === null || slim ? null : `${copy.origin}${path}`;
  const hiddenFromSearch = noindex || slim || copy.name === 'test';
  const [own, ...loaded] = scripts;
  const stuck = own && waits;
  const current = path === '/' ? ' aria-current="page"' : '';
  const lines = [
    hiddenFromSearch && '<meta name="robots" content="noindex" />',
    ...loaded.map((file) => `<link rel="modulepreload" href="${file}" />`),
    own && `<script type="module" src="${own}"></script>`,
    scene && `<script type="module" src="${scene}"></script>`,
    stuck && '<noscript><style>#stuck { display: none; }</style></noscript>',
    head,
  ].filter(Boolean);
  const column = `  <main id="top" class="wrap" tabindex="-1" data-copy="${copy.name}"${slim ? ' data-slim' : ''}>
${main}${stuck ? STUCK : ''}
  </main>`;
  const landscape = `  <div class="hero">
  <div class="scene" data-scene aria-hidden="true"></div>
${column}
  </div>`;
  return standaloneShell({
    title: `${title} · csarko.sh`,
    ogTitle: title,
    description,
    canonical,
    extraMeta: lines.map((line) => `  ${line}\n`).join(''),
    extraCss: CSS + (controls ? CONTROLS : '') + css + (scene ? SCENE_PAGE_CSS : '') + (slim ? SLIM_CSS : ''),
    graph: hiddenFromSearch ? null : [{
      '@type': 'WebPage', '@id': canonical, url: canonical, name: title, description, inLanguage: 'en',
      isPartOf: { '@type': 'WebSite', '@id': `${SITE}#website`, name: 'csarko.sh', url: SITE },
    }],
    theme,
    name: 'csarko.sh',
    nameHref: SITE,
    logo: '/logo.svg',
    links: [['Games', `${copy.store}/#games`], ['Films', `${copy.store}/#films`]],
    barEnd: `<a class="me" id="me" href="/" aria-label="Your account" title="Your account"${current}></a>`,
    footer: FOOTER,
    main: scene ? landscape : column,
    bodyClass: scene ? 'scened' : '',
    sky: Boolean(scene),
    bare: slim,
  });
}
