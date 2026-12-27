// client/home.js in a real browser: what / shows somebody, and what each press on the account leads to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser, signIn } from '../helpers.mjs';
import {
  GOAL, SHORT, TRIP, at, bodies, choose, focused, folder, give, later, lookAgain, looked, member, nth, onHold,
  onPath, open, origin, paths, pressDelete, refused, running, says, seenView, setCountry, settled, shown, stays,
  stored, tabsOf, until, visible,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const NO_ANSWER = { status: 500, body: {} };
const text = (tab, selector) => at(tab, `document.querySelector('${selector}').textContent`);
const value = (tab) => at(tab, "document.querySelector('#country').value");
const on = (tab) => at(tab, "document.querySelector('#record').checked");
const off = (tab, selector) => at(tab, `document.querySelector('${selector}').disabled`);
const idle = (tab, selector) => tab.wait(`!document.querySelector('${selector}').hasAttribute('aria-disabled')`);
const panel = (goal, state) => `[data-panel="${goal}"] [data-when="${state}"]`;
const held = (number) => running().store.get('people', number);
const change = (number, changes) => held(number)
  .then((person) => running().store.set('people', number, { ...person, ...changes }));
const sessions = (number) => stored.rowsFor('sessions', number);
/** As long as it takes for a sign-in not to count as just done. */
const stale = () => later(11 * 60_000);

/** / with the account of `person` shown. */
async function account(person = {}, { query = '', ...options } = {}) {
  const who = person.number ? person : await member('Ada', { form: person });
  const tab = await open(`/${query}`, { as: who, ...options });
  await shown(tab, 'account');
  return Object.assign(tab, { who });
}

/** / as a sign-in again leaves it: /finish keeps in the tab what the sign-in was for, and / takes it from there. */
async function cameBack(goal, who, options) {
  const tab = await open('/terms', { as: who, ...options });
  await tab.eval(`sessionStorage.setItem('${GOAL}', '${goal}')`);
  await tab.go(`${origin()}/`);
  await shown(tab, 'account');
  return Object.assign(tab, { who });
}

/** Presses Delete account, and waits for its panel. */
async function openDelete(tab) {
  await tab.click('#delete');
  await visible(tab, '[data-panel="delete"]');
}

/** Another account is signed in to the same browser, as a second tab could do it. */
async function other(tab, form) {
  const ben = await member('Ben', { form });
  await give(tab, ben);
  return ben;
}

test('signed out, home makes no call at all', LIMIT, async () => {
  const tab = await open('/');
  await shown(tab, 'intro');
  const link = () => at(tab, "document.querySelector('[data-view=intro] a[data-sign-in]').getAttribute('href')");
  assert.equal(await link(), '/signin');
  await lookAgain(tab);
  await settled(tab);
  assert.deepEqual(tab.calls, []);
  await tab.go(`${origin()}/?back=noisefloor&chapter=party`);
  await shown(tab, 'intro');
  assert.equal(await link(), '/signin?title=noisefloor&chapter=party');
  assert.deepEqual(tab.calls, []);
});

test('a 401 is asked once more with again: true, and only then does the page say that nobody is signed in', LIMIT,
  async () => {
    const ada = await member();
    const once = await open('/', { as: ada, answers: { '/api/me': nth({ 1: refused(401, 'signed-out') }) } });
    await shown(once, 'account');
    assert.deepEqual(bodies(once, '/api/me'), [{}, { again: true }]);

    const ended = refused(401, 'signed-out');
    let release;
    const second = new Promise((done) => { release = done; });
    const tab = await open('/?back=noisefloor', {
      as: ada, answers: { '/api/me': async (call, number) => { if (number === 2) await second; return ended; } },
    });
    await until(() => tab.calls.length === 2);
    assert.equal(await seenView(tab), 'loading');
    // Nor is it asked again beside a call that is under way.
    await lookAgain(tab);
    release();
    await shown(tab, 'ended');
    assert.equal(tab.calls.length, 2);
    assert.equal(await focused(tab), 'h1');
    assert.equal(await at(tab, "document.querySelector('[data-view=ended] a').getAttribute('href')"),
      '/signin?title=noisefloor');
  });

test('after "again" the call goes out once more, and without a good answer the page says so and can ask again', LIMIT,
  async () => {
    const ada = await member();
    const again = await open('/', { as: ada, answers: { '/api/me': nth({ 1: refused(409, 'again') }) } });
    await shown(again, 'account');
    assert.equal(again.calls.length, 2);
    const always = await open('/', { as: ada, answers: { '/api/me': refused(409, 'again') } });
    await shown(always, 'trouble');
    assert.equal(always.calls.length, 2);

    const cut = nth({ 1: 'cut', 2: 'cut' });
    const tab = await open('/', { as: ada, answers: { '/api/me': cut }, patience: true });
    await shown(tab, 'trouble');
    assert.equal(tab.calls.length, 2);
    assert.ok(tab.calls[1].from - tab.calls[0].to >= 900, 'a second between the two tries');
    await tab.click('#reload');
    await shown(tab, 'account');
    assert.equal(tab.calls.length, 3);

    // A try that took all its time is not made again.
    const slow = await open('/', { as: ada, answers: { '/api/me': { after: 1500 } }, first: SHORT(30_000) });
    await shown(slow, 'trouble');
    assert.equal(slow.calls.length, 1);
  });

test('a second session cookie that no script can see goes too, and the account shown is one\'s own', LIMIT,
  async () => {
  const tab = await account();
  const ben = await member('Ben');
  const sessionsHere = async () => (await tab.cookies()).filter((cookie) => cookie.name === '__session');
  for (const path of ['/', '/api', '/api/me']) {
    await tab.setCookies([{
      name: '__session', value: ben.cookie('__session'), domain: '.csarko.localhost', path,
      secure: true, httpOnly: true,
    }]);
    assert.equal((await sessionsHere()).length, 2);
    await tab.go(`${origin()}/`);
    await shown(tab, 'account');
    assert.equal(await text(tab, '#number'), tab.who.number, path);
    assert.equal((await sessionsHere()).length, 1);
  }
  assert.deepEqual(tab.calls.map((call) => call.status), [200, 409, 200, 409, 200, 409, 200]);
  });

test('the account shows what is stored, and the title that somebody came from', LIMIT, async () => {
  const tab = await account({}, { query: '?back=noisefloor&chapter=party' });
  assert.equal(await text(tab, '#email'), 'ada@example.com');
  await visible(tab, '#no-email', false);
  assert.equal(await text(tab, '#number'), tab.who.number);
  assert.deepEqual([await value(tab), await on(tab), await off(tab, '#save-country')], ['US', false, true]);
  assert.equal(await tab.text('#close'), 'Back to Noise Floor');
  assert.equal(await at(tab, "document.querySelector('#play').getAttribute('href')"),
    'http://games.csarko.localhost:4180/noisefloor/?reel=party');
  await tab.click('#close');
  await says(tab, 'back-says', 'close');
  assert.match(await tab.text('#back-says'), /^Close this tab to go back to Noise Floor\. Or open it here\.$/);

  const plain = await account(tab.who, { answers: { '/api/me': { status: 200, body: {
    person: { number: tab.who.number, email: null, country: 'US', record: true, since: '', ways: ['google'] },
    purchases: [], fresh: true, signedInAt: tab.who.signedInAt,
  } } } });
  await visible(plain, '#back', false);
  await visible(plain, '#no-email');
  assert.equal(await text(plain, '#email'), '');
  assert.equal(await on(plain), true);
});

test('a tab that a page opened is closed by Back', LIMIT, async () => {
  const tab = await account();
  await tab.eval("void window.open('/?back=dayhike')");
  await until(async () => (await tabsOf(tab)).length === 2);
  const [, opened] = await tabsOf(tab);
  await shown(opened, 'account');
  await opened.click('#close');
  await until(async () => (await tabsOf(tab)).length === 1);
});

test('the whole way on foot: in, back to the game, out, in again, and delete', LIMIT, async () => {
  const tab = await open('/signin?title=noisefloor&chapter=party');
  await visible(tab, '#ready');
  await tab.click('#google');
  await choose(tab);
  await shown(tab, 'form');
  await tab.click('#agreed');
  await tab.click('#make');
  await onPath(tab, '/?back=noisefloor&chapter=party');
  await shown(tab, 'account');

  await tab.click('#out');
  await shown(tab, 'out');
  assert.equal(await focused(tab), 'h1');
  await tab.click('[data-view="out"] a');
  await onPath(tab, '/signin?title=noisefloor&chapter=party');
  await visible(tab, '#ready');
  await tab.click('#google');
  await choose(tab);
  // No form for somebody who has an account.
  await onPath(tab, '/?back=noisefloor&chapter=party');
  await shown(tab, 'account');

  stale();
  await looked(tab);
  await openDelete(tab);
  await visible(tab, panel('delete', 'stale'));
  await tab.click('[data-again="delete"]');
  await choose(tab);
  await onPath(tab, '/?back=noisefloor&chapter=party');
  await shown(tab, 'account');
  await visible(tab, panel('delete', 'fresh'));
  assert.equal((await stored.rows('people')).length, 1);
  await pressDelete(tab);
  await shown(tab, 'deleted');
  assert.equal(await focused(tab), 'h1');
  assert.deepEqual(await stored.rows('people'), []);
});

test('the country is saved only when it differs, with a word on what leaving the US does', LIMIT, async () => {
  const tab = await account({ record: true });
  await setCountry(tab, 'CA');
  assert.equal(await off(tab, '#save-country'), false);
  await says(tab, 'country-says', 'leaving');
  await setCountry(tab, 'US');
  assert.equal(await off(tab, '#save-country'), true);
  await says(tab, 'country-says');

  tab.answer('/api/settings', nth({ 1: refused(403, 'closed') }));
  await setCountry(tab, 'CA');
  await tab.click('#save-country');
  await says(tab, 'country-says', 'closed');
  assert.deepEqual([await value(tab), await off(tab, '#save-country')], ['CA', false]);

  // A choice that is not saved stays when another answer comes, unless what is stored has changed.
  await looked(tab);
  assert.equal(await value(tab), 'CA');

  await tab.click('#save-country');
  await says(tab, 'country-says', 'saved');
  assert.equal(await focused(tab), 'country');
  assert.equal(await off(tab, '#save-country'), true);
  assert.equal((await held(tab.who.number)).country, 'CA');
  assert.deepEqual(bodies(tab, '/api/settings').at(-1), { number: tab.who.number, country: 'CA' });

  // Who has gone on while it was being saved is not brought back.
  const { release, how } = onHold();
  tab.answer('/api/settings', how);
  await setCountry(tab, 'FR');
  await tab.click('#save-country');
  await tab.eval("document.querySelector('#out').focus()");
  release();
  await says(tab, 'country-says', 'saved');
  await idle(tab, '#save-country');
  assert.equal(await focused(tab), 'out');

  await change(tab.who.number, { country: 'GB' });
  await setCountry(tab, 'DE');
  await lookAgain(tab);
  await tab.wait("document.querySelector('#country').value === 'GB'");

  // With the record off, or away from a country other than the US, nothing is lost by a move.
  const nothingLost = [['Ben', { record: false }, 'CA'], ['Cleo', { country: 'CA', record: true }, 'US']];
  for (const [person, form, to] of nothingLost) {
    const quiet = await account(await member(person, { form }));
    await setCountry(quiet, to);
    assert.equal(await off(quiet, '#save-country'), false);
    await settled(quiet);
    await says(quiet, 'country-says');
  }
});

test('the record switch and the button under it save at once', LIMIT, async () => {
  const tab = await account();
  await tab.click('#record');
  await says(tab, 'record-says', 'on');
  assert.deepEqual([(await held(tab.who.number)).record, await on(tab)], [true, true]);
  await tab.click('#record');
  await says(tab, 'record-says', 'off');
  assert.equal((await held(tab.who.number)).record, false);
  await tab.click('#forget');
  await says(tab, 'record-says', 'forgotten');
  assert.deepEqual(bodies(tab, '/api/settings').at(-1), { number: tab.who.number, forget: true });

  // A second press while one is worked on leaves the switch as it is.
  tab.answer('/api/settings', nth({ 1: { after: 600 } }));
  await tab.click('#record');
  await tab.click('#record');
  assert.equal(await on(tab), true);
  await says(tab, 'record-says', 'on');
  assert.equal(bodies(tab, '/api/settings').length, 4);
});

test('a move from the US that switched the record off asks about it, and Yes switches it on', LIMIT, async () => {
  const tab = await account({ record: true });
  await setCountry(tab, 'DE');
  await tab.click('#save-country');
  await visible(tab, '#record-ask');
  await visible(tab, '#record-row', false);
  await says(tab, 'country-says', 'saved');
  assert.equal((await held(tab.who.number)).record, false);
  // As in Safari, where a button that is pressed does not get the focus.
  await tab.eval("document.querySelector('#record-yes').click()");
  await visible(tab, '#record-row');
  await visible(tab, '#record-ask', false);
  await says(tab, 'record-says', 'on');
  assert.equal(await focused(tab), 'the-record');
  assert.deepEqual([(await held(tab.who.number)).record, await on(tab)], [true, true]);
});

test('the answer to a Yes leaves the focus with whoever has gone on in the meantime', LIMIT, async () => {
  const tab = await account({ record: true });
  await setCountry(tab, 'DE');
  await tab.click('#save-country');
  await visible(tab, '#record-ask');
  const saving = onHold();
  tab.answer('/api/settings', saving.how);
  await tab.eval("document.querySelector('#record-yes').focus()");
  await tab.press('Space');
  await tab.eval("document.querySelector('#out').focus()");
  saving.release();
  await says(tab, 'record-says', 'on');
  assert.deepEqual([await focused(tab), await on(tab)], ['out', true]);
});

test('No thanks asks nothing and brings the switch back, and an answer that the record is on ends the question', LIMIT,
  async () => {
    const tab = await account({ record: true });
    await setCountry(tab, 'DE');
    await tab.click('#save-country');
    await visible(tab, '#record-ask');
    const asked = tab.calls.length;
    // Pressed twice: the second press must not find the switch.
    await tab.eval("document.querySelector('#record-no').focus()");
    await tab.press('Space');
    await visible(tab, '#record-row');
    await visible(tab, '#record-ask', false);
    await tab.press('Space');
    await settled(tab);
    assert.equal(await focused(tab), 'the-record');
    assert.deepEqual([tab.calls.length, await on(tab)], [asked, false]);

    const again = await account({ record: true, ...tab.who });
    await change(again.who.number, { country: 'US', record: true });
    await lookAgain(again);
    await again.wait("document.querySelector('#country').value === 'US'");
    await setCountry(again, 'DE');
    await again.click('#save-country');
    await visible(again, '#record-ask');
    await change(again.who.number, { record: true });
    await again.eval("document.querySelector('#record-yes').focus()");
    await lookAgain(again);
    await visible(again, '#record-ask', false);
    assert.equal(await on(again), true);
    assert.equal(await focused(again), 'the-record');
  });

test('with the privacy signal nothing is asked about the record', LIMIT, async () => {
  const tab = await account({ record: true }, { gpc: true });
  await setCountry(tab, 'DE');
  await tab.click('#save-country');
  await says(tab, 'country-says', 'saved');
  await settled(tab);
  await visible(tab, '#record-ask', false);
  await visible(tab, '#record-row');
  assert.equal(await on(tab), false);
});

test('after a 500 from the settings the page shows what holds, whether the change stands or not', LIMIT, async () => {
  const tab = await account();
  tab.answer('/api/settings', nth({ 1: { ...NO_ANSWER, sent: true }, 2: NO_ANSWER, 3: NO_ANSWER }));
  await setCountry(tab, 'CA');
  await tab.click('#save-country');
  await says(tab, 'country-says', 'trouble');
  assert.deepEqual([await value(tab), await off(tab, '#save-country'), await focused(tab)], ['CA', true, 'country']);
  assert.deepEqual(paths(tab), ['me', 'settings', 'me']);

  await setCountry(tab, 'GB');
  await tab.click('#save-country');
  await says(tab, 'country-says', 'trouble');
  assert.deepEqual([await value(tab), await off(tab, '#save-country')], ['GB', false]);

  await tab.click('#record');
  await says(tab, 'record-says', 'trouble');
  assert.equal(await on(tab), false);

  // Also where nobody can be asked: the switch does not stay where the press left it.
  tab.answer('/api/settings', 'cut');
  tab.answer('/api/me', 'cut');
  await tab.click('#record');
  await idle(tab, '#record');
  await says(tab, 'record-says', 'trouble');
  assert.equal(await on(tab), false);
  assert.deepEqual(paths(tab).slice(-4), ['settings', 'settings', 'me', 'me']);
});

test('signed in to another account in a second tab, each press says so and shows that account', LIMIT, async () => {
  const presses = [
    ['country-says', async (tab) => { await setCountry(tab, 'CA'); await tab.click('#save-country'); }],
    ['record-says', (tab) => tab.click('#record')],
    ['record-says', (tab) => tab.click('#forget')],
    ['ending-says', (tab) => tab.click('#everywhere')],
    ['ending-says', (tab) => tab.click('#download')],
    ['ending-says', async (tab) => { await openDelete(tab); await pressDelete(tab); }],
    // In the panel that a sign-in again comes back to.
    ['ending-says', (tab) => tab.click('#download-now'), 'download'],
  ];
  const ada = await member();
  const ben = await member('Ben');
  for (const [place, press, goal] of presses) {
    const tab = await (goal ? cameBack(goal, ada) : account(ada));
    if (goal) await visible(tab, '#download-now');
    await give(tab, ben);
    await press(tab);
    await says(tab, place, 'other-account');
    assert.equal(await text(tab, '#number'), ben.number, place);
    assert.equal(await text(tab, '#email'), 'ben@example.com');
    // Also where what had it has gone with the account of before.
    assert.notEqual(await focused(tab), 'body', place);
    await visible(tab, '[data-panel="delete"]', false);
    await visible(tab, '[data-panel="download"]', false);
    assert.equal((await held(ben.number)).record, false);
    assert.equal((await stored.rows('people')).length, 2);
  }
});

test('a save that finds another account signed in, with its record off, asks nothing about the record', LIMIT,
  async () => {
    const tab = await account({ record: true });
    // Its Yes would switch on a record that this account never had on.
    const ben = await other(tab, { country: 'CA' });
    await setCountry(tab, 'DE');
    await tab.click('#save-country');
    await says(tab, 'country-says', 'other-account');
    await idle(tab, '#save-country');
    await settled(tab);
    assert.equal(await text(tab, '#number'), ben.number);
    await visible(tab, '#record-ask', false);
    await visible(tab, '#record-row');
  });

test('the question about the record and what was said go when another account appears', LIMIT, async () => {
  const tab = await account({ record: true });
  await setCountry(tab, 'DE');
  await tab.click('#save-country');
  await visible(tab, '#record-ask');
  await tab.click('#out');
  await shown(tab, 'out');
  await other(tab);
  await lookAgain(tab);
  await shown(tab, 'account');
  await visible(tab, '#record-ask', false);
  await says(tab, 'country-says');
  assert.equal(await value(tab), 'US');
});

test('sign out everywhere ends every session, also where its answer got lost', LIMIT, async () => {
  const tab = await account();
  await signIn(createBrowser(origin()));
  assert.equal((await sessions(tab.who.number)).length, 2);
  await tab.click('#everywhere');
  await shown(tab, 'everywhere');
  assert.deepEqual(await sessions(tab.who.number), []);

  const lost = await account({}, { answers: { '/api/signout': nth({ 1: 'lost' }) } });
  await lost.click('#everywhere');
  await shown(lost, 'everywhere');

  const after500 = await account({}, { answers: { '/api/signout': nth({ 1: { ...NO_ANSWER, sent: true } }) } });
  await after500.click('#everywhere');
  await says(after500, 'ending-says', 'trouble');
  await shown(after500, 'account');
  await idle(after500, '#everywhere');
  await after500.click('#everywhere');
  await shown(after500, 'everywhere');

  // No answer at all is not a clean one either, whatever the next press hears.
  const silent = await account({}, { answers: { '/api/signout': nth({ 1: 'cut', 2: 'cut' }) } });
  await silent.click('#everywhere');
  await says(silent, 'ending-says', 'trouble');
  await idle(silent, '#everywhere');
  await running().store.removeWhere('sessions', 'person', silent.who.number);
  await silent.click('#everywhere');
  await shown(silent, 'everywhere');
});

test('a session that had ended before is not "everywhere": other browsers may still be signed in', LIMIT, async () => {
  const tab = await account();
  await running().store.removeWhere('sessions', 'person', tab.who.number);
  await tab.click('#everywhere');
  await shown(tab, 'ended');
});

test('sign out says trouble without a good answer', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/signout': nth({ 1: NO_ANSWER }) } });
  await signIn(createBrowser(origin()));
  await tab.click('#out');
  await says(tab, 'ending-says', 'trouble');
  await idle(tab, '#out');
  await tab.click('#out');
  await shown(tab, 'out');
  // This browser only: the other one stays signed in.
  assert.deepEqual(bodies(tab, '/api/signout'), [{}, {}]);
  assert.equal((await sessions(tab.who.number)).length, 1);
});

