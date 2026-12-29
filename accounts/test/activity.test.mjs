// The activity record: what a title tells of somebody who has it on, one row for each thing, and each
// sign-in. Nothing is stored for anybody else, and what is stored goes with a switch-off or the account.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { createActivity, deviceOf } from '../src/activity.mjs';
import { clearAll } from '../src/cookies.mjs';
import { createDeletions } from '../src/deletions.mjs';
import { createLog } from '../src/log.mjs';
import { accountNumber } from '../src/people.mjs';
import * as peopleTool from '../tools/people.mjs';
import {
  FORM, SUBS, atCall, createBrowser, freePort, goAndReturn, lookInto, runsAgain, signIn,
} from './helpers.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ADA = accountNumber('google', SUBS.Ada);
const CLEO = accountNumber('address', 'cleo@gmail.com'); // Google runs her mailbox, so she goes by it
const RECORDING = { form: { record: true } }; // signs up in the US with the record on
const IN_GERMANY = { form: { country: 'DE', place: { region: 'DE', zone: 'Europe/Berlin' }, record: true } };
const IN_BRITAIN = { form: { country: 'GB', place: { region: 'GB', zone: 'Europe/London' }, record: true } };

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  + 'Version/18.6 Mobile/15E148 Safari/604.1';
const PHONE = { device: 'phone', system: 'iOS', browser: 'Safari' };
const UNKNOWN = { device: 'unknown', system: 'unknown', browser: 'unknown' };

let clock = Date.now();
const now = () => clock;
// A real clock moves between one call to the database and the next.
const tick = () => { clock += 3; };
let local;
let games;

before(async () => {
  local = await startLocal({ port: await freePort(), now });
  games = local.origin.replace('accounts', 'games');
});
after(() => local?.close());

const { rows, rowsFor, empty, assertGone, member } = lookInto(() => local, now);

async function anew() {
  // Past the hour the limits count, and the half minute the switches are kept.
  clock += 61 * MINUTE;
  await empty();
  await local.store.remove('switches', 'main');
  local.lines.length = 0;
}
beforeEach(anew);

const newVisit = () => randomBytes(16).toString('base64url');
// The name of a row: what it tells, each part kept apart from the next.
const rowName = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const recorded = () => rows('activity');
const rowsOfKind = async (kind) => (await recorded()).filter((row) => row.kind === kind);
const answered = (answer) => [answer.status, answer.body];
const DONE = [204, null];
const OFF = [409, { error: 'record-off' }];
const BAD = [400, { error: 'bad-request' }];
const SIGNED_OUT = [401, { error: 'signed-out' }];

/** A call of a title's script, from a page of games. */
const post = (browser, body, headers = {}) => browser.call('/api/note', body, {
  headers: { origin: games, 'user-agent': IPHONE, ...headers },
});
const note = async (browser, body, headers) => answered(await post(browser, body, headers));
const opening = (visit, title = 'noisefloor') => ({ title, kind: 'open', visit });
const inChapter = (visit, chapter) => ({ title: 'noisefloor', kind: 'chapter', chapter, visit });
const ending = (visit) => ({ title: 'noisefloor', kind: 'finished', visit });
const played = (visit, minutes) => ({ title: 'noisefloor', kind: 'minutes', minutes, visit });
const change = (who, body) => who.browser.call('/api/settings', { ...body, number: who.number });

/** Somebody who has just signed up, with the record on unless `how` says otherwise. */
async function signedUp(person = 'Ada', how = RECORDING) {
  const browser = createBrowser(local.origin);
  await signIn(browser, { person, ...how });
  return browser;
}

/** Removes every row and leaves the accounts as they are. */
async function forgetRows() {
  for (const { id } of await recorded()) await local.store.remove('activity', id);
}

async function switchTo(switches) {
  await local.store.set('switches', 'main', switches);
  clock += 31_000;
}

