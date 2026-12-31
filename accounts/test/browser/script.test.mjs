// The script for titles in a real browser: whether a title is owned, the paid files, the price, and the way to
// buying and signing in. The title is the test's own bare page in test/site/, on the games host, and the paid
// files are ones that the test writes, served by the stand-in for their delivery.
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as standin from '../../script/standin.js';
import { copyOf } from '../../copies.mjs';
import { createBrowser, FORM } from '../helpers.mjs';
import {
  SHORT, choose, folder, give, later, member, nth, onHold, onPath, open, origin, ready, refused, running, standing,
  stored, tabsOf, title, until, watch,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const MARK = copyOf('local').hintCookie;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MANY = Array.from({ length: 60 }, (_, i) => `r1/f${i}.txt`);
const games = () => title.replace('/test/', '');

let stripe;
before(() => {
  for (const release of ['r1', 'r2']) mkdirSync(path.join(folder, 'sample', 'paid', release), { recursive: true });
  const put = (name, text) => writeFileSync(path.join(folder, 'sample', 'paid', name), text);
  put('r1/two.txt', 'two of r1');
  put('r2/two.txt', 'two of r2');
  put('r1/a @B.txt', 'a name kept letter for letter');
  for (const name of MANY) put(name, name);
});
async function noOrders() {
  for (const name of ['orders', 'kept', 'days', 'switches']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
}
beforeEach(async () => {
  stripe = running().fakes.stripe;
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false });
  await noOrders();
});

// Runs before the page's own scripts. Each request for a paid file is noted in `asked`, and the next of `ill`
// says how it goes wrong: 'refused', 'none' (no answer) or 'broken' (the body breaks off).
const FILES = `{ const real = window.fetch.bind(window);
  window.asked = [];
  window.ill = [];
  window.fetch = (url, how) => {
    const address = String(url);
    if (!address.includes('//files.')) return real(url, how);
    const name = decodeURIComponent(new URL(address).pathname.split('/noisefloor/')[1]);
    window.asked.push(name);
    const again = window.asked.filter((each) => each === name).length > 1;
    const what = window.ill.shift() ?? (window.refuseFirst && !again ? 'refused' : null);
    if (what === 'refused') return Promise.resolve(new Response('', { status: 403 }));
    if (what === 'none') return Promise.reject(new TypeError('no answer'));
    if (what === 'broken') {
      let pulls = 0;
      return Promise.resolve(new Response(new ReadableStream({
        pull(body) { if (pulls++) body.error(new TypeError('cut')); else body.enqueue(new Uint8Array(3)); },
      })));
    }
    return real(url, how);
  };
  window.read = async (name, how) => {
    try {
      const got = await window.pass.fetch(name, how);
      return [got.status, await got.text()];
    } catch (error) {
      return ['failed', error.status];
    }
  };
}`;

/** The title in a tab, with the script loaded. `as` is who the browser is. */
async function page({ as, first = '', ...options } = {}) {
  await ready();
  const tab = await open(title, { as, first: `${FILES}\n${first}`, ...options });
  await tab.wait('window.account !== undefined');
  return tab;
}

/** Somebody signed in who has bought Noise Floor, and started it unless `started` says no. */
async function owner({ started = true } = {}) {
  const who = await member('Ada', { keep: true });
  const { body } = await who.call('/api/checkout', { title: 'noisefloor', number: who.number });
  stripe.pay(body.id, { country: 'US' });
  await stripe.send('checkout.session.completed', body.id);
  if (started) await running().orders.enter({ number: who.number, holds: [] }, 'noisefloor');
  return Object.assign(who, { order: body.id });
}

/** Opens the title's pass in the page, as `window.pass`, and gives what it says. */
const opening = (tab, how = '') => tab.eval(`(async () => {
  window.pass = await account.open('noisefloor'${how});
  return [pass.state, pass.started];
})()`);
const asks = (tab) => tab.calls.filter((call) => call.path === '/api/open');
const asked = (tab) => tab.eval('window.asked');
const setMark = (tab, value) => tab.setCookies([{ name: MARK, value, domain: '.csarko.localhost', path: '/' }]);
const markOf = async (tab) => (await tab.eval('document.cookie')).split(`${MARK}=`)[1].split(';')[0];
const cached = (tab) => tab.eval(`(async () => {
  const found = [];
  for (const name of await caches.keys()) {
    for (const each of await (await caches.open(name)).keys()) {
      found.push(name + ' ' + decodeURIComponent(new URL(each.url).pathname));
    }
  }
  return found.sort();
})()`);
const onShelf = (tab, name) => until(async () => (await cached(tab)).some((each) => each.endsWith(name)), `${name} kept`);
/** Takes off what the browser itself says of a file that it was refused. */
function quiet(tab) {
  const left = tab.problems.filter((each) => !/files\.csarko|Failed to load resource|favicon/.test(each));
  tab.problems.splice(0, tab.problems.length, ...left);
}

