// The way a person goes, in a real browser: from a title through Google and the form to the account, and back. Every
// step is a person's: presses, touches, keys, typed addresses, Back, a reload, closing a tab and looking at another
// one. Nobody is signed in by a helper and nothing is put into a page or its storage. What a test does besides is to
// let time pass, on the service's clock and on a page's, to read what is stored and what cookies there are, and, as a
// title's own game would, to say that a chapter was reached. The first way goes through the window over the title;
// the rest go through the account pages in a tab, as they open in a browser that cannot show the window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  DIALOG, VIEW, address, at, becomes, choose, circle, drawn, folder, framed, later, line, menu, noted, onPath, open,
  opened, origin, outline, pressDelete, pressIn, ready, says, seenView, settled, shown, standing, stored, tabsOf, ticked,
  title, until, visible, watch,
  nth,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CALLS = ['me', 'settings', 'signout', 'delete', 'download', 'start', 'finish', 'note'];
const TROUBLE = 'Something is not working here right now. Try again in a minute.';
const PURCHASES_GO = 'Your purchases go with the account. Buying them again is the only way back.';
const ADA = 'ada@example.com';
const BEN = 'ben@example.com';
// Without modal dialogs a title has no window over it.
const NO_WINDOW = 'delete HTMLDialogElement.prototype.showModal;';

// ---- what a person does ------------------------------------------------------

/** A browser of its own, or with `beside` one more tab of it, on the test's title with its mark drawn. */
async function onTitle(options = {}, page = '') {
  await ready();
  // With the pages' own waits of a second, as a person has them, also in the tabs that the title opens.
  const tab = await open(`${title}${page}`, { patience: true, first: NO_WINDOW, ...options });
  await tab.wait('window.account !== undefined');
  return tab;
}

/** A second title of the test's, one that has chapters: the same page, marked as Noise Floor. */
async function onChapters(options) {
  await ready();
  const site = path.join(folder, 'test', 'site');
  const page = readFileSync(path.join(site, 'index.html'), 'utf8');
  const other = page.replace("mark('dayhike'", "mark('noisefloor'");
  assert.notEqual(other, page);
  writeFileSync(path.join(site, 'chapters.html'), other);
  return onTitle(options, 'chapters.html');
}

/** Presses the mark and the first line of its menu, and gives the tab that opens. */
async function pressMark(tab, by = 'click') {
  // A tab that was put away while its menu was leaving draws the end of that once it is looked at again, and takes no
  // press for the title until then.
  await tab.front();
  await opened(tab, false);
  const before = await tabsOf(tab);
  await tab[by]('#slot');
  await opened(tab);
  await tab[by](line());
  let found;
  await until(async () => (found = (await tabsOf(tab)).find((each) => !before.includes(each))), 'a new tab');
  return watch(found);
}

/** Presses the mark and the first line of its menu, and waits for the window over the title. */
async function pressIntoWindow(tab, by = 'click') {
  await tab.front();
  await opened(tab, false);
  await tab[by]('#slot');
  await opened(tab);
  await until(async () => (await menu(tab)).lines[0][1] === null, 'the window has come');
  await tab[by](line());
  await standing(tab);
}

/** On /signin: Continue with Google and her button there. Ends on the form where she is new, or on the account. */
async function continues(tab, person = 'Ada', by = 'click') {
  await visible(tab, '#ready');
  await tab[by]('#google');
  await choose(tab, person, by);
  await tab.wait(`location.hostname.startsWith('accounts.')
    && ['form', 'account'].includes(document.querySelector('main [data-view]:not([hidden])')?.dataset.view)`);
  await settled(tab);
}

/** The whole sign-in from /signin to the account, with the form as it stands where she is new. */
async function joins(tab, person = 'Ada', by = 'click') {
  await continues(tab, person, by);
  if (await seenView(tab) === 'form') {
    await tab[by]('#agreed');
    await tab[by]('#make');
  }
  await shown(tab, 'account');
  return tab;
}

/**
 * She comes back to a tab of the account some seconds after she went to look at `from`. Bringing it to the front
 * tells the page by itself; only the seconds are told to it, as it goes by its own clock, which `later` does not move.
 */
async function comesBack(tab, from) {
  await from.front();
  const before = tab.calls.length;
  await tab.eval('window.ahead += 3_000');
  await tab.front();
  await until(() => tab.calls.length > before && tab.calls.at(-1).to !== null, 'the page asks who is signed in');
  await settled(tab);
}

/** She looks at the title again, and it comes to show this mark. */
async function titleShows(tab, mark) {
  await tab.front();
  await becomes(tab, mark, '#slot', 5_000);
}