test('a note is stored only where the account may be recorded now, whatever the readable cookie says', async () => {
  for (const [what, person, how, switches] of [
    ['the record is off', 'Ada', { form: { record: false } }, null],
    ['recording is switched off', 'Ada', RECORDING, { recording: false }],
    ['the EU is closed', 'Ada', IN_GERMANY, { eu: false }],
    ['the UK is closed', 'Ada', IN_BRITAIN, { uk: false }],
  ]) {
    await anew();
    const ada = await signedUp(person, how);
    if (switches) await switchTo(switches);
    const stored = await recorded();
    for (const mark of ['A.1.5', 'A.0.5']) {
      const cookie = `__session=${ada.cookie('__session')}; cs_account_local=${mark}`;
      assert.deepEqual(await note(ada, opening(newVisit()), { cookie }), OFF, `${what}, ${mark}`);
    }
    assert.deepEqual(await recorded(), stored, what);
    if (!switches) continue;
    await switchTo({});
    const cookie = `__session=${ada.cookie('__session')}; cs_account_local=A.0.5`;
    assert.deepEqual(await note(ada, opening(newVisit()), { cookie }), DONE, `${what}, and open again`);
    assert.equal((await rowsOfKind('open')).length, 1, what);
  }
});

test('one visit is one row for each thing, and its minutes are the total so far', async () => {
  const ada = await signedUp();
  const visit = newVisit();
  const theOpen = async () => (await rowsOfKind('open'))[0];
  assert.deepEqual(await note(ada, opening(visit)), DONE);
  const first = await theOpen();
  assert.deepEqual([first.minutes, first.at], [0, new Date(clock)]);
  for (const [minutes, total] of [[3, 3], [7, 7], [5, 7]]) {
    clock += MINUTE;
    assert.deepEqual(await note(ada, played(visit, minutes)), DONE);
    assert.deepEqual(await theOpen(), { ...first, minutes: total });
  }
  // Told again: nothing changes, and nothing comes beside it.
  assert.deepEqual(await note(ada, opening(visit)), DONE);
  assert.deepEqual(await rowsOfKind('open'), [{ ...first, minutes: 7 }]);

  for (const body of [inChapter(visit, 'flat'), ending(visit)]) {
    const { length } = await recorded();
    assert.deepEqual(await note(ada, body), DONE);
    const stored = await recorded();
    clock += MINUTE;
    assert.deepEqual(await note(ada, body), DONE);
    assert.deepEqual(await recorded(), stored);
    assert.equal(stored.length, length + 1);
  }

  // Another chapter, another title and another visit are each a row of their own.
  const { length } = await recorded();
  for (const body of [inChapter(visit, 'ear'), opening(visit, 'dayhike'), opening(newVisit())]) await note(ada, body);
  assert.equal((await recorded()).length, length + 3);
});

test('minutes of a visit that has no row store nothing, also where it was removed since', async () => {
  const ada = await signedUp();
  const visit = newVisit();
  const stored = await recorded();
  assert.deepEqual(await note(ada, played(visit, 3)), DONE);
  assert.deepEqual(await recorded(), stored);

  await note(ada, opening(visit));
  assert.equal((await change({ browser: ada, number: ADA }, { forget: true })).status, 200);
  assert.deepEqual(await note(ada, played(visit, 4)), DONE);
  assert.deepEqual(await recorded(), []);
});

test('two accounts that use one page after another never share a row', async () => {
  const ada = await signedUp();
  const cleo = await signedUp('Cleo');
  const visit = newVisit();
  for (const browser of [ada, cleo]) assert.deepEqual(await note(browser, opening(visit)), DONE);
  assert.deepEqual(await note(cleo, played(visit, 9)), DONE);
  const opens = await rowsOfKind('open');
  assert.deepEqual(opens.map((row) => `${row.person} ${row.minutes}`).sort(), [`${ADA} 0`, `${CLEO} 9`].sort());
});

test('a note that the database runs again is one row', async (t) => {
  const ada = await signedUp();
  const { undo } = runsAgain(local.store);
  t.after(undo);
  const visit = newVisit();
  assert.deepEqual(await note(ada, opening(visit)), DONE);
  assert.deepEqual(await note(ada, played(visit, 2)), DONE);
  assert.deepEqual((await rowsOfKind('open')).map((row) => row.minutes), [2]);
});