test('its exports are the stand-in\'s and owned; a title that runs against one runs against the other', LIMIT, async () => {
  const tab = await page({ as: await owner({ started: false }) });
  assert.deepEqual(await tab.eval('Object.keys(account).sort()'), [...Object.keys(standin), 'owned'].sort());

  // The stand-in reads its files beside the page.
  mkdirSync(path.join(folder, 'test', 'site', 'paid', 'r1'), { recursive: true });
  writeFileSync(path.join(folder, 'test', 'site', 'paid', 'r1', 'two.txt'), 'two of r1');
  const fake = readFileSync(new URL('../../script/standin.js', import.meta.url), 'utf8');
  const run = `async (a) => {
    const seen = [];
    window.pass = await a.open('noisefloor');
    seen.push(pass.state, pass.started, pass.url('r1/two.txt'), await read('r1/two.txt'));
    seen.push(await pass.start(), pass.started, typeof pass.url('r1/two.txt'));
    const counted = [];
    seen.push(await read('r1/two.txt', { progress: (bytes) => counted.push(bytes) }), counted.at(-1));
    seen.push(await read('r1/nothing.txt'), a.price('noisefloor'));
    return seen;
  }`;
  const real = await tab.eval(`(${run})(account)`);
  await tab.eval("localStorage['cs.fake'] = 'owned'");
  const stood = await tab.eval(`(async () => (${run})(await import(URL.createObjectURL(
    new Blob([${JSON.stringify(fake)}], { type: 'text/javascript' })))))()`);
  assert.deepEqual(real, ['owned', false, null, ['failed', 0], 'owned', true, 'string', [200, 'two of r1'], 9,
    ['failed', 0], '$2.99']);
  assert.deepEqual(stood, real);
  quiet(tab);
});

test('no mark cookie: open says signed-out and asks nobody', LIMIT, async () => {
  const tab = await page();
  assert.deepEqual(await opening(tab), ['signed-out', false]);
  assert.deepEqual(await tab.eval('account.owned()'), []);
  assert.deepEqual(tab.calls, []);
});

test('the mark _.0.5: open asks', LIMIT, async () => {
  const tab = await page();
  await setMark(tab, '_.0.5');
  assert.deepEqual(await opening(tab), ['signed-out', false]);
  assert.ok(asks(tab).length > 0);
});

test('owned once, then again with the same mark: the second answer makes no request', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  assert.deepEqual(await opening(tab), ['owned', true]);
  assert.equal(asks(tab).length, 1);
  assert.deepEqual(await opening(tab), ['owned', true]);
  assert.match(await tab.eval("pass.url('r1/two.txt')"), /\/noisefloor\/r1\/two\.txt\?Policy=/);
  assert.equal(asks(tab).length, 1);
  await tab.reload();
  await tab.wait('window.account !== undefined');
  assert.deepEqual(await opening(tab), ['owned', true]);
  assert.equal(asks(tab).length, 1);
});

test('another counter or another letter, or fewer than 6 hours left on the ticket: it asks again', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  await opening(tab);
  const [letter, record, n] = (await markOf(tab)).split('.');
  await setMark(tab, `${letter}.${record}.${Number(n) + 1}`);
  await opening(tab);
  assert.equal(asks(tab).length, 2);
  await setMark(tab, `Z.${record}.${Number(n) + 1}`);
  await opening(tab);
  assert.equal(asks(tab).length, 3);
  const ends = await tab.eval("JSON.parse(localStorage['csl.pass.noisefloor']).ends");
  await tab.later(ends * 1000 - await tab.eval('Date.now()') - 6 * HOUR - 60_000);
  await opening(tab);
  assert.equal(asks(tab).length, 3);
  await tab.later(2 * 60_000);
  await opening(tab);
  assert.equal(asks(tab).length, 4);
});

test('the service stopped: owned while the kept ticket lasts, else down', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  await opening(tab);
  tab.answer('/api/open', 'cut');
  assert.deepEqual(await opening(tab, ', { fresh: true }'), ['owned', true]);
  assert.equal(asks(tab).length, 2);
  const ends = await tab.eval("JSON.parse(localStorage['csl.pass.noisefloor']).ends");
  await tab.later(ends * 1000 - await tab.eval('Date.now()') + 1000);
  assert.deepEqual(await opening(tab), ['down', false]);
  assert.equal(await tab.eval("pass.url('r1/two.txt')"), null);
});