test('a fresh sign-in downloads at once, as JSON that can be read', LIMIT, async () => {
  const tab = await account();
  const into = mkdtempSync(path.join(folder, 'downloads-'));
  await tab.downloads(into);
  await tab.click('#download');
  await says(tab, 'ending-says', 'downloaded');
  await visible(tab, '[data-panel="download"]', false);
  const file = path.join(into, 'csarko-sh-account.json');
  await until(() => existsSync(file));
  const written = readFileSync(file, 'utf8');
  const data = JSON.parse(written);
  assert.equal(data.account.number, tab.who.number);
  assert.deepEqual(data.orders, []);
  assert.equal(written, JSON.stringify(data, null, 2));
});

test('past the downloads of an hour the page says that something went wrong, and the button works again', LIMIT,
  async () => {
    const tab = await account();
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await tab.who.call('/api/download', { number: tab.who.number })).status, 200);
    }
    for (const press of [1, 2]) {
      await tab.click('#download');
      await until(() => tab.calls.filter((call) => call.path === '/api/download' && call.to !== null).length === press);
      await says(tab, 'ending-says', 'trouble');
      await idle(tab, '#download');
    }
    assert.deepEqual(tab.calls.map((call) => call.status), [200, 429, 429]);
  });

test('a sign-in that is no longer fresh opens the panel for another one, one panel at a time', LIMIT, async () => {
  const tab = await account();
  stale();
  await looked(tab);
  await tab.click('#download');
  await visible(tab, panel('download', 'stale'));
  await visible(tab, panel('download', 'fresh'), false);
  await tab.wait("document.activeElement === document.querySelector('[data-panel=download] h2')");
  await tab.click('#delete');
  await visible(tab, panel('delete', 'stale'));
  await visible(tab, '[data-panel="download"]', false);
  await tab.wait("document.activeElement === document.querySelector('[data-panel=delete] h2')");
  await tab.click('#keep-account');
  await visible(tab, '[data-panel="delete"]', false);
  assert.equal(await focused(tab), 'delete');
  assert.equal(tab.calls.length, 2);

  // Delete opens its panel also with a fresh sign-in, and deletes nothing by itself.
  const fresh = await account(await member('Ben'));
  await fresh.click('#delete');
  await visible(fresh, panel('delete', 'fresh'));
  assert.deepEqual(paths(fresh), ['me']);
});