test('a row has these fields and no other, is kept for 396 days, and holds neither the address nor the '
  + 'browser\'s own text', async () => {
  const ada = await signedUp();
  await forgetRows();
  const visit = newVisit();
  await note(ada, inChapter(visit, 'archive'));
  const [{ id, ...row }] = await recorded();
  assert.deepEqual(row, {
    person: ADA, title: 'noisefloor', kind: 'chapter', chapter: 'archive', minutes: 0, ...PHONE,
    at: new Date(clock), endsAt: new Date(clock + 396 * DAY),
  });
  assert.equal(id, rowName(ADA, 'noisefloor', visit, 'chapter', 'archive'));
  for (const value of [id, ...Object.values(row)]) {
    for (const text of ['ada@example.com', 'Mozilla', 'AppleWebKit', visit, ada.cookie('__session')]) {
      assert.ok(!String(value).includes(text), `${value} holds ${text}`);
    }
  }
});

test('each wrong field is 400 and nothing is stored', async () => {
  const ada = await signedUp();
  const stored = await recorded();
  const visit = newVisit();
  const open = opening(visit);
  const chapter = inChapter(visit, 'flat');
  const minutes = played(visit, 3);
  for (const body of [
    {},
    { ...open, title: undefined }, { ...open, title: null }, { ...open, title: 'nothing' }, { ...open, title: 5 },
    { ...open, title: 'toString' }, { ...open, title: ['noisefloor'] },
    { ...open, kind: undefined }, { ...open, kind: 'signin' }, { ...open, kind: 'minute' }, { ...open, kind: 5 },
    { ...open, kind: ['open'] },
    { ...chapter, chapter: undefined }, { ...chapter, chapter: null }, { ...chapter, chapter: 'nothing' },
    { ...chapter, chapter: 5 }, { ...chapter, chapter: ['flat'] }, { ...chapter, title: 'dayhike' },
    { ...open, chapter: 'flat' }, { ...ending(visit), chapter: 'flat' }, { ...minutes, chapter: 'flat' },
    { ...open, chapter: '' },
    { ...minutes, minutes: undefined }, { ...minutes, minutes: null }, { ...minutes, minutes: 0 },
    { ...minutes, minutes: 1441 }, { ...minutes, minutes: -1 }, { ...minutes, minutes: 2.5 },
    { ...minutes, minutes: '3' }, { ...minutes, minutes: [3] },
    { ...open, minutes: 3 }, { ...open, minutes: 0 }, { ...chapter, minutes: 3 }, { ...ending(visit), minutes: 3 },
    { ...open, visit: undefined }, { ...open, visit: null }, { ...open, visit: visit.slice(1) },
    { ...open, visit: `${visit}A` }, { ...open, visit: `${visit.slice(2)}+/` }, { ...open, visit: [visit] },
    { ...open, visit: 5 },
  ]) {
    assert.deepEqual(await note(ada, body), BAD, JSON.stringify(body));
  }
  assert.deepEqual(await recorded(), stored);
});

test('the fronts are titles too, a field that is null counts as not given, and a day of minutes is the '
  + 'most', async () => {
  const ada = await signedUp();
  for (const title of ['games', 'films', 'sample']) {
    assert.deepEqual(await note(ada, opening(newVisit(), title)), DONE, title);
  }
  const visit = newVisit();
  assert.deepEqual(await note(ada, { ...opening(visit), chapter: null, minutes: null }), DONE);
  for (const minutes of [1, 1440]) {
    assert.deepEqual(await note(ada, { ...played(visit, minutes), chapter: null }), DONE);
  }
  assert.equal(Math.max(...(await rowsOfKind('open')).map((row) => row.minutes)), 1440);
});

test('a title that this copy does not have is 400', async (t) => {
  const port = await freePort();
  const live = await startLocal({ port, now, copy: { name: 'live' } });
  t.after(() => live.close());
  const at = (name) => `http://${name}.csarko.localhost:${port}`;
  const ada = createBrowser(at('accounts'));
  await signIn(ada, RECORDING);
  const send = async (title) => answered(await post(ada, opening(newVisit(), title), { origin: at('games') }));
  assert.deepEqual(await send('noisefloor'), DONE);
  assert.deepEqual(await send('sample'), BAD);
});