test('open never throws and answers within 8 seconds, also when the service hangs', LIMIT, async () => {
  const tab = await page({ as: await owner(), first: SHORT(7_500, 300) });
  const hang = onHold(null);
  tab.answer('/api/open', hang.how);
  assert.deepEqual(await opening(tab), ['down', false]);
  hang.release();
  tab.answer('/api/open', () => ({ status: 500 }));
  assert.deepEqual(await opening(tab), ['down', false]);
  tab.answer('/api/open', () => ({ html: 200 }));
  assert.deepEqual(await opening(tab), ['down', false]);
  assert.deepEqual(await tab.eval('account.owned()'), ['noisefloor']);
});

test('a 401 is asked once more with again: true before it counts', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  tab.answer('/api/open', nth({ 1: refused(401, 'signed-out') }));
  assert.deepEqual(await opening(tab), ['owned', true]);
  assert.deepEqual(asks(tab).map((call) => call.body), [{ title: 'noisefloor' }, { title: 'noisefloor', again: true }]);
  tab.answer('/api/open', () => refused(401, 'signed-out'));
  assert.deepEqual(await opening(tab, ', { fresh: true }'), ['signed-out', false]);
  assert.equal(asks(tab).length, 4);
});

test('storage refused: open still works, asking each time', LIMIT, async () => {
  const tab = await page({ as: await owner(), storage: false });
  assert.deepEqual(await opening(tab), ['owned', true]);
  assert.deepEqual(await opening(tab), ['owned', true]);
  assert.equal(asks(tab).length, 2);
  assert.deepEqual(await tab.eval("read('r1/two.txt')"), [200, 'two of r1']);
});

test('pass.fetch gives a whole Response and calls progress on the way; a 403, no answer at all and a body that breaks off are each tried once more and succeed; a second failure rejects with status, a file that is not there with 0; never a third request', LIMIT, async () => {
  const tab = await page({ as: await owner(), first: 'Object.defineProperty(window, "caches", { value: undefined });' });
  await opening(tab);
  const fetched = (ill, name = 'r1/two.txt') => tab.eval(`(async () => {
    window.ill = ${JSON.stringify(ill)};
    window.asked = [];
    window.counted = [];
    const got = await read('${name}', { progress: (bytes) => counted.push(bytes) });
    return { got, asked: asked.length, counted };
  })()`);
  assert.deepEqual(await fetched([]), { got: [200, 'two of r1'], asked: 1, counted: [9] });
  for (const ill of ['refused', 'none']) {
    assert.deepEqual(await fetched([ill]), { got: [200, 'two of r1'], asked: 2, counted: [0, 9] }, ill);
  }
  assert.deepEqual(await fetched(['broken']), { got: [200, 'two of r1'], asked: 2, counted: [3, 0, 9] });
  assert.deepEqual((await fetched(['refused', 'refused'])).got, ['failed', 403]);
  assert.deepEqual((await fetched(['none', 'none'])).got, ['failed', 0]);
  assert.deepEqual((await fetched(['broken', 'broken'])).got, ['failed', 0]);
  assert.equal((await fetched(['refused', 'refused'])).asked, 2);
  assert.deepEqual(await fetched([], 'r1/nothing.txt'), { got: ['failed', 0], asked: 2, counted: [0] });
  assert.deepEqual((await fetched([], 'r1/a @B.txt')).got, [200, 'a name kept letter for letter']);
  // A title's own mistake in progress is not a file that failed.
  assert.deepEqual(await tab.eval("read('r1/two.txt', { progress: () => { throw new Error('the title'); } })"), [200, 'two of r1']);
  quiet(tab);
});

test('a file that stops coming is given up, and tried once more', LIMIT, async () => {
  const tab = await page({ as: await owner(), first: SHORT(30_000, 200) });
  await opening(tab);
  const files = running().fakes.files;
  Object.assign(files, { mood: 'slow', delay: 5_000 });
  try {
    assert.deepEqual(await tab.eval("read('r1/two.txt')"), ['failed', 0]);
    assert.equal((await asked(tab)).length, 2);
  } finally {
    files.mood = 'ok';
  }
  quiet(tab);
});

