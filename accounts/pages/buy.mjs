/**
 * buy.mjs: /buy/<title>, what a buyer sees first, one page for each title that a copy sells, built with the words
 * in it. client/buy.js says who is signed in and leads to the payment.
 */

import { priceText } from '../titles.mjs';
import {
  GOOGLE_BUTTON, SENTENCES, accountPage, formFields, says, sentences,
} from './shell.mjs';
import { ELSEWHERE } from './signin.mjs';

// In a tab of their own, so that the page to pay from stays.
const AWAY = ' target="_blank" rel="noopener"';

export const SOLD = 'Sold through Link, a Stripe company. Your receipt comes from Link, and your card statement says '
  + 'LINK.COM* and csarko.sh.';

// What the page says of each title that is sold, one line each.
const OFFERS = {
  noisefloor: {
    gets: 'The rest of Noise Floor: six more chapters, about 20 minutes.',
    runsOn: 'Runs in your browser, on any computer or phone that played the free part.',
    warning: 'Horror, with flashing lights and loud sounds.',
  },
  sample: {
    gets: 'The second part of the sample: a text and a short film.',
    runsOn: 'Runs in your browser, on any computer or phone.',
    warning: 'Nothing in it flashes or is loud.',
  },
};

// Right above every button that leads to the payment. One short paragraph: the whole rule is in the terms.
const refundLine = (more = '') => `<p class="fine refund"${more}>You have 14 days to get your money back, until you
start the paid part. If your law gives you longer, you have that too. <a href="/refunds"${AWAY}>How refunds work</a></p>`;

export const RESTING = 'Paying with an email address is not possible right now. Use Google, or write to '
  + 'support@csarko.sh';

export const CLOSE = 'Close this tab to go back to your game, or <a id="play">play here</a>.';

const CSS = `
    .price { font-size: 1.15rem; }
    .licence { margin: 0 0 16px; padding: 12px 14px; border: 1px solid var(--border-strong); border-radius: 12px;
      color: var(--text); }
    .refund { margin-bottom: 16px; }
    #buttons { position: relative; margin-bottom: 20px; }
    #loading { position: absolute; inset: 0 0 auto; }
    #buttons[data-wait] > :is(#ways, #have-line) { visibility: hidden; }
    #buttons:not([data-ready], [data-wait]) > #loading { display: none; }
    @media (scripting: enabled) {
      #buttons:not([data-ready]) > :is(#ways, #have-line) { visibility: hidden; }
      #buttons:not([data-ready], [data-wait]) > #loading { display: block; }
    }
    #currency { display: block; }
    #have-line, #account p, #is-you p { margin-bottom: 0; }
    #account .text, #have-line .text-link, #bought-here .text { display: inline-flex; align-items: center; min-height: 44px; }
    #ways > .btn, #ways > .google { margin-bottom: 0; }
    #ways + #have-line { margin-top: 12px; }
    #mail input[type="email"] { width: 100%; height: 48px; margin: 0; padding: 0 14px; border: 1px solid var(--faint);
      border-radius: 12px; background: var(--surface); }
    #mail .fine { margin: 8px 0 0; }
    #near p { margin-bottom: 8px; }
    #near .btn, #paid-address { overflow-wrap: anywhere; }
    #bought-here p { margin-bottom: 0; }`;

// The address first, then what a new account is asked. client/buy.js sends it.
const MAIL = `<div id="mail" hidden>
<form id="email-form" class="stack">
<label class="field" for="email-address">Your email address</label>
<input id="email-address" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254"
required />
<p class="fine">This is how you open it on another device.</p>
<div id="near" role="group" aria-labelledby="near-question" hidden>
<p id="near-question">Did you mean <b id="near-domain"></b>?</p>
<button class="btn quiet" id="near-use" type="button">Use <span id="near-use-address" translate="no"></span></button>
<button class="btn quiet" id="near-keep" type="button">Keep <span id="near-keep-address" translate="no"></span></button>
</div>
${formFields(AWAY)}
<label class="check"><input id="keep-email" type="checkbox" /> Keep me signed in</label>
${refundLine()}
<button class="btn" id="send">Continue to payment</button>
<button class="text" id="other-ways" type="button">Other ways to pay</button>
${says('form-says', {
    'bad-address': 'That does not look like an email address. Please check it.',
    'no-mail': 'That address takes no mail. Please check the spelling.',
    ...sentences('closed', 'slow-down', 'moment', 'trouble'),
    'not-listed': 'This copy is for testing. Your account number is <b class="number" id="not-listed"></b>.',
  })}
</form>
</div>`;

