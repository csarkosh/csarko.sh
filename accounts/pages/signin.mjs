/** signin.mjs: the page that leads to Google. client/signin.js runs it. */

import { isOnSale, TITLES } from '../titles.mjs';
import { GOOGLE_BUTTON, accountPage, says, sentences } from './shell.mjs';

const WAYS = `<div id="ways" class="stack">
<label class="check"><input id="keep" type="checkbox" /> Keep me signed in</label>
${GOOGLE_BUTTON}
</div>`;

// Google signs nobody in inside another app's own browser.
const ELSEWHERE = `<div id="elsewhere" class="stack" hidden>
<h2>Open this in Safari or Chrome</h2>
<p>Google does not sign people in inside other apps. Copy the address and open it there.</p>
<input id="address" type="text" readonly aria-label="The address to open" />
<button class="btn" id="copy" type="button">Copy the address</button>
${says('copy-says', { copied: 'Copied.', select: 'Copy the marked address above.' })}
</div>`;

const WHY = Object.entries(sentences('cancelled', 'late', 'down', 'refused'))
  .map(([why, words]) => `  <p data-say="${why}" hidden>${words}</p>`)
  .join('\n');

export function signinPage({ copy, theme, scripts }) {
  const sells = TITLES.some((title) => isOnSale(title, copy));
  return accountPage({
    title: 'Sign in',
    description: 'Sign in to your csarko.sh account, for the games and the films.',
    path: '/signin',
    noindex: true,
    copy,
    theme,
    scripts,
    main: `<h1>Sign in</h1>
<noscript><p>Signing in needs JavaScript.</p></noscript>
<p id="loading" hidden>One moment.</p>
<div id="ready" class="swap" hidden>
<div class="say first" id="why">
${WHY}
</div>
<p id="here" hidden>You're signed in here already. <a href="/">Open your account</a></p>
${WAYS}
${ELSEWHERE}
${says('start-says', sentences('cookies', 'slow-down', 'moment', 'trouble'))}
<p class="fine group">No Google account?${sells ? ' Your first purchase makes your account.' : ''} The free parts need
none.</p>
</div>`,
  });
}