test('fifty files refused at the same moment, and ten more while the new ticket is on its way: one question to the service, and each file asked for twice', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  await opening(tab);
  const hold = onHold(null);
  tab.answer('/api/open', hold.how);
  await tab.eval(`window.refuseFirst = true;
    window.first = Promise.all(${JSON.stringify(MANY.slice(0, 50))}.map((name) => read(name))); undefined`);
  await until(() => asks(tab).length === 2, 'the renewal');
  await tab.eval(`window.more = Promise.all(${JSON.stringify(MANY.slice(50))}.map((name) => read(name))); undefined`);
  await tab.wait('asked.length === 60');
  hold.release();
  const got = await tab.eval('(async () => [...await window.first, ...await window.more])()');
  assert.deepEqual(got, MANY.map((name) => [200, name]));
  assert.equal(asks(tab).length, 2);
  const times = await asked(tab);
  assert.deepEqual(times.sort(), [...MANY, ...MANY].sort());
});

test('a file that came once makes no request with another ticket on another day; the first file of r2 removes those of r1; not-owned and signed-out remove them all; with no room, or no Cache Storage, it asks each time', LIMIT, async () => {
  const ada = await owner();
  const tab = await page({ as: ada });
  await opening(tab);
  await tab.eval("read('r1/two.txt')");
  await onShelf(tab, 'r1/two.txt');
  assert.deepEqual(await cached(tab), ['csl.files.noisefloor.r1 /noisefloor/r1/two.txt']);
  const before = await tab.eval("pass.url('r1/two.txt')");
  later(DAY);
  await tab.later(DAY);
  await opening(tab, ', { fresh: true }');
  assert.notEqual(await tab.eval("pass.url('r1/two.txt')"), before);
  assert.deepEqual(await tab.eval(`(async () => {
    const counted = [];
    const got = await read('r1/two.txt', { progress: (bytes) => counted.push(bytes) });
    return [got, counted, asked.length];
  })()`), [[200, 'two of r1'], [9], 1]);

  await tab.eval("read('r2/two.txt')");
  await onShelf(tab, 'r2/two.txt');
  assert.deepEqual(await cached(tab), ['csl.files.noisefloor.r2 /noisefloor/r2/two.txt']);

  // Signed out, as the mark says it.
  const value = await markOf(tab);
  await tab.eval(`document.cookie = '${MARK}=; Domain=csarko.localhost; Max-Age=0; Path=/'`);
  assert.deepEqual(await opening(tab), ['signed-out', false]);
  await until(async () => !(await cached(tab)).length, 'signed out: nothing kept');
  assert.equal(await tab.eval("localStorage['csl.pass.noisefloor'] ?? null"), null);

  await setMark(tab, value);
  await opening(tab);
  await tab.eval("read('r1/two.txt')");
  await onShelf(tab, 'r1/two.txt');
  // A refund of one that was started is made by hand, at Stripe.
  stripe.refund(ada.order);
  later(60_000);
  assert.deepEqual(await opening(tab, ', { fresh: true }'), ['not-owned', false]);
  await until(async () => !(await cached(tab)).length, 'not owned: nothing kept');

  for (const first of [
    'Object.defineProperty(window, "caches", { value: undefined });',
    'if (window.Cache) Cache.prototype.put = () => Promise.reject(new DOMException("full", "QuotaExceededError"));',
  ]) {
    await stored.empty();
    await noOrders();
    later(HOUR);
    const other = await page({ as: await owner(), first });
    await opening(other);
    assert.deepEqual(await other.eval("read('r1/two.txt')"), [200, 'two of r1']);
    assert.deepEqual(await other.eval("read('r1/two.txt')"), [200, 'two of r1']);
    assert.equal((await asked(other)).length, 2);
  }
});

test('a pass kept for two days in a sleeping tab: the next pass.fetch succeeds after one renewal', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  await opening(tab);
  later(2 * DAY);
  await tab.later(2 * DAY);
  assert.deepEqual(await tab.eval("read('r1/two.txt')"), [200, 'two of r1']);
  assert.equal(asks(tab).length, 2);
  assert.equal((await asked(tab)).length, 2);
  quiet(tab);
});

test('a pass that is not owned: fetch rejects without a request, and url is null', LIMIT, async () => {
  const tab = await page({ as: await member('Ada') });
  assert.deepEqual(await opening(tab), ['not-owned', false]);
  assert.deepEqual(await tab.eval("read('r1/two.txt')"), ['failed', 0]);
  assert.equal(await tab.eval("pass.url('r1/two.txt')"), null);
  assert.deepEqual(await asked(tab), []);
});

test('bought and not started: open gives owned with started false; fetch rejects without a request, url is null, and the next open asks the service again', LIMIT, async () => {
  const tab = await page({ as: await owner({ started: false }) });
  assert.deepEqual(await opening(tab), ['owned', false]);
  assert.deepEqual(await tab.eval("read('r1/two.txt')"), ['failed', 0]);
  assert.equal(await tab.eval("pass.url('r1/two.txt')"), null);
  assert.deepEqual(await asked(tab), []);
  assert.deepEqual(await opening(tab), ['owned', false]);
  assert.equal(asks(tab).length, 2);
});