test('not-fresh turns a panel to asking for another sign-in, and what stands in its way is said', LIMIT, async () => {
  const tab = await account();
  tab.answer('/api/download', nth({ 1: refused(403, 'not-fresh') }));
  await tab.click('#download');
  await visible(tab, panel('download', 'stale'));
  tab.answer('/api/start', nth({ 1: refused(429, 'slow-down'), 2: refused(409, 'terms'), 3: NO_ANSWER }));
  await tab.click('[data-again="download"]');
  await says(tab, 'ending-says', 'slow-down');
  await idle(tab, '[data-again="download"]');
  // Another 409 than "other account" is only trouble.
  await tab.click('[data-again="download"]');
  await says(tab, 'ending-says', 'trouble');
  assert.deepEqual(paths(tab), ['me', 'download', 'start', 'start']);
  await idle(tab, '[data-again="download"]');
  await tab.click('[data-again="download"]');
  await until(() => paths(tab).length === 5 && tab.calls.at(-1).to !== null);
  await idle(tab, '[data-again="download"]');
  await says(tab, 'ending-says', 'trouble');
  const [sent] = bodies(tab, '/api/start');
  assert.deepEqual([sent.goal, sent.provider, sent.number], ['download', 'google', tab.who.number]);

  await running().store.removeWhere('sessions', 'person', tab.who.number);
  await idle(tab, '[data-again="download"]');
  await tab.click('[data-again="download"]');
  await shown(tab, 'ended');

  const deleting = await account(await member('Ben'), { answers: { '/api/delete': refused(403, 'not-fresh') } });
  await openDelete(deleting);
  await pressDelete(deleting);
  await visible(deleting, panel('delete', 'stale'));
  await deleting.wait("document.activeElement === document.querySelector('[data-panel=delete] h2')");
});