/** The time that a title's page is on the screen, which it measures itself. */
const plays = (tab, minutes) => tab.eval(`window.ahead += ${minutes * MINUTE}`);
/** What the game of a title does when a chapter is reached: the test's bare page has no game to do it. */
const reaches = (tab, id, chapter) => tab.eval(`window.account.note('${id}', '${chapter}')`);

// ---- what a person sees, and what is stored ----------------------------------

const heading = (tab) => tab.text(`${VIEW} h1`);
const email = (tab) => tab.text('#email');
const country = (tab) => at(tab, "document.querySelector('#country').selectedOptions[0].textContent");
const people = () => stored.rows('people');
const rows = () => stored.rows('activity');
const unanswered = (tab) => tab.calls.filter((call) => call.to === null);
const session = async (tab) => (await tab.cookies()).find((each) => each.name === '__session');

/** The only account, with its number. */
async function theAccount() {
  const [person, ...more] = await people();
  assert.deepEqual(more, []);
  return { ...person, number: person.id };
}

/** Presses Download my data, or `press`es it otherwise, and gives the file that the browser saves. */
async function downloads(tab) {
  const into = mkdtempSync(path.join(folder, 'downloads-'));
  await tab.downloads(into);
  await tab.click('#download');
  let text;
  await until(() => {
    try {
      text = readFileSync(path.join(into, 'csarko-sh-account.json'), 'utf8');
      return Boolean(JSON.parse(text));
    } catch {
      return false; // Not there yet, or not the whole of it.
    }
  }, 'the file is saved');
  return { text, data: JSON.parse(text) };
}

// ---- the tests ---------------------------------------------------------------

for (const [how, by, width, height] of [
  ['by mouse at 1280 px', 'click', 1280, 800], ['by touch at 390 px', 'tap', 390, 844],
]) {
  test(`from the mark to a new account and back to the title, which was never loaded again, ${how}`, LIMIT,
    async () => {
      const game = await onTitle({ width, height, first: '' });
      assert.deepEqual(await drawn(game), outline);
      await game.eval("window.kept = 'since the first load'");

      await pressIntoWindow(game, by);
      await framed(game, "location.pathname + location.search === '/w/signin?at=games&title=dayhike'");
      assert.equal((await tabsOf(game)).length, 1);
      assert.equal(await at(game, 'location.href'), title);

      // Google has a tab of its own, which asks a new person what is left to ask and then closes itself.
      const before = await tabsOf(game);
      await pressIn(game, '#google', by);
      let found;
      await until(async () => (found = (await tabsOf(game)).find((each) => !before.includes(each))), 'a new tab');
      const tab = watch(found);
      await choose(tab, 'Ada', by);
      await shown(tab, 'form');
      assert.equal(await tab.text('#who'), `A new account for ${ADA}`);
      assert.equal(await country(tab), 'United States');
      assert.equal(await ticked(tab, '#agreed'), false);
      await tab[by]('#agreed');
      await tab[by]('#make');
      await until(async () => (await tabsOf(game)).length === 1, 'the tab closes itself');
      const made = await theAccount();
      assert.deepEqual([made.email, made.country], [ADA, 'US']);

      // The window follows to the account, and its X leads back.
      await framed(game, `document.querySelector('#email')?.textContent === '${ADA}'`);
      // Its X moves up as the window grows with the account: it is pressed once it stands.
      await until(() => game.eval(`new Promise((done) => {
        const top = () => ${DIALOG}.getBoundingClientRect().top;
        const was = top();
        setTimeout(() => done(top() === was && !${DIALOG}.getAnimations({ subtree: true }).length), 500);
      })`), 'the window stands still');
      await game[by]('cs-window >>> button');
      await game.wait(`!${DIALOG}`);
      await becomes(game, circle('A'), '#slot', 5_000);
      assert.equal(await at(game, 'window.kept'), 'since the first load');

      await pressIntoWindow(game, by);
      await framed(game, `location.pathname === '/w' && document.querySelector('#email')?.textContent === '${ADA}'`);
      assert.equal((await tabsOf(game)).length, 1);
    });
}

