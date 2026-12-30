// What the tests of the account pages' scripts share: a local copy that serves pages built into a folder of its own,
// one Chrome, somebody signed in the quick way, the test's title and its mark, and what a test waits for. Importing it
// sets these up for the file, and looks after every tab: no error on a page, and no two calls of an account page at
// the same time.
import { after, afterEach, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as buildFront } from '../../../fronts/build.mjs';
import { build } from '../../build.mjs';
import { copyOf } from '../../copies.mjs';
import { startLocal } from '../../dev.mjs';
import { createBrowser, freePort, lookInto, signIn } from '../helpers.mjs';
import { PATIENCE, launch } from './chrome.mjs';

const { hintCookie: MARK, prefix } = copyOf('local');
export const TRIP = `${prefix}trip`;
export const GOAL = `${prefix}goal`;

// The accounts folder has a fronts folder beside it, as in the repository, where the store page is served from.
const root = mkdtempSync(path.join(tmpdir(), 'accounts-scripts-'));
export const folder = path.join(root, 'accounts');
let local;
let chrome;
let tabs = [];

// A browser asked to go to an address that answers "no content" stays on its page.
const nowhere = http.createServer((req, res) => res.writeHead(204).end());
/** What /api/start can answer so that the page stays where it is. */
export const stays = () => ({ status: 200, body: { url: `http://127.0.0.1:${nowhere.address().port}/`, id: 'x' } });

// The service's clock, which a test can move on.
let ahead = 0;
const now = () => Date.now() + ahead;
export const later = (ms) => { ahead += ms; };

export const running = () => local;
export const stored = lookInto(running, now);
export const origin = () => local.origin;

export let title; // the address of the test's title, once `ready` has been asked
export let store; // the address of the store page, once `storePage` has been asked
let built;
let copied; // the copy as the pages were built for this file's port

/**
 * The script for titles opens tabs on its copy's origin, which here has a port of its own: once the local copy is
 * there, the pages are built again for it. Asked for by each test, as a hook would not wait for that copy.
 */
export const ready = () => {
  built ??= (async () => {
    const { port } = new URL(origin());
    const host = (name) => `http://${name}.csarko.localhost:${port}`;
    copied = { ...copyOf('local'), origin: origin(), games: host('games'), films: host('films'), store: host('store') };
    await build(copied, pathToFileURL(`${folder}/`));
    cpSync(fileURLToPath(new URL('../site', import.meta.url)), path.join(folder, 'test', 'site'), { recursive: true });
    title = `${copied.games}/test/`;
  })();
  return built;
};

/** Builds the store page too, with its account.js at this file's port. */
export async function storePage() {
  await ready();
  if (store) return;
  await buildFront('store', copied, pathToFileURL(`${root}/fronts/`));
  store = `${copied.store}/`;
}

before(async () => {
  await build(copyOf('local'), pathToFileURL(`${folder}/`));
  // The wait before an answer about a code is not waited for here.
  local = await startLocal({ port: await freePort(), folder, now, pause: () => Promise.resolve() });
  chrome = await launch();
  await once(nowhere.listen(0, '127.0.0.1'), 'listening');
});
after(async () => {
  await chrome?.close();
  await local?.close();
  nowhere.closeAllConnections();
  nowhere.close();
  rmSync(root, { recursive: true, force: true });
});

beforeEach(async () => {
  await stored.empty();
  // So that the limit on how often a sign-in may start counts each test by itself.
  later(3_600_000);
});

