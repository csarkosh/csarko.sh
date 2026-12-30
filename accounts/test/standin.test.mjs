// The stand-in for the account script: the answers a title session steers it to give.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import * as standin from '../script/standin.js';
import { priceText, titleOf } from '../titles.mjs';

const { buy, mark, note, open, price, signIn } = standin;
const PAID = 'http://game.test/noisefloor/paid/';

class Storage {
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
  setItem(key, value) { this[key] = String(value); }
  removeItem(key) { delete this[key]; }
}
const stub = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

let asked;
let answer;
let timers;
// Node 22 warns about its own mock timers, so the stand-in's one timer is held here and run by hand.
const runTimers = () => timers.splice(0).forEach((timer) => timer.run());
const realSetTimeout = globalThis.setTimeout;
afterEach(() => stub('setTimeout', realSetTimeout));
beforeEach(() => {
  stub('localStorage', new Storage());
  stub('document', {
    baseURI: 'http://game.test/noisefloor/?reel=live',
    createElement: () => ({ style: {}, parentNode: null }),
  });
  asked = [];
  timers = [];
  stub('setTimeout', (run, ms) => { timers.push({ run, ms }); });
  answer = async () => new Response('', { status: 404 });
  stub('fetch', (url) => { asked.push(String(url)); return answer(); });
});

test('the same exports as the real script', () => {
  assert.deepEqual(Object.keys(standin).sort(), ['buy', 'mark', 'note', 'open', 'price', 'signIn']);
});

test('the state is what cs.fake says, and not-owned otherwise', async () => {
  for (const state of ['owned', 'not-owned', 'signed-out', 'down']) {
    localStorage['cs.fake'] = state;
    assert.equal((await open('noisefloor')).state, state);
  }
  for (const value of ['yes', '']) {
    localStorage['cs.fake'] = value;
    assert.equal((await open('noisefloor', { fresh: true })).state, 'not-owned');
  }
  delete localStorage['cs.fake'];
  assert.equal((await open('noisefloor')).state, 'not-owned');
});

test('a browser that refuses storage still gets answers', async () => {
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('refused'); }, configurable: true });
  assert.equal((await open('noisefloor')).state, 'not-owned');
  assert.equal(price('noisefloor'), '$2.99');
});

test('a bought title that nobody has started opens nothing, and only start changes that', async () => {
  localStorage['cs.fake'] = 'owned';
  const pass = await open('noisefloor');
  assert.deepEqual([pass.state, pass.started, pass.url('r1/a.webm')], ['owned', false, null]);
  await assert.rejects(pass.fetch('r1/a.webm'), /pass\.start/);
  assert.equal((await open('noisefloor', { fresh: true })).started, false);
  assert.deepEqual(asked, []);

  assert.equal(await pass.start(), 'owned');
  assert.deepEqual([pass.state, pass.started, pass.url('r1/a.webm')], ['owned', true, `${PAID}r1/a.webm`]);
  assert.equal(await pass.start(), 'owned');
  const next = await open('noisefloor');
  assert.deepEqual([next.started, next.url('r1/a.webm')], [true, `${PAID}r1/a.webm`]);
});

test('start says what cs.fake says by then, and can be asked again', async () => {
  localStorage['cs.fake'] = 'owned';
  const pass = await open('noisefloor');
  for (const state of ['down', 'not-owned', 'signed-out']) {
    localStorage['cs.fake'] = state;
    assert.equal(await pass.start(), state);
    assert.deepEqual([pass.state, pass.started, pass.url('r1/a.webm')], [state, false, null]);
  }
  localStorage['cs.fake'] = 'owned';
  assert.equal(await pass.start(), 'owned');
  assert.deepEqual([pass.state, pass.started], ['owned', true]);
});

test('start takes an unset cs.fake as not-owned, as the table says', async () => {
  localStorage['cs.fake'] = 'owned';
  const pass = await open('noisefloor');
  delete localStorage['cs.fake'];
  assert.equal(await pass.start(), 'not-owned');
  assert.deepEqual([pass.started, pass.url('r1/a.webm')], [false, null]);
});