test('somebody from Germany finds the box empty and no record chosen, says no to it, and yes to it later', LIMIT,
  async () => {
    const game = await onTitle({ language: 'en-DE', zone: 'Europe/Berlin' });
    const tab = await pressMark(game);
    await visible(tab, '#ready');
    assert.equal(await ticked(tab, '#keep'), false);
    await continues(tab);
    assert.equal(await heading(tab), 'Almost there');
    assert.equal(await country(tab), 'Germany', 'her language and her clock agree on it');

    // The label gives the list the keyboard, and what is typed chooses in it. Another country first, so that the
    // choice of hers is seen to be made.
    await tab.click('label[for=country]');
    // On Linux the label opens the list too, and an open one keeps the keys to itself.
    if (await at(tab, "document.querySelector('#country').matches(':open')")) await tab.press('Escape');
    await tab.type('france');
    assert.equal(await country(tab), 'France');
    // Longer than a list takes what is typed for one word.
    await delay(1_200);
    await tab.type('germany');
    assert.equal(await country(tab), 'Germany');
    await settled(tab);
    await visible(tab, '#record-switch', false);
    await visible(tab, '#record-ask');
    const buttons = await at(tab, `[...document.querySelectorAll('#record-ask label')].map((each) => each.innerText)`);
    assert.deepEqual(buttons.map((each) => each.trim()), ['Yes', 'No thanks']);
    assert.equal(await at(tab, "document.querySelectorAll('[name=record]:checked').length"), 0);
    await tab.click('label:has([value=no])');
    await tab.click('#agreed');
    await tab.click('#make');
    await shown(tab, 'account');
    const made = await theAccount();
    assert.deepEqual([made.country, made.record], ['DE', false]);
    assert.equal((await session(tab)).expires, -1, 'a cookie that goes with the browser');

    await titleShows(game, circle('A'));
    await reaches(game, 'sample', 'one');
    await plays(game, 2);
    await tab.front();
    await game.front();
    await settled(game);
    assert.deepEqual([noted(game), await rows()], [[], []], 'what she plays leaves no row');

    await comesBack(tab, game);
    assert.equal(await ticked(tab, '#record'), false);
    await tab.click('#record');
    await says(tab, 'record-says', 'on');
    assert.equal(await tab.text('#record-says'), 'Switched on.');
    assert.equal((await theAccount()).record, true);
    await game.front();
    await until(async () => (await rows()).some((row) => row.title === 'dayhike' && row.person === made.number),
      'from then on the title leaves a row');
  });

test('Cancel at Google says that nothing happened, keeps the title, the chapter and the box, and Continue again '
  + 'works to the end', LIMIT, async () => {
  const game = await onTitle();
  const tab = await pressMark(game);
  await visible(tab, '#ready');
  // An address with a chapter, typed: the script for titles does not lead anybody to one yet.
  await tab.go(`${origin()}/signin?title=noisefloor&chapter=party`);
  await visible(tab, '#ready');
  assert.equal(await ticked(tab, '#keep'), true);
  await tab.click('#keep');
  await tab.click('#google');
  await choose(tab, 'Cancel');
  await tab.wait("location.pathname === '/signin' && document.readyState === 'complete'");
  await visible(tab, '#ready');
  assert.equal(await tab.text('#why'), 'Nothing happened. You can try again.');
  // The empty fragment is the service's, so that nothing of Google's own stays in the address.
  assert.equal(await address(tab), '/signin?why=cancelled&title=noisefloor&chapter=party#_');
  assert.equal(await ticked(tab, '#keep'), false);
  assert.deepEqual([await people(), await stored.rows('sessions'), await session(tab)], [[], [], undefined]);
  await game.front();
  await settled(game);
  assert.deepEqual(await drawn(game), outline);

  await tab.front();
  await joins(tab);
  assert.equal(await address(tab), '/?back=noisefloor&chapter=party');
  assert.equal(await tab.text('#close'), 'Back to Noise Floor');
  assert.equal(await at(tab, "new URL(document.querySelector('#play').href).search"), '?reel=party');
  assert.deepEqual((await stored.rows('sessions')).map((each) => each.keep), [false]);
  await titleShows(game, circle('A'));
});

/**
 * A page of ours as somebody who is signed in comes to it, which ends at the account: /signin only sends them on. No
 * error is said there and there is no form.
 */
async function unharmed(tab) {
  await tab.wait(`location.pathname !== '/signin' && ['account', 'trouble', 'late', 'cookies', 'gone', 'ended',
    'intro', 'form'].includes(document.querySelector('${VIEW}')?.dataset.view)`);
  assert.equal(await seenView(tab), 'account');
  assert.equal(await email(tab), ADA);
  const said = await at(tab, `[...document.querySelectorAll('main [data-say]')].filter((each) => each.checkVisibility())
    .map((each) => each.innerText)`);
  assert.deepEqual(said, []);
  assert.equal(await at(tab, "Boolean(document.querySelector('#form')?.checkVisibility())"), false);
}

