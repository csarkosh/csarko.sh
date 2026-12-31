/**
 * home.js: the first page: what an account is for or, where the mark says that somebody is signed in, the account.
 * What it shows of the account is the last good answer, and every press that acts on the account names its number.
 */

import { call, quietFor } from './call.js';
import { isUsBrowser } from './place.js';
import {
  at, change, copy, doubtful, formFirst, go, gpc, hasMark, here, isBusy, isShown, linkSignIn, listed as joined, named,
  onBack, onPress, place, rest, saveFile, say, saying, slim, view, watchMark,
} from './page.js';
import { answerWaits, forgetHere, google, note, signedInSince, takeGoal } from './start.js';
import { playUrl, titleOf } from './titles.js';

const query = new URLSearchParams(location.search);
const from = named(query, 'back');
// The panel that a sign-in again comes back to.
const signedInFor = takeGoal();
let comeBackTo = ['delete', 'download'].includes(signedInFor) ? signedInFor : null;

let account = null; // the last good answer
let panel = null; // 'download' or 'delete', where one is open
let asking = false; // whether the question about the record stands where its switch does
let unfinished = false; // a deletion that may have begun
let unsure = false; // whether a press on "Sign out everywhere" brought no clean answer
let holding; // the timer that puts "Delete my account" on again
let doubt = null; // what a press was about to do when it met an address that is in doubt
let lists = null; // purchases.js, which comes once there is something to list

const country = at('country');
const save = at('save-country');
const boxes = [...document.querySelectorAll('[data-panel]')];

// ---- what is shown -----------------------------------------------------------

/**
 * Puts "Delete my account" off for a second, and what confirms it: they look so, and no press on them counts. A timer
 * ends it and not a look at the clock: where the page was stuck for a while, that would take an early press for a
 * late one.
 */
function holdDelete() {
  const buttons = [at('delete-now'), at('ending-go')];
  for (const button of buttons) button.dataset.held = '';
  clearTimeout(holding);
  holding = setTimeout(() => {
    // A press that is still going on began too early.
    if (buttons.some((button) => button.matches(':active'))) holdDelete();
    else for (const button of buttons) delete button.dataset.held;
  }, 1_000);
}

// Whatever comes, goes or is drawn anew can bring the button under a press that was meant for something else.
new MutationObserver(holdDelete).observe(at('top'), { subtree: true, attributeFilter: ['hidden'] });

function draw() {
  // It can run after the account was left.
  if (!account) return;
  const { person, fresh } = account;
  at('number').textContent = person.number;
  at('email').textContent = person.email ?? '';
  at('no-email').hidden = person.email !== null;
  // The ways in that this account has: a code is asked for on /signin.
  const byCode = person.ways.includes('address');
  const google = person.ways.includes('google') || !byCode;
  at('with-google').hidden = !google;
  at('by-code').hidden = google;
  for (const each of document.querySelectorAll('[data-again]')) each.hidden = !google;
  for (const each of document.querySelectorAll('[data-code]')) each.hidden = !byCode;
  at('record').checked = person.record;
  // It can be deleted from here, and read only in that browser.
  at('not-in-file').hidden = !account.browsers;
  lists?.draw(account, hooks);
  // Read before anything goes: a browser may take the focus away as it hides what has it.
  const had = document.activeElement;
  at('record-row').hidden = asking;
  at('record-ask').hidden = !asking;
  at('keep-account').hidden = unfinished;
  for (const box of boxes) {
    const [stale, ready] = box.querySelectorAll('[data-when]');
    box.hidden = box.dataset.panel !== panel;
    stale.hidden = fresh;
    ready.hidden = !fresh;
  }
  if (!had.closest('[hidden]')) return;
  // What had the focus has gone. It goes on to the group or panel that this stood in, or to the button that opens the
  // panel, and never to one that says yes or deletes: a press that was meant for what has gone would do so.
  const box = had.closest('[data-panel]');
  if (box) (box.hidden ? at(box.dataset.panel) : box.querySelector('h2')).focus();
  else had.closest('.group')?.focus({ preventScroll: true });
}

const render = () => change(draw);

/** Save is on while the choice differs from what is stored, and leaving the US says what it does. */
function offerSave() {
  const { country: stored, record } = account.person;
  const differs = country.value !== stored;
  if (!differs && document.activeElement === save) country.focus();
  save.disabled = !differs;
  if (differs && stored === 'US' && record) say('country-says', 'leaving');
  else if (saying('country-says') === 'leaving') say('country-says');
}

/** Takes away what was opened, asked, begun and said: it was about one account. */
function clear() {
  panel = null;
  asking = false;
  unfinished = false;
  noDoubt();
  for (const each of ['country-says', 'record-says', 'ending-says']) say(each);
}