test('past 120 notes of one account in an hour it is 429 and nothing is stored', async () => {
  const ada = await signedUp();
  const cleo = await signedUp('Cleo');
  const visit = newVisit();
  // Wrong fields are refused before the limit looks, and count nowhere.
  for (let i = 0; i < 5; i += 1) assert.deepEqual(await note(ada, {}), BAD);
  for (let i = 0; i < 120; i += 1) assert.deepEqual(await note(ada, opening(visit)), DONE);
  const stored = await recorded();
  assert.deepEqual(await note(ada, inChapter(visit, 'flat')), [429, { error: 'slow-down' }]);
  assert.deepEqual(await note(ada, {}), BAD);
  assert.deepEqual(await recorded(), stored);
  assert.deepEqual(await note(cleo, opening(visit)), DONE);
  // Counted for the account, not for the sign-in.
  assert.deepEqual(await note(await signedUp(), opening(visit)), [429, { error: 'slow-down' }]);
  clock += 60 * MINUTE;
  assert.deepEqual(await note(ada, inChapter(visit, 'flat')), DONE);
  assert.equal((await rowsOfKind('chapter')).length, 1);
});

test('without a session it is 401, and where the account has gone meanwhile too', async () => {
  const visitor = createBrowser(local.origin);
  assert.deepEqual(await note(visitor, opening(newVisit())), SIGNED_OUT);

  const ada = await member('Ada', ADA, RECORDING);
  // Gone between the router's look and the transaction.
  const { run } = local.store;
  local.store.run = async (fn) => {
    local.store.run = run;
    await local.store.remove('people', ADA);
    return run(fn);
  };
  const stored = await recorded();
  const answer = await post(ada.browser, { ...opening(newVisit()), again: true });
  assert.deepEqual([answered(answer), answer.cookies], [SIGNED_OUT, clearAll(copyOf('local'), '/api/note')]);
  assert.deepEqual(await recorded(), stored);
});

test('a note never sets or renews a cookie, also when the session is due for renewal', async () => {
  const ada = await signedUp('Ada', { form: { record: true }, keep: true });
  clock += 2 * DAY;
  const [held] = await rows('sessions');
  for (const body of [opening(newVisit()), { kind: 'none' }]) {
    assert.deepEqual((await post(ada, body)).cookies, []);
  }
  assert.deepEqual(await rows('sessions'), [held]);
  // It was due: the account pages' own call renews it.
  assert.equal((await ada.call('/api/me', {})).cookies.length, 2);
});

test('a note is taken from games. and films. only, and their preflight is answered', async () => {
  const ada = await signedUp();
  const films = local.origin.replace('accounts', 'films');
  const stored = await recorded();
  for (const origin of [local.origin, 'https://example.com', 'null']) {
    const answer = await post(ada, opening(newVisit()), { origin });
    assert.deepEqual(answered(answer), [403, { error: 'forbidden' }], origin);
    const asked = await ada.request('/api/note', { method: 'OPTIONS', headers: { origin } });
    assert.equal(asked.status, 403, origin);
  }
  assert.deepEqual(await recorded(), stored);
  for (const origin of [games, films]) {
    const asked = await ada.request('/api/note', { method: 'OPTIONS', headers: { origin } });
    assert.deepEqual([asked.status, asked.headers['access-control-allow-origin']], [204, origin]);
    const answer = await post(ada, opening(newVisit()), { origin });
    assert.deepEqual(
      [answer.status, answer.text, answer.headers['access-control-allow-origin']], [204, '', origin],
    );
    assert.equal(answer.headers['access-control-allow-credentials'], 'true');
  }
});

test('nothing of a note is in the log', async () => {
  const ada = await signedUp();
  const off = await signedUp('Ben', { form: { record: false } });
  local.lines.length = 0;
  const visit = newVisit();
  for (const body of [opening(visit), played(visit, 2), inChapter(visit, 'flat'), ending(visit), { title: 'x' }]) {
    await note(ada, body);
  }
  await note(off, opening(visit));
  await note(createBrowser(local.origin), opening(visit));
  assert.deepEqual(local.lines, []);
});