test('a panel that comes to hold a fresh sign-in keeps the focus, and what cannot go out is said in it', LIMIT,
  async () => {
    const tab = await account();
    stale();
    await looked(tab);
    await tab.click('#download');
    await visible(tab, panel('download', 'stale'));
    // Cookies are refused from here on.
    await tab.eval("Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set: () => {} })");
    await tab.click('[data-again="download"]');
    await says(tab, 'ending-says', 'cookies');
    await tab.eval('delete document.cookie');

    await idle(tab, '[data-again="download"]');
    await tab.eval("document.querySelector('[data-again=download]').focus()");
    // Another tab has signed in anew.
    await signIn(tab.who);
    await give(tab, tab.who);
    await looked(tab);
    await visible(tab, panel('download', 'fresh'));
    await tab.wait("document.activeElement === document.querySelector('[data-panel=download] h2')");
  });

test('a press that finds the session ended, or no good answer, says so where it was', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/download': nth({ 1: NO_ANSWER }) } });
  await tab.click('#download');
  await says(tab, 'ending-says', 'trouble');
  tab.answer('/api/delete', refused(400, 'bad-request'));
  await idle(tab, '#download');
  await openDelete(tab);
  await pressDelete(tab);
  await says(tab, 'ending-says', 'trouble');
  await visible(tab, '#keep-account');

  await running().store.removeWhere('sessions', 'person', tab.who.number);
  await idle(tab, '#delete-now');
  await tab.click('#forget');
  await shown(tab, 'ended');
});

test('a sign-in again for the download comes back to its panel, where nothing happens without a press', LIMIT,
  async () => {
    const tab = await account();
    stale();
    await looked(tab);
    await tab.click('#download');
    await visible(tab, panel('download', 'stale'));
    await tab.click('[data-again="download"]');
    await choose(tab);
    await onPath(tab, '/');
    await shown(tab, 'account');
    await visible(tab, panel('download', 'fresh'));
    await tab.wait("document.activeElement === document.querySelector('[data-panel=download] h2')");
    assert.deepEqual(paths(tab).filter((each) => each === 'download'), []);
  });

test('a sign-in again from the Delete panel comes back to it at /, once: a reload opens no panel', LIMIT, async () => {
  for (const [person, query] of [['Ada', ''], ['Ben', '?back=noisefloor&chapter=party']]) {
    const tab = await account(await member(person), { query });
    stale();
    await looked(tab);
    await openDelete(tab);
    await tab.click('[data-again="delete"]');
    await choose(tab, person);
    await onPath(tab, `/${query}`);
    await shown(tab, 'account');
    await visible(tab, panel('delete', 'fresh'));
    await visible(tab, '#delete-now');
    await visible(tab, '#back', query !== '');
    await tab.go(`${origin()}/${query}`);
    await shown(tab, 'account');
    await visible(tab, '[data-panel="delete"]', false);
  }
});

test('no address opens a panel, and a page that may not use storage shows the account and leaves it too', LIMIT,
  async () => {
    const tab = await account({}, { query: '?then=delete' });
    await visible(tab, '[data-panel="delete"]', false);
    const refused_ = await account(tab.who, { storage: false });
    await visible(refused_, '[data-panel="delete"]', false);
    await refused_.click('#out');
    await shown(refused_, 'out');
  });

test('a Delete that brings 500 says that it is not done, and the same button finishes it', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/delete': nth({ 1: NO_ANSWER }) } });
  await openDelete(tab);
  await pressDelete(tab);
  await says(tab, 'ending-says', 'unfinished');
  await visible(tab, '#keep-account', false);
  await visible(tab, '#delete-now');

  // Nobody asks who is signed in while it stands unfinished.
  await lookAgain(tab);
  await lookAgain(tab, { by: 'visibility' });
  await settled(tab);
  assert.deepEqual(paths(tab), ['me', 'delete']);
  tab.answer('/api/settings', NO_ANSWER);
  await tab.click('#forget');
  await says(tab, 'record-says', 'trouble');
  assert.deepEqual(paths(tab), ['me', 'delete', 'settings']);

  // Another press says its own, and Delete says it again.
  await idle(tab, '#forget');
  await tab.click('#download');
  await says(tab, 'ending-says', 'downloaded');
  await idle(tab, '#download');
  await openDelete(tab);
  await says(tab, 'ending-says', 'unfinished');
  await pressDelete(tab);
  await shown(tab, 'deleted');
  assert.deepEqual(await stored.rows('people'), []);
});

test('a Delete whose answer got lost is finished by the second try', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/delete': nth({ 1: 'lost' }) } });
  await openDelete(tab);
  await pressDelete(tab);
  await shown(tab, 'deleted');
  assert.equal(tab.calls.filter((call) => call.path === '/api/delete').length, 2);
  assert.deepEqual(await stored.rows('people'), []);
});

test('a Delete that no answer came for stands unfinished, and the same button finds it done', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/delete': nth({ 1: 'lost', 2: 'cut' }) } });
  await openDelete(tab);
  await pressDelete(tab);
  await says(tab, 'ending-says', 'unfinished');
  assert.deepEqual(await stored.rows('people'), []);
  await idle(tab, '#delete-now');
  await pressDelete(tab);
  await shown(tab, 'deleted');
});

