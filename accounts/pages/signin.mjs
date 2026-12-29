/** signin.mjs: the page that leads to Google. client/signin.js runs it. */

import { isOnSale, TITLES } from '../titles.mjs';
import {
  CODE_BLOCK, CODE_CSS, GOOGLE_BUTTON, accountPage, says, sentences, wasSold,
} from './shell.mjs';

const WAYS = `<div id="ways" class="stack">
<label class="check"><input id="keep" type="checkbox" /> Keep me signed in</label>
${GOOGLE_BUTTON}
</div>`;

const BY_EMAIL = `<form id="email-way" class="stack">
<label class="field" id="email-label" for="email-address">Your email address</label>
<input id="email-address" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254"
required />
<button class="btn quiet" id="send-code">Send me a code</button>
</form>`;

// Google signs nobody in inside another app's own browser.
export const ELSEWHERE = `<div id="elsewhere" class="stack" hidden>
<h2>Open this in Safari or Chrome</h2>
<p>Google does not sign people in inside other apps. Copy the address and open it there.</p>
<input id="address" type="text" readonly aria-label="The address to open" />
<button class="btn" id="copy" type="button">Copy the address</button>
${says('copy-says', { copied: 'Copied.', select: 'Copy the marked address above.' })}
</div>`;

const WHY = Object.entries(sentences('cancelled', 'late', 'down', 'refused'))
  .map(([why, words]) => `  <p data-say="${why}" hidden>${words}</p>`)
  .join('\n');

export function signinPage({ copy, theme, scripts, scene }) {
  const sells = TITLES.some((title) => isOnSale(title, copy));
  // A code goes only to who has bought something, so a copy that never sold anything asks for no address.
  const byEmail = TITLES.some((title) => wasSold(title, copy));
  return accountPage({
    title: 'Sign in',
    description: 'Sign in to your csarko.sh account, for the games and the films.',
    path: '/signin',
    noindex: true,
    copy,
    theme,
    scripts,
    scene,
    css: `${CODE_CSS}
    #email-way { margin-top: 20px; }`,
    // The words that the landscape keeps quiet around: data-calm.
    main: `<h1 data-calm>Sign in</h1>
<div data-calm="box">
<noscript><p>Signing in needs JavaScript.</p></noscript>
<p id="loading" hidden>One moment.</p>
<div id="ready" class="swap" hidden>
<div class="say first" id="why">
${WHY}
</div>
<p id="here" hidden>You're signed in here already. <a href="/">Open your account</a></p>
${WAYS}${byEmail ? `\n${BY_EMAIL}` : ''}
${CODE_BLOCK}
${ELSEWHERE}
${says('start-says', {
    'bad-address': 'That does not look like an email address. Please check it.',
    'codes-off': 'Codes by email are off for the moment.',
    ...sentences('cookies', 'slow-down', 'moment', 'trouble', 'other-account'),
  })}
<p class="fine group" id="no-google">No Google account?${sells ? ' Your first purchase makes your account.' : ''} The free parts need
none.</p>
</div>
</div>`,
  });
}
