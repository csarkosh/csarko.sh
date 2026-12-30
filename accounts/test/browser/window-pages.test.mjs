// The pages of the window, /w, in a real browser: each in a bare frame on a page of games., films. or store., which
// stands in for the window around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyOf } from '../../copies.mjs';
import {
  bodies, choose, give, later, member, onPath, open, origin, ready, shown, stored, tabsOf, title, until, watch,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const { prefix } = copyOf('local');
const LEFT = `${prefix}tab`;
const TRIP = `${prefix}trip`;
const MINUTE = 60_000;

const site = (name) => origin().replace('//accounts.', `//${name}.`);
/** Something that answers as /api/start does for a code, and as /api/code does. */
const SENT = { status: 200, body: { id: 'a'.repeat(43) } };

/** The page that a window stands on: a title of this copy. */
async function around(options = {}, at = 'games') {
  await ready();
  return open(title.replace(site('games'), site(at)), options);
}

/** Puts `pathname` of the account site into a frame there, as the window will, and notes what the frame says. */
async function frame(tab, pathname) {
  await tab.eval(`(() => {
    if (!window.said) {
      window.said = [];
      addEventListener('message', (event) => window.said.push({ ...event.data, from: event.origin }));
    }
    window.said.length = 0;
    document.querySelector('iframe')?.remove();
    const made = document.createElement('iframe');
    made.style.cssText = 'position:fixed;left:0;top:0;z-index:9;width:480px;height:700px;border:0';
    made.src = ${JSON.stringify(`${origin()}${pathname}`)};
    document.body.append(made);
  })()`);
}

const inside = (tab, expression) => tab.inFrame(expression);
/** Until this holds in the frame, which may be on its way to another of its pages. */
const inFrame = (tab, expression) => until(() => inside(tab, expression).catch(() => false), expression);
const said = (tab, cs) => tab.eval(`window.said.filter((each) => each.cs === '${cs}')`);
const heard = (tab, cs, times = 1) => tab.wait(`window.said.filter((each) => each.cs === '${cs}').length >= ${times}`);
// The tab is brought to the front first: one behind another draws nothing, and so never stands still.
const still = async (tab) => {
  await tab.front();
  await inFrame(tab, `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(
    () => done(document.getAnimations().length === 0))))`);
};
const path = (tab) => inside(tab, 'location.pathname + location.search');
const onFrame = (tab, expected) => inFrame(tab, `location.pathname + location.search === ${JSON.stringify(expected)}
  && document.readyState === 'complete'`);
const viewIn = (tab, name) => inFrame(tab, `document.querySelector('main [data-view]:not([hidden])')?.dataset.view
  === '${name}'`).then(() => still(tab));
const showing = (tab, selector) => inFrame(tab, `Boolean(document.querySelector('${selector}')
  ?.checkVisibility({ visibilityProperty: true }))`).then(() => still(tab));
const saysIn = (tab, place, name) => inFrame(tab, `[...document.querySelectorAll('#${place} [data-say]:not([hidden])')]
  .map((each) => each.dataset.say).join() === '${name}'`);

/** Presses what is in the frame, which stands in the corner of the window: so its places are those of the page. */
async function press(tab, selector) {
  await showing(tab, selector);
  const [x, y] = await inside(tab, `(() => {
    const element = document.querySelector('${selector}');
    element.scrollIntoView({ block: 'center', behavior: 'instant' });
    const box = element.getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  })()`);
  await tab.click({ x, y });
}

async function newTab(tab, before) {
  let found;
  await until(async () => (found = (await tabsOf(tab)).find((each) => !before.includes(each))), 'a new tab');
  return watch(found);
}

/** What a page that is not there says in the console, which is nothing of ours. */
const pass = (tab, pattern) => {
  const left = tab.problems.filter((each) => !pattern.test(each));
  tab.problems.length = 0;
  tab.problems.push(...left);
};

test('a page of the window stands in a frame on games., films. and store., says that it is ready and how tall it is, '
  + 'and says so anew as it changes', LIMIT, async () => {
  for (const [at, query] of [['games', 'title=dayhike'], ['films', 'title=dayhike'], ['store', 'back=store']]) {
    const tab = await around({ answers: { '/api/start': SENT } }, at);
    await frame(tab, `/w/signin?at=${at}&${query}`);
    await heard(tab, 'ready');
    await still(tab);
    const tall = () => inside(tab, 'Math.ceil(document.body.getBoundingClientRect().height)');
    const last = async () => (await said(tab, 'size')).at(-1);
    await until(async () => (await last())?.height === await tall(), 'the height is said');
    const before = (await last()).height;
    assert.ok(before > 200 && before < 700, String(before));
    // Nothing here is as tall as the frame: the page takes its own height.
    assert.equal(await inside(tab, 'document.documentElement.scrollWidth <= innerWidth'), true);
    await showing(tab, '#email-address');
    await inside(tab, "document.querySelector('#email-address').value = 'ada@example.com'");
    await press(tab, '#send-code');
    await showing(tab, '#code');
    await until(async () => (await last()).height === await tall() && (await last()).height !== before,
      'the new height is said');
    const words = await tab.eval('window.said');
    assert.deepEqual([...new Set(words.map((each) => Object.keys(each).sort().join()))].sort(),
      ['cs,from', 'cs,from,height']);
    assert.ok(words.every((each) => each.from === origin() && ['ready', 'size'].includes(each.cs)));
    assert.equal(words.filter((each) => each.cs === 'ready').length, 1);
  }
});

test('the whole pages of the account stand in no frame', LIMIT, async () => {
  const tab = await around();
  await frame(tab, '/signin');
  await until(() => tab.problems.some((each) => /frame-ancestors/.test(each)), 'the browser refuses it');
  assert.deepEqual(await said(tab, 'ready'), []);
  pass(tab, /frame-ancestors|X-Frame-Options/);
});

test('a page of the window that is opened by itself is the whole page', LIMIT, async () => {
  for (const [asked, whole] of [
    ['/w/signin?at=games&title=dayhike', '/signin?title=dayhike'],
    ['/w?at=films&back=dayhike', '/?back=dayhike'],
    ['/w/?at=store&back=store', '/?back=store'],
  ]) {
    const tab = await open(asked);
    await onPath(tab, whole);
  }
  const tab = await open('/w/finish?at=games');
  await shown(tab, 'late');
  assert.equal(await tab.eval('location.pathname'), '/finish');
});

test('the pages of the window lead to each other, and stay what they were', LIMIT, async () => {
  const tab = await around();
  await give(tab, await member());
  await frame(tab, '/w?at=games&back=dayhike');
  await viewIn(tab, 'account');
  await heard(tab, 'ready');
  // The X of the window is the way back.
  assert.equal(await inside(tab, "document.querySelector('#back').hidden"), true);
  await press(tab, '#out');
  await viewIn(tab, 'out');
  await press(tab, '[data-view="out"] a[data-sign-in]');
  await onFrame(tab, '/w/signin?title=dayhike&at=games');
  await heard(tab, 'ready', 2);

  // By a code: nothing leaves the frame.
  tab.answer('/api/start', SENT);
  tab.answer('/api/code', { status: 200, body: { v: 'v'.repeat(43) } });
  await showing(tab, '#email-address');
  await inside(tab, "document.querySelector('#email-address').value = 'ada@example.com'");
  await press(tab, '#send-code');
  await showing(tab, '#code');
  await inside(tab, "document.querySelector('#code').value = '123456'");
  // The answer to a code that nobody sent is that it is too late.
  await press(tab, '#code-send');
  await onFrame(tab, '/w/signin?why=late&at=games&title=dayhike');
  await saysIn(tab, 'why', 'late');
  assert.deepEqual(await said(tab, 'leave'), []);
});

test('moving between the pages of the window adds nothing to the history, so one Back of the page around it is '
  + 'enough to close it', LIMIT, async () => {
  const tab = await around();
  // As a front page does: its own entry, with the hash, and then the window.
  await tab.eval("history.pushState(null, '', '#signin')");
  await frame(tab, '/w/signin?at=games&title=dayhike');
  await heard(tab, 'ready');
  const entries = await tab.eval('history.length');
  // By a link.
  await link(tab, '/signin?title=noisefloor');
  await onFrame(tab, '/w/signin?title=noisefloor&at=games');
  // By a code, from the sign-in to where it ends and back.
  tab.answer('/api/start', SENT);
  tab.answer('/api/code', { status: 200, body: { v: 'v'.repeat(43) } });
  await showing(tab, '#email-address');
  await inside(tab, "document.querySelector('#email-address').value = 'ada@example.com'");
  await press(tab, '#send-code');
  await showing(tab, '#code');
  await inside(tab, "document.querySelector('#code').value = '123456'");
  await press(tab, '#code-send');
  await onFrame(tab, '/w/signin?why=late&at=games&title=noisefloor');
  await saysIn(tab, 'why', 'late');
  assert.equal(await tab.eval('history.length'), entries);
  // By the account's "Send me a code", for somebody who signs in that way alone.
  const ada = await member();
  const { body } = await ada.call('/api/me', {});
  tab.answer('/api/me', {
    status: 200, body: { ...body, fresh: false, person: { ...body.person, ways: ['address'] } },
  });
  await give(tab, ada);
  await viewIn(tab, 'account');
  await press(tab, '#delete');
  await press(tab, '[data-code="delete"]');
  await onFrame(tab, '/w/signin?fresh=delete&title=noisefloor&at=games');
  await showing(tab, '#send-code');
  assert.equal(await tab.eval('history.length'), entries);

  await tab.eval('history.back()');
  await tab.wait("location.hash === ''");
  await showing(tab, '#send-code');
  assert.equal(await path(tab), '/w/signin?fresh=delete&title=noisefloor&at=games');
});

test('signed out, or in, in another tab: the window follows', LIMIT, async () => {
  const tab = await around();
  const ada = await member();
  await give(tab, ada);
  await frame(tab, '/w?at=games&back=dayhike');
  await viewIn(tab, 'account');
  const other = await open('/?back=dayhike', { beside: tab });
  await shown(other, 'account');
  await other.click('#out');
  await shown(other, 'out');
  await viewIn(tab, 'ended');

  await frame(tab, '/w/signin?at=games&title=dayhike');
  await showing(tab, '#google');
  await give(tab, await member());
  await viewIn(tab, 'account');
  assert.equal(await path(tab), '/w?back=dayhike&at=games');
});

test('Escape asks to be closed, but not while a press is being worked on', LIMIT, async () => {
  const tab = await around();
  await frame(tab, '/w/signin?at=games&title=dayhike');
  await heard(tab, 'ready');
  await press(tab, '#email-address');
  await tab.press('Escape');
  await heard(tab, 'close');
  let release;
  const holding = new Promise((done) => { release = done; });
  tab.answer('/api/start', async () => { await holding; return SENT; });
  await inside(tab, "document.querySelector('#email-address').value = 'ada@example.com'");
  await press(tab, '#send-code');
  await inFrame(tab, "document.querySelector('#send-code').getAttribute('aria-disabled') === 'true'");
  await tab.press('Escape');
  release();
  await showing(tab, '#code');
  assert.equal((await said(tab, 'close')).length, 1);
  // A control that used the key keeps it.
  await inside(tab, "document.querySelector('#code').addEventListener('keydown', (event) => event.preventDefault())");
  await press(tab, '#code');
  await tab.press('Escape');
  await inside(tab, 'new Promise((done) => setTimeout(done, 200))');
  assert.equal((await said(tab, 'close')).length, 1);
});

/** A link put into the frame's page, as the pages have them, and pressed. */
async function link(tab, href) {
  await inside(tab, `(() => {
    document.querySelector('#made')?.remove();
    const made = document.createElement('a');
    made.id = 'made';
    made.href = ${JSON.stringify(href)};
    made.textContent = 'a link';
    document.querySelector('h1').after(made);
  })()`);
  await press(tab, '#made');
}

test('a link in the window: its pages stay, its own title closes it, a front page is left for a title, and everything '
  + 'else is a tab of its own', LIMIT, async () => {
  const tab = await around();
  await frame(tab, '/w/signin?at=games&title=noisefloor');
  await heard(tab, 'ready');
  await link(tab, `${site('games')}/noisefloor/?reel=flat`);
  await heard(tab, 'close');
  for (const href of ['/privacy', `${site('games')}/dayhike/`]) {
    const before = await tabsOf(tab);
    await link(tab, href);
    const made = await newTab(tab, before);
    await made.wait("document.readyState === 'complete' && location.href !== 'about:blank'");
    assert.equal(await made.eval('window.opener'), null, href);
    // What it was led to is not built here.
    await made.close();
    pass(made, /404|Failed to load/);
    assert.equal(await path(tab), '/w/signin?at=games&title=noisefloor', href);
  }
  await link(tab, '/signin?title=dayhike');
  await onFrame(tab, '/w/signin?title=dayhike&at=games');
  assert.equal((await said(tab, 'close')).length, 1);

  await tab.go(title.replace(site('games'), site('store')));
  await frame(tab, '/w/signin?at=store&title=store');
  await heard(tab, 'ready');
  await link(tab, `${site('games')}/noisefloor/`);
  await tab.wait(`location.href === ${JSON.stringify(`${site('games')}/noisefloor/`)}`);
  // What that page, which is not built here, still asks for has come by the time the next one is there.
  await tab.go(title);
  pass(tab, /404|Failed to load/);
});

/** The front page's part: it goes where the frame asks it to. */
async function leaves(tab) {
  await heard(tab, 'leave');
  const [{ url, from }] = await said(tab, 'leave');
  assert.equal(from, origin());
  return url;
}
const atFront = async (tab, hash) => {
  await tab.wait(`location.href === ${JSON.stringify(`${site('store')}/${hash}`)}
    && document.readyState === 'complete'`);
  // The store page is not built here.
  pass(tab, /404|Failed to load/);
};

test('Google from the store: the page around is asked to go there, and the answer comes back to it, for somebody '
  + 'new too', LIMIT, async () => {
  const tab = await around({}, 'store');
  await frame(tab, '/w/signin?at=store&title=store');
  await press(tab, '#google');
  const url = await leaves(tab);
  assert.equal(new URL(url).host.split('.')[0], 'google');
  assert.equal((await inside(tab, `JSON.parse(sessionStorage.getItem('${TRIP}'))`)).from, 'store');
  assert.equal((await tabsOf(tab)).length, 1);
  await tab.eval(`location.assign(${JSON.stringify(url)})`);
  await choose(tab);
  await atFront(tab, '#finish');
  assert.deepEqual(bodies(tab, '/api/finish'), []);

  await tab.go(title.replace(site('games'), site('store')));
  await frame(tab, '/w/finish?at=store&back=store');
  await viewIn(tab, 'form');
  await heard(tab, 'ready');
  await press(tab, '#agreed');
  await press(tab, '#make');
  await viewIn(tab, 'account');
  assert.equal(await path(tab), '/w?back=store&at=store');
  assert.equal(await inside(tab, `sessionStorage.getItem('${TRIP}')`), null);
  pass(tab, /favicon\.ico/);
});

test('a sign-in from the store that did not work out goes back to it, and the window says why', LIMIT, async () => {
  const tab = await around({}, 'store');
  await frame(tab, '/w/signin?at=store&title=store');
  await press(tab, '#google');
  const state = new URL(await leaves(tab)).searchParams.get('state');
  await tab.eval(`location.assign('${origin()}/auth/google?error=access_denied&state=${state}')`);
  await atFront(tab, '#signin');
  await tab.go(title.replace(site('games'), site('store')));
  await frame(tab, '/w/signin?at=store&title=store');
  await showing(tab, '#google');
  await saysIn(tab, 'why', 'cancelled');
  // Once.
  await frame(tab, '/w/signin?at=store&title=store');
  await showing(tab, '#google');
  await saysIn(tab, 'why', '');
  pass(tab, /favicon\.ico/);
});

test('over a title, Google is a tab of its own that goes there by itself, and closes once done', LIMIT, async () => {
  const tab = await around();
  await tab.eval("window.kept = 'since the first load'");
  await frame(tab, '/w/signin?at=games&title=dayhike');
  await showing(tab, '#google');
  const before = await tabsOf(tab);
  await press(tab, '#google');
  const made = await newTab(tab, before);
  await saysIn(tab, 'start-says', 'other-tab');
  await showing(tab, '#google');
  await showing(tab, '#send-code');
  // Nothing was pressed there.
  await choose(made);
  await shown(made, 'form');
  await made.click('#agreed');
  await made.click('#make');
  await until(async () => (await tabsOf(tab)).length === 1, 'the tab closes itself');
  await viewIn(tab, 'account');
  assert.equal(await tab.eval('window.kept'), 'since the first load');
  assert.deepEqual(await said(tab, 'leave'), []);
});

test('where the other tab cannot close itself, it shows the account with its way back', LIMIT, async () => {
  const tab = await around({ first: 'window.close = () => {};' });
  await member();
  await frame(tab, '/w/signin?at=games&title=dayhike');
  const before = await tabsOf(tab);
  await press(tab, '#google');
  const made = await newTab(tab, before);
  await made.eval('window.close = () => {}').catch(() => {});
  await choose(made);
  await made.wait("location.pathname === '/' && location.search === '?back=dayhike'");
  await shown(made, 'account');
  assert.equal(await made.text('#close'), 'Back to Day Hike');
});

test('Back from Google in that tab, and Google again: it still knows its title, what it is for, and to close', LIMIT,
  async () => {
    const tab = await around();
    await member();
    await frame(tab, '/w/signin?at=games&title=noisefloor&have=1');
    await showing(tab, '#google');
    const before = await tabsOf(tab);
    await press(tab, '#google');
    const made = await newTab(tab, before);
    await made.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
    assert.equal(await made.back(), true);
    await made.wait("location.pathname === '/signin' && document.querySelector('#ready')?.hidden === false");
    await made.click('#google');
    await made.wait("location.hostname === 'google.csarko.localhost'");
    assert.deepEqual(bodies(made, '/api/start').map((body) => [body.goal, body.title]),
      [['have', 'noisefloor'], ['have', 'noisefloor']]);
    await choose(made);
    await until(async () => (await tabsOf(tab)).length === 1, 'the tab closes itself');
  });

test('where no tab opens, the window says so and leaves nothing behind', LIMIT, async () => {
  const tab = await around();
  await frame(tab, '/w/signin?at=games&title=dayhike');
  await showing(tab, '#google');
  await inside(tab, 'window.open = () => null');
  await press(tab, '#google');
  await saysIn(tab, 'start-says', 'blocked-email');
  assert.equal(await inside(tab, `localStorage.getItem('${LEFT}')`), null);
  assert.equal((await tabsOf(tab)).length, 1);
});

test('only the bare address takes what a window left, and only within a minute of it', LIMIT, async () => {
  await ready();
  const tab = await open('/signin?title=dayhike');
  const leave = (age) => tab.eval(`localStorage.setItem('${LEFT}', JSON.stringify({ goal: 'profile', keep: true,
    title: 'dayhike', chapter: null, time: Date.now() - ${age} }))`);
  const starts = () => bodies(tab, '/api/start').filter((body) => body.provider === 'google');
  const loaded = () => tab.wait("!document.querySelector('#ready').hidden");
  await leave(0);
  for (const address of ['/signin?title=dayhike', '/signin?why=late', '/signin?have=1&title=noisefloor']) {
    await tab.go(`${origin()}${address}`);
    await loaded();
  }
  await leave(MINUTE + 1000);
  await tab.go(`${origin()}/signin`);
  await loaded();
  assert.deepEqual(starts(), []);
  assert.equal(await tab.eval(`localStorage.getItem('${LEFT}')`), null);
  await leave(0);
  await tab.go(`${origin()}/signin`);
  await choose(tab);
  assert.deepEqual(starts().map((body) => [body.goal, body.keep, body.title]), [['profile', true, 'dayhike']]);
  await shown(tab, 'form');
});

test('over a title, signing in again to delete is a tab too, which stays with the account', LIMIT, async () => {
  const tab = await around();
  await give(tab, await member());
  later(11 * MINUTE);
  await frame(tab, '/w?at=games&back=dayhike');
  await viewIn(tab, 'account');
  await press(tab, '#delete');
  const before = await tabsOf(tab);
  await press(tab, '[data-again="delete"]');
  const made = await newTab(tab, before);
  await saysIn(tab, 'ending-says', 'other-tab');
  // Come back to before the other tab is done, the window still waits for it.
  const comeBack = async () => {
    const asked = () => tab.calls.filter((call) => call.path === '/api/me' && call.to !== null).length;
    const count = asked();
    await tab.front();
    await inside(tab, "window.ahead += 3000; window.dispatchEvent(new Event('focus'))");
    await until(() => asked() > count, 'the window asks who is signed in');
    await still(tab);
  };
  await comeBack();
  await saysIn(tab, 'ending-says', 'other-tab');
  await choose(made);
  await made.wait("document.querySelector('[data-panel=delete] [data-when=fresh]')?.checkVisibility() === true");
  assert.equal((await tabsOf(tab)).length, 2);
  assert.equal((await stored.rows('people')).length, 1);
  await comeBack();
  await showing(tab, '#delete-now');
  await saysIn(tab, 'ending-says', '');
});