test('after the account is made, /finish typed anew, a reload, Back and Google a second time show no error and no '
  + 'form', LIMIT, async () => {
  const game = await onTitle();
  const tab = await joins(await pressMark(game));
  const made = await theAccount();

  await tab.go(`${origin()}/finish`);
  await onPath(tab, '/');
  await unharmed(tab);
  await tab.reload();
  await unharmed(tab);

  // Back as far as Google, past what of ours lies before it, and her there again.
  const atGoogle = () => at(tab, "location.hostname === 'google.csarko.localhost'");
  for (let i = 0; i < 5 && !await atGoogle(); i += 1) {
    assert.equal(await tab.back(), true);
    if (!await atGoogle()) await unharmed(tab);
  }
  assert.equal(await atGoogle(), true);
  await choose(tab);
  await tab.wait("location.hostname.startsWith('accounts.') && document.readyState === 'complete'");
  // Google's answer is used up, so it is /signin that hears of it, and it sends her on to the account.
  await unharmed(tab);
  await onPath(tab, '/');

  // And Back from there, for as long as there is a page before.
  let pastGoogle = false;
  for (let i = 0; i < 8 && await tab.back(); i += 1) {
    await tab.wait("document.readyState === 'complete'");
    if (await atGoogle()) pastGoogle = true;
    else await unharmed(tab);
  }
  assert.ok(pastGoogle);
  // The page it all began at was /signin, which sends her on.
  await onPath(tab, '/?back=dayhike');
  assert.deepEqual(await theAccount(), made);
});

test('a reload while the form is open shows the form again, and it still makes the account', LIMIT, async () => {
  const tab = await pressMark(await onTitle());
  await continues(tab);
  await tab.click('#agreed');
  await tab.reload();
  await shown(tab, 'form');
  assert.equal(await heading(tab), 'Almost there');
  assert.equal(await tab.text('#who'), `A new account for ${ADA}`);
  assert.equal(await ticked(tab, '#agreed'), false);
  assert.deepEqual(await people(), []);
  await tab.click('#agreed');
  await tab.click('#make');
  await shown(tab, 'account');
  assert.equal(await email(tab), ADA);
  assert.equal((await theAccount()).email, ADA);
});

test('a form that is loaded again long after Google answered asks for a new sign-in, which keeps the title and the '
  + 'chapter', LIMIT, async () => {
  const tab = await pressMark(await onTitle());
  await tab.go(`${origin()}/signin?title=noisefloor&chapter=party`);
  await continues(tab);
  // As after a phone has thrown the page away. The page goes by the clock of the day, the service by its own.
  later(11 * MINUTE);
  await tab.later(11 * MINUTE);
  await tab.reload();
  await shown(tab, 'late');
  assert.equal(await tab.text(`${VIEW} p`), 'That took too long. Please sign in again.');
  await tab.click(`${VIEW} a`);
  await onPath(tab, '/signin?title=noisefloor&chapter=party');
  await joins(tab);
  assert.equal(await address(tab), '/?back=noisefloor&chapter=party');
  assert.equal(await tab.text('#close'), 'Back to Noise Floor');
});

test('after Cancel and then a sign-in, Back says nothing of the Cancel to her', LIMIT, async () => {
  const tab = await pressMark(await onTitle());
  await visible(tab, '#ready');
  await tab.click('#google');
  await choose(tab, 'Cancel');
  await tab.wait("location.pathname === '/signin' && document.readyState === 'complete'");
  await joins(tab);
  const atGoogle = () => at(tab, "location.hostname === 'google.csarko.localhost'");
  for (let i = 0; i < 5 && await tab.back(); i += 1) {
    await tab.wait("document.readyState === 'complete'");
    if (!await atGoogle()) await unharmed(tab);
  }
  // Back ends at /signin, where it began, which sends her on.
  await onPath(tab, '/?back=dayhike');
});

test('a double click on Continue with Google makes one attempt, one session and one account', LIMIT, async () => {
  const tab = await pressMark(await onTitle());
  await visible(tab, '#ready');
  await tab.click('#google', undefined, { twice: true });
  await choose(tab);
  await shown(tab, 'form');
  await tab.click('#agreed');
  await tab.click('#make');
  await shown(tab, 'account');
  assert.equal(tab.calls.filter((call) => call.path === '/api/start').length, 1);
  assert.equal((await stored.rows('attempts')).length, 1);
  assert.equal((await stored.rows('sessions')).length, 1);
  assert.equal((await people()).length, 1);
});