afterEach(async () => {
  const opened = tabs;
  tabs = [];
  for (const tab of opened) {
    // What a title tells of itself waits for no answer, one note no more than the next.
    const calls = tab.calls.filter((call) => call.path !== '/api/note').sort((one, other) => one.from - other.from);
    // Each against the one before it of the same document. A page that is left cannot hold the calls of the next one
    // back: a kept account page that is come back to asks who is signed in, and then loads itself again.
    const last = new Map();
    const together = calls.filter((call) => {
      const before = last.get(call.document);
      last.set(call.document, call);
      return before && !(call.from >= (before.to ?? Infinity));
    });
    // The stand-ins for Google and Stripe have no icon, which is nothing of ours.
    assert.deepEqual(tab.problems.filter((each) => !/(google|checkout)\.csarko\.localhost:\d+\/favicon\.ico/.test(each)), []);
    const among = () => calls.map(({ path: called, from, to, page }) => `${called} ${from} to ${to}, on ${page}`);
    assert.deepEqual(together.map((call) => call.path), [], together.length
      ? `two calls at the same time, among:\n${among().join('\n')}` : '');
    await tab.close();
  }
});

// Run before a page's own scripts: a test can move the page's clock on with `window.ahead`.
const CLOCK = `window.ahead = 0;
const passed = performance.now.bind(performance);
performance.now = () => passed() + window.ahead;`;

/** Makes a wait of `ms` of the page's, or the time it gives a call, take `short` milliseconds instead. */
export const SHORT = (ms, short = ms / 50) => `{
  const later = window.setTimeout.bind(window);
  window.setTimeout = (run, wait, ...rest) => later(run, wait === ${ms} ? ${short} : wait, ...rest);
  const abortAfter = AbortSignal.timeout.bind(AbortSignal);
  AbortSignal.timeout = (wait) => abortAfter(wait === ${ms} ? ${short} : wait);
}`;

/** The cookies of `browser`, one of helpers.mjs's, are the tab's from here on. */
export async function give(tab, browser) {
  const cookie = { path: '/', secure: true, sameSite: 'Lax' };
  await tab.setCookies([
    { ...cookie, name: '__session', value: browser.cookie('__session'), url: local.origin, httpOnly: true },
    { ...cookie, name: MARK, value: browser.cookie(MARK), domain: '.csarko.localhost' },
  ]);
}

/** Somebody with an account, signed in, with the number of it. */
export async function member(person = 'Ada', { form, ...how } = {}) {
  const browser = createBrowser(local.origin);
  await signIn(browser, { person, form, ...how });
  const { body } = await browser.call('/api/me', {});
  return Object.assign(browser, { number: body.person.number, signedInAt: body.signedInAt });
}

/** A tab that a page has opened is looked after like every other. */
export const watch = (tab) => {
  tabs.push(tab);
  return tab;
};

/**
 * A tab of its own on a page of the local copy, or at a whole address. `as` is who is signed in there, `answers`
 * what its calls are answered with, by their paths. A wait of a second is short here, before a call is tried again
 * and while "Delete my account" is off, unless `patience` asks for the real one.
 */
export async function open(pathname, { as, answers = {}, first = '', patience = false, ...options } = {}) {
  const waits = patience ? first : `${SHORT(1_000)}\n${first}`;
  const tab = watch(await chrome.open('about:blank', { ...options, first: `${CLOCK}\n${waits}` }));
  if (as) await give(tab, as);
  for (const [call, how] of Object.entries(answers)) tab.answer(call, how);
  await tab.go(new URL(pathname, local.origin).href);
  return tab;
}

export const tabsOf = (tab) => chrome.tabs(tab);

/** An answer for the calls to one path by their number, counted from 1: every other one goes to the service. */
export const nth = (answers) => (call, number) => answers[number];
export const refused = (status, error, more = {}) => ({ status, body: { error, ...more } });

/** An answer that waits until `release` is called. */
export function onHold(answer) {
  let release;
  const holding = new Promise((done) => { release = done; });
  return { release, how: async () => { await holding; return answer; } };
}

export async function until(holds, what = String(holds)) {
  const end = Date.now() + PATIENCE;
  let held;
  // What the last look saw is what counts: a page that moves on may look otherwise a frame later.
  while (!(held = await holds()) && Date.now() < end) await delay(10);
  assert.ok(held, what);
}

