/**
 * home.mjs: the first page of the account site: what an account is for, or the account itself. Which of
 * the two holds is for client/home.js to say. Without scripts it is the first.
 */

import {
  CODE_BLOCK_ALONE, CODE_CSS, RECORD, accountPage, counted, countryOptions, says, sentences, view,
} from './shell.mjs';

const DESCRIPTION = 'One account for the games and films of csarko.sh. See what you bought, download your data, '
  + 'sign out or delete it. The free parts never ask for one.';

const SIGN_IN = '<a class="btn" data-sign-in href="/signin">Sign in</a>';

const INTRO = view('intro', 'Your csarko.sh account', `
<p class="lead">One account for the games and films on store.csarko.sh. The free parts never
ask for one. Make one when you want the rest of a game or film, and it opens on every device you sign in on.</p>
${SIGN_IN}
<div class="group">
<h2>What it keeps</h2>
<p>Your email address, your country, what you buy and, only while that is switched on, a record of what you play
and watch here. <a href="/privacy">Privacy</a> has the whole list. You can download all of it or delete the account
at any time.</p>
</div>`);

const BACK = `<div id="back" class="stack" hidden>
<button class="btn" id="close" type="button">Back to <span data-title></span></button>
${says('back-says', {
    close: 'Close this tab to go back to <span data-title></span>. <a id="play">Or open it here.</a>',
  })}
</div>`;

// client/purchases.js fills the lists with a copy of the entry below for each payment.
const PURCHASES = `<section class="group" id="mine" aria-labelledby="purchases">
<h2 id="purchases">Purchases</h2>
<p id="no-purchases">Nothing here yet. What you buy shows up here.</p>
<div id="bought-list"></div>
</section>
<section class="group" id="elsewhere" aria-labelledby="elsewhere-heading" hidden>
<h2 id="elsewhere-heading">Paid for in this browser, on another account</h2>
<div id="elsewhere-list"></div>
</section>`;

const ENTRY = `<template id="purchase-entry"><article class="purchase">
<div class="title-row"><span class="cover"></span><div>
<h3 data-part="name" tabindex="-1"></h3>
<p class="fine" data-part="paid"><span data-part="price"></span><span data-part="paid-on"><span data-part="paid-amount" translate="no"></span>, paid on <span
data-part="paid-day" translate="no"></span></span></p>
</div>
<p class="fine" data-part="soon">Not out yet.</p>
<a class="btn" data-part="play">Play</a></div>
<div data-part="bought-with">
<p class="fine">Bought with <b data-part="address"></b><br />Account number, for support <span class="number" data-part="number"></span></p>
<div class="links">
<button class="text" type="button" data-part="change">Change the email address</button>
<button class="text" type="button" data-part="send-code">Send me a code</button>
</div>
<form class="stack" data-part="change-form" hidden>
<label class="field">Your email address
<input type="email" maxlength="254" autocomplete="email" required data-part="new-address" /></label>
<button class="btn quiet">Save</button>
</form>
${says('purchase-says', {
    'bad-address': 'Please check the spelling of the address.',
    'no-mail': 'This address takes no mail. Please check the spelling.',
    'no-more': 'The address cannot be changed again. Write to support@csarko.sh.',
    locked: 'The address cannot be changed any more.',
    saved: 'Saved.',
    'codes-off': 'Codes by email are off for the moment.',
    ...sentences('cookies', 'slow-down', 'moment', 'trouble'),
  })}
</div>
<p class="fine" data-part="refunded">This purchase was refunded.</p>
<p class="fine" data-part="disputed">The bank took this payment back. Write to support@csarko.sh.</p>
<p class="fine" data-part="too-many">This sale was not taken. Your money goes back to you.</p>
<p class="fine" data-part="unpaid">The bank did not make this payment. Nothing was charged.</p>
<p class="fine" data-part="processing">Your bank is still working on it. This opens by itself once it is paid.</p>
<p class="fine" data-part="failed">The refund did not go through. The title is open again, and we have been told.</p>
<p class="fine" data-part="began">Your 14 days began on <span data-part="paid-date"></span>.<span data-part="ends-early">
They end early when you start the paid part.</span></p>
<p class="fine" data-part="started">You started the paid part on <span data-part="started-date"></span>.
<a href="/refunds#when-something-is-wrong-with-a-title">Is something wrong with it?</a></p>
<p class="fine" data-part="cancelled">You cancelled this purchase on <span data-part="cancelled-date"></span>.</p>
<div class="links">
<button class="text" type="button" data-part="cancel">Cancel this purchase and get your money back</button>
</div>
</article></template>`;