test("two sign-in tabs and two people: the last one signed in is shown in both, and the first one's account is as it "
  + 'was', LIMIT, async () => {
  const game = await onTitle();
  const first = await pressMark(game);
  await game.front();
  const second = await pressMark(game);
  for (const tab of [first, second]) {
    await tab.front();
    await visible(tab, '#ready');
    await tab.click('#google');
    await tab.wait("location.hostname === 'google.csarko.localhost'");
  }
  const toTheEnd = async (tab, person) => {
    await tab.front();
    await choose(tab, person);
    await shown(tab, 'form');
    await tab.click('#agreed');
    await tab.click('#make');
    await shown(tab, 'account');
  };
  await toTheEnd(first, 'Ada');
  const ada = await theAccount();
  const waysOf = (number) => stored.rowsFor('identities', number);
  const ways = await waysOf(ada.number);
  // So that the title has drawn the first one's letter, and has to take it away again.
  await titleShows(game, circle('A'));
  await toTheEnd(second, 'Ben');

  await comesBack(first, second);
  assert.equal(await heading(first), 'Your account');
  assert.equal(await email(first), BEN);
  await titleShows(game, circle('B'));
  assert.equal((await people()).length, 2);
  const { id, ...held } = (await people()).find((each) => each.id === ada.number);
  const { number, id: before, ...was } = ada;
  assert.deepEqual([id, held], [number, was]);
  assert.deepEqual(await waysOf(ada.number), ways);
});

/** Every call of this tab is answered by `how` from here on; without it they reach the service again. */
function answerAll(tab, how) {
  for (const call of CALLS) tab.answer(`/api/${call}`, how);
}

for (const [what, how] of [['gives no answer', 'cut'], ["answers with a page of Hosting's", { html: 503 }]]) {
  test(`while the service ${what}, each page says so, the title stays as it is, and once it is back Try again ends `
    + 'what was begun', LIMIT, async () => {
    const answers = Object.fromEntries(CALLS.map((call) => [`/api/${call}`, how]));
    const game = await onTitle();
    const account = await joins(await pressMark(game));
    await titleShows(game, circle('A'));
    const page = () => at(game, 'document.documentElement.outerHTML');
    const before = await page();
    await account.front();
    // A sign-in begun in one more tab, at /signin as a title links to it. It sends on who it knows to be signed in, so
    // it is told that nobody is, as where she signed in elsewhere after it had asked.
    const unheard = { '/api/me': nth({ 1: { status: 200, body: { person: null } } }) };
    const atGoogle = await open('/signin?title=dayhike', { beside: game, answers: unheard, patience: true });
    await visible(atGoogle, '#ready');
    await atGoogle.click('#google');
    await atGoogle.wait("location.hostname === 'google.csarko.localhost'");

    for (const tab of [game, account, atGoogle]) answerAll(tab, how);
    await atGoogle.front();
    await choose(atGoogle);
    await shown(atGoogle, 'trouble');
    assert.equal(await heading(atGoogle), 'Not signed in yet');
    assert.equal(await atGoogle.text(`${VIEW} p`), TROUBLE);
    assert.equal(await atGoogle.text(`${VIEW} button`), 'Try again');

    await account.front();
    await account.go(`${origin()}/?back=dayhike`);
    await shown(account, 'trouble');
    assert.equal(await account.text(`${VIEW} p`), TROUBLE);

    // As somebody who is signed in, whose press asks since when, and as somebody who is not.
    for (const where of [{ beside: game }, {}]) {
      const signin = await open('/signin?title=dayhike', { ...where, answers, patience: true });
      await visible(signin, '#ready');
      await signin.click('#google');
      await says(signin, 'start-says', 'trouble');
      assert.equal(await signin.text('#start-says'), TROUBLE);
      assert.equal(await at(signin, 'location.origin'), origin());
      assert.equal(await address(signin), '/signin?title=dayhike');
    }

    const told = noted(game).length;
    await game.front();
    await game.reload();
    await game.wait('window.account !== undefined');
    await becomes(game, circle('A'), '#slot', 5_000);
    await until(() => noted(game).length > told && !unanswered(game).length, 'what the title tells is lost');
    await settled(game);
    assert.equal(await page(), before);
    assert.deepEqual(game.problems, []);

    for (const tab of [game, account, atGoogle]) answerAll(tab);
    await atGoogle.front();
    await atGoogle.click(`${VIEW} button`);
    await shown(atGoogle, 'account');
    assert.equal(await email(atGoogle), ADA);
    assert.equal((await stored.rows('attempts')).filter((each) => each.usedAt).length, 2, 'the sign-in has ended');
    await account.front();
    await account.click('#reload');
    await shown(account, 'account');
    assert.equal(await email(account), ADA);
  });
}

