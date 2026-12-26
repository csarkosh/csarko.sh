/**
 * home.js: the first page: what an account is for or, where the mark says that somebody is signed in, the account.
 * What it shows of the account is the last good answer, and every press that acts on the account names its number.
 */

import { call, quietFor } from './call.js';
import { isUsBrowser } from './countries.js';
import {
  at, change, copy, gpc, hasMark, isBusy, isShown, linkSignIn, named, onPress, place, rest, say, saying, view,
} from './page.js';
import { begin, endTrip, takeGoal } from './start.js';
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

const country = at('country');
const save = at('save-country');
const boxes = [...document.querySelectorAll('[data-panel]')];

// ---- what is shown -----------------------------------------------------------

/**
 * Puts "Delete my account" off for a second: it looks so, and no press on it counts. A timer ends it and not a look
 * at the clock: where the page was stuck for a while, that would take an early press for a late one.
 */
function holdDelete() {
  const button = at('delete-now');
  button.dataset.held = '';
  clearTimeout(holding);
  holding = setTimeout(() => {
    // A press that is still going on began too early.
    if (button.matches(':active')) holdDelete();
    else delete button.dataset.held;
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
  at('record').checked = person.record;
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
  for (const each of ['country-says', 'record-says', 'ending-says']) say(each);
}

/**
 * Leaves the account, and keeps nothing of it: the next to use this browser may be somebody else. What appears
 * next may be another account, also under the same number.
 */
async function leave(name) {
  comeBackTo = null;
  clear();
  endTrip();
  await view(name);
  account = null;
  at('number').textContent = '';
  at('email').textContent = '';
  country.value = '';
}

/** An account that was made anew has the number of the one before it, but not since when. */
const another = (one, other) => one.number !== other.number || one.since !== other.since;

/** Takes a good answer of the service in. */
function take(answer) {
  const before = account?.person;
  const other = before !== undefined && another(before, answer.person);
  account = answer;
  if (other) clear();
  // Somebody is signed in: an earlier press on "Sign out everywhere" did not end that.
  unsure = false;
  // The button that this sentence names is there only with a fresh sign-in.
  if (!answer.fresh && saying('ending-says') === 'unfinished') say('ending-says');
  if (answer.person.record) asking = false;
  // A choice that is not saved yet stays, unless what is stored has changed.
  if (other || before?.country !== answer.person.country) country.value = answer.person.country;
  offerSave();
}

async function openPanel(goal) {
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
  if (status === 401) {
    await over();
    return false;
  }
  if (status === 200) take(body);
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
  if (status === 200) await show(body);
  else await (status === 401 ? leave('ended') : view('trouble'));
}

/** When the page is looked at again, who is signed in may have changed. */
async function look() {
  // The press that brought the page to the front may not have been meant for what lies there.
  holdDelete();
  if (isBusy() || unfinished || quietFor() < 2000 || !(isShown('account') || hasMark())) return;
  const { status, body } = await call('/api/me');
  // What a newer press brings is newer than this.
  if (isBusy()) return;
  if (status === 200) await show(body);
  else if (status === 401 && isShown('account')) await leave('ended');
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

onPress(at('out'), async () => {
  say('ending-says');
  const answer = await call('/api/signout');
  if (answer.status === 200) await leave('out');
  else await failed(answer, 'ending-says');
}, 'ending-says');

onPress(at('everywhere'), async () => {
  say('ending-says');
  const answer = await call('/api/signout', { number: account.person.number, everywhere: true });
  const { status, lost } = answer;
  // Signed out after an answer that never came, or a failed one: then it was this page that did it.
  if (status === 200 || (status === 401 && (lost || unsure))) return leave('everywhere');
  unsure ||= status === 0 || status >= 500;
  return failed(answer, 'ending-says');
}, 'ending-says');

/** Saves the answer as a file that can be read. */
function saveFile(data) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = 'csarko-sh-account.json';
  link.click();
  // Not at once, or some browsers save nothing.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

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
onPress(at('delete-now'), async () => {
  if (!meant) return;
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
}, 'ending-says');
onPress(at('keep-account'), async () => {
  say('ending-says');
  panel = null;
  await render();
  at('delete').focus();
});

for (const button of document.querySelectorAll('[data-again]')) {
  onPress(button, async () => {
    say('ending-says');
    const goal = button.dataset.again;
    const { number } = account.person;
    const held = await begin({ goal, keep: isUsBrowser(place), ...from, number, before: account.signedInAt });
    if (held === 'signed-out') await over();
    else if (held === 'other-account') await failed({ body: { error: held } }, 'ending-says');
    else if (held) await say('ending-says', held);
  }, 'ending-says');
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

// ---- the page ----------------------------------------------------------------

linkSignIn(from);
if (from.title) {
  const title = titleOf(from.title, copy.name);
  at('back').hidden = false;
  for (const each of document.querySelectorAll('[data-title]')) each.textContent = title.name;
  at('play').href = playUrl(title, copy, from.chapter);
}

if (hasMark()) await load();
else await view('intro');
