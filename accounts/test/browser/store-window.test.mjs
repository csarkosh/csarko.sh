// The window on the store page, in a real browser: how it goes with the page's address, whole sign-ins through it,
// and the whole first page and sign-in of the account site, which lead to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { copyOf } from '../../copies.mjs';
import {
  DIALOG, bodies, choose, folder, framed, give, later, line, member, menu, nth, open, opened, origin, pressIn, refused,
  says, showingIn, shown, standing, store, storePage, stored, tabsOf, until, visible,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const MINUTE = 60_000;
const { prefix } = copyOf('local');

// The page's visit counter has nowhere to send to here: what it would send is noted instead.
const COUNTED = `window.counted = [];
const beacon = navigator.sendBeacon.bind(navigator);
navigator.sendBeacon = (url, body) => {
  if (!String(url).endsWith('/v')) return beacon(url, body);
  counted.push(JSON.parse(body).n);
  return true;
};`;
const views = (tab) => tab.eval("counted.filter((name) => name === 'view').length");

/** The store page in a tab, with the mark in its bar. */
async function front(to = '', { first = '', ...options } = {}) {
  await storePage();
  const tab = await open(`${store}${to}`, { ...options, first: `${COUNTED}\n${first}` });
  await drawn(tab);
  return tab;
}
const drawn = (tab) => tab.wait("document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')");

/** Opens the window from the menu of the mark, which is pressed where it stands, so that the page does not move. */
async function fromMenu(tab) {
  const at = await tab.eval(`(() => {
    const box = document.querySelector('#mark').getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`);
  await tab.click(at);
  await opened(tab, true, '#mark');
  await until(async () => (await menu(tab, '#mark')).lines[0][1] === null, 'the window has come');
  // The line too: a press on an element of the stuck bar would first bring it to the middle of the window.
  await tab.click(await tab.eval(`(() => {
    const box = document.querySelector('#mark > *').shadowRoot.querySelector('[role="group"] button').getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`));
  await standing(tab);
}

const address = (tab) => tab.eval('location.href');
const at = (tab, expected) => tab.wait(`location.href === ${JSON.stringify(`${store}${expected}`)}`);
const gone = (tab) => tab.front().then(() => tab.wait(`!document.querySelector('cs-window')`));
// The X moves as the window takes the height of what has just come into it.
const cross = async (tab) => {
  await delay(100);
  await standing(tab);
  await tab.click('cs-window >>> button');
};
const onFrame = (tab, expected) => framed(tab, `location.pathname + location.search === ${JSON.stringify(expected)}
  && document.readyState === 'complete'`);
const inside = (tab, expression) => tab.inFrame(expression);

const MARKED = "[...document.querySelectorAll('.app-bar [aria-current]')].map((a) => a.textContent).join()";
/** Where the page stands: how far it is scrolled, which link of the bar is marked, and its address. */
const stands = (tab) => tab.eval(`[Math.round(scrollY), ${MARKED}, location.pathname + location.search + location.hash]`);
/** What a title's page in the same browser would say of the account site: nothing of ours. */
const pass = (tab, pattern) => {
  const left = tab.problems.filter((each) => !pattern.test(each));
  tab.problems.length = 0;
  tab.problems.push(...left);
};

test('the store page is sent with a policy that lets the account pages stand in a frame', LIMIT, async () => {
  const tab = await front();
  const policy = await tab.eval("fetch(location.href).then((answer) => answer.headers.get('content-security-policy'))");
  assert.ok(policy.includes(`frame-src ${origin()};`), policy);
  assert.ok(policy.includes("default-src 'none'"), policy);
  assert.ok(!policy.includes('https://'), policy);
});

test('from the menu the window puts its hash in the address, and closing it brings back the address that was there: '
  + 'nothing scrolls, the marked link stays, and no view is counted twice', LIMIT, async () => {
  for (const [as, hash, pathname] of [
    [null, '#signin', '/w/signin?at=store&title=store'],
    [await member(), '#account', '/w?at=store&back=store'],
  ]) {
    const tab = await front('?ref=x#films', { as });
    // Until the page has come to its section, where its link puts it.
    await tab.wait("Math.abs(document.getElementById('films').getBoundingClientRect().top - 92) <= 1");
    await tab.wait(`${MARKED} === 'Films'`);
    const before = await stands(tab);
    const entries = await tab.eval('history.length');
    await fromMenu(tab);
    assert.equal(await address(tab), `${store}?ref=x${hash}`);
    await onFrame(tab, pathname);
    assert.equal(await tab.eval('history.length'), entries + 1);
    assert.deepEqual((await stands(tab)).slice(0, 2), before.slice(0, 2), 'while it is open');
    await cross(tab);
    await gone(tab);
    await at(tab, '?ref=x#films');
    await delay(200);
    assert.deepEqual(await stands(tab), before, 'closed by the X');

    // Back closes it, and Forward opens it again.
    await fromMenu(tab);
    await tab.eval('history.back()');
    await gone(tab);
    await delay(200);
    assert.deepEqual(await stands(tab), before, 'closed by Back');
    await tab.eval('history.forward()');
    await standing(tab);
    assert.equal(await address(tab), `${store}?ref=x${hash}`);
    await tab.press('Escape');
    await gone(tab);
    await at(tab, '?ref=x#films');
    assert.equal(await views(tab), 1);
  }
});

test('in a window that the whole page fits in, the marked link stays the one that was pressed', LIMIT, async () => {
  const tab = await front('', { height: 4600 });
  await tab.click('.app-bar a[href="#games"]');
  // Longer than a press waits for its scroll to start.
  await delay(1300);
  await fromMenu(tab);
  await cross(tab);
  await gone(tab);
  await at(tab, '#games');
  await delay(200);
  assert.equal(await tab.eval(MARKED), 'Games');
});

test('back from Google\'s page by the browser\'s Back, the address and the window agree', LIMIT, async () => {
  const tab = await front('?ref=x');
  await fromMenu(tab);
  await toGoogle(tab);
  assert.equal(await tab.back(), true);
  await tab.wait(`location.origin === '${store.slice(0, -1)}' && document.readyState === 'complete'`);
  await delay(1_000);
  const found = await tab.eval("[location.search, location.hash, Boolean(document.querySelector('cs-window'))]");
  assert.ok(['["?ref=x","",false]', '["?ref=x","#signin",true]'].includes(JSON.stringify(found)), JSON.stringify(found));
});

test('a window that was opened from the menu is there after a reload, and closing it then goes back without leaving '
  + 'the page', LIMIT, async () => {
  const tab = await front('#games');
  await fromMenu(tab);
  await tab.reload();
  await standing(tab);
  await drawn(tab);
  await tab.eval("window.kept = 'since the reload'");
  await cross(tab);
  await gone(tab);
  await at(tab, '#games');
  await delay(300);
  assert.equal(await tab.eval('window.kept'), 'since the reload');
});

test('a link to #account or #signin opens the window, and closing it takes the hash out with no step back; a hash '
  + 'put into the address opens it too', LIMIT, async () => {
  for (const [to, pathname, rest] of [
    ['?ref=x#account', '/w?at=store&back=store', '?ref=x'], ['#signin', '/w/signin?at=store&title=store', ''],
  ]) {
    const tab = await front(to);
    await standing(tab);
    await onFrame(tab, pathname);
    const entries = await tab.eval('history.length');
    await cross(tab);
    await gone(tab);
    await at(tab, rest);
    assert.equal(await tab.eval('history.length'), entries);
    await tab.close();
  }
  const tab = await front('#films');
  await delay(200);
  assert.equal(await tab.eval("Boolean(document.querySelector('cs-window'))"), false, 'a section is no window');
  await tab.eval("location.hash = '#signin'");
  await standing(tab);
  await onFrame(tab, '/w/signin?at=store&title=store');
  // From the one to the other, while it is open.
  await tab.eval("location.hash = '#account'");
  await framed(tab, "location.pathname === '/w'");
  await standing(tab);
  await tab.eval("location.hash = '#films'");
  await gone(tab);
  assert.equal(await tab.eval('location.hash'), '#films');
  assert.deepEqual(await tab.eval(`['signin', 'account', 'finish'].filter((id) => document.getElementById(id))`), []);
});

/** Presses Google in the window and waits for the stand-in: the page itself goes there. */
async function toGoogle(tab, selector = '#google') {
  await pressIn(tab, selector);
  await tab.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
  assert.equal((await tabsOf(tab)).length, 1);
}
/** Back on the store, in the window's account, with nothing of #finish left in the address. */
async function home(tab) {
  await at(tab, '#account');
  await standing(tab);
  await framed(tab, "location.pathname === '/w' && document.readyState === 'complete'");
}
const view = (tab, name) => framed(tab, `document.querySelector('main [data-view]:not([hidden])')?.dataset.view === '${name}'`);

test('Google from the store\'s window: the page itself goes there and comes back to the window, which is the account',
  LIMIT, async () => {
    await member();
    const tab = await front();
    await fromMenu(tab);
    await toGoogle(tab);
    await choose(tab);
    await home(tab);
    await view(tab, 'account');
    await cross(tab);
    await gone(tab);
    await at(tab, '');
  });

test('somebody new signs in from the store: the form comes in the window, and then the account', LIMIT, async () => {
  const tab = await front();
  await fromMenu(tab);
  await toGoogle(tab);
  await choose(tab);
  await at(tab, '#account');
  await standing(tab);
  await view(tab, 'form');
  await pressIn(tab, '#agreed');
  await pressIn(tab, '#make');
  await view(tab, 'account');
  assert.equal((await stored.rows('people')).length, 1);
});

const viewIn = (tab) => tab.inFrame("document.querySelector('main [data-view]:not([hidden])')?.dataset.view");

/** Somebody new signs in with Google from the store's window, which then asks for the form. */
async function toForm(tab) {
  await fromMenu(tab);
  await toGoogle(tab);
  await choose(tab);
  await at(tab, '#account');
  await standing(tab);
  await view(tab, 'form');
}

test('a reload at the form of somebody new brings the form back, for as long as what Google answered is kept', LIMIT,
  async () => {
    const tab = await front();
    await toForm(tab);
    await tab.reload();
    await standing(tab);
    await view(tab, 'form');
    assert.equal(await viewIn(tab), 'form');

    await tab.later(11 * MINUTE);
    await tab.reload();
    await standing(tab);
    await view(tab, 'intro');
    assert.equal(await viewIn(tab), 'intro');
  });

test('Back to Google and then Forward at the form of somebody new brings the form back', LIMIT, async () => {
  const tab = await front();
  await toForm(tab);
  assert.equal(await tab.back(), true);
  await tab.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
  await tab.eval('history.forward()');
  await at(tab, '#account');
  // Longer than a window takes to leave.
  await delay(1_000);
  await standing(tab);
  await view(tab, 'form');
  assert.equal(await address(tab), `${store}#account`);
  assert.equal(await viewIn(tab), 'form');
  await pressIn(tab, '#agreed');
  await pressIn(tab, '#make');
  await view(tab, 'account');
  assert.equal((await stored.rows('people')).length, 1);
  await cross(tab);
  await gone(tab);
  await at(tab, '');
});

test('a sign-in from the store that was cancelled comes back to #signin, and the window says so', LIMIT, async () => {
  const tab = await front();
  await fromMenu(tab);
  await toGoogle(tab);
  const state = new URL(await address(tab)).searchParams.get('state');
  await tab.eval(`location.assign('${origin()}/auth/google?error=access_denied&state=${state}')`);
  await at(tab, '#signin');
  await standing(tab);
  await framed(tab, `[...document.querySelectorAll('#why [data-say]:not([hidden])')].map((each) => each.dataset.say)
    .join() === 'cancelled'`);
});

test('to delete from the store\'s window, signing in again goes to Google and back to the question', LIMIT, async () => {
  const ada = await member();
  later(11 * MINUTE);
  const tab = await front('', { as: ada });
  await fromMenu(tab);
  await view(tab, 'account');
  await pressIn(tab, '#delete');
  await toGoogle(tab, '[data-again="delete"]');
  await choose(tab);
  await home(tab);
  await showingIn(tab, '[data-panel=delete] [data-when=fresh]');
  assert.equal((await stored.rows('people')).length, 1);
});

test('somebody signed in who comes to the whole /finish sees their account in the store\'s window', LIMIT, async () => {
  await storePage();
  const tab = await open(`${store}robots.txt`, { as: await member(), first: COUNTED });
  await tab.go(`${origin()}/finish`);
  await home(tab);
  await view(tab, 'account');
});

test('from /buy and /bought the way to the account and to sign in stays on the account site', LIMIT, async () => {
  await storePage();
  const tab = await open('/buy/sample', { as: await member(), first: COUNTED });
  for (const pathname of ['/buy/sample', '/bought?s=none']) {
    await tab.go(`${origin()}${pathname}`);
    await tab.wait("document.querySelector('#me').checkVisibility({ visibilityProperty: true })");
    await tab.click('#me');
    await tab.wait("location.pathname === '/' && !document.querySelector('[data-view=\"account\"]').hidden");
    await delay(300);
    assert.equal(await tab.eval('location.origin'), origin(), pathname);
  }

  const nobody = await open('/bought?s=none', { first: COUNTED });
  await nobody.wait("document.querySelector('a[data-sign-in]').checkVisibility()");
  await nobody.click('a[data-sign-in]');
  await nobody.wait("location.pathname === '/signin' && !document.querySelector('#ready').hidden");
  await delay(300);
  assert.equal(await nobody.eval('location.origin'), origin());
});

/** The whole page at `pathname`, come to from another page. */
async function whole(tab, pathname) {
  await tab.go(`${store}robots.txt`);
  await tab.go(`${origin()}${pathname}`);
}
/** The store page's visit counter, which sends to nowhere here, is quietened for the tabs that come to it. */
const toStore = () => open(`${store}robots.txt`, { first: COUNTED });

test('the whole first page and sign-in go on to the store\'s window, without an entry in the history', LIMIT, async () => {
  await storePage();
  const tab = await toStore();
  for (const [pathname, expected] of [['/', '#account'], ['/signin', '#signin'], ['/?ref=x', '?ref=x#account']]) {
    await whole(tab, pathname);
    await at(tab, expected);
    await standing(tab);
    await tab.eval('history.back()');
    await tab.wait("location.pathname === '/robots.txt'");
  }
});

/** That the whole page at `pathname` is still there a while after it has run its script. */
async function stays(tab, pathname, what = pathname) {
  await whole(tab, pathname);
  await tab.wait("document.querySelector('#stuck')?.hidden === true");
  await delay(300);
  assert.equal(await tab.eval('location.origin'), origin(), what);
}

test('it stays where a title led there, and where the tab has something to finish', LIMIT, async () => {
  await storePage();
  const tab = await toStore();
  for (const pathname of [
    '/?back=dayhike', '/?back=games', '/signin?title=dayhike', '/signin?have=1&title=noisefloor', '/signin?why=late',
  ]) await stays(tab, pathname);
  const held = [
    ['localStorage', 'tab', { goal: 'profile', title: 'dayhike', time: 0 }],
    ['sessionStorage', 'goal', 'delete'],
    ['sessionStorage', 'trip', { kept: 'k', goal: 'profile' }],
    ['sessionStorage', 'code', { page: '/', at: 0 }],
  ];
  for (const [storage, name, value] of held) {
    await stays(tab, '/?back=dayhike');
    await tab.eval(`localStorage.clear(); sessionStorage.clear();
      ${storage}.setItem('${prefix}${name}', ${JSON.stringify(typeof value === 'string' ? value : JSON.stringify(value))})`);
    await stays(tab, '/', name);
  }
  // A code that a window asked for, and a trip that the store's window began, are the window's.
  await stays(tab, '/?back=dayhike');
  await tab.eval(`localStorage.clear(); sessionStorage.clear();
    sessionStorage.setItem('${prefix}code', JSON.stringify({ page: '/w/signin', at: 0 }));
    sessionStorage.setItem('${prefix}trip', JSON.stringify({ kept: 'k', goal: 'profile', from: 'store' }));`);
  await whole(tab, '/');
  await at(tab, '#account');
});

test('it stays on the test copy, whose front page is the live one\'s, and in a browser that has no windows', LIMIT,
  async () => {
    await storePage();
    const plain = await open(`${store}robots.txt`, { first: `${COUNTED}\ndelete window.HTMLDialogElement?.prototype.showModal;` });
    await stays(plain, '/');
    const file = path.join(folder, 'public', 'local', 'client', 'copies.js');
    const built = readFileSync(file, 'utf8');
    writeFileSync(file, `${built}COPIES.local = { ...COPIES.local, name: 'test' };\n`);
    try {
      await stays(await toStore(), '/');
    } finally {
      writeFileSync(file, built);
    }
  });

test('the tab that a window over a title opened stays that tab when it is loaded anew, also where Google could not be '
  + 'started', LIMIT, async () => {
  await storePage();
  const tab = await open(`${store}robots.txt`, { first: COUNTED, answers: { '/api/start': nth({ 1: refused(503, 'trouble') }) } });
  await stays(tab, '/?back=noisefloor');
  await tab.eval(`localStorage.setItem('${prefix}tab',
    JSON.stringify({ goal: 'have', keep: false, title: 'noisefloor', time: Date.now() }))`);
  await tab.go(`${origin()}/signin`);
  await says(tab, 'start-says', 'trouble');

  await tab.reload();
  await visible(tab, '#ready');
  await delay(300);
  assert.equal(await address(tab), `${origin()}/signin`);
  assert.equal(bodies(tab, '/api/start').length, 1, 'nothing begins by itself a second time');
  assert.equal(await tab.eval("document.querySelector('#keep').checked"), false);

  // It goes on as the tab for that title, which closes itself once the sign-in is done.
  await tab.click('#google');
  await tab.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
  const { title, goal, keep } = bodies(tab, '/api/start')[1];
  assert.deepEqual({ title, goal, keep }, { title: 'noisefloor', goal: 'have', keep: false });
  await tab.go(`${origin()}/signin`);
  await tab.wait("document.querySelector('#stuck')?.hidden === true");
  assert.equal(await tab.eval(`JSON.parse(sessionStorage.getItem('${prefix}trip')).tab`), true);
});