test('she deletes her account after signing in once more, and a new one of hers has the same number and nothing '
  + 'of before', LIMIT, async () => {
  const game = await onTitle();
  const tab = await joins(await pressMark(game));
  const made = await theAccount();
  assert.equal(made.record, true);
  await titleShows(game, circle('A'));
  await until(async () => (await rows()).some((row) => row.kind === 'open'), 'the title that she plays has a row');
  const old = (await rows()).map((row) => row.at.toISOString());

  later(11 * MINUTE);
  await comesBack(tab, game);
  await tab.click('#delete');
  await visible(tab, '[data-panel=delete]');
  assert.equal(await tab.text('[data-panel=delete] [data-when=stale] p'),
    'First sign in once more, so that nobody else can delete it.');
  await tab.click('[data-again=delete]');
  await choose(tab);
  await shown(tab, 'account');
  await visible(tab, '[data-panel=delete] [data-when=fresh]');
  assert.equal(await tab.text('[data-panel=delete] > p'), PURCHASES_GO);
  assert.equal(await tab.text('#delete-now'), 'Delete my account');
  await pressDelete(tab);
  await shown(tab, 'deleted');
  assert.equal(await heading(tab), 'Your account is deleted');

  for (const name of ['people', 'identities', 'sessions', 'activity']) {
    assert.deepEqual(await stored.rows(name), [], name);
  }
  assert.deepEqual((await stored.rows('deletions')).map(({ id, done }) => [id, done]), [[made.number, true]]);
  // What the privacy page says stays until the hour of a sign-in is over: her number, the title and two scrambled
  // values, and no address.
  const promised = ['id', 'goal', 'person', 'title', 'chapter', 'keptHash', 'vHash', 'usedAt', 'endsAt'];
  const attempts = await stored.rows('attempts');
  assert.deepEqual(attempts.flatMap(Object.keys).filter((key) => !promised.includes(key)), []);
  assert.equal(JSON.stringify(attempts).includes('@'), false);

  await titleShows(game, outline);
  const told = noted(game).length;
  await plays(game, 2);
  await tab.front();
  await game.front();
  await settled(game);
  assert.equal(noted(game).length, told, 'the title tells nothing more');
  assert.deepEqual(await rows(), []);

  const again = await pressMark(game);
  await continues(again);
  assert.equal(await heading(again), 'Almost there');
  await again.click('#agreed');
  await again.click('#make');
  await shown(again, 'account');
  const anew = await theAccount();
  assert.equal(anew.number, made.number);
  assert.ok(anew.createdAt > made.createdAt);
  const { data } = await downloads(again);
  assert.deepEqual([data.account.number, data.account.since], [made.number, anew.createdAt.toISOString()]);
  assert.equal(data.signIns.length, 1);
  assert.deepEqual(data.activity.filter((row) => old.includes(row.at) || row.at < data.account.since), []);
  assert.deepEqual(data.orders, []);
});

test('choosing somebody else at the sign-in before a deletion changes nothing, and Ada comes back to the open panel',
  LIMIT, async () => {
    const game = await onTitle();
    const tab = await joins(await pressMark(game));
    const made = await theAccount();
    later(11 * MINUTE);
    await comesBack(tab, game);
    await tab.click('#delete');
    await visible(tab, '[data-panel=delete] [data-when=stale]');
    await tab.click('[data-again=delete]');
    await choose(tab, 'Ben');
    await shown(tab, 'other-account');
    assert.equal(await heading(tab), 'Sign in again');
    assert.equal(await tab.text(`${VIEW} p`), 'That is a different account. Nothing was changed.');
    assert.deepEqual((await people()).map((each) => each.email), [ADA]);
    assert.deepEqual((await stored.rows('identities')).filter((each) => each.person !== made.number), []);
    assert.deepEqual((await stored.rows('sessions')).map((each) => each.person), [made.number]);
    await titleShows(game, circle('A'));

    await tab.front();
    await tab.click('#other');
    await choose(tab, 'Ada');
    await shown(tab, 'account');
    assert.equal(await email(tab), ADA);
    await visible(tab, '[data-panel=delete] [data-when=fresh]');
    assert.equal(await tab.text('[data-panel=delete] > p'), PURCHASES_GO);
    await tab.click('#keep-account');
    await visible(tab, '[data-panel=delete]', false);
    assert.equal((await theAccount()).number, made.number);
  });