test('a Delete that finds nobody signed in, every try of it answered, has deleted nothing: ended', LIMIT, async () => {
  const tab = await account();
  await openDelete(tab);
  await running().store.removeWhere('sessions', 'person', tab.who.number);
  await pressDelete(tab);
  await shown(tab, 'ended');
  assert.equal(await focused(tab), 'h1');
  assert.equal((await stored.rows('people')).length, 1);
});

test('a Delete that finds nobody signed in after a try without an answer cannot tell that from a deleted account',
  LIMIT, async () => {
    const tab = await account({}, { answers: { '/api/delete': nth({ 1: 'cut' }) } });
    await openDelete(tab);
    await running().store.removeWhere('sessions', 'person', tab.who.number);
    await pressDelete(tab);
    await shown(tab, 'gone');
    assert.equal(await focused(tab), 'h1');
    assert.equal(bodies(tab, '/api/delete').length, 3);
  });

test('Delete pressed on a page from before the account was made anew leaves the new one, and shows it', LIMIT,
  async () => {
    const tab = await account({}, { answers: { '/api/delete': nth({ 1: NO_ANSWER }) } });
    await openDelete(tab);
    await pressDelete(tab);
    await says(tab, 'ending-says', 'unfinished');
    await idle(tab, '#delete-now');
    // In another tab: the deletion was finished, and the account made anew under the same number.
    await stored.empty();
    later(1000);
    const again = await member();
    assert.equal(again.number, tab.who.number);
    await give(tab, again);
    await pressDelete(tab);
    await says(tab, 'ending-says', 'other-account');
    await visible(tab, '[data-panel="delete"]', false);
    assert.equal((await stored.rows('people')).length, 1);
    const [first, second] = bodies(tab, '/api/delete');
    assert.deepEqual(second, first);
    assert.match(first.since, /^\d{4}-\d\d-\d\dT/);
    // From here the page shows the new one, and names that.
    await openDelete(tab);
    await idle(tab, '#delete');
    await pressDelete(tab);
    await shown(tab, 'deleted');
    assert.notEqual(bodies(tab, '/api/delete')[2].since, first.since);
    assert.deepEqual(await stored.rows('people'), []);
  });

// Counts the page's waits of a second, and keeps the newest until a test says that it is over. No call is made twice
// where this is used, so it is only "Delete my account" that waits.
const SECOND = `{
  const later = window.setTimeout.bind(window);
  const forget = window.clearTimeout.bind(window);
  let waiting = null;
  window.seconds = 0;
  window.setTimeout = (run, wait, ...rest) => {
    if (wait !== 1_000) return later(run, wait, ...rest);
    waiting = run;
    window.seconds += 1;
    return -1;
  };
  window.clearTimeout = (which) => {
    if (which === -1) waiting = null;
    else forget(which);
  };
  window.secondOver = () => {
    const run = waiting;
    waiting = null;
    run?.();
  };
}`;

test('"Delete my account" is off for a second after every change around it and every press on it', LIMIT,
  async () => {
    const saving = onHold();
    const tab = await account({ record: true }, { first: SECOND, answers: { '/api/settings': saving.how } });
    const press = async () => {
      await tab.click('#delete-now');
      await settled(tab);
    };
    const isOff = async () => assert.deepEqual(await seen(tab, '#delete-now', '#keep-account'), ['0.55', '1']);
    const isOn = async () => {
      await tab.eval('window.secondOver()');
      assert.deepEqual(await seen(tab, '#delete-now'), ['1']);
    };
    const pressStartsAnew = async () => {
      const before = await at(tab, 'window.seconds');
      await press();
      assert.equal(await at(tab, 'window.seconds'), before + 1);
    };
    await openDelete(tab);
    await isOff();
    await pressStartsAnew();
    await isOn();
    // Opened once more, the panel can come to lie elsewhere.
    await tab.click('#delete');
    await idle(tab, '#delete');
    await isOff();
    await isOn();
    // A sentence above it moves it.
    await setCountry(tab, 'CA');
    await says(tab, 'country-says', 'leaving');
    await isOff();
    await isOn();
    // The press that brings a window to the front may not have been meant for what lies there.
    await looked(tab);
    await isOff();
    await isOn();
    // One that comes while another press is worked on counts for nothing, and as a press too.
    await tab.click('#record');
    await says(tab, 'record-says', 'moment');
    await pressStartsAnew();
    await tab.eval('window.secondOver()');
    saving.release();
    await idle(tab, '#record');
    await isOff();
    await press();
    assert.equal(paths(tab).includes('delete'), false);
    await isOn();
    await press();
    await shown(tab, 'deleted');
  });

test('a press that began while "Delete my account" was off does not count, and the next one does', LIMIT, async () => {
  const tab = await account({}, { first: SECOND });
  await openDelete(tab);
  await tab.click('#delete-now', () => tab.eval('window.secondOver()'));
  await tab.eval("document.querySelector('#delete-now').focus()");
  await tab.press('Space', () => tab.eval('window.secondOver()'));
  await settled(tab);
  assert.deepEqual(paths(tab), ['me']);
  // As a screen reader presses it: nothing goes down first.
  await tab.eval("window.secondOver(); document.querySelector('#delete-now').click()");
  await shown(tab, 'deleted');
});

test('Enter that is held down presses once, and not what comes to have the focus', LIMIT, async () => {
  const tab = await account();
  // Other keys go on as they always do.
  await tab.eval("document.querySelector('#out').focus()");
  await tab.press('Tab', (again) => again());
  assert.equal(await focused(tab), 'download');

  // "Keep my account" gives the focus back to the button that opens its panel.
  await openDelete(tab);
  await tab.eval("document.querySelector('#keep-account').focus()");
  await tab.press('Enter', async (again) => {
    await tab.wait("document.activeElement.id === 'delete'");
    await idle(tab, '#keep-account');
    await again();
    await again();
  });
  await settled(tab);
  assert.equal(await at(tab, `document.querySelector('[data-panel="delete"]').hidden`), true);
});

test('a panel that turns to "Delete my account" where it stands has that off for a second too', LIMIT, async () => {
  const tab = await account({}, { first: SECOND });
  stale();
  await looked(tab);
  await openDelete(tab);
  await visible(tab, panel('delete', 'stale'));
  // In another tab: signed in once more.
  later(1000);
  await signIn(tab.who);
  await give(tab, tab.who);
  await looked(tab);
  await visible(tab, '#delete-now');
  assert.deepEqual(await seen(tab, '#delete-now'), ['0.55']);
  await tab.click('#delete-now');
  await settled(tab);
  assert.equal(paths(tab).includes('delete'), false);
  await tab.eval('window.secondOver()');
  await tab.click('#delete-now');
  await shown(tab, 'deleted');
});

test('clicks that go on while the Delete panel opens delete nothing; one press a second later does', LIMIT,
  async () => {
    const tab = await account({}, { patience: true });
    // As somebody who is clicking fast where the button is about to be.
    await tab.eval(`window.clicks = 0;
      window.clicker = setInterval(() => {
        const button = document.querySelector('#delete-now');
        if (button.checkVisibility()) { window.clicks += 1; button.click(); }
      }, 100)`);
    await tab.click('#delete');
    await tab.wait('window.clicks >= 25');
    await tab.eval('clearInterval(window.clicker)');
    assert.deepEqual(paths(tab), ['me']);
    await pressDelete(tab);
    await shown(tab, 'deleted');
  });

test('a 401 while a deletion stands unfinished is that too, whatever is pressed', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/delete': NO_ANSWER } });
  await openDelete(tab);
  await pressDelete(tab);
  await says(tab, 'ending-says', 'unfinished');
  await running().store.removeWhere('sessions', 'person', tab.who.number);
  await tab.click('#forget');
  await shown(tab, 'gone');
  assert.equal(paths(tab).includes('me', 1), false);
});

