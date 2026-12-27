// What the tests of the account pages' scripts share: a local copy that serves pages built into a folder of its own,
// one Chrome, somebody signed in the quick way, and what a test waits for. Importing it sets these up for the file,
// and looks after every tab: no error on a page, and no two calls of an account page at the same time.
import { after, afterEach, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build } from '../../build.mjs';
import { copyOf } from '../../copies.mjs';
import { startLocal } from '../../dev.mjs';
import { createBrowser, freePort, lookInto, signIn } from '../helpers.mjs';
import { PATIENCE, launch } from './chrome.mjs';

const { hintCookie: MARK, prefix } = copyOf('local');
export const TRIP = `${prefix}trip`;
export const GOAL = `${prefix}goal`;

export const folder = mkdtempSync(path.join(tmpdir(), 'accounts-scripts-'));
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

before(async () => {
  await build(copyOf('local'), pathToFileURL(`${folder}/`));
  local = await startLocal({ port: await freePort(), folder, now });
  chrome = await launch();
  await once(nowhere.listen(0, '127.0.0.1'), 'listening');
});
after(async () => {
  await chrome?.close();
  await local?.close();
  nowhere.closeAllConnections();
  nowhere.close();
  rmSync(folder, { recursive: true, force: true });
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
    const together = calls.filter((call, i) => i > 0 && !(call.from >= (calls[i - 1].to ?? Infinity)));
    // The stand-in for Google has no icon, which is nothing of ours.
    assert.deepEqual(tab.problems.filter((each) => !/google\.csarko\.localhost:\d+\/favicon\.ico/.test(each)), []);
    assert.deepEqual(together.map((call) => call.path), [], 'two calls at the same time');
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

/**
 * A tab of its own on a page of the local copy. `as` is who is signed in there, `answers` what its calls are
 * answered with, by their paths. A wait of a second is short here, before a call is tried again and while "Delete my
 * account" is off, unless `patience` asks for the real one.
 */
export async function open(pathname, { as, answers = {}, first = '', patience = false, ...options } = {}) {
  const waits = patience ? first : `${SHORT(1_000)}\n${first}`;
  const tab = await chrome.open('about:blank', { ...options, first: `${CLOCK}\n${waits}` });
  tabs.push(tab);
  if (as) await give(tab, as);
  for (const [call, how] of Object.entries(answers)) tab.answer(call, how);
  await tab.go(`${local.origin}${pathname}`);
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
  for (const end = Date.now() + PATIENCE; !(await holds()) && Date.now() < end;) await delay(10);
  assert.ok(await holds(), what);
}

const VIEW = 'main [data-view]:not([hidden])';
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
export const address = (tab) => tab.eval('location.pathname + location.search + location.hash');
export const onPath = (tab, expected) => tab.wait(
  `location.pathname + location.search + location.hash === ${JSON.stringify(expected)}
    && document.readyState === 'complete'`,
);

/** On the stand-in for Google, presses the button of this person. */
export async function choose(tab, person = 'Ada') {
  await tab.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
  const theirs = `[...document.querySelectorAll('button')].find((each) => each.textContent === '${person}')`;
  await tab.eval(`${theirs}.id = 'them'`);
  await tab.click('#them');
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