test('start on a pass that is not owned answers "not-owned" and reads nothing', async () => {
  for (const state of ['not-owned', 'signed-out', 'down']) {
    localStorage['cs.fake'] = state;
    const pass = await open('noisefloor');
    localStorage['cs.fake'] = 'owned';
    assert.equal(await pass.start(), 'not-owned');
    assert.deepEqual([pass.state, pass.started, pass.url('r1/a.webm')], [state, false, null]);
    assert.equal(localStorage['cs.fake.started'], undefined);
  }
});

test('start on a pass that is started already asks for nothing', async () => {
  localStorage['cs.fake'] = 'owned';
  localStorage['cs.fake.started'] = '1';
  const pass = await open('noisefloor');
  localStorage['cs.fake'] = 'down';
  assert.equal(await pass.start(), 'owned');
  assert.deepEqual([pass.started, pass.url('r1/a.webm')], [true, `${PAID}r1/a.webm`]);
});

test('an owned pass reads from paid/ beside the page', async () => {
  localStorage['cs.fake'] = 'owned';
  localStorage['cs.fake.started'] = '1';
  const pass = await open('noisefloor');
  assert.equal(pass.url('r1/a.webm'), `${PAID}r1/a.webm`);
  answer = async () => new Response('sound');
  assert.equal(await (await pass.fetch('r1/a.webm')).text(), 'sound');
  assert.deepEqual(asked, [`${PAID}r1/a.webm`]);
});

test('a refused file is tried once more, then fails with 0, as online, and the message says why', async () => {
  localStorage['cs.fake'] = 'owned';
  localStorage['cs.fake.started'] = '1';
  const pass = await open('noisefloor');
  answer = async () => new Response('', { status: 403 });
  await assert.rejects(pass.fetch('kept.bin'), { status: 0, message: /403/ });
  assert.deepEqual(asked, [`${PAID}kept.bin`, `${PAID}kept.bin`]);
});

test('a file that is not there fails the same way: online the two cannot be told apart', async () => {
  localStorage['cs.fake'] = 'owned';
  localStorage['cs.fake.started'] = '1';
  const pass = await open('noisefloor');
  await assert.rejects(pass.fetch('missing.bin'), { status: 0, message: /404/ });
  assert.deepEqual(asked, [`${PAID}missing.bin`, `${PAID}missing.bin`]);
});

test('a file comes whole, with progress from 0 again on the second try', async () => {
  localStorage['cs.fake'] = 'owned';
  localStorage['cs.fake.started'] = '1';
  const pass = await open('noisefloor');
  answer = async () => (asked.length === 1 ? new Response('', { status: 403 }) : new Response('second'));
  const counted = [];
  const got = await pass.fetch('r1/a.webm', { progress: (bytes) => counted.push(bytes) });
  assert.deepEqual([await got.text(), counted], ['second', [0, 6]]);
});

test('a file that does not arrive is tried once more', async () => {
  localStorage['cs.fake'] = 'owned';
  localStorage['cs.fake.started'] = '1';
  const pass = await open('noisefloor');
  const lost = async () => { throw new TypeError('network'); };
  answer = () => (asked.length === 1 ? lost() : Promise.resolve(new Response('second')));
  assert.equal(await (await pass.fetch('r1/a.webm')).text(), 'second');
  answer = lost;
  await assert.rejects(pass.fetch('r1/a.webm'), { status: 0 });
  assert.equal(asked.length, 4);
});

test('a pass that is not owned opens nothing', async () => {
  for (const state of ['not-owned', 'signed-out', 'down']) {
    localStorage['cs.fake'] = state;
    localStorage['cs.fake.started'] = '1';
    const pass = await open('noisefloor');
    await assert.rejects(pass.fetch('r1/a.webm'));
    assert.deepEqual([pass.started, pass.url('r1/a.webm')], [false, null]);
  }
  assert.deepEqual(asked, []);
});

