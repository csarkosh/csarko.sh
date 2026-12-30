/**
 * finish.mjs: where Google's answer ends up: signed in at once, or the short form that makes a new account.
 * client/finish.js runs it.
 */

import { SENTENCES, accountPage, formFields, says, sentences, view } from './shell.mjs';

// In a tab of their own, or the form is gone.
const AWAY = ' target="_blank" rel="noopener"';

const FORM = `<p id="paid" hidden>Your purchase is here. We need this once.</p>
<p id="who">A new account for <b id="email"></b></p>
<p id="bought-before" hidden>This makes a new account. Bought something here before with an email address?
Go back and use that one.</p>
<form id="form" class="stack">
${formFields(AWAY)}
<button class="btn" id="make"><span data-for="account">Make my account</span> <span data-for="buy" hidden>Continue to
payment</span> <span data-for="answers" hidden>Continue</span></button>
${says('form-says', sentences('moment', 'trouble'))}
</form>
<div class="group" id="not-yours" hidden>
<div class="links">
<button class="text" id="form-out" type="button">Sign out</button>
<button class="text" id="form-download" type="button">Download my data</button>
<button class="text" id="form-delete" type="button">Not yours? Delete this account</button>
</div>
<div id="delete-ask" hidden>
<p>Your purchases go with the account. Buying them again is the only way back.</p>
<button class="btn quiet" id="form-delete-now" type="button">Delete my account</button>
</div>
<p id="doubt" hidden>This browser also paid for something with <b id="doubt-address"></b>, which you get back to with
a code we send there. If that address is right, press again.</p>
${says('end-says', {
    downloaded: 'Your data is in the file csarko-sh-account.json.',
    stale: 'First sign out, then sign in again and try once more.',
    ...sentences('slow-down', 'moment', 'trouble'),
  })}
</div>`;

const again = '<button class="btn" type="button" data-try-again>Try again</button>';
const toSignIn = (words = 'Sign in') => `<a class="btn" data-sign-in href="/signin">${words}</a>`;
const toAccount = '<a class="btn quiet" href="/">Your account</a>';

export function finishPage({ copy, theme, scripts, slim = false }) {
  return accountPage({
    slim,
    title: 'Signing in',
    description: 'The last step of signing in to your csarko.sh account.',
    path: '/finish',
    noindex: true,
    head: '<noscript><style>[data-view="working"] noscript + p { display: none; }</style></noscript>',
    copy,
    theme,
    scripts,
    main: [
      view('working', 'Signing you in', `<noscript><p>Signing in needs JavaScript.</p></noscript>
<p>One moment.</p>`, { shown: true }),
      view('form', 'Almost there', FORM),
      view('late', 'Sign in', `<p>${SENTENCES.late}</p>\n${toSignIn()}`),
      view('cookies', 'Not signed in', `<p>${SENTENCES.cookies}</p>\n${toSignIn('Try again')}`),
      view('trouble', 'Not signed in yet', `<p>${SENTENCES.trouble}</p>\n${again}`),
      view('not-listed', 'Not signed in yet', `<p>This copy is for testing. Your account number is
<b class="number" id="number"></b>.</p>
${again}`),
      view('other-account', 'Sign in again', `<p>${SENTENCES['other-account']}</p>
<button class="btn" id="other" type="button">Choose another account</button>
${toAccount}
${says('start-says', sentences('cookies', 'slow-down', 'moment', 'trouble', ...(slim ? ['other-tab', 'blocked'] : [])))}`),
      view('out', "You're signed out", '<p>This browser has forgotten you. The free parts work as before.</p>'),
      view('deleted', 'Your account is deleted', `<p>Nobody is signed in here any more. The free parts work as
before.</p>`),
      view('gone', 'Nobody is signed in here any more', `<p>Sign in again to go on. If your account was deleted,
you are asked to make a new one.</p>
${toSignIn()}`),
    ].join('\n'),
  });
}