test('the file that she downloads holds her address, her country, the title, the chapter and the minutes, and '
  + 'nothing of another account', LIMIT, async () => {
  const theirs = await onChapters();
  await joins(await pressMark(theirs), 'Ben');
  await titleShows(theirs, circle('B'));
  await reaches(theirs, 'noisefloor', 'ear');
  await until(async () => (await rows()).some((row) => row.chapter === 'ear'), "Ben's chapter");

  const game = await onChapters();
  const tab = await joins(await pressMark(game));
  await titleShows(game, circle('A'));
  await reaches(game, 'noisefloor', 'flat');
  await until(async () => (await rows()).some((row) => row.chapter === 'flat'), 'her chapter');
  await plays(game, 2);
  await tab.front();
  const mine = async () => (await people()).find((each) => each.email === ADA).id;
  const number = await mine();
  await until(async () => (await rows()).some((row) => row.person === number && row.minutes === 2), 'the minutes');
  // The other one goes on too, after her account was made: no date keeps this row out of her file.
  await theirs.front();
  await reaches(theirs, 'noisefloor', 'house');
  await until(async () => (await rows()).some((row) => row.chapter === 'house'), "Ben's later chapter");
  await tab.front();

  const { text, data } = await downloads(tab);
  assert.deepEqual([data.account.number, data.account.email, data.account.country], [number, ADA, 'US']);
  assert.deepEqual(
    data.activity.map((row) => [row.title, row.kind, row.chapter, row.minutes]).sort(),
    [['noisefloor', 'chapter', 'flat', 0], ['noisefloor', 'open', null, 2], ['noisefloor', 'signin', null, 0]],
  );
  const other = (await people()).find((each) => each.email === BEN);
  assert.ok(other);
  for (const bens of [BEN, other.id, '"ear"', '"house"']) assert.equal(text.includes(bens), false, bens);
  assert.equal(data.signIns.length, 1);
});

test('Sign out leaves the other browser signed in; after Sign out everywhere it learns so at the next press on its '
  + 'mark', LIMIT, async () => {
  const one = await onTitle();
  let tab = await joins(await pressMark(one));
  const two = await onTitle();
  const there = await joins(await pressMark(two));
  assert.equal((await stored.rows('sessions')).length, 2);

  await tab.front();
  await tab.click('#out');
  await shown(tab, 'out');
  assert.equal(await heading(tab), "You're signed out");
  await titleShows(one, outline);
  await comesBack(there, two);
  assert.equal(await seenView(there), 'account');
  assert.equal(await email(there), ADA);
  await titleShows(two, circle('A'));

  await tab.front();
  await tab.click(`${VIEW} a`);
  await joins(tab);
  await there.close();
  await tab.click('#everywhere');
  await shown(tab, 'everywhere');
  assert.equal(await heading(tab), "You're signed out everywhere");
  assert.deepEqual(await stored.rows('sessions'), []);

  // The title goes by the cookie and asks nobody.
  await two.front();
  await settled(two);
  assert.deepEqual(await drawn(two), circle('A'));
  assert.deepEqual(two.calls.filter((call) => call.path !== '/api/note'), []);
  tab = await pressMark(two);
  await shown(tab, 'ended');
  assert.equal(await heading(tab), "You're not signed in here any more");
  await titleShows(two, outline);
});

/** Presses the mark, gives the state that the account page comes to, and closes it. */
async function comesAfter(game, days) {
  later(days * DAY);
  await game.front();
  const tab = await pressMark(game);
  await tab.wait(`['account', 'ended'].includes(document.querySelector('${VIEW}')?.dataset.view)`);
  await settled(tab);
  const found = await seenView(tab);
  if (found === 'account') assert.equal(await email(tab), ADA);
  else assert.equal(await heading(tab), "You're not signed in here any more");
  await tab.close();
  return found;
}

test('with "Keep me signed in" she is signed in after 100 days and after 100 more, and not 181 days after her last '
  + 'visit', LIMIT, async () => {
  const game = await onTitle();
  const tab = await pressMark(game);
  await visible(tab, '#ready');
  assert.equal(await ticked(tab, '#keep'), true);
  await joins(tab);
  await tab.close();
  assert.equal(await comesAfter(game, 100), 'account');
  assert.equal(await comesAfter(game, 100), 'account');
  assert.equal(await comesAfter(game, 181), 'ended');
  await titleShows(game, outline);
});

test('without "Keep me signed in" she is not signed in three days later', LIMIT, async () => {
  const game = await onTitle();
  const tab = await pressMark(game);
  await visible(tab, '#ready');
  await tab.click('#keep');
  await joins(tab);
  await tab.close();
  assert.equal(await comesAfter(game, 3), 'ended');
  await titleShows(game, outline);
});

