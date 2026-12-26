/**
 * finish.mjs: where Google's answer ends up: signed in at once, or the short form that makes a new account.
 * client/finish.js runs it.
 */

import { RECORD, SENTENCES, accountPage, counted, countryOptions, says, sentences, view } from './shell.mjs';

// In a tab of their own, or the form is gone.
const AWAY = ' target="_blank" rel="noopener"';

const FORM = (countries) => `<p id="who">A new account for <b id="email"></b></p>
<p id="bought-before" hidden>This makes a new account. Bought something here before with an email address?
Go back and use that one.</p>
<form id="form" class="stack">
<label class="field" for="country">Where do you live?</label>
<span class="select"><select id="country" name="country" autocomplete="country" required>
<option value="">Choose a country</option>
${countries}
</select></span>
${says('country-says', sentences('closed'))}
<label class="check"><input id="agreed" name="agreed" type="checkbox" required />
<span>I am 18 or older and I agree to the <a href="/terms"${AWAY}>Terms</a></span></label>
<label class="switch-row swap" id="record-switch" hidden><span>${RECORD}</span>
<input class="switch" id="record" type="checkbox" role="switch" checked /></label>
<fieldset class="swap" id="record-ask" hidden>
<legend>${RECORD}?</legend>
<div class="choices">
<label class="choice"><input type="radio" name="record" value="yes" /> Yes</label>
<label class="choice"><input type="radio" name="record" value="no" /> No thanks</label>
</div>
</fieldset>
<p class="fine">${counted(AWAY)}</p>
<button class="btn" id="make">Make my account</button>
${says('form-says', sentences('moment', 'trouble'))}
</form>`;

const again = '<button class="btn" type="button" data-try-again>Try again</button>';
const toSignIn = (words = 'Sign in') => `<a class="btn" data-sign-in href="/signin">${words}</a>`;
const toAccount = '<a class="btn quiet" href="/">Your account</a>';

export function finishPage({ copy, theme, scripts }) {
  return accountPage({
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
      view('form', 'Almost there', FORM(countryOptions())),
      view('late', 'Sign in', `<p>${SENTENCES.late}</p>\n${toSignIn()}`),
      view('cookies', 'Not signed in', `<p>${SENTENCES.cookies}</p>\n${toSignIn('Try again')}`),
      view('trouble', 'Not signed in yet', `<p>${SENTENCES.trouble}</p>\n${again}`),
      view('not-listed', 'Not signed in yet', `<p>This copy is for testing. Your account number is
<b class="number" id="number"></b>.</p>
${again}`),
      view('other-account', 'Sign in again', `<p>${SENTENCES['other-account']}</p>
<button class="btn" id="other" type="button">Choose another account</button>
${toAccount}
${says('start-says', sentences('cookies', 'slow-down', 'moment', 'trouble'))}`),
      view('gone', 'Nobody is signed in here any more', `<p>Sign in again to go on. If your account was deleted,
you are asked to make a new one.</p>
${toSignIn()}`),
    ].join('\n'),
  });
}