test('the device, the system and the browser are told from the browser\'s text', () => {
  const webkit = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const blink = 'AppleWebKit/537.36 (KHTML, like Gecko)';
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
  const android = 'Mozilla/5.0 (Linux; Android 10; K)';
  for (const [agent, device, system, browser] of [
    [IPHONE, 'phone', 'iOS', 'Safari'],
    [`${ios} ${webkit} CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1`, 'phone', 'iOS', 'Chrome'],
    [`${ios} ${webkit} FxiOS/143.0 Mobile/15E148 Safari/605.1.15`, 'phone', 'iOS', 'Firefox'],
    [`${ios} ${webkit} Version/18.0 EdgiOS/140.0.3485 Mobile/15E148 Safari/604.1`, 'phone', 'iOS', 'Edge'],
    [`${android} ${blink} Chrome/140.0.0.0 Mobile Safari/537.36`, 'phone', 'Android', 'Chrome'],
    [`${android} ${blink} Chrome/140.0.0.0 Safari/537.36`, 'tablet', 'Android', 'Chrome'],
    [`${android} ${blink} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`, 'phone', 'Android',
      'Samsung Internet'],
    ['Mozilla/5.0 (Android 14; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0', 'phone', 'Android', 'Firefox'],
    [`Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) ${webkit} Version/18.6 Mobile/15E148 Safari/604.1`, 'tablet',
      'iPadOS', 'Safari'],
    [`${mac} ${webkit} Version/18.6 Safari/605.1.15`, 'computer', 'macOS', 'Safari'],
    [`${windows} ${blink} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`, 'computer', 'Windows', 'Edge'],
    [`${windows} ${blink} Chrome/140.0.0.0 Safari/537.36 OPR/122.0.0.0`, 'computer', 'Windows', 'Opera'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0', 'computer', 'Linux', 'Firefox'],
    [`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${blink} Chrome/140.0.0.0 Safari/537.36`, 'computer', 'ChromeOS',
      'Chrome'],
    [`Mozilla/5.0 (iPod touch; CPU iPhone OS 15_8 like Mac OS X) ${webkit} Version/15.6 Mobile/15E148 Safari/604.1`,
      'phone', 'iOS', 'Safari'],
    // A browser inside an app does not say which it is, also where its text ends as Safari's does.
    [`${ios} ${webkit} Mobile/15E148`, 'phone', 'iOS', 'unknown'],
    [`${ios} ${webkit} GSA/385.0.812840559 Mobile/15E148 Safari/604.1`, 'phone', 'iOS', 'unknown'],
    // An old browser of Android's own has Safari's marks, and Safari is Apple's only.
    ['Mozilla/5.0 (Linux; U; Android 4.4.2; en-us; Nexus 5 Build/KOT49H) AppleWebKit/534.30 (KHTML, like Gecko) '
      + 'Version/4.0 Mobile Safari/534.30', 'phone', 'Android', 'unknown'],
  ]) {
    assert.deepEqual(deviceOf(agent), { device, system, browser }, agent);
  }
  for (const agent of [
    undefined, '', 'curl/8.7.1', 'Ada\'s iPhone, Safari', 'Mozilla/5.0', 'Mozilla/5.0 (a fridge)',
    'x'.repeat(100_000), `${IPHONE} ${'x'.repeat(100_000)}`, `Mozilla/5.0 (${'('.repeat(100_000)}`,
  ]) {
    const from = performance.now();
    assert.deepEqual(deviceOf(agent), UNKNOWN, String(agent).slice(0, 80));
    assert.ok(performance.now() - from < 50, String(agent).slice(0, 80));
  }
});

test('a sign-in writes one row where the account may be recorded, with the title it came from', async () => {
  const signins = async () => (await rowsOfKind('signin')).map(({ id, ...row }) => row);
  const row = (title) => ({
    person: ADA, title, kind: 'signin', chapter: null, minutes: 0, ...UNKNOWN,
    at: new Date(clock), endsAt: new Date(clock + 396 * DAY),
  });
  const ada = createBrowser(local.origin);
  // A new account's first one.
  await signIn(ada, { ...RECORDING, title: 'noisefloor', chapter: 'party' });
  assert.deepEqual(await signins(), [row('noisefloor')]);
  for (const goal of ['profile', 'delete', 'download']) {
    await forgetRows();
    clock += MINUTE;
    await signIn(ada, { goal });
    assert.deepEqual(await signins(), [row(null)], goal);
  }
});

test('a sign-in\'s row is named by the sign-in\'s own id, and carries the device of the browser that '
  + 'finished it', async () => {
  const ada = createBrowser(local.origin);
  const { what } = await goAndReturn(ada);
  const headers = { 'user-agent': IPHONE };
  const done = await ada.call('/api/finish', { ...what, form: { ...FORM, record: true } }, { headers });
  assert.equal(done.status, 200);
  const [{ id, device, system, browser }] = await recorded();
  assert.equal(id, rowName(ADA, null, what.id, 'signin', null));
  assert.deepEqual({ device, system, browser }, PHONE);
});

test('a sign-in writes nothing where the account may not be recorded', async () => {
  await signedUp('Ada', { form: { record: false } });
  assert.deepEqual(await recorded(), []);
  for (const [person, how, switches] of [
    ['Ben', RECORDING, { recording: false }], ['Cleo', IN_GERMANY, { eu: false }], ['Dora', IN_BRITAIN, { uk: false }],
  ]) {
    await anew();
    const browser = await signedUp(person, how);
    await forgetRows();
    await switchTo(switches);
    await signIn(browser, { person });
    assert.deepEqual(await recorded(), [], person);
  }
});

test('a sign-in whose commit answer was lost, so that the database ran it again, is one row', async (t) => {
  const ada = createBrowser(local.origin);
  const { undo } = runsAgain(local.store);
  t.after(undo);
  await signIn(ada, RECORDING);
  assert.equal((await recorded()).length, 1);
  await signIn(ada);
  assert.equal((await recorded()).length, 2);
});

test('a sign-in that fails writes no row, at whatever call it fails', async () => {
  const fail = () => { throw new TypeError('no database'); };
  const ada = createBrowser(local.origin);
  const first = await goAndReturn(ada);
  const form = { ...FORM, record: true };
  assert.equal((await ada.call('/api/finish', { ...first.what, form: { ...form, agreed: false } })).status, 400);
  assert.deepEqual(await recorded(), []);
  let n = 1;
  for (; ; n += 1) {
    await anew();
    const browser = createBrowser(local.origin);
    const { what } = await goAndReturn(browser);
    const spy = atCall(local.store, { at: n, act: fail });
    const answer = await browser.call('/api/finish', { ...what, form }).finally(spy.undo);
    if (n > spy.calls()) break;
    assert.equal(answer.status, 500, `call ${n}`);
    assert.deepEqual(await recorded(), [], `call ${n}`);
  }
  assert.equal(n - 1, 9, 'the calls of a finish');
});

test('the record adds no read to a sign-in and one write to its transaction', async () => {
  const finishes = async (record) => {
    await anew();
    const ada = await signedUp('Ada', { form: { record } });
    clock += MINUTE;
    const { what } = await goAndReturn(ada);
    const { run } = local.store;
    const written = [];
    local.store.run = (fn) => run((t) => fn({
      ...t, set: (name, id, doc) => { written.push(name); t.set(name, id, doc); },
    }));
    const spy = atCall(local.store, { at: 0 });
    const answer = await ada.call('/api/finish', what).finally(() => { spy.undo(); local.store.run = run; });
    assert.equal(answer.body.done, true);
    return { calls: spy.calls(), written: written.sort() };
  };
  const without = await finishes(false);
  const withIt = await finishes(true);
  assert.equal(withIt.calls, without.calls);
  assert.deepEqual(withIt.written, ['activity', ...without.written]);
});

/** What tells something of Cleo's account, each from a browser that is signed in to it. */
async function tellers() {
  const cleo = await member('Cleo', CLEO, RECORDING);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo' });
  const visit = newVisit();
  assert.deepEqual(await note(phone, opening(visit)), DONE);
  const laptop = createBrowser(local.origin);
  const way = await goAndReturn(laptop, { person: 'Cleo' });
  return {
    cleo,
    tell: {
      'a new open': () => post(phone, opening(newVisit())),
      'the minutes of an open': () => post(phone, played(visit, 5)),
      'a finished sign-in': () => laptop.call('/api/finish', way.what),
    },
  };
}

test('a deletion removes every row, also what arrives while it runs', async () => {
  let runs = 0;
  for (const what of ['a new open', 'the minutes of an open', 'a finished sign-in']) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${what} ${side} call ${n} of a deletion`;
        await anew();
        const { cleo, tell } = await tellers();
        const deletions = createDeletions({
          store: local.store, activity: createActivity({ store: local.store, now }), now, log: createLog(() => {}),
        });
        let answer;
        const spy = atCall(local.store, { at: n, side, tick, act: async () => { answer = await tell[what](); } });
        assert.equal(await deletions.ask(CLEO, cleo.asks).finally(spy.undo), true, at);
        if (n > spy.calls()) break;
        runs += 1;
        assert.ok([200, 204, 401, 410].includes(answer.status), `${at}: ${answer.status}`);
        await assertGone(CLEO);
      }
    }
  }
  assert.equal(runs, 3 * 2 * 12);
});

test('a switch-off removes every row, also what arrives while it runs', async () => {
  let runs = 0;
  for (const what of ['a new open', 'the minutes of an open', 'a finished sign-in']) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${what} ${side} call ${n} of a switch-off`;
        await anew();
        const { cleo, tell } = await tellers();
        let answer;
        const spy = atCall(local.store, { at: n, side, tick, act: async () => { answer = await tell[what](); } });
        const off = await change(cleo, { record: false }).finally(spy.undo);
        assert.equal(off.status, 200, at);
        if (n > spy.calls()) break;
        runs += 1;
        assert.ok([200, 204, 409].includes(answer.status), `${at}: ${answer.status}`);
        assert.deepEqual(await rowsFor('activity', CLEO), [], at);
      }
    }
  }
  assert.equal(runs, 3 * 2 * 15);
});