test('coming back to the tab asks who is signed in, but not within two seconds and not during a press', LIMIT,
  async () => {
    const tab = await account();
    await lookAgain(tab, { seconds: 0 });
    await settled(tab);
    assert.equal(tab.calls.length, 1);
    await lookAgain(tab, { by: 'visibility' });
    await until(() => tab.calls.length === 2);
    await settled(tab);

    tab.answer('/api/settings', nth({ 1: { after: 700 } }));
    await tab.click('#record');
    await lookAgain(tab);
    await says(tab, 'record-says', 'on');
    assert.deepEqual(paths(tab), ['me', 'me', 'settings']);

    // No good answer changes nothing.
    tab.answer('/api/me', NO_ANSWER);
    await lookAgain(tab);
    await until(() => tab.calls.length === 4);
    await settled(tab);
    assert.equal(await seenView(tab), 'account');

    tab.answer('/api/me', refused(401, 'signed-out'));
    await lookAgain(tab);
    await shown(tab, 'ended');
    // From here a 401 changes nothing, and a good answer shows the account again.
    await give(tab, tab.who);
    await lookAgain(tab);
    await until(() => paths(tab).length === 8);
    await settled(tab);
    assert.equal(await seenView(tab), 'ended');
    tab.answer('/api/me', undefined);
    await lookAgain(tab);
    await shown(tab, 'account');
  });

test('a look back at the tab that brings nothing new moves nothing, so the press after it is not lost',
  LIMIT, async () => {
  // While the page eases from one state to the next, nothing on it can be pressed.
  const tab = await account(undefined, { first: `window.moves = 0;
    const start = Document.prototype.startViewTransition;
    Document.prototype.startViewTransition = function (run) { window.moves += 1; return start.call(this, run); };` });
  const moves = () => tab.eval('window.moves');
  const before = await moves();
  await looked(tab);
  await looked(tab);
  assert.equal(await moves(), before);

  await change(tab.who.number, { country: 'GB' });
  await looked(tab);
  assert.equal(await value(tab), 'GB');
  // From another state of the page, the same account is shown again.
  await tab.click('#out');
  await shown(tab, 'out');
  await give(tab, await member('Ada'));
  await looked(tab);
  await shown(tab, 'account');
  assert.ok(await moves() > before);
});

test('an answer about who is signed in that comes after a newer press changes nothing', LIMIT, async () => {
  const tab = await account();
  const older = { status: 200, body: {
    person: { number: tab.who.number, email: 'ada@example.com', country: 'GB', record: true, since: '', ways: [] },
    purchases: [], fresh: true, signedInAt: tab.who.signedInAt,
  } };
  let release;
  const holding = new Promise((done) => { release = done; });
  tab.answer('/api/me', async () => { await holding; return older; });
  tab.answer('/api/settings', nth({ 1: { after: 700 } }));
  await lookAgain(tab);
  await until(() => tab.calls.length === 2);
  await tab.click('#record');
  // The press waits for the call that is under way.
  await settled(tab);
  assert.equal(tab.calls.length, 2);
  release();
  // While the press is still on its way, what the older answer says is not shown.
  await until(() => tab.calls.length === 3);
  await settled(tab);
  assert.equal(await value(tab), 'US');
  await says(tab, 'record-says', 'on');
  assert.deepEqual([await value(tab), await on(tab)], ['US', true]);
});

test('another account seen while a deletion stands unfinished ends that, and the account signed in is shown', LIMIT,
  async () => {
    const ada = await member();
    const ben = await member('Ben');
    const presses = [
      ['record-says', (tab) => tab.click('#forget')],
      ['ending-says', (tab) => tab.click('#everywhere')],
      // Also where nobody can be asked who that is: what was said of the deletion goes, and Keep is back.
      ['record-says', (tab) => tab.click('#record'), 'silent'],
    ];
    for (const [place, press, silent] of presses) {
      const tab = await account(ada, { answers: { '/api/delete': NO_ANSWER } });
      await openDelete(tab);
      await pressDelete(tab);
      await says(tab, 'ending-says', 'unfinished');
      await idle(tab, '#delete-now');
      if (silent) tab.answer('/api/me', NO_ANSWER);
      await give(tab, ben);
      await press(tab);
      await says(tab, place, 'other-account');
      assert.equal(await text(tab, '#number'), silent ? ada.number : ben.number, place);
      if (place !== 'ending-says') await says(tab, 'ending-says');
      if (!silent) await openDelete(tab);
      await visible(tab, '#keep-account');
    }
  });

test('an account that was left comes back with nothing open, asked or said', LIMIT, async () => {
  const tab = await account({ record: true });
  await setCountry(tab, 'DE');
  await tab.click('#save-country');
  await visible(tab, '#record-ask');
  const ways = [
    ['out', () => tab.click('#out')],
    ['everywhere', () => tab.click('#everywhere')],
    ['ended', async () => {
      await running().store.removeWhere('sessions', 'person', tab.who.number);
      await lookAgain(tab);
    }],
    // While a deletion stands unfinished, which this browser can then not finish any more.
    ['out', async () => {
      tab.answer('/api/delete', nth({ 1: NO_ANSWER }));
      await pressDelete(tab);
      await says(tab, 'ending-says', 'unfinished');
      await idle(tab, '#delete-now');
      await tab.click('#out');
    }],
  ];
  for (const [view, leave] of ways) {
    await openDelete(tab);
    await idle(tab, '#delete');
    await leave();
    await shown(tab, view);
    await signIn(tab.who);
    await give(tab, tab.who);
    await lookAgain(tab);
    await shown(tab, 'account');
    await visible(tab, '[data-panel="delete"]', false);
    await visible(tab, '#record-ask', false);
    await says(tab, 'country-says');
    await says(tab, 'ending-says');
  }
});

test('a new account with the number of one that is gone has no panel open and no deletion to finish', LIMIT,
  async () => {
    const tab = await account({}, { answers: { '/api/delete': nth({ 1: NO_ANSWER }) } });
    const anew = async () => {
      const again = await member();
      assert.equal(again.number, tab.who.number);
      await give(tab, again);
      await lookAgain(tab);
      await shown(tab, 'account');
      await visible(tab, '[data-panel="delete"]', false);
      await says(tab, 'ending-says');
    };
    await openDelete(tab);
    await pressDelete(tab);
    await says(tab, 'ending-says', 'unfinished');
    await idle(tab, '#delete-now');
    await stored.empty();
    // Every session went with the account: the try without an answer says that this may be why.
    tab.answer('/api/delete', nth({ 1: 'cut' }));
    await pressDelete(tab);
    await shown(tab, 'gone');
    await anew();

    await openDelete(tab);
    await pressDelete(tab);
    await shown(tab, 'deleted');
    await anew();

    // Also where the page had not left the account: since when it is says that it is another one.
    await openDelete(tab);
    await setCountry(tab, 'DE');
    await stored.empty();
    later(1000);
    await anew();
    await tab.wait("document.querySelector('#country').value === 'US'");
  });

test('a setting saved on an account that was made anew shows it, and forgets the deletion of the one before', LIMIT,
  async () => {
    const tab = await account({}, { answers: { '/api/delete': nth({ 1: NO_ANSWER }) } });
    await openDelete(tab);
    await pressDelete(tab);
    await says(tab, 'ending-says', 'unfinished');
    await idle(tab, '#delete-now');
    // In another tab: the deletion was finished, and the account made anew under the same number.
    await stored.empty();
    later(1000);
    await give(tab, await member());
    await tab.click('#record');
    await says(tab, 'record-says', 'on');
    await says(tab, 'ending-says');
    await visible(tab, '[data-panel="delete"]', false);
    // So nothing asks for a second press, and there is a way not to make one.
    await openDelete(tab);
    await says(tab, 'ending-says');
    await visible(tab, '#keep-account');
  });