const priced = (title) => `<p class="price"><b><span id="price" translate="no">${priceText(title, false)}</span>, one time. Tax is included.</b>
<span id="currency">The payment page may show it in your currency.</span></p>`;

export function buyPage({ copy, theme, scripts, title }) {
  const have = `/signin?title=${title.id}&have=1`;
  const { gets, runsOn, warning } = OFFERS[title.id];
  return accountPage({
    title: `Buy ${title.name}`,
    description: `${title.name}: ${gets}`,
    path: `/buy/${title.id}`,
    noindex: true,
    copy,
    theme,
    scripts,
    css: CSS,
    main: `<h1>${title.name}</h1>
<noscript><p>Buying needs JavaScript.</p></noscript>
<div class="say first" id="why" role="status">
${Object.entries({
    cancelled: 'Nothing was charged.',
    ...sentences('late', 'down', 'refused', 'other-account'),
    hasnt: `This account hasn't bought ${title.name}. Did you pay with another email address? Use that one.`,
  }).map(([name, words]) => `  <p data-say="${name}" hidden>${words}</p>`).join('\n')}
</div>
<p class="lead">${gets}</p>
${priced(title)}
<p>${runsOn}</p>
<p>${warning}</p>
<p class="fine">${SOLD}</p>
<p class="licence">You are buying a licence to play this in your browser for as long as it is online, not a copy to
keep. <a href="/terms#licence"${AWAY}>The licence</a></p>
${refundLine(' id="refund-top"')}
<div id="buttons">
<p id="loading">${SENTENCES.moment}</p>
<button class="btn quiet" id="again" type="button" hidden>Try again</button>
<div id="ways" class="stack">
${GOOGLE_BUTTON}
<button class="btn quiet" id="open-instead" type="button" hidden>Open this in Safari or Chrome</button>
<label class="check"><input id="keep" type="checkbox" /> Keep me signed in</label>
<button class="btn quiet" id="with-email" type="button">Continue with email</button>
</div>
<p id="have-line"><a class="text-link" id="have" href="${have}">Bought it before? Sign in</a></p>
${MAIL}
<div id="bought-here" class="stack" hidden>
<p><b id="paid-address"></b></p>
<button class="btn" id="pay-same" type="button">Continue to payment</button>
<button class="text" id="other-email" type="button">Not you? Use another account</button>
</div>
<p id="numbered" hidden>account <span translate="no"></span></p>
<div id="account" class="stack" hidden>
<p>Signed in as <b id="who"></b></p>
<button class="btn" id="pay" type="button">Continue to payment</button>
<button class="text" id="other" type="button">Not you? Use another account</button>
</div>
<div id="is-you" class="stack" hidden>
<p>You are signed in as <b id="who-asked"></b>. Is that you?</p>
<button class="btn" id="yes" type="button">Yes, that's me</button>
<button class="btn quiet" id="not-me" type="button">Not me, use another account</button>
</div>
${ELSEWHERE}
${says('start-says', {
    ...sentences('cookies', 'slow-down', 'moment', 'trouble', 'closed'),
    off: 'Buying is off for the moment.',
    support: 'To buy this again, write to <a href="/terms#support">support</a>.',
    resting: RESTING,
  })}
</div>
<button class="text" id="leave" type="button">Not now, back to the game</button>
${says('back-says', { close: CLOSE })}`,
  });
}