const WHOSE = (countries) => `<section class="group" aria-label="This account">
<dl class="rows">
<div class="row"><dt id="with-google">Signed in with Google</dt><dt id="by-code" hidden>Your email address</dt><dd><span id="email"></span><span id="no-email" hidden>an address that
Google has not checked</span></dd></div>
<div class="row"><dt>Account number, for support</dt><dd class="number" id="number"></dd></div>
</dl>
<form class="row" id="country-form">
<label for="country">Country</label>
<span class="pair"><span class="select"><select id="country" autocomplete="country">
${countries}
</select></span><button class="btn quiet" id="save-country" disabled>Save</button></span>
</form>
${says('country-says', {
    leaving: 'Moving away from the US switches the record off and deletes what was recorded.',
    saved: 'Saved.',
    closed: "Accounts aren't open there yet, so your country was not changed. Your account stays as it is.",
    ...sentences('other-account', 'moment', 'trouble'),
  })}
</section>`;

const RECORDED = `<section class="group" id="the-record" aria-label="The record" tabindex="-1">
<label class="switch-row" id="record-row"><b>${RECORD}</b>
<input class="switch" id="record" type="checkbox" role="switch" /></label>
<div class="swap" id="record-ask" role="group" aria-labelledby="record-question" hidden>
<b id="record-question">${RECORD}?</b>
<div class="choices">
<button class="btn quiet" id="record-yes" type="button">Yes</button>
<button class="btn quiet" id="record-no" type="button">No thanks</button>
</div>
</div>
<p class="fine near">Switching it off deletes what was recorded. ${counted('')}</p>
<button class="text" id="forget" type="button">Delete what was recorded</button>
<div id="browsers" hidden><p class="fine near">A browser that paid for something on this account keeps a record here
too.</p><button class="text" id="forget-browsers" type="button">Delete that record</button></div>
${says('record-says', {
    on: 'Switched on.',
    off: 'Switched off, and what was recorded is deleted.',
    forgotten: 'What was recorded is deleted.',
    ...sentences('other-account', 'moment', 'trouble'),
  })}
</section>`;

// Both want a fresh sign-in, and a press of its own after it.
const panel = (goal, heading, { words = '', again, ready = '', button, keep = '' }) => `
<div data-panel="${goal}" hidden>
<h2 tabindex="-1">${heading}</h2>
${words}<div data-when="stale"><p>${again}</p>
<button class="btn" type="button" data-again="${goal}">Sign in again</button>
<button class="btn" type="button" data-code="${goal}" hidden>Send me a code</button></div>
<div data-when="fresh" hidden>${ready}${button}</div>${keep}
</div>`;

// `more` is what only the window has to say.
const ending = (more) => `<section class="group" aria-label="Signing out, your data and deleting">
<div class="links" id="ending-links">
<button class="text" id="out" type="button">Sign out</button>
<button class="text" id="everywhere" type="button">Sign out everywhere</button>
<button class="text" id="download" type="button">Download my data</button>
<button class="text" id="delete" type="button">Delete account</button>
</div>
<p class="fine near" id="not-in-file" hidden>The record that a browser keeps for a payment is not in the download.</p>
${panel('download', 'Download my data', {
    again: 'First sign in once more, so that nobody else can take it.',
    ready: '<p>Everything this account holds, in one file.</p>',
    button: '<button class="btn" id="download-now" type="button">Download my data</button>',
  })}
${panel('delete', 'Delete account', {
    words: `<p>Your purchases go with the account. Buying them again is the only way back.</p>