test('an unclean "Sign out everywhere" is forgotten once the session is seen to stand', LIMIT, async () => {
  const ben = await member('Ben');
  const seen = [
    ['by coming back to the tab', (tab) => looked(tab)],
    ['by a download', async (tab) => {
      await tab.click('#download');
      await says(tab, 'ending-says', 'downloaded');
      await idle(tab, '#download');
    }],
    ['as another account', async (tab) => {
      await give(tab, ben);
      await looked(tab);
    }],
  ];
  for (const [how, see] of seen) {
    const tab = await account({}, { answers: { '/api/signout': nth({ 1: NO_ANSWER }) } });
    await tab.click('#everywhere');
    await says(tab, 'ending-says', 'trouble');
    await idle(tab, '#everywhere');
    await see(tab);
    await running().store.removeWhere('sessions', 'person', await text(tab, '#number'));
    await tab.click('#everywhere');
    await tab.wait("!document.querySelector('[data-view=account]').checkVisibility()");
    await settled(tab);
    assert.equal(await seenView(tab), 'ended', how);
  }
});

test('the focus is not lost when what has it goes, and never goes on to a button that answers or deletes', LIMIT,
  async () => {
    const tab = await account({ record: true });
    // The switch gives way to the question after a change that stood, though its answer says otherwise.
    const moved = onHold({ ...NO_ANSWER, sent: true });
    tab.answer('/api/settings', moved.how);
    await setCountry(tab, 'DE');
    await tab.click('#save-country');
    await until(() => paths(tab).includes('settings'));
    await tab.eval("document.querySelector('#record').focus()");
    moved.release();
    await visible(tab, '#record-ask');
    await idle(tab, '#save-country');
    assert.equal(await focused(tab), 'the-record');

    // "Keep my account" goes when a Delete fails.
    const failed = onHold(NO_ANSWER);
    tab.answer('/api/delete', failed.how);
    await openDelete(tab);
    await pressDelete(tab);
    await until(() => paths(tab).includes('delete'));
    await tab.eval("document.querySelector('#keep-account').focus()");
    failed.release();
    await says(tab, 'ending-says', 'unfinished');
    assert.equal(await focused(tab), 'h2');
    assert.equal(await at(tab, 'document.activeElement.textContent'), 'Delete account');
  });

test('"closed" is not said of a country that was chosen while another was on its way', LIMIT, async () => {
  const tab = await account();
  const closed = onHold(refused(403, 'closed'));
  tab.answer('/api/settings', closed.how);
  await setCountry(tab, 'CA');
  await tab.click('#save-country');
  await until(() => paths(tab).includes('settings'));
  await setCountry(tab, 'GB');
  closed.release();
  await idle(tab, '#save-country');
  await settled(tab);
  await says(tab, 'country-says');
  assert.deepEqual([await value(tab), await off(tab, '#save-country')], ['GB', false]);
});

test('a deletion that stands unfinished is told of only where the button that it names is there', LIMIT, async () => {
  // The sign-in grows old, which the page hears from another press, or from Delete itself.
  const presses = [['Ada', '#record', (tab) => tab.click('#record')], ['Ben', '#delete-now', pressDelete]];
  for (const [person, pressed, press] of presses) {
    const tab = await account(await member(person), { answers: { '/api/delete': nth({ 1: NO_ANSWER }) } });
    await openDelete(tab);
    await pressDelete(tab);
    await says(tab, 'ending-says', 'unfinished');
    await idle(tab, '#delete-now');
    stale();
    await press(tab);
    await visible(tab, panel('delete', 'stale'));
    await idle(tab, pressed);
    await settled(tab);
    await says(tab, 'ending-says');
  }
});

test('an answer that is no JSON is none: a Delete is not taken for done', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/delete': { html: 200 } } });
  await openDelete(tab);
  await pressDelete(tab);
  await says(tab, 'ending-says', 'unfinished');
  assert.equal(await seenView(tab), 'account');
  assert.equal(bodies(tab, '/api/delete').length, 2);
});

test('"Sign in again" leaves with since when this page knows the person to be signed in', LIMIT, async () => {
  const tab = await account({}, { answers: { '/api/start': stays() }, first: SHORT(10_000) });
  stale();
  await looked(tab);
  await tab.click('#download');
  await visible(tab, panel('download', 'stale'));
  await tab.click('[data-again="download"]');
  await tab.wait(`sessionStorage.getItem('${TRIP}') !== null`);
  const trip = await at(tab, `JSON.parse(sessionStorage.getItem('${TRIP}'))`);
  assert.deepEqual([trip.before, trip.number], [tab.who.signedInAt, tab.who.number]);
});

test('"Sign in again" where another account is signed in by now begins nothing, says so and shows that account', LIMIT,
  async () => {
    const tab = await account();
    stale();
    await looked(tab);
    await openDelete(tab);
    await visible(tab, panel('delete', 'stale'));
    const ben = await member('Ben');
    await give(tab, ben);
    await tab.click('[data-again="delete"]');
    await says(tab, 'ending-says', 'other-account');
    assert.equal(await text(tab, '#number'), ben.number);
    assert.equal(await text(tab, '#email'), 'ben@example.com');
    assert.notEqual(await focused(tab), 'body');
    await visible(tab, '[data-panel="delete"]', false);
    assert.equal(bodies(tab, '/api/start')[0].number, tab.who.number);
    assert.deepEqual((await stored.rows('attempts')).filter((row) => row.goal === 'delete'), []);
    assert.equal(await at(tab, `sessionStorage.getItem('${TRIP}')`), null);
  });

test('a panel is scrolled into sight, and the one that a sign-in came back to opens only once', LIMIT, async () => {
  const tab = await account({}, { height: 400 });
  await openDelete(tab);
  await tab.wait("document.activeElement === document.querySelector('[data-panel=delete] h2')");
  // All of it is in the window. The scroll takes a moment.
  await tab.wait(`(() => {
    const { top, bottom } = document.querySelector('[data-panel=delete]').getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight + 1;
  })()`);

  const back = await cameBack('delete', tab.who);
  await visible(back, panel('delete', 'fresh'));
  assert.equal(await at(back, `sessionStorage.getItem('${GOAL}')`), null);
  await back.click('#keep-account');
  await visible(back, '[data-panel="delete"]', false);
  await change(tab.who.number, { country: 'GB' });
  await looked(back);
  assert.equal(await value(back), 'GB');
  await visible(back, '[data-panel="delete"]', false);

  // Whoever signs in after the page has found nobody has not asked for the panel.
  const nobody = await open('/terms', { as: tab.who, answers: { '/api/me': refused(401, 'signed-out') } });
  await nobody.eval(`sessionStorage.setItem('${GOAL}', 'delete')`);
  await nobody.go(`${origin()}/`);
  await shown(nobody, 'ended');
  nobody.answer('/api/me', undefined);
  await other(nobody);
  await looked(nobody);
  await shown(nobody, 'account');
  await visible(nobody, '[data-panel="delete"]', false);
});

test('what was left is no longer in the page or in the tab, whichever way it was left', LIMIT, async () => {
  const ways = [
    ['out', (tab) => tab.click('#out')],
    ['everywhere', (tab) => tab.click('#everywhere')],
    ['ended', async (tab) => {
      await running().store.removeWhere('sessions', 'person', tab.who.number);
      await lookAgain(tab);
    }],
    ['gone', async (tab) => {
      tab.answer('/api/delete', nth({ 1: 'cut' }));
      await openDelete(tab);
      await running().store.removeWhere('sessions', 'person', tab.who.number);
      await pressDelete(tab);
    }],
    ['deleted', async (tab) => { await openDelete(tab); await pressDelete(tab); }],
  ];
  for (const [view, leave] of ways) {
    const tab = await account(await member());
    // As Back from Google leaves a sign-in again that was begun here.
    const trip = JSON.stringify({ goal: 'delete', number: tab.who.number });
    await tab.eval(`sessionStorage.setItem('${TRIP}', '${trip}')`);
    const held = () => at(tab, `[
      ...['ada@example.com', '${tab.who.number}'].map((each) => document.documentElement.outerHTML.includes(each)),
      document.querySelector('#country').value, Object.keys(sessionStorage),
    ]`);
    assert.deepEqual(await held(), [true, true, 'US', [TRIP]]);
    await leave(tab);
    await shown(tab, view);
    assert.deepEqual(await held(), [false, false, '', []], view);
  }
});

