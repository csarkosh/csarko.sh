/**
 * home.mjs: the first page of the account site: what an account is for, or the account itself. Which of
 * the two holds is for client/home.js to say. Without scripts it is the first.
 */

import { RECORD, accountPage, counted, countryOptions, says, sentences, view } from './shell.mjs';

const DESCRIPTION = 'One account for the games and films of csarko.sh. See what you bought, download your data, '
  + 'sign out or delete it. The free parts never ask for one.';

const SIGN_IN = '<a class="btn" data-sign-in href="/signin">Sign in</a>';

const INTRO = view('intro', 'Your csarko.sh account', `
<p class="lead">One account for the games on games.csarko.sh and the films on films.csarko.sh. The free parts never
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

const PURCHASES = `<section class="group" aria-labelledby="purchases">
<h2 id="purchases">Purchases</h2>
<p>Nothing here yet. What you buy shows up here.</p>
</section>`;

const WHOSE = (countries) => `<section class="group" aria-label="This account">
<dl class="rows">
<div class="row"><dt>Signed in with Google</dt><dd><span id="email"></span><span id="no-email" hidden>an address that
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
<button class="btn" type="button" data-again="${goal}">Sign in again</button></div>
<div data-when="fresh" hidden>${ready}${button}</div>${keep}
</div>`;

const ENDING = `<section class="group" aria-label="Signing out, your data and deleting">
<div class="links">
<button class="text" id="out" type="button">Sign out</button>
<button class="text" id="everywhere" type="button">Sign out everywhere</button>
<button class="text" id="download" type="button">Download my data</button>
<button class="text" id="delete" type="button">Delete account</button>
</div>
${panel('download', 'Download my data', {
    again: 'First sign in once more, so that nobody else can take it.',
    ready: '<p>Everything this account holds, in one file.</p>',
    button: '<button class="btn" id="download-now" type="button">Download my data</button>',
  })}
${panel('delete', 'Delete account', {
    words: '<p>Your purchases go with the account. Buying them again is the only way back.</p>\n',
    again: 'First sign in once more, so that nobody else can delete it.',
    button: '<button class="btn quiet" id="delete-now" type="button">Delete my account</button>',
    keep: '\n<button class="text" id="keep-account" type="button">Keep my account</button>',
  })}
${says('ending-says', {
    downloaded: 'Your data is in the file csarko-sh-account.json.',
    unfinished: "It isn't certain that your account is deleted. Press Delete my account again to finish it.",
    ...sentences('other-account', 'slow-down', 'cookies', 'moment', 'trouble'),
  })}
</section>`;

const over = (name, heading, words, more = SIGN_IN) => view(name, heading, `<p>${words}</p>\n${more}`);

export function homePage({ copy, theme, scripts }) {
  return accountPage({
    title: 'Your account',
    description: DESCRIPTION,
    path: '/',
    copy,
    theme,
    scripts,
    head: '<noscript><style>main [data-view="intro"][hidden] { display: block !important; }</style></noscript>',
    main: [
      INTRO,
      view('loading', 'Your account', '<p>One moment.</p>'),
      view('account', 'Your account', [BACK, PURCHASES, WHOSE(countryOptions()), RECORDED, ENDING].join('\n')),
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