test('pass.start: one question with start: true, then "owned", started is true, and fetch and url work; a second call, or one on a pass that was started before, asks nothing', LIMIT, async () => {
  const tab = await page({ as: await owner({ started: false }) });
  await opening(tab);
  assert.deepEqual(await tab.eval('Promise.all([pass.start(), pass.start()])'), ['owned', 'owned']);
  assert.deepEqual(asks(tab).slice(1).map((call) => call.body), [{ title: 'noisefloor', start: true }]);
  assert.deepEqual(await tab.eval('[pass.state, pass.started]'), ['owned', true]);
  assert.deepEqual(await tab.eval("read('r1/two.txt')"), [200, 'two of r1']);
  assert.match(await tab.eval("pass.url('r1/two.txt')"), /two\.txt\?Policy=/);
  assert.equal(await tab.eval('pass.start()'), 'owned');
  await opening(tab);
  assert.equal(await tab.eval('pass.start()'), 'owned');
  assert.equal(asks(tab).length, 2);
});

test('pass.start: "down" within 8 seconds when the service is down or hangs, "not-owned" when it was refunded meanwhile; it never throws, and can be called again', LIMIT, async () => {
  const ada = await owner({ started: false });
  const tab = await page({ as: ada, first: SHORT(7_500, 300) });
  await opening(tab);
  tab.answer('/api/open', 'cut');
  assert.deepEqual(await tab.eval('(async () => [await pass.start(), pass.state, pass.started])()'), ['down', 'down', false]);
  const hang = onHold(null);
  tab.answer('/api/open', hang.how);
  assert.equal(await tab.eval('pass.start()'), 'down');
  hang.release();
  tab.answer('/api/open', null);
  await running().orders.refund({ number: ada.number, holds: [] }, ada.order);
  assert.equal(await tab.eval('pass.start()'), 'not-owned');
  assert.deepEqual(await tab.eval("[pass.started, pass.url('r1/two.txt')]"), [false, null]);
});

test('an answer to an older question does not take away what pass.start brought, and pass.start asks again where no pass is in hand', LIMIT, async () => {
  const tab = await page({ as: await owner({ started: false }) });
  await opening(tab);
  // Asked before the start, and answered after it with what stood then.
  const old = onHold({ status: 200, body: { state: 'owned', started: false } });
  tab.answer('/api/open', old.how);
  await tab.eval("window.late = account.open('noisefloor', { fresh: true }); undefined");
  await until(() => asks(tab).length === 2);
  tab.answer('/api/open', null);
  assert.equal(await tab.eval('pass.start()'), 'owned');
  old.release();
  assert.deepEqual(await tab.eval('late.then((said) => [said.state, said.started])'), ['owned', true]);
  assert.deepEqual(await tab.eval("read('r1/two.txt')"), [200, 'two of r1']);
  assert.ok(await tab.eval("Object.keys(localStorage).some((key) => key.endsWith('pass.noisefloor'))"));
  // A later answer leaves no pass in hand: the pass that was started asks again, and does not only say "owned".
  tab.answer('/api/open', { status: 200, body: { state: 'owned', started: false } });
  await tab.eval("account.open('noisefloor', { fresh: true })");
  tab.answer('/api/open', null);
  assert.equal(await tab.eval("pass.url('r1/two.txt')"), null);
  assert.equal(await tab.eval('pass.start()'), 'owned');
  assert.match(await tab.eval("pass.url('r1/two.txt')"), /two\.txt\?Policy=/);
  // The rule that a page asks one thing at a time is the account pages' own. A title may ask while it starts.
  tab.calls.length = 0;
});

test('nothing but pass.start sends start: true: not open, not { fresh: true }, not changed, not coming back to the page, not a renewed ticket', LIMIT, async () => {
  const ada = await owner({ started: false });
  const tab = await page({ as: ada });
  await opening(tab);
  await opening(tab, ', { fresh: true }');
  // Waiting for a purchase, and coming back.
  await tab.eval(`window.heard = []; account.signIn('noisefloor', { changed: (pass) => heard.push(pass) }); undefined`);
  const before = asks(tab).length;
  await tab.front();
  await tab.eval("window.dispatchEvent(new Event('focus'))");
  await until(() => asks(tab).length > before && asks(tab).at(-1).to !== null);
  assert.ok(asks(tab).every((call) => !('start' in call.body)));
  // A renewed ticket.
  await running().orders.enter({ number: ada.number, holds: [] }, 'noisefloor');
  await opening(tab, ', { fresh: true }');
  await tab.eval("window.ill = ['refused']; read('r1/two.txt')");
  assert.ok(asks(tab).length >= before + 3);
  assert.ok(asks(tab).every((call) => !('start' in call.body)));
  // This test asks by itself while the script may still be looking after the coming back, as a title may.
  tab.calls.length = 0;
});