<p id="refund-first" hidden>If you want your money back for a purchase, cancel that purchase first.</p>
<p class="fine">Stripe and Link keep their own record of a payment. Ask them at
<a href="https://link.com/privacy">link.com/privacy</a>.</p>\n`,
    again: 'First sign in once more, so that nobody else can delete it.',
    button: '<button class="btn quiet" id="delete-now" type="button">Delete my account</button>',
    keep: '\n<button class="text" id="keep-account" type="button">Keep my account</button>',
  })}
<div id="ending-unconfirmed" role="group" aria-labelledby="ending-question" hidden>
<p id="ending-question">Bought in this browser with <b id="ending-address"></b>. You get back to it with a code we send
to that address. Is that address right?</p>
<button class="btn quiet" id="ending-change" type="button">Change the address</button>
<button class="btn quiet" id="ending-go" type="button"></button>
</div>
<div hidden>
<p id="sure-out">It's right, sign out</p>
<p id="sure-everywhere">It's right, sign out everywhere</p>
<p id="sure-delete">It's right, delete my account</p>
</div>
${says('ending-says', {
    downloaded: 'Your data is in the file csarko-sh-account.json.',
    unfinished: "It isn't certain that your account is deleted. Press Delete my account again to finish it.",
    ...sentences('other-account', 'slow-down', 'cookies', 'moment', 'trouble', ...more),
  })}
</section>`;

// A browser that has paid and where nobody is signed in: what it paid for, and what is its own.
const PAID = view('paid', 'What you bought here', `<div id="paid-list"></div>
<p id="paid-none" hidden>Nothing is open here at the moment.</p>
${CODE_BLOCK_ALONE}
<section class="group" aria-label="The record of this browser">
<label class="switch-row"><b>Keep a record of what I play and watch in this browser, to make the next ones better</b>
<input class="switch" id="own-record" type="checkbox" role="switch" /></label>
<p class="fine near">Switching it off deletes what was recorded. ${counted('')}</p>
<button class="text" id="own-forget" type="button">Delete what was recorded</button>
${says('own-says', {
    on: 'Switched on.',
    off: 'Switched off, and what was recorded is deleted.',
    forgotten: 'What was recorded is deleted.',
    ...sentences('moment', 'trouble'),
  })}
</section>
<section class="group" aria-label="Your data and signing out">
<div class="links" id="own-links">
<button class="text" id="own-download" type="button">Download my data</button>
<button class="text" id="own-out" type="button">Sign out</button>
</div>
<div id="unconfirmed" role="group" aria-labelledby="unconfirmed-question" hidden>
<p id="unconfirmed-question">You get back in with a code we send to <b id="unconfirmed-address"></b>. Is that address right?</p>
<button class="btn quiet" id="unconfirmed-change" type="button">Change the address</button>
<button class="btn quiet" id="unconfirmed-out" type="button">It's right, sign out</button>
</div>
${says('own-out-says', {
    downloaded: 'Your data is in the file csarko-sh-account.json.',
    ...sentences('slow-down', 'moment', 'trouble'),
  })}
</section>`);

const REFUND = view('refund', 'Cancel this purchase', `<p><b data-refund="name"></b>, <span data-refund="paid"></span></p>
<p><span id="locks">The paid part locks again.</span> <span id="stays-open" hidden>The title stays open: another payment
for it is still there.</span> The whole price goes back to the card or account you paid with.</p>
<p id="refund-to">A confirmation goes to <b data-refund="address"></b>.</p>
<p id="refund-receipt" hidden>A confirmation goes to the address that your receipt went to.</p>
<button class="btn quiet" id="refund-now" type="button">Confirm cancellation and refund</button>
<button class="text" id="refund-keep" data-back type="button">Keep it</button>
${says('refund-says', sentences('slow-down', 'moment', 'trouble'))}`);