/** The state of a page that is shown. */
export const VIEW = 'main [data-view]:not([hidden])';
/** Until what has begun to move on the page has ended. */
export const settled = (tab) => tab.wait(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(
  () => done(document.getAnimations().length === 0))))`);

/** Waits for what is expected, and then until the page stands still, as a person would. */
const waitFor = async (tab, expression) => {
  await tab.wait(expression);
  await settled(tab);
};

/** Until this state of the page is shown. */
export const shown = (tab, name) => waitFor(tab, `document.querySelector('${VIEW}')?.dataset.view === '${name}'`);
export const seenView = (tab) => tab.eval(`document.querySelector('${VIEW}')?.dataset.view ?? null`);

/** Until an element is there to be seen, or is not. */
export const visible = (tab, selector, is = true) => waitFor(
  tab, `Boolean(document.querySelector('${selector}')?.checkVisibility({ visibilityProperty: true })) === ${is}`,
);

/** Until this place says the sentence of this name and no other, or none. */
export const says = (tab, place, name = null) => waitFor(
  tab, `[...document.querySelectorAll('#${place} [data-say]:not([hidden])')].map((each) => each.dataset.say).join()
    === '${name ?? ''}'`,
);

export const at = (tab, expression) => tab.eval(`(() => ${expression})()`);
export const focused = (tab) => tab.eval('document.activeElement.id || document.activeElement.localName');
export const paths = (tab) => tab.calls.map((call) => call.path.slice('/api/'.length));
export const bodies = (tab, call) => tab.calls.filter((each) => each.path === call).map((each) => each.body);
export const noted = (tab) => tab.calls.filter((call) => call.path === '/api/note');
export const ticked = (tab, selector) => at(tab, `document.querySelector('${selector}').checked`);
export const address = (tab) => tab.eval('location.pathname + location.search + location.hash');
export const onPath = (tab, expected) => tab.wait(
  `location.pathname + location.search + location.hash === ${JSON.stringify(expected)}
    && document.readyState === 'complete'`,
);

/** On the stand-in for Google, presses the button of this person, `by` a click or a tap. */
export async function choose(tab, person = 'Ada', by = 'click') {
  await tab.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
  const theirs = `[...document.querySelectorAll('button')].find((each) => each.textContent === '${person}')`;
  await tab.eval(`${theirs}.id = 'them'`);
  await tab[by]('#them');
}

/** Presses "Delete my account" as one who has looked first: it is off for a second after every change around it. */
export async function pressDelete(tab) {
  await tab.wait("!document.querySelector('#delete-now').matches('[data-held]')");
  await tab.click('#delete-now');
}

export async function setCountry(tab, code) {
  await tab.eval(`(() => {
    const list = document.querySelector('#country');
    list.focus();
    list.value = '${code}';
    list.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

/** As if the person came back to the tab, and until the answer is there. */
export async function looked(tab) {
  const before = tab.calls.length;
  await lookAgain(tab);
  await until(() => tab.calls.length > before && tab.calls.at(-1).to !== null);
  await settled(tab);
}

/** As if the person came back to the tab, some seconds after the last answer. */
export async function lookAgain(tab, { seconds = 3, by = 'focus' } = {}) {
  await tab.eval(`window.ahead += ${seconds * 1000}; ${by === 'focus'
    ? "window.dispatchEvent(new Event('focus'))" : "document.dispatchEvent(new Event('visibilitychange'))"}`);
}

// Runs in the page: what the mark in a slot shows.
export function drawnAt(selector) {
  const button = document.querySelector(selector).firstElementChild.shadowRoot.querySelector('button');
  const drawings = [...button.querySelectorAll('svg')];
  const newest = drawings.at(-1);
  const letter = newest.querySelector('text')?.textContent;
  return {
    shows: letter ?? (newest.querySelector('mask') ? 'person' : 'outline'),
    name: button.getAttribute('aria-label'), title: button.title, drawings: drawings.length,
  };
}
export const drawn = (tab, selector = '#slot') => tab.eval(`(${drawnAt})('${selector}')`);
export const outline = { shows: 'outline', name: 'Sign in', title: 'Sign in', drawings: 1 };
export const circle = (shows) => ({ shows, name: 'Your account', title: 'Your account', drawings: 1 });

// Runs in the page: the menu of the mark in a slot, as it stands. `open` is that it is shown and is not on its
// way out, `lines` are its buttons by their words and their names for a screen reader, and `focus` the words of
// the one that has the keyboard.
export function menuAt(selector) {
  const root = document.querySelector(selector).firstElementChild.shadowRoot;
  const button = root.querySelector('button');
  const box = root.querySelector('[role="group"]');
  const lines = [...box.querySelectorAll('button')];
  return {
    open: box.checkVisibility({ visibilityProperty: true }) && !box.inert,
    expanded: button.getAttribute('aria-expanded'),
    says: box.querySelector('p')?.textContent ?? '',
    lines: lines.map((each) => [each.textContent, each.getAttribute('aria-label')]),
    focus: lines.find((each) => each === root.activeElement)?.textContent ?? null,
  };
}
export const menu = (tab, selector = '#slot') => tab.eval(`(${menuAt})('${selector}')`);
/** A line of the menu of the mark in a slot, by its place, for a click or a tap. */
export const line = (place = 1, selector = '#slot') => `${selector} >>> [role="group"] button:nth-of-type(${place})`;
/** Until that menu is open and has stopped moving, or is gone from the screen. */
export const opened = (tab, is = true, selector = '#slot') => waitFor(tab, is ? `(${menuAt})('${selector}').open
  && !document.querySelector('${selector}').firstElementChild.shadowRoot.querySelector('[role="group"]')
    .getAnimations().length` : `!(${menuAt})('${selector}').open && !document.querySelector('${selector}')
    .firstElementChild?.shadowRoot.querySelector('[role="group"]').checkVisibility()`);

/** Until the mark in a slot is this, with the drawing before it gone. */
export async function becomes(tab, expected, selector = '#slot', ms = 1_000) {
  await tab.wait(`JSON.stringify((${drawnAt})('${selector}')) === ${JSON.stringify(JSON.stringify(expected))}`, ms);
}

// ---- the window over a title --------------------------------------------------

export const DIALOG = "document.querySelector('cs-window')?.shadowRoot.querySelector('dialog')";

/** Until window.js has come, as it does once a title has asked what is owned: a press then opens the window. */
export const windowCame = (tab) => tab.wait(
  "performance.getEntriesByType('resource').some((each) => each.name.endsWith('/v1/window.js'))",
);

/** Until the window is there, with its frame shown and nothing of it moving. */
export async function standing(tab) {
  await tab.front();
  await tab.wait(`${DIALOG}?.open && ${DIALOG}.classList.contains('ready')
    && !${DIALOG}.getAnimations({ subtree: true }).length`);
}

/** Until this holds in the page of the window's frame. */
export const framed = (tab, expression) => until(() => tab.inFrame(expression).catch(() => false), expression);
export const showingIn = (tab, selector) => framed(tab, `Boolean(document.querySelector('${selector}')
  ?.checkVisibility({ visibilityProperty: true }))`);

/** Presses what is in the window's frame, once nothing in it moves. */
export async function pressIn(tab, selector, by = 'click') {
  await showingIn(tab, selector);
  await tab.front();
  await framed(tab, `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(
    () => done(document.getAnimations().length === 0))))`);
  await standing(tab);
  const [x, y] = await tab.inFrame(`(() => {
    const element = document.querySelector('${selector}');
    element.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const box = element.getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  })()`);
  const [left, top] = await tab.eval(`(() => {
    const box = ${DIALOG}.querySelector('iframe').getBoundingClientRect();
    return [box.x, box.y];
  })()`);
  await tab[by]({ x: left + x, y: top + y });
}