test('pass.url gives an address a <video crossorigin="anonymous"> plays', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  // A film of half a second, made here.
  const film = await tab.eval(`new Promise((done) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const draw = canvas.getContext('2d');
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' });
    const parts = [];
    let frames = 0;
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.onstop = async () => done(btoa(String.fromCharCode(...new Uint8Array(await new Blob(parts).arrayBuffer()))));
    recorder.start();
    const paint = () => {
      draw.fillStyle = frames % 2 ? 'red' : 'blue';
      draw.fillRect(0, 0, 32, 32);
      if (++frames < 30) requestAnimationFrame(paint); else recorder.stop();
    };
    paint();
  })`);
  writeFileSync(path.join(folder, 'sample', 'paid', 'r1', 'film.webm'), Buffer.from(film, 'base64'));
  await opening(tab);
  assert.equal(await tab.eval(`new Promise((done) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.onplaying = () => done('plays');
    video.onerror = () => done('error ' + video.error.code);
    video.src = pass.url('r1/film.webm');
    video.play().catch((error) => done(error.message));
  })`), 'plays');
});

test('price: $2.99 for en-US in New York, US$2.99 for de-DE; no request', LIMIT, async () => {
  for (const [language, zone, shown] of [
    ['en-US', 'America/New_York', '$2.99'], ['en-US', 'Pacific/Honolulu', '$2.99'],
    ['de-DE', 'Europe/Berlin', 'US$2.99'], ['de-DE', 'America/New_York', 'US$2.99'],
    ['en-US', 'Europe/London', 'US$2.99'], ['en-US', 'America/Toronto', 'US$2.99'],
  ]) {
    const tab = await page({ language, zone });
    assert.equal(await tab.eval("account.price('noisefloor')"), shown, `${language} ${zone}`);
    assert.equal(await tab.eval("account.price('dayhike') + account.price('nothing')"), '');
    assert.deepEqual(tab.calls, []);
  }
});

/** Puts a button on the title whose click starts `call`, and gives what the answer and `changed` were. */
async function button(tab, call) {
  await tab.eval(`(() => {
    window.heard = [];
    const go = document.createElement('button');
    go.id = 'go';
    go.textContent = 'Go';
    go.onclick = () => {
      window.answer = account.${call}('noisefloor', { chapter: 'live', changed: (pass) => heard.push(pass.state) });
      sessionStorage.answer = window.answer;
    };
    document.body.prepend(go);
  })()`);
}
async function pressed(tab) {
  await tab.click('#go');
  await until(async () => (await tabsOf(tab)).length === 2, 'the other tab');
  const [other] = (await tabsOf(tab)).filter((each) => each !== tab);
  return watch(other);
}
const owns = (tab) => tab.eval("heard.filter((state) => state === 'owned').length");
/** A press whose signIn opens the window over the title, which has come with what open() asked. */
async function panel(tab) {
  await tab.wait("performance.getEntriesByType('resource').some((each) => each.name.endsWith('/v1/window.js'))");
  await tab.click('#go');
  await tab.wait("document.querySelector('cs-window') !== null");
  assert.equal(await tab.eval('window.answer'), 'panel');
  assert.equal((await tabsOf(tab)).length, 1);
}

test('signIn opens its window also where the press did not count as a click, as with a controller', LIMIT, async () => {
  const tab = await page();
  await opening(tab);
  await tab.wait("performance.getEntriesByType('resource').some((each) => each.name.endsWith('/v1/window.js'))");
  await tab.eval("Object.defineProperty(navigator.userActivation, 'isActive', { get: () => false })");
  assert.equal(await tab.eval("account.signIn('noisefloor')"), 'panel');
  await tab.wait("document.querySelector('cs-window') !== null");
  assert.equal((await tabsOf(tab)).length, 1);
});