/**
 * Leaves the account, and keeps nothing of it: the next to use this browser may be somebody else. What appears
 * next may be another account, also under the same number.
 */
async function leave(name) {
  comeBackTo = null;
  clear();
  forgetHere();
  await view(name);
  account = null;
  lists?.clear();
  at('number').textContent = '';
  at('email').textContent = '';
  country.value = '';
}

/** An account that was made anew has the number of the one before it, but not since when. */
const another = (one, other) => one.number !== other.number || one.since !== other.since;

/** Fetches what draws the purchases, where `answer` has some, or has what only a browser that paid has. */
async function listed(answer) {
  if (!lists && (answer.purchases?.length || answer.own || answer.browsers)) lists = await import('./purchases.js');
}

/** A browser that has paid and where nobody is signed in. */
async function paid(answer) {
  await listed(answer);
  // What stands of an account goes first.
  if (account) await leave('loading');
  lists.draw(answer, hooks);
  await view('paid');
}

/** Takes a good answer of the service in. */
function take(answer) {
  const before = account?.person;
  const other = before !== undefined && another(before, answer.person);
  account = answer;
  // The buy page need not ask about an account that has just signed in here.
  if (signedInFor) note(answer.person.number);
  if (other) clear();
  // Somebody is signed in: an earlier press on "Sign out everywhere" did not end that.
  unsure = false;
  // The button that this sentence names is there only with a fresh sign-in.
  if (!answer.fresh && saying('ending-says') === 'unfinished') say('ending-says');
  // With one, the sign-in in another tab, or the tab for it, is no longer waited for.
  if (answer.fresh && ['other-tab', 'blocked'].includes(saying('ending-says'))) say('ending-says');
  if (answer.person.record) asking = false;
  // A choice that is not saved yet stays, unless what is stored has changed.
  if (other || before?.country !== answer.person.country) country.value = answer.person.country;
  offerSave();
}

async function openPanel(goal) {
  noDoubt();
  say('ending-says', goal === 'delete' && unfinished && account.fresh ? 'unfinished' : null);
  panel = goal;
  await change(() => {
    draw();
    const box = boxes.find((each) => each.dataset.panel === panel);
    box?.querySelector('h2').focus({ preventScroll: true });
    box?.scrollIntoView({ block: 'nearest' });
  });
}

/** A panel that the service refused for want of a fresh sign-in asks for one. */
function stale(goal) {
  account.fresh = false;
  return openPanel(goal);
}

async function show(answer) {
  await listed(answer);
  const same = isShown('account') && JSON.stringify(answer) === JSON.stringify(account);
  take(answer);
  // While the page eases, nothing on it can be pressed: so not where there is nothing new.
  if (same) return;
  render();
  await view('account');
  if (comeBackTo) await openPanel(comeBackTo);
  comeBackTo = null;
}

// ---- asking ------------------------------------------------------------------

/** Nobody is signed in here any more. `deleting` where that may be because the account is gone. */
function over(deleting) {
  return leave(deleting || unfinished ? 'gone' : 'ended');
}

/** Asks who is signed in and shows it, after a press. False where that turns out to be nobody. */
async function ask() {
  // Asking would take the cookie by which this browser may go on with a deletion.
  const { status, body } = unfinished ? {} : await call('/api/me');
  if (status === 401 || (status === 200 && !body.person)) {
    await over();
    return false;
  }
  if (status === 200) {
    await listed(body);
    take(body);
  }
  await render();
  return true;
}

/** What an answer that is no success leads to. `where` is where the press was. */
async function failed({ status, body }, where, { mayStand = false, deleting = false } = {}) {
  if (status === 401) return over(deleting);
  const why = ['closed', 'other-account'].includes(body.error) ? body.error : 'trouble';
  // The browser is another account's now: a deletion that stands is not its to finish.
  if (why === 'other-account') {
    unfinished = false;
    if (saying('ending-says') === 'unfinished') say('ending-says');
  }
  // Another account may be signed in, or the change may have been made all the same.
  if (why === 'other-account' || (why === 'trouble' && mayStand)) {
    if (!await ask()) return undefined;
  }
  return say(where, why);
}

async function load() {
  await view('loading');
  const { status, body } = await call('/api/me');
  // A browser that has only paid has a mark too: nobody is signed in there.
  if (body.person?.country === null) await formFirst();
  if (status === 200) await (body.person ? show(body) : body.own ? paid(body) : view('intro'));
  else await (status === 401 ? leave('ended') : view('trouble'));
}

