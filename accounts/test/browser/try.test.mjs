// try/try.js in a real browser: what the page for the tries on phones says, does and notes beside the real pages,
// which do the signing in. It goes away together with that page.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {
  at, choose, folder, later, lookAgain, member, onPath, open, origin, running, shown, tabsOf, until, visible,
} from './account.mjs';
import { copyOf } from '../../copies.mjs';

const LIMIT = { timeout: 120_000 };

// The folder on an address that is no copy's, as the test site's default address is.
const FILES = {
  '/try': 'try/index.html',
  '/try/try.js': 'try/try.js',
  '/client/copies.js': 'client/copies.js',
  '/client/countries.js': 'client/countries.js',
  '/client/place.js': 'client/place.js',
};
const elsewhere = http.createServer(async (req, res) => {
  const file = FILES[req.url];
  if (!file) return res.writeHead(204).end();
  const type = file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8';
  return res.writeHead(200, { 'content-type': type })
    .end(await readFile(path.join(folder, 'public', 'local', file)));
});
before(() => once(elsewhere.listen(0, '127.0.0.1'), 'listening'));
after(() => {
  elsewhere.closeAllConnections();
  elsewhere.close();
});

// The log holds the lines of the tests before as well.
let earlier;
beforeEach(() => { earlier = running().lines.length; });
const notes = () => running().lines.slice(earlier)
  .map((line) => JSON.parse(line)).filter((line) => line.event === 'try').map(({ row, result }) => `${row} ${result}`);

/** Until the page has noted these rows, and no call of it is under way. */
async function noted(tab, ...rows) {
  await until(() => notes().length >= rows.length && tab.calls.every((call) => call.to !== null));
  assert.deepEqual(notes(), rows);
}

/** A button of the page's is off until what it does has ended. */
async function press(tab, selector) {
  await tab.wait(`!document.querySelector('${selector}').disabled`);
  await tab.click(selector);
}

const said = (tab) => tab.text('#say');
const signedIn = (number) => new RegExp('^You are signed in, since .+ and until .+\\. '
  + `Your account number is ${number}\\. The mark for the games is there\\.$`);

test('signed out, the page says so and notes the visit, and its only way in is a link that opens /signin in a new '
  + 'tab', LIMIT, async () => {
  const tab = await open('/try');
  await noted(tab, 'visit no-cookie');
  assert.equal(await said(tab), 'You are not signed in here. This browser sent no cookie.');
  await visible(tab, '#tries');
  await visible(tab, '#game', false);
  // Number 4 is tried on the test copy only, and names the button that closes the tab.
  await visible(tab, '#closing', false);
  const closing = await at(tab, "document.querySelector('#closing').textContent.replace(/\\s+/g, ' ')");
  assert.match(closing, /press Back to Noise Floor\./);
  // Somebody doing the tries in order is signed in by then, and the try is about a real trip through Google.
  assert.match(closing, /press Continue with Google even if it says you are signed in,/);
  const link = await at(tab, `{ const each = document.querySelector('#tries a[href="/signin"]');
    return [each.textContent, each.target, each.rel]; }`);
  assert.deepEqual(link, ['Sign in', '_blank', 'noopener']);
  assert.equal(await at(tab, "document.querySelectorAll('form, input').length"), 0);
});

test('signed in in the tab of the link, the page says so with the number when it is looked at again, and notes the '
  + 'visit and the cookies', LIMIT, async () => {
  const ada = await member();
  const tab = await open('/try');
  await noted(tab, 'visit no-cookie');
  await tab.click('a[href="/signin"]');
  await until(async () => (await tabsOf(tab)).length === 2);
  const other = (await tabsOf(tab)).find((each) => each !== tab);
  await visible(other, '#google');
  await other.click('#google');
  await choose(other, 'Ada');
  await onPath(other, '/');
  await shown(other, 'account');
  // Closing that tab shows the first one again, which is when it looks.
  await other.close();
  await noted(tab, 'visit no-cookie', 'visit signed-in', 'cookies both');
  assert.match(await said(tab), signedIn(ada.number));

  // Without the mark for the games, only the session cookie is left to note.
  await tab.eval(`document.cookie = '${copyOf('local').hintCookie}=; Domain=.csarko.localhost; Path=/; Max-Age=0'`);
  await lookAgain(tab, { by: 'visibilitychange' });
  await noted(tab, 'visit no-cookie', 'visit signed-in', 'cookies both', 'visit signed-in', 'cookies session-only');
  assert.match(await said(tab), /The mark for the games is missing\.$/);
});

test('a sign-in that has ended, and a visit that gets no answer, are each noted as such, without the cookies',
  LIMIT, async () => {
    const ada = await member('Ada', { keep: false });
    // Without "Keep me signed in" a sign-in ends after two days.
    later(3 * 86_400_000);
    const tab = await open('/try', { as: ada });
    await noted(tab, 'visit session-over');
    assert.equal(await said(tab), 'You are not signed in here. A cookie came, but its sign-in is over.');
    tab.answer('/api/try', 'cut');
    await lookAgain(tab, { by: 'visibilitychange' });
    await noted(tab, 'visit session-over', 'visit no-answer');
    assert.equal(await said(tab), 'The service answered nothing. Load this page again.');
  });