for (const [call, address] of [
  ['buy', '/buy/noisefloor?chapter=live'], ['signIn', '/signin?title=noisefloor&chapter=live&have=1'],
]) {
  const name = call === 'buy'
    ? 'buy inside a click gives "tab" and opens /buy/noisefloor?chapter=live; a refused tab gives "here" and this page goes there; without a click it gives "blocked" and does nothing'
    : 'where the window has not come, signIn opens /signin?title=noisefloor&chapter=live&have=1 in the same ways';
  test(name, LIMIT, async () => {
    const tab = await page();
    await button(tab, call);
    const other = await pressed(tab);
    assert.equal(await tab.eval('window.answer'), 'tab');
    await onPath(other, address);

    const blocked = await page();
    await blocked.eval("Object.defineProperty(navigator.userActivation, 'isActive', { get: () => false })");
    assert.equal(await blocked.eval(`account.${call}('noisefloor', { chapter: 'live' })`), 'blocked');
    assert.equal((await tabsOf(blocked)).length, 1);
    assert.equal(await blocked.eval('location.pathname'), '/test/');

    const here = await page();
    await button(here, call);
    await here.eval('window.open = () => null');
    await here.click('#go');
    await onPath(here, address);
    await here.go(title);
    assert.equal(await here.eval('sessionStorage.answer'), 'here');
  });
}

test('paid in the other tab, with Google or with an address: changed runs with owned within 2 seconds of coming back, once, also when that tab was closed at Stripe right after paying', LIMIT, async () => {
  // With Google, through the account pages.
  await member('Ada', { keep: true });
  stripe.auto = true;
  const tab = await page();
  assert.deepEqual(await opening(tab), ['signed-out', false]);
  await button(tab, 'buy');
  const other = await pressed(tab);
  const buyPage = () => other.wait(`location.pathname.startsWith('/buy/')
    && document.querySelector('#buttons')?.dataset.ready !== undefined && document.querySelector('#loading').hidden`);
  await buyPage();
  await other.click('#google');
  await choose(other, 'Ada');
  await buyPage();
  await other.click('#pay');
  await other.wait("location.hostname === 'checkout.csarko.localhost' && document.readyState === 'complete'");
  await other.eval("[...document.querySelectorAll('button')].find((each) => each.textContent === 'Pay').id = 'them'");
  await other.click('#them');
  await other.wait("location.pathname.startsWith('/bought')");
  await tab.front();
  await tab.eval("window.dispatchEvent(new Event('focus'))");
  await tab.wait("heard.includes('owned')", 2_000);
  await tab.eval("window.dispatchEvent(new Event('focus'))");
  await tab.eval("document.dispatchEvent(new Event('visibilitychange'))");
  assert.equal(await owns(tab), 1);

  // With a typed address, and nothing heard from Stripe: no cookie changes.
  await stored.empty();
  for (const name of ['orders', 'kept']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
  stripe.auto = false;
  later(HOUR);
  const sam = createBrowser(origin());
  const { body } = await sam.call('/api/checkout', {
    title: 'noisefloor', address: 'sam@example.com', form: { ...FORM, record: false }, keep: false,
  });
  const second = await page();
  await give(second, sam);
  assert.deepEqual(await opening(second), ['not-owned', false]);
  await button(second, 'buy');
  await (await pressed(second)).wait("document.readyState === 'complete'");
  stripe.pay(body.id, { country: 'US' });
  await second.front();
  await second.eval("window.dispatchEvent(new Event('pageshow'))");
  await second.wait("heard.includes('owned')", 2_000);
  await second.eval("window.dispatchEvent(new Event('focus'))");
  assert.equal(await owns(second), 1);
  assert.deepEqual(await second.eval('heard'), ['owned']);
});

test('signed in there without buying: changed runs with not-owned', LIMIT, async () => {
  const ada = await member('Ada');
  const tab = await page();
  await opening(tab);
  await button(tab, 'signIn');
  await panel(tab);
  await give(tab, ada);
  await tab.wait("heard.includes('not-owned')");
  assert.deepEqual(await tab.eval('heard'), ['not-owned']);
});

test('everything it stores starts with the copy\'s prefix', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  await opening(tab);
  await tab.eval("read('r1/two.txt')");
  await onShelf(tab, 'r1/two.txt');
  const names = await tab.eval('(async () => [...Object.keys(localStorage), ...await caches.keys()])()');
  assert.ok(names.length >= 2);
  assert.deepEqual(names.filter((name) => !name.startsWith(copyOf('local').prefix)), []);
  assert.deepEqual(await tab.eval('Object.keys(sessionStorage)'), []);
});

