// The service's part of the page for the first tries on phones. It goes away together with that page.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { createLog } from '../src/log.mjs';
import { accountNumber } from '../src/people.mjs';
import { createTry } from '../src/try.mjs';
import { SUBS, createBrowser, freePort, signIn } from './helpers.mjs';

const ADA = accountNumber('google', SUBS.Ada);
const DAY = 24 * 60 * 60 * 1000;
const PATHS = ['/api/try', '/api/try/note', '/api/try/finish'];
// Kept as phones send them.
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ';
const AGENTS = {
  safari: `${IPHONE}Version/26.1 Mobile/15E148 Safari/604.1`,
  chrome: `${ANDROID}Chrome/143.0.0.0 Mobile Safari/537.36`,
  chromeOnIphone: `${IPHONE}CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1`,
  samsung: `${ANDROID}SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`,
};

let clock = Date.now();
let local;

before(async () => {
  local = await startLocal({ port: await freePort(), now: () => clock, copy: { name: 'test' } });
});
after(() => local?.close());
beforeEach(() => {
  clock += 60_000; // past the minute the limit counts
  local.lines.length = 0;
});

const browser = () => createBrowser(local.origin);
const answered = (response) => [response.status, response.body];
const notes = () => local.lines.map((line) => JSON.parse(line)).filter((line) => line.event === 'try');

test('the caller is told what arrived: the addresses, the origin, the session cookies, and that nobody is '
  + 'signed in', async () => {
  const told = await browser().call('/api/try', {}, { headers: { 'x-forwarded-for': '203.0.113.7, 66.249.84.1' } });
  assert.deepEqual(answered(told), [200, {
    forwarded: '203.0.113.7, 66.249.84.1', caller: '203.0.113.7', hosting: true, origin: local.origin,
    sessions: 0, signedIn: null,
  }]);
  const around = await browser().call('/api/try', {}, { headers: { 'x-forwarded-for': '198.51.100.9' } });
  assert.deepEqual([around.body.forwarded, around.body.hosting], ['198.51.100.9', false]);
});

test('signed in, it tells the number and since when; a session that has ended is nobody', async () => {
  const ada = browser();
  await signIn(ada);
  const told = await ada.call('/api/try', {});
  assert.equal(told.body.sessions, 1);
  assert.deepEqual(told.body.signedIn, {
    number: ADA, since: new Date(clock).toISOString(), until: new Date(clock + 2 * DAY).toISOString(), keep: false,
  });
  clock += 3 * DAY;
  const later = await ada.call('/api/try', {});
  assert.deepEqual([later.status, later.body.sessions, later.body.signedIn], [200, 1, null]);
});

test('a second session cookie: "again" once, then the person', async () => {
  const ada = browser();
  await signIn(ada);
  const cookie = `__session=${ada.cookie('__session')}; __session=planted`;
  const first = await ada.call('/api/try', {}, { headers: { cookie } });
  assert.deepEqual(answered(first), [409, { error: 'again' }]);
  const next = await ada.call('/api/try', { again: true });
  assert.deepEqual([next.status, next.body.sessions, next.body.signedIn?.number], [200, 1, ADA]);
});

test('the test copy has the three calls, the live copy has none of them', async (t) => {
  for (const path of PATHS) assert.notEqual((await browser().call(path, {})).status, 404, path);
  const live = await startLocal({ port: await freePort(), copy: { name: 'live' } });
  t.after(() => live.close());
  for (const path of PATHS) {
    assert.deepEqual(answered(await createBrowser(live.origin).call(path, {})), [404, { error: 'not-found' }], path);
  }
});

test('a call from another origin is refused', async () => {
  for (const path of PATHS) {
    const told = await browser().call(path, {}, { headers: { origin: 'https://games.csarko.sh' } });
    assert.deepEqual(answered(told), [403, { error: 'forbidden' }], path);
  }
});

test('a note is one line in the log, with the phone and the browser by name', async () => {
  for (const [agent, phone, name] of [
    [AGENTS.safari, 'iPhone', 'Safari 26.1'],
    [AGENTS.chrome, 'Android', 'Chrome 143'],
    [AGENTS.chromeOnIphone, 'iPhone', 'Chrome 143'],
    [AGENTS.samsung, 'Android', 'Samsung Internet 28'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0', 'other', 'Edge 143'],
    ['Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', 'Android', 'Firefox 146'],
    ['ada@example.com', 'other', 'other'],
    [undefined, 'other', 'other'],
  ]) {
    local.lines.length = 0;
    const headers = agent ? { 'user-agent': agent } : {};
    const told = await browser().call('/api/try/note', { row: 'sign-in', result: 'worked' }, { headers });
    assert.deepEqual(answered(told), [200, { noted: true }]);
    const line = { severity: 'INFO', row: 'sign-in', result: 'worked', phone, browser: name, event: 'try' };
    assert.deepEqual(notes(), [line]);
  }
});

test('a note with anything but short plain words is refused and leaves no line', async () => {
  const wrong = ['row2', 'two words', 'ada@example.com', 'a'.repeat(25), 7, undefined, '', 'Worked', ['worked'], 'a-'];
  for (const value of wrong) {
    for (const body of [{ row: value, result: 'worked' }, { row: 'sign-in', result: value }]) {
      const told = await browser().call('/api/try/note', body);
      assert.deepEqual(answered(told), [400, { error: 'bad-request' }], JSON.stringify(body));
    }
  }
  assert.deepEqual(notes(), []);
  const longest = await browser().call('/api/try/note', { row: 'a'.repeat(24), result: 'worked' });
  assert.equal(longest.status, 200);
});

test('a sign-in finished late is stored at once and answered after 8 seconds; anything else is answered '
  + 'at once', async () => {
  const seen = [];
  let given;
  let go;
  const finish = {
    method: 'POST',
    path: '/api/finish',
    who: 'page',
    run: async (call) => {
      seen.push(['stored', call]);
      if (!given) throw new Error('late');
      return given;
    },
  };
  const wait = (ms) => new Promise((resolve) => {
    seen.push(['wait', ms]);
    go = resolve;
  });
  const routes = createTry({ copy: copyOf('test'), routes: [finish], log: createLog(() => {}), wait });
  const late = routes.find((each) => each.path === '/api/try/finish');
  assert.deepEqual([late.method, late.who, late.limit], ['POST', 'page', undefined]);

  given = { body: { done: true, next: '/' }, cookies: ['session', 'mark'] };
  const call = { body: {} };
  let answer = null;
  const running = late.run(call).then((told) => { answer = told; });
  await new Promise(setImmediate);
  assert.deepEqual(seen, [['stored', call], ['wait', 8000]]);
  assert.equal(answer, null);
  go();
  await running;
  assert.equal(answer, given); // the same answer, its cookies with it

  seen.length = 0;
  given = { body: { new: true } };
  assert.equal(await late.run(call), given);
  given = null;
  await assert.rejects(late.run(call), /late/);
  assert.deepEqual(seen.map(([what]) => what), ['stored', 'stored']);
});