// Runs in the page: what has the keyboard, in the mark too, and whether it is seen and seen to have it.
async function keyboardAt({ selector, text }) {
  let el = document.activeElement;
  while (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (el === document.body || el === document.documentElement) return null;
  const middle = () => {
    const box = el.getBoundingClientRect();
    return el.getRootNode().elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  };
  // A page may glide to what gets the keyboard: it is given a moment to arrive.
  for (let left = 100; !el.contains(middle()) && left; left -= 1) {
    await new Promise((done) => { setTimeout(done, 20); });
  }
  const top = middle();
  // The mark has its ring on its drawing.
  const ringed = [el, el.querySelector('svg')].some((each) => each
    && getComputedStyle(each).outlineStyle !== 'none' && parseFloat(getComputedStyle(each).outlineWidth) > 0);
  return {
    what: `${el.outerHTML.slice(0, 120)}, under ${top?.outerHTML.slice(0, 120)}`,
    seen: el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.contains(top),
    ringed,
    wanted: selector ? el.matches(selector) : el.textContent === text,
  };
}

/** Presses `key` until the keyboard is at what is wanted: what a selector names, or `{ text }`. */
async function tabsTo(tab, wanted, key = 'Tab') {
  const sought = typeof wanted === 'string' ? { selector: wanted } : wanted;
  for (let presses = 0; presses < 30; presses += 1) {
    await tab.press(key);
    await settled(tab);
    const found = await tab.eval(`(${keyboardAt})(${JSON.stringify(sought)})`);
    if (!found) continue;
    assert.ok(found.seen, `seen: ${found.what}`);
    assert.ok(found.ringed, `outlined: ${found.what}`);
    if (found.wanted) return;
  }
  assert.fail(`30 presses of ${key} do not reach: ${JSON.stringify(sought)}`);
}

/** The keyboard is on the heading of the state that is shown, or of the panel that is open. */
async function headed(tab, selector = `${VIEW} h1`) {
  await settled(tab);
  assert.equal(await at(tab, `document.activeElement === document.querySelector('${selector}')`), true,
    `the focus is on ${selector}, not on ${await at(tab, 'document.activeElement.outerHTML.slice(0, 80)')}`);
}

test('the whole way works with the keyboard alone, from the title to a deleted account, with what has the focus to '
  + 'be seen', LIMIT, async () => {
  // In Berlin with an American browser no country is filled in.
  const game = await onTitle({ zone: 'Europe/Berlin' });
  const before = await tabsOf(game);
  await tabsTo(game, 'button[aria-label="Sign in"]');
  await game.press('Enter');
  await opened(game);
  // The keyboard is on the menu's first line.
  await game.press('Enter');
  let found;
  await until(async () => (found = (await tabsOf(game)).find((each) => !before.includes(each))), 'a new tab');
  const tab = watch(found);
  await visible(tab, '#ready');
  await tabsTo(tab, '#google');
  await tab.press('Enter');
  const picksAda = async () => {
    await tab.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
    await tabsTo(tab, { text: 'Ada' });
    await tab.press('Enter');
  };
  await picksAda();

  await shown(tab, 'form');
  await headed(tab);
  assert.equal(await country(tab), 'Choose a country');
  await tabsTo(tab, '#country');
  await tab.type('cana');
  assert.equal(await country(tab), 'Canada');
  await tabsTo(tab, '#make');
  // Back up to the box, which she has not ticked yet.
  await tabsTo(tab, '#agreed', 'Shift+Tab');
  await tab.press('Space');
  assert.equal(await ticked(tab, '#agreed'), true);
  await tabsTo(tab, '#make');
  await tab.press('Enter');
  await shown(tab, 'account');
  await headed(tab);
  assert.equal(await email(tab), ADA);
  assert.equal((await theAccount()).country, 'CA');

  later(11 * MINUTE);
  await tab.reload();
  await shown(tab, 'account');
  await headed(tab);
  await tabsTo(tab, '#delete');
  await tab.press('Enter');
  await visible(tab, '[data-panel=delete] [data-when=stale]');
  await headed(tab, '[data-panel=delete] h2');
  await tabsTo(tab, '[data-again=delete]');
  await tab.press('Enter');
  await picksAda();
  await shown(tab, 'account');
  await visible(tab, '[data-panel=delete] [data-when=fresh]');
  await headed(tab, '[data-panel=delete] h2');
  await tabsTo(tab, '#delete-now');
  await tab.wait("!document.querySelector('#delete-now').matches('[data-held]')");
  await tab.press('Space');
  await shown(tab, 'deleted');
  await headed(tab);
  assert.equal(await heading(tab), 'Your account is deleted');
  assert.deepEqual(await people(), []);
});