const UNWATCHED = 'window.setInterval = () => 0;';
const BY = {
  focus: "window.dispatchEvent(new Event('focus'))",
  pageshow: "window.dispatchEvent(new Event('pageshow'))",
  visibilitychange: "document.dispatchEvent(new Event('visibilitychange'))",
};
/** Pays for Noise Floor as `who`, with nothing told to the browser. */
async function pays(who) {
  const { body } = await who.call('/api/checkout', { title: 'noisefloor', number: who.number });
  stripe.pay(body.id, { country: 'US' });
  await stripe.send('checkout.session.completed', body.id);
  return body.id;
}

test('coming back asks by itself at focus, at pageshow and at visibilitychange, with no cookie watched', LIMIT, async () => {
  for (const [event, run] of Object.entries(BY)) {
    await stored.empty();
    await noOrders();
    later(HOUR);
    const ada = await member('Ada', { keep: true });
    const tab = await page({ as: ada, first: UNWATCHED });
    await opening(tab);
    await button(tab, 'buy');
    await (await pressed(tab)).wait("document.readyState === 'complete'");
    await tab.front();
    // Coming to the front asks too, and that answer is in before anything is paid.
    await tab.eval('new Promise((done) => setTimeout(done, 300))');
    await until(() => asks(tab).every((call) => call.to !== null));
    await pays(ada);
    await tab.eval(run);
    await tab.wait("heard.includes('owned')", 2_000).catch(() => assert.fail(`nothing at ${event}`));
  }
});

test('changed runs once for each change, and no more after it has said owned', LIMIT, async () => {
  const ada = await member('Ada', { keep: true });
  const tab = await page({ first: UNWATCHED });
  await opening(tab);
  await button(tab, 'signIn');
  await panel(tab);
  await give(tab, ada);
  await delay(100);
  await standing(tab);
  // With the window closed, coming back is all that asks.
  await tab.click('cs-window >>> button');
  await tab.wait("!document.querySelector('cs-window') && heard.length === 1");
  const again = async () => {
    const before = asks(tab).length;
    await tab.eval(BY.focus);
    await until(() => asks(tab).length > before && asks(tab).at(-1).to !== null);
  };
  await again();
  await again();
  assert.deepEqual(await tab.eval('heard'), ['not-owned']);
  const order = await pays(ada);
  await again();
  await tab.wait('heard.length === 2');
  stripe.refund(order);
  later(60_000);
  const before = asks(tab).length;
  await tab.eval(BY.focus);
  await tab.eval('new Promise((done) => setTimeout(done, 300))');
  assert.equal(asks(tab).length, before);
  assert.deepEqual(await tab.eval('heard'), ['not-owned', 'owned']);
});

test('after an hour the cookie is watched no longer, and coming back still asks', LIMIT, async () => {
  const ada = await member('Ada', { keep: true });
  const tab = await page({ as: ada, first: `{ const real = window.clearInterval.bind(window);
    window.cleared = 0; window.clearInterval = (id) => { window.cleared += 1; real(id); }; }` });
  await opening(tab);
  await button(tab, 'buy');
  await (await pressed(tab)).wait("document.readyState === 'complete'");
  await tab.front();
  await tab.later(2 * HOUR);
  await tab.wait('window.cleared === 1', 3_000);
  await pays(ada);
  await tab.eval(BY.focus);
  await tab.wait("heard.includes('owned')", 2_000);
});

test('a file that is refused after a newer ticket has come is asked for again with that one, without a second renewal', LIMIT, async () => {
  const tab = await page({ as: await owner() });
  await opening(tab);
  await tab.eval(`{ const real = window.fetch; let held = false;
    window.fetch = (url, how) => {
      if (held || !String(url).includes('f1.txt')) return real(url, how);
      held = true;
      return new Promise((done) => { window.refuse = () => done(new Response('', { status: 403 })); });
    };
    window.slow = read('r1/f1.txt'); window.ill = ['refused']; } undefined`);
  await tab.wait('window.refuse !== undefined');
  assert.deepEqual(await tab.eval("read('r1/f0.txt')"), [200, 'r1/f0.txt']);
  assert.equal(asks(tab).length, 2);
  await tab.eval('window.refuse()');
  assert.deepEqual(await tab.eval('window.slow'), [200, 'r1/f1.txt']);
  assert.equal(asks(tab).length, 2);
  quiet(tab);
});

test('a page that went to the buy page and is come back to with Back finds the title bought', LIMIT, async () => {
  const ada = await member('Ada', { keep: true });
  const tab = await page({ as: ada });
  await opening(tab);
  await button(tab, 'buy');
  await tab.eval('window.open = () => null');
  await tab.click('#go');
  await onPath(tab, '/buy/noisefloor?chapter=live');
  await pays(ada);
  await tab.back();
  await tab.wait('window.account !== undefined');
  assert.deepEqual(await opening(tab), ['owned', false]);
});