test('a note that is under way while the account is deleted or the record switched off leaves no '
  + 'row', async () => {
  const removals = {
    delete: (cleo) => cleo.browser.call('/api/delete', { number: CLEO, since: cleo.asks.createdAt.toISOString() }),
    'switch-off': (cleo) => change(cleo, { record: false }),
  };
  let runs = 0;
  for (const [name, remove] of Object.entries(removals)) {
    for (const what of ['a new open', 'the minutes of an open', 'a finished sign-in']) {
      for (const side of ['before', 'after']) {
        for (let n = 1; ; n += 1) {
          const at = `${name} ${side} call ${n} of ${what}`;
          await anew();
          const { cleo, tell } = await tellers();
          let removed;
          const spy = atCall(local.store, { at: n, side, tick, act: async () => { removed = await remove(cleo); } });
          await tell[what]().finally(spy.undo);
          if (n > spy.calls()) break;
          runs += 1;
          assert.equal(removed.status, 200, at);
          assert.deepEqual(await rowsFor('activity', CLEO), [], at);
        }
      }
    }
  }
  assert.equal(runs, 88);
});

/** Puts back the rows as they were, as when the database is restored. */
async function restore(stored) {
  for (const { id, ...row } of stored) await local.store.set('activity', id, row);
}

test('the download has the rows without their names and the number, oldest first', async () => {
  const ada = await member('Ada', ADA, RECORDING);
  await forgetRows();
  const visit = newVisit();
  const told = [];
  for (const body of [opening(visit), inChapter(visit, 'flat'), ending(visit)]) {
    clock += MINUTE;
    await note(ada.browser, body);
    told.push({
      title: 'noisefloor', kind: body.kind, chapter: body.chapter ?? null, minutes: 0, ...PHONE,
      at: new Date(clock).toISOString(), endsAt: new Date(clock + 396 * DAY).toISOString(),
    });
  }
  const answer = await ada.browser.call('/api/download', { number: ADA });
  assert.deepEqual(answer.body.activity, told);
});

test('an account made again sees none of the rows of the one before it', async () => {
  const first = await member('Ada', ADA, RECORDING);
  await note(first.browser, opening(newVisit(), 'dayhike'));
  const old = await recorded();
  assert.equal((await first.browser.call('/api/delete', { number: ADA, since: first.asks.createdAt.toISOString() }))
    .status, 200);
  assert.deepEqual(await recorded(), []);
  clock += MINUTE;
  const second = await member('Ada', ADA, RECORDING);
  await forgetRows();
  await note(second.browser, opening(newVisit()));
  await restore(old);
  const answer = await second.browser.call('/api/download', { number: ADA });
  assert.deepEqual(answer.body.activity.map((row) => row.title), ['noisefloor']);
  const lines = [];
  await peopleTool.run({ store: local.store, args: [ADA], print: (line) => lines.push(line) });
  assert.equal(lines.length, 4);
  assert.match(lines[3], /^[0-9-]{10} [0-9:]{5}  open  noisefloor /);
});