test('number 2: a second session cookie, ordinary and partitioned, arrives and is taken away, and the sign-in stays',
  LIMIT, async () => {
    const ada = await member();
    const tab = await open('/try', { as: ada });
    const atFirst = ['visit signed-in', 'cookies both'];
    await noted(tab, ...atFirst);
    await press(tab, '#cookies');
    await until(() => notes().length === 5 && tab.calls.every((call) => call.to !== null));
    const [ordinary, partitioned, nameless] = notes().slice(2);
    assert.deepEqual([ordinary, partitioned], ['ordinary cleared', 'partitioned cleared']);
    // What a browser does with a cookie without a name is its own affair, as long as it is one of the good ends.
    assert.match(nameless, /^nameless (not-taken|cleared|cleared-by-page)$/);
    // Both did arrive beside the real one: the service said "again" to each.
    assert.ok(tab.calls.filter((call) => call.status === 409).length >= 2);
    const sessions = (await tab.cookies()).filter(({ name }) => name === '__session');
    assert.deepEqual(sessions.map(({ value }) => value), [ada.cookie('__session')]);
    await lookAgain(tab, { by: 'visibilitychange' });
    await noted(tab, ...atFirst, ordinary, partitioned, nameless, ...atFirst);
    assert.match(await said(tab), signedIn(ada.number));
  });

test('number 3: the addresses as they arrived, whether they changed, and the country that the form would fill in',
  LIMIT, async () => {
    const guess = 'This browser says US and America/New_York, so the form fills in US.';
    const tab = await open('/try');
    await noted(tab, 'visit no-cookie');
    await press(tab, '#address');
    // No Hosting stands in front of the local copy, so the shape is another one.
    const before = ['visit no-cookie', 'address another-shape', 'country us'];
    await noted(tab, ...before);
    assert.equal(await tab.text('#address-results'), guess);

    tab.answer('/api/try', {
      status: 200,
      body: {
        forwarded: '203.0.113.7, 66.249.84.1', caller: '203.0.113.7', hosting: true, origin: origin(), sessions: 0,
        signedIn: null,
      },
    });
    await press(tab, '#address');
    await noted(tab, ...before, 'address as-expected', 'address changed');
    assert.equal(await tab.text('#address-results'), [
      '203.0.113.7: you, as the service sees it', '66.249.84.1: the address Hosting called from',
      'It is another address than before.', guess,
    ].join('\n'));
  });

test('numbers 5 and 6: each press is a note and is counted on the page, also after a reload', LIMIT, async () => {
  const tab = await open('/try');
  const rows = ['visit no-cookie'];
  await noted(tab, ...rows);
  for (const [button, row] of [
    ['#game-there', 'game there'], ['#game-over', 'game over'], ['#game-there', 'game there'],
    ['#leave-in', 'leave in'], ['#leave-again', 'leave again'], ['#leave-again', 'leave again'],
  ]) {
    await press(tab, button);
    rows.push(row);
    await noted(tab, ...rows);
  }
  const words = (selector) => at(tab, `document.querySelector('${selector}').textContent`);
  assert.deepEqual([await words('#leave-in'), await words('#leave-again')],
    ['I was signed in', 'I had to sign in once more']);
  const counted = async () => [await tab.text('#game-results'), await tab.text('#leave-results')];
  const counts = ['Still there: 2. Started over: 1.', 'Signed in: 1. Had to sign in once more: 2.'];
  assert.deepEqual(await counted(), counts);
  await tab.go(`${origin()}/try`);
  await noted(tab, ...rows, 'visit no-cookie');
  assert.deepEqual(await counted(), counts);
});

test("on an address that is no copy's, the page stands in for a game, and its button opens the test copy's /signin "
  + 'in a new tab, inside the press', LIMIT, async () => {
  const tab = await open('/terms');
  await tab.go(`http://127.0.0.1:${elsewhere.address().port}/try`);
  await visible(tab, '#game');
  await visible(tab, '#tries', false);
  assert.equal(await said(tab), 'This page stands in for a game.');
  // The test copy is out of this browser's reach, so only what the page asks to have opened is looked at.
  await tab.eval(`window.open = (...args) => {
    window.asked = [...args, window.event?.type];
    return window.opens;
  }`);
  await tab.eval('window.opens = {}');
  await tab.click('#play');
  assert.deepEqual(await at(tab, 'window.asked'),
    ['https://accounts-test.csarko.sh/signin?title=noisefloor', '_blank', 'click']);
  assert.equal(await said(tab), 'Paused. Finish in the other tab, then come back here.');
  await tab.eval('window.opens = null');
  await tab.click('#play');
  assert.equal(await said(tab), 'The browser opened no tab.');
  assert.deepEqual(tab.calls, []);
});