/** When the page is looked at again, who is signed in may have changed. */
async function look() {
  // The press that brought the page to the front may not have been meant for what lies there.
  holdDelete();
  if (isBusy() || quietFor() < 2000) return false;
  if (unfinished || !(isShown('account') || hasMark())) return;
  // The two screens of a refund stay as they are.
  if (isShown('refund') || isShown('refunded')) return;
  const { status, body } = await call('/api/me');
  // What a newer press brings is newer than this.
  if (isBusy()) return false;
  if (body.person?.country === null) await formFirst();
  if (status === 200 && body.person) await show(body);
  else if (status === 200 && body.own) await paid(body);
  // Signed out meanwhile, in this browser alone or everywhere.
  else if ((status === 200 || status === 401) && (isShown('account') || isShown('paid'))) await leave('ended');
}

// ---- the presses -------------------------------------------------------------

/** Saves one setting, and says whether that went well. */
async function settings(wanted, where) {
  say(where);
  const answer = await call('/api/settings', { number: account.person.number, ...wanted });
  if (answer.status !== 200) {
    // The switch goes back to what is stored, as far as this page knows.
    await render();
    // A country that was chosen while this was on its way was not asked about.
    if (answer.body.error !== 'closed' || country.value === wanted.country) {
      await failed(answer, where, { mayStand: true });
    }
    return false;
  }
  await listed(answer.body);
  take(answer.body);
  await render();
  return true;
}

onPress(at('country-form'), async () => {
  const before = account.person;
  const saved = await settings({ country: country.value }, 'country-says');
  if (!account) return;
  const { record, country: stored } = account.person;
  if (!another(before, account.person) && before.record && !record && stored !== before.country && !gpc) {
    asking = true;
    await render();
  }
  if (saved) await say('country-says', 'saved');
}, 'country-says');
country.addEventListener('change', () => {
  // A phone's list can stay open while the account under it is left.
  if (!account) return;
  say('country-says');
  offerSave();
});

onPress(at('record'), async () => {
  const on = at('record').checked;
  if (await settings({ record: on }, 'record-says')) await say('record-says', on ? 'on' : 'off');
}, 'record-says');
onPress(at('forget'), async () => {
  if (await settings({ forget: true }, 'record-says')) await say('record-says', 'forgotten');
}, 'record-says');

/**
 * The question about the record has had its answer: the switch is back. Safari gives a button that is pressed no focus
 * for `draw` to move on, so where the focus is still `from` the press, it goes to the group of both here.
 */
async function answered(from = document.activeElement) {
  asking = false;
  await render();
  if (document.activeElement === from) at('the-record').focus({ preventScroll: true });
}
onPress(at('record-yes'), async () => {
  const from = document.activeElement;
  const saved = await settings({ record: true }, 'record-says');
  await answered(from);
  if (saved) await say('record-says', 'on');
}, 'record-says');
onPress(at('record-no'), () => {
  say('record-says');
  return answered();
});

// ---- an address that is in doubt ---------------------------------------------

function noDoubt() {
  doubt = null;
  question(false);
}

/** While the question stands, nothing else there offers what it asks about. */
function question(stands) {
  at('ending-unconfirmed').hidden = !stands;
  at('ending-links').hidden = stands;
  at('delete-now').hidden = stands;
}

/** Does `run`, or first asks about the address, with the words of `words` on the button that goes on. */
async function sure(words, run, { deletes = false } = {}) {
  say('ending-says');
  const entries = doubtful(account.purchases);
  if (!entries.length) return run();
  doubt = { run, deletes };
  at('ending-address').textContent = joined([...new Set(entries.map((entry) => entry.address))]);
  at('ending-go').textContent = at(words).textContent;
  return change(() => {
    question(true);
    at('ending-unconfirmed').scrollIntoView({ block: 'nearest' });
  }).then(() => at('ending-change').focus({ preventScroll: true }));
}

onPress(at('ending-change'), () => {
  const [entry] = doubtful(account.purchases);
  noDoubt();
  return entry && lists.change(entry);
});

async function signOut() {
  const answer = await call('/api/signout');
  if (answer.status === 200) await leave('out');
  else await failed(answer, 'ending-says');
}
onPress(at('out'), () => sure('sure-out', signOut), 'ending-says');

async function signOutEverywhere() {
  const answer = await call('/api/signout', { number: account.person.number, everywhere: true });
  const { status, lost } = answer;
  // Signed out after an answer that never came, or a failed one: then it was this page that did it.
  if (status === 200 || (status === 401 && (lost || unsure))) return leave('everywhere');
  unsure ||= status === 0 || status >= 500;
  return failed(answer, 'ending-says');
}
onPress(at('everywhere'), () => sure('sure-everywhere', signOutEverywhere), 'ending-says');