test('one price for every title, the same as in the list', () => {
  const noisefloor = titleOf('noisefloor', 'local');
  assert.equal(price('noisefloor'), priceText(noisefloor, true));
  assert.equal(price('deadstorage'), '$2.99');
  localStorage['cs.fake.us'] = '0';
  assert.equal(price('noisefloor'), 'US$2.99');
  assert.equal(price('noisefloor'), priceText(noisefloor, false));
});

// What each answers when it has begun: the real script signs in in a window over the title.
const BEGUN = [['buy', buy, 'tab'], ['signIn', signIn, 'panel']];

for (const [name, start] of BEGUN) {
  test(`${name}: blocked and here change nothing`, () => {
    const changed = mock.fn();
    for (const how of ['blocked', 'here']) {
      localStorage['cs.fake.buy'] = how;
      assert.equal(start('noisefloor', { changed }), how);
    }
    assert.deepEqual(timers, []);
    assert.equal(changed.mock.callCount(), 0);
    assert.equal(localStorage['cs.fake'], undefined);
  });

}

for (const [name, start, begun] of BEGUN) {
  test(`${name}: "${begun}", and two seconds later the title is owned`, async () => {
    const changed = mock.fn();
    assert.equal(start('noisefloor', { chapter: 'live', changed }), begun);
    assert.deepEqual(timers.map((timer) => timer.ms), [2000]);
    assert.equal(changed.mock.callCount(), 0);
    runTimers();
    assert.equal(changed.mock.callCount(), 1);
    const [pass] = changed.mock.calls[0].arguments;
    assert.deepEqual([pass.state, pass.started], ['owned', false]);
    assert.equal(await pass.start(), 'owned');
    assert.equal(pass.url('r1/a.webm'), `${PAID}r1/a.webm`);
    assert.equal(typeof pass.fetch, 'function');
    assert.equal(localStorage['cs.fake'], 'owned');
    assert.equal((await open('noisefloor')).state, 'owned');
  });
}

for (const [name, start, begun] of BEGUN) {
  test(`${name}: a browser that refuses storage still gets "${begun}" and an owned pass`, async () => {
    Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('refused'); }, configurable: true });
    const changed = mock.fn();
    assert.equal(start('noisefloor', { changed }), begun);
    assert.deepEqual(timers.map((timer) => timer.ms), [2000]);
    runTimers();
    assert.equal(changed.mock.callCount(), 1);
    const [pass] = changed.mock.calls[0].arguments;
    assert.deepEqual([pass.state, pass.started], ['owned', false]);
    assert.equal(await pass.start(), 'owned');
    assert.equal(pass.url('r1/a.webm'), `${PAID}r1/a.webm`);
  });
}

test('a title that is bought anew is not started; one that is signed in to is as it was', () => {
  for (const [start, started] of [[signIn, true], [buy, false]]) {
    localStorage['cs.fake.started'] = '1';
    const changed = mock.fn();
    start('noisefloor', { changed });
    runTimers();
    assert.equal(changed.mock.calls[0].arguments[0].started, started);
  }
});

test('the mark is one 28 px circle in the slot', () => {
  const slot = {
    children: [],
    append(child) { child.parentNode = this; this.children.push(child); },
  };
  mark('noisefloor', slot);
  mark('noisefloor', slot);
  assert.equal(slot.children.length, 1);
  const [{ style }] = slot.children;
  assert.match(style.cssText, /width:28px;height:28px/);
  assert.match(style.cssText, /border-radius:50%/);
});

test('nothing is sent anywhere', () => {
  note('noisefloor', 'finished');
  mark('noisefloor', { append() {} });
  price('noisefloor');
  buy('noisefloor');
  runTimers();
  assert.deepEqual(asked, []);
});

test('a title\'s own mistake in progress is not a file that failed, as with the real script', async () => {
  localStorage['cs.fake'] = 'owned';
  localStorage['cs.fake.started'] = '1';
  const pass = await open('noisefloor');
  answer = async () => new Response('whole');
  const got = await pass.fetch('r1/a.webm', { progress: () => { throw new Error('the title'); } });
  assert.deepEqual([await got.text(), asked.length], ['whole', 1]);
});
