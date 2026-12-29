/**
 * bought.mjs: /bought, where the payment leads back to: "It's yours", or what the purchase is waiting for.
 * client/bought.js asks the service and shows one of these.
 */

import { CLOSE, SOLD } from './buy.mjs';
import {
  CODE_BLOCK_ALONE, CODE_CSS, accountPage, says, sentences, view,
} from './shell.mjs';

const CSS = `
    [data-view="yours"] h1 { font-size: clamp(2.4rem, 10vw, 3.4rem); }
    #purchase { margin: 0 0 24px; }
    #purchase p { margin-bottom: 0; }
    #keep-off p { margin-bottom: 12px; }
    #locked-says { margin-bottom: 20px; }
    [data-view="yours"] #open-with { color: var(--text); font-size: 1.4rem; line-height: 1.4; }
    /* Not open yet: the address alone, at the size of the rest. */
    [data-view="bank"] #open-words { display: none; }
    [data-view="unlocking"] #back { margin-top: 10px; }
    /* Takes no room while it says nothing. */
    #change-says { min-height: 0; margin: 0; }
    #change-says p { margin-top: 8px; }
    #their-address { display: block; overflow-wrap: anywhere; }
    #change { min-height: 44px; }
    #code-block { margin-top: 20px; }`;

// The address of a purchase that was made with a typed one. client/bought.js sets it into the state that is shown.
const PURCHASE = `<div id="purchase" class="stack" hidden>
<p id="open-with"><span id="open-words">On another device, open it with</span> <b id="their-address"></b></p>
<p class="fine" id="receipt-to"><span id="receipt-here">Your receipt from Link goes there.</span><span
id="receipt-was" hidden>Your receipt from Link went to the address you paid with.</span></p>
<button class="btn quiet" id="send-code" type="button" hidden>Send me a code to check it</button>
<button class="text" id="change" type="button">Change the email address</button>
<form id="change-form" class="stack" hidden>
<label class="field" for="new-address">Your email address</label>
<input id="new-address" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254"
required />
<button class="btn quiet" id="save">Save</button>
</form>
${says('change-says', {
    'bad-address': 'That does not look like an email address. Please check it.',
    'no-mail': 'That address takes no mail. Please check the spelling.',
    'no-more': 'You have changed it three times. Write to support@csarko.sh, and we put it right.',
    locked: 'This cannot be changed here. Write to support@csarko.sh, and we put it right.',
    'codes-off': 'Codes by email are off for the moment.',
    saved: 'Saved.',
    ...sentences('cookies', 'slow-down', 'moment', 'trouble'),
  })}
${CODE_BLOCK_ALONE}
<div id="keep-off" hidden>
<p>This browser forgets you when it closes, so check the address now.</p>
<button class="btn quiet" id="remember" type="button">Remember me here</button>
</div>
<p id="keep-on" hidden>Sharing this device? Sign out when you are done.</p>
</div>`;

// client/bought.js sets it into whichever state can be left for the game.
const BACK = `<div id="back" class="stack">
<button class="btn" id="leave" type="button">Back to the game</button>
${says('back-says', { close: CLOSE })}
</div>`;

const toBuy = (words) => `<a class="btn" data-buy href="/">${words}</a>`;

export function boughtPage({ copy, theme, scripts }) {
  return accountPage({
    title: 'Your purchase',
    description: 'What has become of your purchase on csarko.sh.',
    path: '/bought',
    noindex: true,
    head: '<noscript><style>[data-view="working"] noscript + p { display: none; }</style></noscript>',
    copy,
    theme,
    scripts,
    css: CSS + CODE_CSS,
    main: [
      view('working', 'One moment', `<noscript><p>This page needs JavaScript.</p></noscript>
<p>One moment.</p>`, { shown: true }),
      view('unlocking', 'Almost there', `<p role="status">Payment received. Unlocking…</p>
<div id="slow" class="stack" hidden>
<p>This takes longer than usual. If it does not open, write to support@csarko.sh</p>
<button class="btn" id="look-again" type="button">Try again</button>
</div>`),
      view('bank', 'Not open yet', '<p role="status">Your bank is still working on it. It can take a few days. You can '
        + 'close this page.</p>'),
      view('yours', 'It\'s yours.', `<p class="fine" id="days-start" hidden>You have 14 days to get your money back, until
you start the paid part.</p>
<p class="fine" id="days-all" hidden>You have 14 days to get your money back.</p>
<p class="fine">${SOLD}</p>
${BACK}`),
      view('locked', 'Locked', `${says('locked-says', {
        refunded: 'This purchase was refunded, so the title is locked.',
        disputed: 'The bank took this payment back, so the title is locked.',
        'too-many': 'Too many sales today. Your money is on its way back. Use Google, or try again tomorrow.',
      })}
${toBuy('Back to the buy page')}`),
      view('nothing', 'Nothing was charged.', toBuy('Back to the buy page')),
      view('elsewhere', 'Just paid?', `<p>Go back to where you started, or open it here with your address and a
code.</p>
<a class="btn" data-sign-in href="/signin">Sign in</a>`),
      view('trouble', 'Not there yet', '<p id="not-working">Something is not working here right now. Try again in a '
        + 'minute.</p>\n'
        + '<button class="btn" id="again" type="button">Try again</button>'),
      PURCHASE,
      says('slow-says', sentences('slow-down')),
    ].join('\n'),
  });
}