async function download() {
  say('ending-says');
  const answer = await call('/api/download', { number: account.person.number });
  if (answer.body.error === 'not-fresh') return stale('download');
  if (answer.status !== 200) return failed(answer, 'ending-says');
  unsure = false; // As above: the session stands.
  saveFile(answer.body);
  return say('ending-says', 'downloaded');
}
onPress(at('download'), () => (account.fresh ? download() : openPanel('download')), 'ending-says');
onPress(at('download-now'), download, 'ending-says');

onPress(at('delete'), () => openPanel('delete'));

// The one press that cannot be undone. One that comes while its button is off counts for nothing, and every press
// puts it off for another second. This comes before `onPress`, so that one that comes while another press is worked
// on does so too.
let meant = false;
at('delete-now').addEventListener('click', ({ currentTarget }) => {
  meant = !('held' in currentTarget.dataset);
  holdDelete();
});
at('ending-go').addEventListener('click', ({ currentTarget }) => {
  if (!doubt?.deletes) return;
  meant = !('held' in currentTarget.dataset);
  holdDelete();
});
onPress(at('ending-go'), async () => {
  if (!doubt || (doubt.deletes && !meant)) return;
  await doubt.run();
  // It has had its answer: what it stood in place of is back.
  if (account) noDoubt();
}, 'ending-says');

async function remove() {
  say('ending-says');
  const { number, since } = account.person;
  const answer = await call('/api/delete', { number, since });
  const { status, body } = answer;
  if (status === 200) return leave('deleted');
  if (body.error === 'not-fresh') return stale('delete');
  if (status === 0 || status >= 500) {
    unfinished = true;
    await render();
    return say('ending-says', 'unfinished');
  }
  // Nobody is signed in here. The account may be gone only where a try of this press brought no answer.
  return failed(answer, 'ending-says', { deleting: answer.lost });
}
onPress(at('delete-now'), () => (meant
  ? sure('sure-delete', remove, { deletes: true }) : undefined), 'ending-says');
// A controller's Circle answers the question that stands, or closes the panel that is open.
onBack(() => {
  // Behind another view, such as that of a refund, nothing of this one is open to the eye.
  if (!isShown('account')) return false;
  const was = panel;
  if (doubt) noDoubt();
  else if (asking) answered();
  else if (was) {
    say('ending-says');
    panel = null;
    render().then(() => at(was).focus());
  } else return false;
  return true;
});

onPress(at('keep-account'), async () => {
  say('ending-says');
  noDoubt();
  panel = null;
  await render();
  at('delete').focus();
});

for (const button of document.querySelectorAll('[data-again]')) {
  onPress(button, async () => {
    say('ending-says');
    const goal = button.dataset.again;
    const { number } = account.person;
    const held = await google({ goal, keep: isUsBrowser(place), ...from, number, before: account.signedInAt });
    if (held === 'signed-out') await over();
    else if (held === 'other-account') await failed({ body: { error: held } }, 'ending-says');
    else if (held) await say('ending-says', held);
  }, 'ending-says');
}

for (const button of document.querySelectorAll('[data-code]')) {
  onPress(button, () => {
    const { title, chapter } = from;
    const about = { fresh: button.dataset.code, ...(title && { title }), ...(chapter && { chapter }) };
    go(`/signin?${new URLSearchParams(about)}`);
  });
}

onPress(at('reload'), load);

onPress(at('close'), async () => {
  say('back-says');
  window.close();
  await rest(1500);
  await say('back-says', 'close');
});

addEventListener('focus', look);
document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });

// What purchases.js asks of this page.
const hooks = { paid, reload: load, settings, over, leave, save: saveFile };

// ---- the page ----------------------------------------------------------------

linkSignIn(from);
// In a window the way back is the X in its corner.
if (from.title && !slim) {
  const title = titleOf(from.title, copy.name);
  at('back').hidden = false;
  for (const each of document.querySelectorAll('[data-title]')) each.textContent = title.name;
  at('play').href = playUrl(title, copy, from.chapter);
}

// The store's window, loaded anew at the form of somebody new, goes back to that form with what Google answered.
// With somebody signed in, the account is what there is to show.
if (answerWaits() && await signedInSince() === null) {
  location.replace(here('/finish'));
  await new Promise(() => {});
}
if (hasMark()) await load();
else await view('intro');

// In a window: somebody signed in, or out, in another tab. A page that says how an account was left stays.
if (slim) watchMark(() => {
  if (isShown('loading')) return false;
  return ['account', 'paid', 'intro'].some(isShown) ? look() : true;
});