test('a press that finds the session gone ends in "ended" with no error on the page', LIMIT, async () => {
  const saving = await account();
  await setCountry(saving, 'CA');
  await running().store.removeWhere('sessions', 'person', saving.who.number);
  await saving.click('#save-country');
  await shown(saving, 'ended');
  await idle(saving, '#save-country');
  // A phone's list of countries can stay open while the page under it changes.
  await setCountry(saving, 'DE');

  // Also the question about the record, which goes on after its answer.
  const asked = await account(await member('Ben', { form: { record: true } }));
  await setCountry(asked, 'DE');
  await asked.click('#save-country');
  await visible(asked, '#record-ask');
  await idle(asked, '#save-country');
  await running().store.removeWhere('sessions', 'person', asked.who.number);
  await asked.click('#record-yes');
  await shown(asked, 'ended');
  await idle(asked, '#record-yes');
});

test('a choice of country that was not saved is gone after signing out and in again', LIMIT, async () => {
  const tab = await account({ record: true });
  await setCountry(tab, 'DE');
  await says(tab, 'country-says', 'leaving');
  await tab.click('#out');
  await shown(tab, 'out');
  await signIn(tab.who);
  await give(tab, tab.who);
  await lookAgain(tab);
  await shown(tab, 'account');
  assert.deepEqual([await value(tab), await off(tab, '#save-country')], ['US', true]);
  await says(tab, 'country-says');
});

/** Whether the page says that a press is taking long. */
const slow = (tab) => at(tab, "document.querySelector('main').hasAttribute('data-slow')");
/** How much of each is to be seen, once what eases it has ended. */
async function seen(tab, ...selectors) {
  await settled(tab);
  return at(tab, `${JSON.stringify(selectors)}.map((each) => getComputedStyle(document.querySelector(each)).opacity)`);
}

test('a save that takes long says "One moment." with the buttons and the switch off, and ends with "Saved."', LIMIT,
  async () => {
    const saving = onHold();
    const tab = await account({}, { answers: { '/api/settings': saving.how } });
    await setCountry(tab, 'CA');
    await tab.click('#save-country');
    // Not at once: most answers are quick.
    await delay(600);
    assert.equal(await slow(tab), false);
    await says(tab, 'country-says', 'moment');
    assert.equal(await slow(tab), true);
    assert.deepEqual(await seen(tab, '#out', '#record'), ['0.55', '0.55']);
    saving.release();
    await says(tab, 'country-says', 'saved');
    await idle(tab, '#save-country');
    assert.equal(await slow(tab), false);
    assert.deepEqual(await seen(tab, '#out', '#record'), ['1', '1']);
  });

/** Presses, and holds the answer back: the place says that it takes long, and `beside`, another button, looks off. */
async function takesLong(tab, call, place, pressed, { press = () => tab.click(pressed), beside = '#out' } = {}) {
  const answer = onHold(NO_ANSWER);
  tab.answer(call, answer.how);
  await press(tab);
  await says(tab, place, 'moment');
  assert.equal(await slow(tab), true);
  assert.deepEqual(await seen(tab, beside), ['0.55']);
  answer.release();
  await idle(tab, pressed);
  await settled(tab);
  assert.equal(await slow(tab), false);
  assert.notEqual(await at(tab, `document.querySelector('#${place} [data-say]:not([hidden])')?.dataset.say`), 'moment');
}

for (const [pressed, call, place, how] of [
  ['#record', '/api/settings', 'record-says'],
  ['#forget', '/api/settings', 'record-says'],
  ['#out', '/api/signout', 'ending-says', { beside: '#forget' }],
  ['#everywhere', '/api/signout', 'ending-says'],
  ['#download', '/api/download', 'ending-says'],
  ['#delete-now', '/api/delete', 'ending-says', { press: (tab) => openDelete(tab).then(() => pressDelete(tab)) }],
]) {
  test(`a press on ${pressed.slice(1)} that takes long says so where it was`, LIMIT, async () => {
    await takesLong(await account(), call, place, pressed, how);
  });
}

test('a press in the panel for the data that takes long says so, before the sign-in and after it', LIMIT, async () => {
  const tab = await account();
  stale();
  await looked(tab);
  await tab.click('#download');
  await visible(tab, panel('download', 'stale'));
  await takesLong(tab, '/api/start', 'ending-says', '[data-again="download"]', { beside: '#keep-account' });
  const ready = await cameBack('download', await member('Cleo'));
  await takesLong(ready, '/api/download', 'ending-says', '#download-now');
});

test('a Yes to the record that takes long says so where it was', LIMIT, async () => {
  const tab = await account({ record: true });
  await setCountry(tab, 'DE');
  await tab.click('#save-country');
  await visible(tab, '#record-ask');
  await idle(tab, '#save-country');
  await takesLong(tab, '/api/settings', 'record-says', '#record-yes');
});

// Keeps the page's timer for a long press, for a test to run when it means to: by hand, or with `window.lastSaid`
// set to a sentence, as soon as that one is on the page, while the press is still being worked on.
const HELD_TIMER = `{
  const later = window.setTimeout.bind(window);
  window.setTimeout = (run, wait, ...rest) => {
    if (wait !== 1_200) return later(run, wait, ...rest);
    window.takesLong = run;
    return 0;
  };
  const move = Document.prototype.startViewTransition;
  Document.prototype.startViewTransition = function (run) {
    return move.call(this, () => {
      run();
      if (!window.lastSaid || !document.querySelector(window.lastSaid + ':not([hidden])')) return;
      window.lastSaid = null;
      window.takesLong();
      window.ranLate = true;
    });
  };
}`;

test('a press that turns out long only as it ends keeps the sentence that it has said', LIMIT, async () => {
  const presses = [
    ['ending-says', 'unfinished', '#delete-now', { '/api/delete': NO_ANSWER }, async (tab) => {
      await openDelete(tab);
      return () => pressDelete(tab);
    }],
    ['country-says', 'saved', '#save-country', {}, async (tab) => {
      await setCountry(tab, 'CA');
      return () => tab.click('#save-country');
    }],
  ];
  for (const [place, sentence, pressed, answers, ready] of presses) {
    const tab = await account(await member(), { answers, first: HELD_TIMER });
    const press = await ready(tab);
    await tab.eval(`window.lastSaid = '#${place} [data-say="${sentence}"]'`);
    await press();
    await tab.wait('window.ranLate');
    await idle(tab, pressed);
    await settled(tab);
    await says(tab, place, sentence);
    assert.equal(await slow(tab), false, pressed);
  }
});

test('a press that takes long leaves the warning of a choice made meanwhile', LIMIT, async () => {
  const closed = onHold(refused(403, 'closed'));
  const tab = await account({ record: true }, { answers: { '/api/settings': closed.how }, first: HELD_TIMER });
  await setCountry(tab, 'CA');
  await tab.click('#save-country');
  await until(() => paths(tab).includes('settings'));
  await setCountry(tab, 'DE');
  await says(tab, 'country-says', 'leaving');
  await tab.eval('window.takesLong()');
  assert.equal(await slow(tab), true);
  closed.release();
  await idle(tab, '#save-country');
  await settled(tab);
  await says(tab, 'country-says', 'leaving');
});
