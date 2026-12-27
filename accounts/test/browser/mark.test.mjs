// The mark in a real browser: what the script for titles draws on a title, and the circle in the bar of the account
// pages. The title is the test's own bare page in test/site/, on the games host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../../build.mjs';
import { copyOf } from '../../copies.mjs';
import {
  at, folder, give, member, onPath, open, origin, paths, says, settled, shown, tabsOf, until, visible,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const NAME = copyOf('local').hintCookie;

let title; // the address of the test's title
let built;

/**
 * The script for titles opens tabs on its copy's origin, which here has a port of its own: once the local copy is
 * there, the pages are built again for it. Asked for by each test, as a hook would not wait for that copy.
 */
const ready = () => {
  built ??= (async () => {
    const { port } = new URL(origin());
    const host = (name) => `http://${name}.csarko.localhost:${port}`;
    const copy = { ...copyOf('local'), origin: origin(), games: host('games'), films: host('films') };
    await build(copy, pathToFileURL(`${folder}/`));
    cpSync(fileURLToPath(new URL('../site', import.meta.url)), path.join(folder, 'test', 'site'), { recursive: true });
    title = `${copy.games}/test/`;
  })();
  return built;
};

const cookie = (value, name = NAME) => ({ name, value, domain: '.csarko.localhost', path: '/' });
const setMark = (tab, value, name) => tab.setCookies([cookie(value, name)]);

/** The test's title in a tab, with its mark drawn. `value` is what the cookie of the mark holds, if anything. */
async function titlePage(value, { name, ...options } = {}) {
  await ready();
  const tab = await open('/terms', options);
  if (value === undefined) await tab.eval(`document.cookie = '${NAME}=; Domain=csarko.localhost; Max-Age=0; Path=/'`);
  else await setMark(tab, value, name);
  await tab.go(title);
  await tab.wait('window.account !== undefined');
  return tab;
}

// Runs in the page: what the mark in a slot shows.
function drawnAt(selector) {
  const button = document.querySelector(selector).firstElementChild.shadowRoot.querySelector('button');
  const drawings = [...button.querySelectorAll('svg')];
  const newest = drawings.at(-1);
  const letter = newest.querySelector('text')?.textContent;
  return {
    shows: letter ?? (newest.querySelector('mask') ? 'person' : 'outline'),
    name: button.getAttribute('aria-label'), title: button.title, drawings: drawings.length,
  };
}
const drawn = (tab, selector = '#slot') => tab.eval(`(${drawnAt})('${selector}')`);
const outline = { shows: 'outline', name: 'Sign in', title: 'Sign in', drawings: 1 };
const circle = (shows) => ({ shows, name: 'Your account', title: 'Your account', drawings: 1 });

/** Until the mark in a slot is this, with the drawing before it gone. */
async function becomes(tab, expected, selector = '#slot', ms = 1_000) {
  await tab.wait(`JSON.stringify((${drawnAt})('${selector}')) === ${JSON.stringify(JSON.stringify(expected))}`, ms);
}

/** As if the person came back to the title. */
const back = (tab, by = 'focus') => tab.eval(by === 'focus'
  ? "window.dispatchEvent(new Event('focus'))" : "document.dispatchEvent(new Event('visibilitychange'))");

const BUTTON = "document.querySelector('#slot').firstElementChild.shadowRoot.querySelector('button')";

/** Until the button has the focus, reached with Tab. */
async function reach(tab) {
  await tab.press('Tab');
  assert.equal(await at(tab, `${BUTTON}.getRootNode().activeElement === ${BUTTON}`), true, 'Tab reaches the mark');
}

/** window.open says that it opened nothing, and notes what it was asked for. */
const noTab = (tab) => tab.eval(
  'window.asked = []; window.open = (...how) => { window.asked.push(how); return null; }',
);

test('a title gets an outline named "Sign in" without a mark of somebody, and with one a filled circle with the '
  + 'letter or a person, named "Your account"', LIMIT, async () => {
  for (const [value, expected] of [
    [undefined, outline], ['C.0.5', circle('C')], ['7.1.1798300000', circle('7')], ['-.0.5', circle('person')],
    ['_.0.5', outline], ['', outline], ['C', outline], ['C.2.5', outline], ['CC.0.5', outline], ['C.0.x', outline],
    ['C.0.', outline],
  ]) {
    const tab = await titlePage(value);
    assert.deepEqual(await drawn(tab), expected, String(value));
    assert.equal(await at(tab, "document.querySelector('#slot').children.length"), 1);
  }
  // The mark of another copy is not this one's.
  const tab = await titlePage('C.0.5', { name: copyOf('live').hintCookie });
  // The button sends no form, and the drawing says nothing beside the button's name.
  assert.deepEqual(await at(tab, `{
    const button = ${BUTTON};
    const svg = button.querySelector('svg');
    return [button.type, svg.getAttribute('aria-hidden'), svg.getAttribute('focusable')];
  }`), ['button', 'true', 'false']);
  assert.deepEqual(await drawn(tab), outline);
});

test('the circle is 28 px in a button of 44 px', LIMIT, async () => {
  for (const value of [undefined, 'C.0.5']) {
    const tab = await titlePage(value);
    await settled(tab);
    const sizes = await at(tab, `{
      const size = (element) => [element.getBoundingClientRect().width, element.getBoundingClientRect().height];
      const button = ${BUTTON};
      return [size(button.getRootNode().host), size(button), size(button.querySelector('svg'))];
    }`);
    assert.deepEqual(sizes, [[44, 44], [44, 44], [28, 28]], String(value));
  }
});

test("a title's own rules for elements leave the box of the mark as it is", LIMIT, async () => {
  const tab = await titlePage('C.0.5');
  await settled(tab);
  await tab.eval(`const style = document.createElement('style');
    style.textContent = '#slot > span { display: inline; width: 10px; height: 10px; margin: 4px; padding: 3px;'
      + ' border: 1px solid red; }';
    document.head.append(style);`);
  const boxes = await at(tab, `{
    const button = ${BUTTON};
    return [document.querySelector('#slot'), button.getRootNode().host, button]
      .map((each) => JSON.stringify(each.getBoundingClientRect()));
  }`);
  assert.deepEqual(boxes.slice(1), [boxes[0], boxes[0]]);
  // Inline, its box would still measure the same here, but would sit in the title's line of text.
  assert.equal(await at(tab, `getComputedStyle(${BUTTON}.getRootNode().host).display`), 'block');
});

test('Tab reaches the mark, which Enter and Space press; where no tab opens, the title stays', LIMIT, async () => {
  const tab = await titlePage(undefined);
  await noTab(tab);
  await reach(tab);
  assert.notEqual(await at(tab, `getComputedStyle(${BUTTON}.querySelector('svg')).outlineStyle`), 'none');
  await tab.press('Enter');
  await tab.press('Space');
  // It goes by the cookie as it is at the press, also where the drawing has not caught up.
  await setMark(tab, 'C.0.5');
  await tab.press('Enter');
  const signin = [`${origin()}/signin?title=dayhike`, '_blank'];
  assert.deepEqual(await at(tab, 'window.asked'), [signin, signin, [`${origin()}/?back=dayhike`, '_blank']]);
  assert.equal(await at(tab, 'location.href'), title);
  assert.equal((await tabsOf(tab)).length, 1);
});

test("the title's name is written so that an address can carry it", LIMIT, async () => {
  const tab = await titlePage(undefined);
  await noTab(tab);
  await tab.eval(`document.querySelector('#slot').replaceChildren();
    window.account.mark('a&b c', document.querySelector('#slot'))`);
  await tab.click('#slot');
  assert.deepEqual(await at(tab, 'window.asked'), [[`${origin()}/signin?title=a%26b%20c`, '_blank']]);
});

test('a click opens /signin in a new tab, and / for somebody signed in; the title stays where it is', LIMIT,
  async () => {
    const ada = await member();
    for (const [as, address] of [[null, '/signin?title=dayhike'], [ada, '/?back=dayhike']]) {
      const tab = await titlePage(undefined);
      if (as) {
        await give(tab, as);
        await back(tab);
        await becomes(tab, circle('A'));
      }
      await tab.click('#slot');
      await until(async () => (await tabsOf(tab)).length === 2, 'a second tab');
      const opened = (await tabsOf(tab)).find((each) => each !== tab);
      await onPath(opened, address);
      assert.equal(await at(opened, 'location.origin'), origin());
      assert.equal(await at(tab, 'location.href'), title);
      assert.deepEqual(opened.problems, []);
      await opened.close();
    }
  });

// Runs before the page's own scripts: what the page itself hears at its window, and what was cancelled on the way.
const LISTEN = `window.heard = []; window.all = [];
for (const type of ['click', 'pointerdown', 'mousedown', 'touchstart', 'touchend', 'keydown', 'keypress']) {
  addEventListener(type, (event) => window.heard.push(type.startsWith('key') ? type + ' ' + event.key : type));
  addEventListener(type, (event) => window.all.push(event), true);
}`;
const heard = (tab) => tab.eval('window.heard.splice(0)');

test('a press on the mark is not heard by the page, by mouse, touch, Enter or Space; other keys are', LIMIT,
  async () => {
    const tab = await titlePage(undefined, { first: LISTEN });
    await noTab(tab);
    await tab.click('#slot');
    assert.deepEqual(await heard(tab), [], 'mouse');
    await tab.tap('#slot');
    await until(() => at(tab, 'window.asked.length === 2'), 'the tap presses it');
    assert.deepEqual(await heard(tab), [], 'touch');
    await at(tab, `${BUTTON}.focus()`);
    await tab.press('Enter');
    await tab.press('Space');
    assert.deepEqual(await heard(tab), [], 'keys that press it');
    assert.equal(await at(tab, 'window.asked.length'), 4);
    await tab.press('Escape');
    assert.deepEqual(await heard(tab), ['keydown Escape']);
    await tab.press('A');
    assert.deepEqual(await heard(tab), ['keydown a', 'keypress a']);
    await tab.press('Tab');
    assert.deepEqual(await heard(tab), ['keydown Tab']);
    // Of all these the mark cancels only the start of a press with a pointer, so that the focus stays where it was.
    assert.deepEqual(
      await at(tab, 'window.all.filter((event) => event.defaultPrevented).map((event) => event.type)'),
      ['mousedown', 'pointerdown'],
    );
    // And the page does hear a press beside the mark.
    await tab.click('h1');
    assert.deepEqual(await heard(tab), ['pointerdown', 'mousedown', 'click']);
  });

test("after a click or a tap the mark does not keep the keyboard: the next Space or Enter is the title's", LIMIT,
  async () => {
    for (const by of ['click', 'tap']) {
      const tab = await titlePage(undefined, { first: LISTEN });
      await noTab(tab);
      await tab[by]('#slot');
      await until(() => at(tab, 'window.asked.length === 1'), by);
      await tab.press('Space');
      await tab.press('Enter');
      assert.equal(await at(tab, 'window.asked.length'), 1, by);
      assert.deepEqual(await heard(tab), ['keydown  ', 'keypress  ', 'keydown Enter', 'keypress Enter'], by);
    }
  });

// Runs in the page: a title that plays on a canvas, which has the keyboard and listens for keys on itself.
const CANVAS = `const canvas = document.createElement('canvas');
canvas.tabIndex = 0;
document.body.append(canvas);
canvas.focus();
window.keys = [];
canvas.addEventListener('keydown', (event) => window.keys.push(event.key));`;

test('a press with a pointer leaves the focus on the element of the title that had it', LIMIT, async () => {
  for (const [by, press, asked] of [
    ['a click', (tab) => tab.click('#slot'), 1],
    ['a tap', (tab) => tab.tap('#slot'), 1],
    // Held for long it presses nothing, and takes the focus no more than a tap does.
    ['a long press', (tab) => tab.tap('#slot', { ms: 1200 }), 0],
    ['a press that is dragged off the mark', (tab) => tab.click('#slot', undefined, { upOn: 'h1' }), 0],
    ['a right press', (tab) => tab.click('#slot', undefined, { button: 'right' }), 0],
  ]) {
    const tab = await titlePage(undefined);
    await noTab(tab);
    await tab.eval(CANVAS);
    await press(tab);
    await until(() => at(tab, `window.asked.length === ${asked}`), by);
    assert.equal(await at(tab, "document.activeElement.localName"), 'canvas', by);
    await tab.press('Space');
    assert.deepEqual([await at(tab, 'window.keys'), await at(tab, 'window.asked.length')], [[' '], asked], by);
  }
});

test('a title that cancels touches does not stop a tap on the mark', LIMIT, async () => {
  for (const type of ['touchstart', 'touchend']) {
    const tab = await titlePage(undefined);
    await noTab(tab);
    await tab.eval(`document.addEventListener('${type}', (event) => event.preventDefault(), { passive: false })`);
    await tab.tap('#slot');
    await until(() => at(tab, 'window.asked.length === 1'), type);
  }
});

test('nothing is drawn in a frame', LIMIT, async () => {
  const tab = await titlePage('C.0.5');
  await tab.eval(`const frame = document.createElement('iframe');
    frame.src = location.href;
    document.body.append(frame);`);
  await tab.wait("document.querySelector('iframe').contentWindow.account !== undefined");
  assert.equal(await at(tab, "document.querySelector('iframe').contentDocument.querySelector('#slot').children.length"),
    0);
});

test('nothing is drawn in an app built on Electron', LIMIT, async () => {
  const plain = await titlePage('C.0.5');
  const agent = await at(plain, 'navigator.userAgent');
  const tab = await titlePage('C.0.5', { userAgent: `${agent} Electron/31.0.0` });
  assert.equal(await at(tab, "document.querySelector('#slot').children.length"), 0);
});

test('mark twice on a slot draws once, again after the slot was emptied, and two slots both change', LIMIT,
  async () => {
    const tab = await titlePage(undefined);
    const call = "window.account.mark('dayhike', document.querySelector('#slot'))";
    await tab.eval(`window.first = document.querySelector('#slot').firstElementChild; ${call}; ${call}`);
    assert.equal(await at(tab, "document.querySelector('#slot').children.length"), 1);
    assert.equal(await at(tab, "document.querySelector('#slot').firstElementChild === window.first"), true);
    assert.deepEqual(await drawn(tab), outline);

    await tab.eval(`document.querySelector('#slot').replaceChildren(); ${call}`);
    assert.equal(await at(tab, "document.querySelector('#slot').children.length"), 1);
    assert.deepEqual(await drawn(tab), outline);

    await tab.eval(`const pause = document.createElement('div');
      pause.id = 'pause';
      document.body.append(pause);
      window.account.mark('dayhike', pause);`);
    assert.deepEqual(await drawn(tab, '#pause'), outline);
    await setMark(tab, 'C.0.5');
    await back(tab);
    await becomes(tab, circle('C'));
    await becomes(tab, circle('C'), '#pause');
  });

test('sign in in another tab and come back: the mark changes, and one drawing is left', LIMIT, async () => {
  const ada = await member();
  for (const by of ['focus', 'visibilitychange']) {
    const tab = await titlePage(undefined);
    assert.deepEqual(await drawn(tab), outline);
    await give(tab, ada);
    await back(tab, by);
    await becomes(tab, circle('A'));

    // Looking again at the same cookie draws nothing anew.
    await tab.eval(`window.same = ${BUTTON}.querySelector('svg')`);
    await back(tab, by);
    assert.equal(await at(tab, `${BUTTON}.querySelector('svg') === window.same`), true);
    assert.deepEqual(await drawn(tab), circle('A'));

    await tab.eval(`document.cookie = '${NAME}=; Domain=csarko.localhost; Max-Age=0; Path=/'`);
    await back(tab, by);
    await becomes(tab, outline);
  }
});

test('two drawings that stand in one place for a moment have masks of their own', LIMIT, async () => {
  const tab = await titlePage('C.0.5');
  await setMark(tab, 'D.0.6');
  const ids = await at(tab, `{
    window.dispatchEvent(new Event('focus'));
    return [...${BUTTON}.querySelectorAll('mask')].map((each) => each.id);
  }`);
  assert.equal(new Set(ids).size, 2, String(ids));
});

test('the drawing that goes is removed also where its fade is cut short', LIMIT, async () => {
  const tab = await titlePage(undefined);
  await setMark(tab, 'C.0.5');
  // A slot that is hidden while the fade runs cancels it.
  await at(tab, `{
    window.dispatchEvent(new Event('focus'));
    document.querySelector('#slot').style.display = 'none';
  }`);
  await becomes(tab, circle('C'));
});

// Runs before the page's own scripts: counts how often anything that is held weakly is looked up.
const LOOKUPS = `window.lookups = 0;
const deref = WeakRef.prototype.deref;
WeakRef.prototype.deref = function () { window.lookups += 1; return deref.call(this); };`;

test('a mark whose slot the title has dropped is not kept in memory, nor looked at again', LIMIT, async () => {
  const tab = await titlePage('C.0.5', { first: LOOKUPS });
  await tab.eval(`window.gone = 0;
    window.dropped = new FinalizationRegistry(() => { window.gone += 1; });
    for (let i = 0; i < 20; i += 1) {
      const pause = document.createElement('div');
      window.account.mark('dayhike', pause);
      window.dropped.register(pause.firstElementChild);
    }`);
  await until(async () => {
    await tab.collect();
    return at(tab, 'window.gone === 20');
  }, 'the dropped marks are collected');
  await back(tab);
  await tab.eval('window.lookups = 0');
  await back(tab);
  // The mark in #slot is the only one left.
  assert.equal(await at(tab, 'window.lookups'), 1);
});

test('a browser that holds nothing weakly gets the mark too, and it changes with the cookie', LIMIT, async () => {
  const tab = await titlePage(undefined, { first: 'delete window.WeakRef;' });
  assert.deepEqual(await drawn(tab), outline);
  await setMark(tab, 'C.0.5');
  await back(tab);
  await becomes(tab, circle('C'));
});

// Runs in the page: how the mark looks, as the page around it could change it.
function looks() {
  const button = document.querySelector('#slot').firstElementChild.shadowRoot.querySelector('button');
  const text = button.querySelector('text');
  const of = (element) => getComputedStyle(element);
  const { x, y, width, height } = text.getBBox();
  return {
    letter: [of(text).fontFamily, of(text).letterSpacing, of(text).textTransform, x, y, width, height],
    ink: of(button.querySelector('mask + circle')).fill,
    ground: of(button.querySelector('.ground')).fill,
  };
}

test("the title's lettering stays out of the mark, and its colour and hiding come in", LIMIT, async () => {
  const tab = await titlePage('C.0.5');
  const before = await tab.eval(`(${looks})()`);
  assert.deepEqual([before.ink, before.ground], ['rgb(216, 219, 230)', 'none']);
  // The letter is not the browser's own serif, and a long press selects and zooms nothing.
  assert.equal(before.letter[0], 'system-ui, sans-serif');
  assert.deepEqual(await at(tab, `{
    const { userSelect, touchAction, webkitTapHighlightColor } = getComputedStyle(${BUTTON});
    return [userSelect, touchAction, webkitTapHighlightColor];
  }`), ['none', 'manipulation', 'rgba(0, 0, 0, 0)']);
  await tab.eval(`const style = document.createElement('style');
    style.textContent = 'body { color: rgb(255, 0, 0); text-transform: lowercase; letter-spacing: 9px;'
      + ' font: italic 700 30px/3 "Courier New", monospace; }'
      + ' button, svg, text, circle { fill: rgb(1, 2, 3); font-family: fantasy; }';
    document.head.append(style);`);
  assert.deepEqual(await tab.eval(`(${looks})()`), { ...before, ink: 'rgb(255, 0, 0)' });

  await tab.eval(`const slot = document.querySelector('#slot');
    slot.style.setProperty('--acct-ink', 'rgb(0, 128, 0)');
    slot.style.setProperty('--acct-ground', 'rgb(0, 0, 255)');`);
  assert.deepEqual(await tab.eval(`(${looks})()`), { ...before, ink: 'rgb(0, 128, 0)', ground: 'rgb(0, 0, 255)' });

  const pressable = () => at(tab, `{
    const slot = document.querySelector('#slot');
    const box = slot.getBoundingClientRect();
    return [${BUTTON}.checkVisibility({ visibilityProperty: true }),
      slot.contains(document.elementFromPoint(box.x + 22, box.y + 22))];
  }`);
  assert.deepEqual(await pressable(), [true, true]);
  await tab.eval("document.querySelector('#slot').style.visibility = 'hidden'");
  assert.deepEqual(await pressable(), [false, false]);
  await tab.eval("document.querySelector('#slot').style.cssText = 'pointer-events: none'");
  assert.deepEqual(await pressable(), [true, false]);
});

test('a browser without style sheets made by script gets the same look from a style element', LIMIT, async () => {
  const tab = await titlePage('C.0.5', { first: 'window.CSSStyleSheet = class { constructor() { throw new '
    + "TypeError('Illegal constructor'); } };" });
  await settled(tab);
  assert.deepEqual(await at(tab, `{
    const button = ${BUTTON};
    return [button.getRootNode().querySelectorAll('style').length, button.getBoundingClientRect().width,
      button.querySelector('svg').getBoundingClientRect().width, getComputedStyle(button).cursor];
  }`), [1, 44, 28, 'pointer']);
});

test('under reduced motion nothing fades, the drawing that goes included', LIMIT, async () => {
  for (const [reducedMotion, times] of [[false, ['0.15s', '0.2s']], [true, ['0s', '0s']]]) {
    const tab = await titlePage(undefined, { reducedMotion });
    await setMark(tab, 'C.0.5');
    assert.deepEqual(await at(tab, `{
      window.dispatchEvent(new Event('focus'));
      return [...${BUTTON}.querySelectorAll('svg')].map((each) => getComputedStyle(each).animationDuration);
    }`), times, `reduced motion ${reducedMotion}`);
    await becomes(tab, circle('C'));
  }
});

/** What the page has asked for, by address. */
const loaded = (tab) => at(tab, "performance.getEntriesByType('resource').map((each) => each.name)");

test('drawing the mark asks for nothing but the script, and stores nothing', LIMIT, async () => {
  for (const value of [undefined, 'C.0.5']) {
    const tab = await titlePage(value);
    await back(tab);
    await setMark(tab, 'D.0.6');
    await back(tab);
    await becomes(tab, circle('D'));
    assert.deepEqual(await loaded(tab), [`${origin()}/v1/account.js`]);
    assert.deepEqual(tab.calls, []);
    assert.deepEqual(await at(tab, '[localStorage.length, sessionStorage.length, document.cookie]'),
      [0, 0, `${NAME}=D.0.6`]);
  }
});

// ---- the account pages -------------------------------------------------------

const PAGES = ['/', '/signin', '/terms', '/nowhere'];

/** A tab on an account page with this mark, or with somebody signed in. */
async function accountPageAt(pathname, { value, as, ...options } = {}) {
  await ready();
  const tab = await open('/privacy', { as, ...options });
  if (value !== undefined) await setMark(tab, value);
  await tab.go(`${origin()}${pathname}`);
  if (pathname === '/') await tab.wait("!document.querySelector('[data-view=\"loading\"]:not([hidden])')");
  // A missing address is answered with 404, which the browser says in its console.
  if (pathname === '/nowhere') {
    tab.problems.splice(0, Infinity, ...tab.problems.filter((each) => !/status of 404.*\/nowhere/.test(each)));
  }
  return tab;
}

const bar = (tab) => at(tab, `{
  const me = document.querySelector('#me');
  return {
    seen: me.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
    letter: me.querySelector('text')?.textContent ?? null,
    drawings: me.querySelectorAll('svg').length,
    href: me.getAttribute('href'), name: me.getAttribute('aria-label'), width: me.getBoundingClientRect().width,
  };
}`);
const inBar = { seen: true, letter: 'C', drawings: 1, href: '/', name: 'Your account', width: 44 };
const notInBar = { seen: false, letter: null, drawings: 0, href: '/', name: 'Your account', width: 44 };

test('an account page has the filled circle in its bar, leading to /, where somebody is signed in', LIMIT, async () => {
  const cleo = await member('Cleo');
  for (const pathname of PAGES) {
    for (const [what, how, expected] of [
      ['signed in', { as: cleo }, inBar], ['no mark', {}, notInBar], ['paying', { value: '_.0.5' }, notInBar],
    ]) {
      const tab = await accountPageAt(pathname, how);
      // At /, somebody with the mark of nobody is asked about, and the answer takes the mark away.
      await settled(tab);
      assert.deepEqual(await bar(tab), expected, `${pathname}, ${what}`);
      assert.ok((await loaded(tab)).every((each) => !each.endsWith('/v1/account.js')), pathname);
      }
  }
});

test('a page that is only read draws the circle from the cookie, and again when it is looked at', LIMIT, async () => {
  for (const [value, expected] of [
    ['C.0.5', inBar], ['-.0.5', { ...inBar, letter: null }], ['C.0.x', notInBar],
  ]) {
    const tab = await accountPageAt('/terms', { value });
    await settled(tab);
    assert.deepEqual(await bar(tab), expected, value);
  }
  for (const by of ['focus', 'visibilitychange']) {
    const tab = await accountPageAt('/terms');
    await setMark(tab, 'C.0.5');
    await back(tab, by);
    await visible(tab, '#me');
    assert.deepEqual(await bar(tab), inBar, by);
    // Looking again at the same cookie draws nothing anew.
    await tab.eval("window.same = document.querySelector('#me svg')");
    await back(tab, by);
    assert.equal(await at(tab, "document.querySelector('#me').lastElementChild === window.same"), true, by);
    // Where nobody is signed in any more it fades out with its letter in it.
    await tab.eval(`document.cookie = '${NAME}=; Domain=csarko.localhost; Max-Age=0; Path=/'`);
    await back(tab, by);
    await visible(tab, '#me', false);
    assert.deepEqual(await bar(tab), { ...inBar, seen: false }, by);
  }
});

test('where the cookie comes to have another letter, one drawing with it is left', LIMIT, async () => {
  const tab = await accountPageAt('/terms', { value: 'C.0.5' });
  await visible(tab, '#me');
  await setMark(tab, 'D.0.6');
  await back(tab);
  await settled(tab);
  assert.deepEqual(await bar(tab), { ...inBar, letter: 'D' });
});

test('the circle eases in and out: right after it comes, and right after it goes, something of it is moving', LIMIT,
  async () => {
    const tab = await accountPageAt('/terms');
    await settled(tab);
    // Asked in the same turn as the look at the cookie, so that nothing can have ended yet.
    const moving = () => at(tab, `{
      window.dispatchEvent(new Event('focus'));
      return document.querySelector('#me').getAnimations({ subtree: true }).length > 0;
    }`);
    await setMark(tab, 'C.0.5');
    assert.equal(await moving(), true, 'as it comes');
    await settled(tab);
    assert.deepEqual(await bar(tab), inBar);
    await tab.eval(`document.cookie = '${NAME}=; Domain=csarko.localhost; Max-Age=0; Path=/'`);
    assert.equal(await moving(), true, 'as it goes');
  });

test('the ring of the keyboard is round at the circle', LIMIT, async () => {
  const tab = await accountPageAt('/terms', { value: 'C.0.5' });
  await visible(tab, '#me');
  // The skip link, the name and then the circle.
  for (let press = 0; press < 3; press += 1) await tab.press('Tab');
  assert.deepEqual(await at(tab, `{
    const { outlineStyle, borderRadius } = getComputedStyle(document.activeElement);
    return [document.activeElement.id, outlineStyle, borderRadius];
  }`), ['me', 'solid', '50%']);
});

test('after "Sign out" the circle is gone', LIMIT, async () => {
  const cleo = await member('Cleo');
  const tab = await accountPageAt('/', { as: cleo });
  await shown(tab, 'account');
  assert.deepEqual(await bar(tab), inBar);
  await tab.click('#out');
  await shown(tab, 'out');
  await visible(tab, '#me', false);
});

test('the bar and the page below it have the same places with and without the circle', LIMIT, async () => {
  const places = (tab) => at(tab, `[...document.querySelectorAll('.app-bar, .app-name, main h1, footer')]
    .filter((each) => each.checkVisibility()).map((each) => JSON.stringify(each.getBoundingClientRect()))`);
  for (const width of [320, 1280]) {
    for (const pathname of ['/signin', '/terms', '/nowhere']) {
      const without = await accountPageAt(pathname, { width });
      const withIt = await accountPageAt(pathname, { width, value: 'C.0.5' });
      await settled(without);
      await settled(withIt);
      assert.equal((await bar(withIt)).seen, true);
      // The line that offers the account stands on /signin only where somebody is signed in.
      if (pathname === '/signin') await withIt.eval("document.querySelector('#here').hidden = true");
      assert.deepEqual(await places(withIt), await places(without), `${pathname} at ${width} px`);
      assert.equal(await at(withIt, 'document.documentElement.scrollWidth'), width, pathname);
    }
  }
});

test('the mark of a browser that is paying brings no offer on /signin and no look at a late answer', LIMIT,
  async () => {
    const tab = await accountPageAt('/signin?why=late', { value: '_.0.5' });
    await visible(tab, '#ready');
    await says(tab, 'why', 'late');
    await visible(tab, '#here', false);
    assert.deepEqual(tab.calls, []);
    // At / the service is asked for whoever has any mark.
    await tab.go(`${origin()}/`);
    await shown(tab, 'ended');
    assert.equal(paths(tab)[0], 'me');
  });