const REFUNDED = view('refunded', 'Purchase cancelled', `<p>We received this on <span data-refund="date"></span> at
<span data-refund="time"></span>.</p>
<button class="btn quiet" id="refunded-back" data-back type="button">Back to your purchases</button>`);

const PURCHASE_CSS = `
    .purchase + .purchase { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
    /* One row: the title and its day, and at the right what opens it. A long title breaks into lines. */
    .title-row { display: flex; align-items: center; gap: 12px; min-height: 44px; }
    .title-row > div { flex: 1; min-width: 0; overflow-wrap: break-word; }
    /* As tall as the button, so that a picture makes no row taller. */
    .cover { flex: none; width: 44px; height: 44px; border-radius: 8px; background: var(--border) center / cover no-repeat; }
    .title-row ~ :not([hidden]) { margin-top: 8px; }
    .purchase h3 { font-size: 1.05rem; font-weight: 800; line-height: 1.3; margin: 0; }
    .purchase h3:focus-visible { outline: none; }
    .purchase p { margin-bottom: 8px; }
    .purchase .title-row p { margin: 0; }
    .purchase .title-row > p { max-width: 35%; text-align: right; }
    .purchase a.btn { flex: none; width: auto; min-height: 44px; margin: 0; padding: 9px 16px; font-size: .9375rem; text-decoration: none; white-space: nowrap; }
    #paid-list { margin-bottom: 24px; }
    .purchase [data-part="started"] a { white-space: nowrap; }
    [data-panel]:not([hidden]) ~ #ending-unconfirmed { margin-top: 20px; }`;

const over = (name, heading, words, more = SIGN_IN) => view(name, heading, `<p>${words}</p>\n${more}`);

/** `covers` is the address of each title's small picture, by the title's id. A title without one keeps a plain tile. */
export function homePage({ copy, theme, scripts, covers = {}, slim = false }) {
  const pictured = Object.entries(covers)
    .map(([id, address]) => `\n    .purchase[data-title="${id}"] .cover { background-image: url("${address}"); }`).join('');
  return accountPage({
    slim,
    title: 'Your account',
    description: DESCRIPTION,
    path: '/',
    copy,
    theme,
    scripts,
    css: CODE_CSS + PURCHASE_CSS + pictured,
    head: '<noscript><style>main [data-view="intro"][hidden] { display: block !important; }</style></noscript>',
    main: [
      INTRO,
      view('loading', 'Your account', '<p>One moment.</p>'),
      view('account', 'Your account', [BACK, PURCHASES, WHOSE(countryOptions()), RECORDED,
        ending(slim ? ['other-tab', 'blocked'] : [])].join('\n')),
      PAID,
      REFUND,
      REFUNDED,
      ENTRY,
      view('trouble', 'Your account', `<p>${sentences('trouble').trouble}</p>
<button class="btn quiet" id="reload" type="button">Try again</button>`),
      over('out', "You're signed out", 'This browser has forgotten you. The free parts work as before.'),
      over('everywhere', "You're signed out everywhere",
        'Every browser that was signed in to this account has forgotten it.'),
      over('ended', "You're not signed in here any more", 'Sign in again to see your account.'),
      // The answer to Delete can get lost. Then nothing here tells a deleted account from an ended session.
      over('gone', 'Nobody is signed in here any more', `Your account is most likely deleted. To be sure, sign in again:
if it is gone, you are asked to make a new one.`),
      over('deleted', 'Your account is deleted', `Nobody is signed in here any more. The free parts work as before, and
you can make a new account at any time.`, ''),
    ].join('\n'),
  });
}
