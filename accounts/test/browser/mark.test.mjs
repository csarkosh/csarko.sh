// The mark in a real browser: what the script for titles draws on a title, and the circle in the bar of the account
// pages. And what that script tells the activity record. The title is the test's own bare page in test/site/, on the
// games host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { copyOf } from '../../copies.mjs';
import {
  SHORT, at, becomes, circle, drawn, drawnAt, folder, give, later, line, member, menu, menuAt, noted, onHold, onPath,
  open, opened, origin, outline, paths, ready, says, settled, shown, stored, tabsOf, title, until, visible,
} from './account.mjs';
import { PLACES, launch } from './chrome.mjs';

const LIMIT = { timeout: 120_000 };
const NAME = copyOf('local').hintCookie;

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
const NOTED = 'window.asked = []; window.open = (...how) => { window.asked.push(how); return null; }';
// A browser without modal dialogs has no window over the title: the menu's line opens a tab there.
const NO_DIALOG = 'delete HTMLDialogElement.prototype.showModal;';
/** Such a browser, which notes the tabs that it is asked for and opens none. */
const noTab = (tab) => tab.eval(`${NO_DIALOG} ${NOTED}`);
/** Until the menu's line no longer says that a tab opens: the window has come. */
const windowCame = (tab) => until(async () => (await menu(tab)).lines[0][1] === null, 'the window has come');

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

test('Tab reaches the mark, whose menu Enter and Space open and press; where no tab opens, the title stays', LIMIT,
  async () => {
    const tab = await titlePage(undefined);
    await noTab(tab);
    await reach(tab);
    assert.notEqual(await at(tab, `getComputedStyle(${BUTTON}.querySelector('svg')).outlineStyle`), 'none');
    for (const key of ['Enter', 'Space']) {
      await tab.press(key);
      await opened(tab);
      assert.equal((await menu(tab)).focus, 'Sign in', key);
      await tab.press(key);
      await opened(tab, false);
      const back = await at(tab, `${BUTTON}.getRootNode().activeElement === ${BUTTON}`);
      assert.equal(back, true, `back to the mark, ${key}`);
    }
    // It goes by the cookie as it is at the press, also where the drawing has not caught up.
    await setMark(tab, 'C.0.5');
    await tab.press('Enter');
    await opened(tab);
    assert.equal((await menu(tab)).focus, 'View profile');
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
  await opened(tab);
  await tab.click(line());
  assert.deepEqual(await at(tab, 'window.asked'), [[`${origin()}/signin?title=a%26b%20c`, '_blank']]);
});

test("the menu's first line opens /signin in the window over the title, and / for somebody signed in, or each in a "
  + 'new tab in a browser that cannot show the window; either way it closes the menu and the title stays where it is',
LIMIT, async () => {
  const ada = await member();
  for (const [first, as, address] of [
    ['', null, '/w/signin?at=games&title=dayhike'], ['', ada, '/w?at=games&back=dayhike'],
    [NO_DIALOG, null, '/signin?title=dayhike'], [NO_DIALOG, ada, '/?back=dayhike'],
  ]) {
    const tab = await titlePage(undefined, { first });
    if (as) {
      await give(tab, as);
      await back(tab);
      await becomes(tab, circle('A'));
    }
    await tab.click('#slot');
    await opened(tab);
    assert.equal((await tabsOf(tab)).length, 1, 'the circle itself opens no tab');
    if (!first) await windowCame(tab);
    // A line that opens a tab has an arrow after it.
    assert.equal(await at(tab, `getComputedStyle(${BUTTON}.getRootNode().querySelector('[role="group"] button'),
      '::after').content`), first ? '"\u2197\ufe0e"' : 'none');
    if (first) {
      await tab.click(line());
      await until(async () => (await tabsOf(tab)).length === 2, 'a second tab');
      const there = (await tabsOf(tab)).find((each) => each !== tab);
      await onPath(there, address);
      assert.equal(await at(there, 'location.origin'), origin());
      assert.deepEqual(there.problems, []);
      await there.close();
      await tab.front();
    } else {
      await tab.click(line());
      await tab.wait(`document.querySelector('cs-window')?.shadowRoot.querySelector('iframe').src
        === '${origin()}${address}'`);
      assert.equal((await tabsOf(tab)).length, 1, address);
    }
    assert.equal(await at(tab, 'location.href'), title);
    await opened(tab, false);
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
    for (const by of ['click', 'tap']) {
      await tab[by]('#slot');
      await opened(tab);
      // On the circle's place, which the menu's layer covers.
      await tab[by]('#slot');
      await opened(tab, false);
      assert.deepEqual(await heard(tab), [], by);
    }
    // Of all these only the start of a press with a pointer is cancelled, so that the focus stays where it was.
    assert.deepEqual(
      await at(tab, 'window.all.filter((event) => event.defaultPrevented).map((event) => event.type)'),
      ['mousedown', 'mousedown', 'pointerdown', 'pointerdown'],
    );
    await at(tab, `${BUTTON}.focus()`);
    for (const key of ['Enter', 'Space']) {
      await tab.press(key);
      await opened(tab);
      await tab.press('Escape');
      await opened(tab, false);
    }
    assert.deepEqual(await heard(tab), [], 'keys that open and close the menu');
    await tab.press('Escape');
    assert.deepEqual(await heard(tab), ['keydown Escape']);
    await tab.press('A');
    assert.deepEqual(await heard(tab), ['keydown a', 'keypress a']);
    await tab.press('Tab');
    assert.deepEqual(await heard(tab), ['keydown Tab']);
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
      await opened(tab);
      await tab.press('Space');
      await tab.press('Enter');
      assert.deepEqual([await at(tab, 'window.asked.length'), (await menu(tab)).focus], [0, null], by);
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
  for (const [by, press, opens] of [
    ['a click', (tab) => tab.click('#slot'), true],
    ['a tap', (tab) => tab.tap('#slot'), true],
    // Held for long it presses nothing, and takes the focus no more than a tap does.
    ['a long press', (tab) => tab.tap('#slot', { ms: 1200 }), false],
    ['a press that is dragged off the mark', (tab) => tab.click('#slot', undefined, { upOn: 'h1' }), false],
    ['a right press', (tab) => tab.click('#slot', undefined, { button: 'right' }), false],
  ]) {
    const tab = await titlePage(undefined);
    await tab.eval(CANVAS);
    await press(tab);
    await opened(tab, opens);
    assert.equal(await at(tab, "document.activeElement.localName"), 'canvas', by);
    await tab.press('Space');
    assert.deepEqual([await at(tab, 'window.keys'), (await menu(tab)).open], [[' '], opens], by);
  }
});

test('a title that cancels touches does not stop a tap on the mark', LIMIT, async () => {
  for (const type of ['touchstart', 'touchend']) {
    const tab = await titlePage(undefined);
    await noTab(tab);
    await tab.eval(`document.addEventListener('${type}', (event) => event.preventDefault(), { passive: false })`);
    await tab.tap('#slot');
    await opened(tab);
    await tab.tap(line());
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

// ---- the activity record -----------------------------------------------------

const RECORD = { form: { record: true } }; // signs up in the US with the record on
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  + 'Version/18.6 Mobile/15E148 Safari/604.1';

// Runs before the page's own scripts, in its frames too: keeps what a page sends off as it goes, and lets a test
// say that the page is not seen.
const WATCHED = `window.beacons = [];
const send = navigator.sendBeacon.bind(navigator);
navigator.sendBeacon = (address, text) => {
  window.beacons.push([address, JSON.parse(text)]);
  return send(address, text);
};
window.unseen = false;
Object.defineProperty(Document.prototype, 'visibilityState', {
  configurable: true, get: () => (window.unseen ? 'hidden' : 'visible'),
});`;

/** The test's title in a tab of `as`, or of nobody, with `value` in the cookie of the mark where one is given. */
async function playing({ as, value, first = '', ...options } = {}) {
  await ready();
  const tab = await open('/terms', { as, first: `${WATCHED}\n${first}`, ...options });
  if (value !== undefined) await setMark(tab, value);
  await tab.go(title);
  await tab.wait('window.account !== undefined');
  return tab;
}

const sent = (tab) => tab.eval('window.beacons.map(([, body]) => body)');
const kinds = async (tab) => (await sent(tab)).map((body) => body.kind);
/** Until `count` notes have been answered, with no other sent. */
async function answered(tab, count) {
  await until(() => noted(tab).length >= count && noted(tab).every((call) => call.to !== null), `${count} notes`);
  assert.equal((await sent(tab)).length, count);
}
const pass = (tab, minutes) => tab.eval(`window.ahead += ${minutes * 60_000}`);
/** As if the page were put away, or looked at again. */
const see = (tab, seen = true) => tab.eval(
  `window.unseen = ${!seen}; document.dispatchEvent(new Event('visibilitychange'))`,
);
const rowsOf = async (who, kind = 'open') => (await stored.rows('activity'))
  .filter((row) => row.person === who.number && row.kind === kind);
const minutesOf = async (who) => (await rowsOf(who)).map((row) => row.minutes);
/** Puts a second slot on the page and gives it to `mark` for this title. */
const anotherSlot = (tab, name) => tab.eval(`window.account.mark('${name}',
  document.body.appendChild(document.createElement('div')))`);

test('somebody with the record on has an open row for the title, and on it the minutes that the page was seen',
  LIMIT, async () => {
    const ada = await member('Ada', RECORD);
    const tab = await playing({ as: ada, userAgent: IPHONE });
    await answered(tab, 1);
    const [row] = await rowsOf(ada);
    assert.deepEqual(
      [row.title, row.minutes, row.device, row.system, row.browser], ['dayhike', 0, 'phone', 'iOS', 'Safari'],
    );
    const [[address, told]] = await tab.eval('window.beacons');
    assert.equal(address, `${origin()}/api/note`);
    assert.match(told.visit, /^[A-Za-z0-9_-]{22}$/);
    assert.deepEqual(told, { title: 'dayhike', kind: 'open', visit: told.visit });

    await pass(tab, 5);
    await see(tab, false);
    await answered(tab, 2);
    assert.deepEqual((await sent(tab))[1], { title: 'dayhike', kind: 'minutes', minutes: 5, visit: told.visit });
    assert.deepEqual(await rowsOf(ada), [{ ...row, minutes: 5 }]);
    // While it is put away no time counts.
    await pass(tab, 30);
    await see(tab);
    await pass(tab, 2);
    await see(tab, false);
    await answered(tab, 3);
    assert.deepEqual(await rowsOf(ada), [{ ...row, minutes: 7 }]);
    // Nothing new to tell.
    await see(tab, false);
    await see(tab);
    await see(tab, false);
    assert.equal((await sent(tab)).length, 3);
  });

test('minutes are whole and rounded to the nearest, a day at the most, and a page that was never seen has none',
  LIMIT, async () => {
    const ada = await member('Ada', RECORD);
    const tab = await playing({ as: ada, first: 'window.unseen = true;' });
    await answered(tab, 1);
    await pass(tab, 10);
    await see(tab);
    await pass(tab, 0.4);
    await see(tab, false);
    assert.deepEqual(await kinds(tab), ['open']);
    await see(tab);
    await pass(tab, 0.2);
    await see(tab, false);
    await answered(tab, 2);
    assert.deepEqual(await minutesOf(ada), [1]);
    await see(tab);
    await pass(tab, 3000);
    await see(tab, false);
    await answered(tab, 3);
    assert.deepEqual(await minutesOf(ada), [1440]);
  });

test('a page that is left tells its minutes, and they reach the record after it has gone', LIMIT, async () => {
  const ada = await member('Ada', RECORD);
  const tab = await playing({ as: ada });
  await answered(tab, 1);
  await pass(tab, 3);
  await tab.go(`${origin()}/terms`);
  await until(async () => (await minutesOf(ada))[0] === 3, 'the minutes of the page that was left');
});

test('pagehide tells the minutes of a page that still counts as seen, and stops the time', LIMIT, async () => {
  const ada = await member('Ada', RECORD);
  const tab = await playing({ as: ada });
  await answered(tab, 1);
  await pass(tab, 3);
  await tab.eval("window.dispatchEvent(new Event('pagehide'))");
  await answered(tab, 2);
  assert.deepEqual(await minutesOf(ada), [3]);
  // Kept by the browser for a way back, it may stay long before anybody sees it again.
  await pass(tab, 40);
  await see(tab);
  await pass(tab, 1);
  await see(tab, false);
  await answered(tab, 3);
  assert.deepEqual(await minutesOf(ada), [4]);
});

test('note stores a row for a chapter and one for the end, and none for a chapter that there is not', LIMIT,
  async () => {
    const ada = await member('Ada', RECORD);
    const tab = await playing({ as: ada });
    await answered(tab, 1);
    for (const [i, chapter] of ["'one'", "'finished'", "'three'", 'undefined'].entries()) {
      assert.equal(await at(tab, `window.account.note('sample', ${chapter}) === undefined`), true);
      await answered(tab, i + 2);
    }
    // What cannot be written down is not sent, and does not come back to the title.
    assert.equal(await at(tab, "window.account.note('sample', 1n) === undefined"), true);
    assert.equal((await sent(tab)).length, 5);
    assert.deepEqual(noted(tab).map((call) => call.status), [204, 204, 204, 400, 400]);
    assert.deepEqual(
      (await stored.rows('activity')).filter((row) => row.title === 'sample')
        .map((row) => `${row.kind} ${row.chapter}`).sort(),
      ['chapter one', 'finished null'],
    );
  });

test('with the record off, with nobody signed in, while a browser pays for the first time and in Electron no note '
  + 'is sent', LIMIT, async () => {
  for (const [what, how] of [
    ['the record is off', { value: 'C.0.5' }], ['nobody', {}], ['paying', { value: '_.1.5' }],
    ['Electron', { value: 'C.1.5', userAgent: `${IPHONE} Electron/31.0.0` }],
  ]) {
    const tab = await playing(how);
    await anotherSlot(tab, 'dayhike');
    await tab.eval("window.account.note('sample', 'one'); window.account.note('sample', 'finished')");
    await pass(tab, 60);
    await see(tab, false);
    await back(tab);
    assert.deepEqual([await sent(tab), noted(tab)], [[], []], what);
  }
});

test('in a frame no note is sent', LIMIT, async () => {
  const tab = await playing({ value: 'C.0.5' });
  await tab.eval(`const frame = document.createElement('iframe');
    frame.src = location.href;
    document.body.append(frame);`);
  await tab.wait('frames[0].account !== undefined');
  await setMark(tab, 'C.1.5');
  assert.deepEqual(await at(tab, `{
    const inside = frames[0];
    inside.account.mark('dayhike', inside.document.body.appendChild(inside.document.createElement('div')));
    inside.account.note('sample', 'one');
    inside.dispatchEvent(new inside.Event('focus'));
    inside.ahead += 3600000;
    inside.unseen = true;
    inside.document.dispatchEvent(new inside.Event('visibilitychange'));
    return inside.beacons;
  }`), []);
  assert.deepEqual(noted(tab), []);
});

// A front page whose rule has Chrome build the title ahead, and which goes there once the test has put a file "go"
// beside it.
const FRONT = `<!DOCTYPE html><meta charset="utf-8"><link rel="icon" href="data:,">
<script type="speculationrules">
{"prerender":[{"source":"list","urls":["/test/built.html"],"eagerness":"immediate"}]}
</script>
<script>
  const rest = () => new Promise((done) => { setTimeout(done, 100); });
  (async () => {
    while (!(await fetch('go', { cache: 'no-store' })).ok) await rest();
    location.href = '/test/built.html';
  })();
</script>`;

// The title, with a clock that it moves on itself: half an hour passes while it is only built, and 2 minutes after
// somebody has come. It says in a cookie that it has been built, as nothing can ask it.
const aheadTitle = (accounts) => `<!DOCTYPE html><meta charset="utf-8"><link rel="icon" href="data:,">
<div id="slot"></div>
<script type="module">
  let ahead = 0;
  const passed = performance.now.bind(performance);
  performance.now = () => passed() + ahead;
  const account = await import('${accounts}/v1/account.js');
  account.mark('dayhike', document.querySelector('#slot'));
  account.note('sample', 'one');
  if (document.prerendering) {
    document.addEventListener('prerenderingchange', () => {
      ahead += 2 * 60_000;
      dispatchEvent(new Event('pagehide'));
    });
    ahead += 30 * 60_000;
    document.cookie = 'built=1; Path=/';
  }
</script>`;

test('a title that Chrome only builds ahead leaves no row, also when it calls note; once visited it has one open '
  + 'row from then, whose minutes count from then, and the chapter that it noted', LIMIT, async (t) => {
  const ada = await member('Ada', RECORD);
  await ready();
  const site = path.join(folder, 'test', 'site');
  writeFileSync(path.join(site, 'ahead.html'), FRONT);
  writeFileSync(path.join(site, 'built.html'), aheadTitle(origin()));
  const chrome = await launch(PLACES, { attach: false });
  t.after(() => chrome.close());
  const secure = { path: '/', secure: true, sameSite: 'Lax' };
  await chrome.open(title.replace(/test\/$/, 'test/ahead.html'), [
    { ...secure, name: '__session', value: ada.cookie('__session'), url: origin(), httpOnly: true },
    { ...secure, name: NAME, value: ada.cookie(NAME), domain: '.csarko.localhost' },
  ]);
  await until(async () => (await chrome.cookies()).some((each) => each.name === 'built'), 'the title is built ahead');
  // What it sent while it was built would be there by now.
  await delay(1_000);
  const rows = async () => (await stored.rows('activity')).filter((row) => row.kind !== 'signin');
  assert.deepEqual(await rows(), []);

  // The service's clock moves on by the half hour too, so the row can be told from one of the time it was built.
  const [{ at: signedIn }] = await stored.rows('activity');
  later(30 * 60_000);
  writeFileSync(path.join(site, 'go'), '');
  const opened = async () => (await rows()).find((row) => row.kind === 'open');
  await until(async () => (await opened())?.minutes === 2, 'the visit and its 2 minutes');
  await until(async () => (await rows()).length === 2, 'the chapter, told at the visit');
  const all = (await rows()).sort((a, b) => a.title.localeCompare(b.title));
  assert.deepEqual(all.map((row) => [row.title, row.kind, row.chapter ?? row.minutes]),
    [['dayhike', 'open', 2], ['sample', 'chapter', 'one']]);
  for (const { at: then } of all) {
    assert.ok(then - signedIn >= 30 * 60_000, `${then.toISOString()} is before the visit`);
  }
});

test('a cookie that says the record is on while it is off at the service: the note is sent, nothing is stored, '
  + 'and the page hears nothing of it', LIMIT, async () => {
  const ben = await member('Ben');
  const tab = await playing({ as: ben });
  await setMark(tab, ben.cookie(NAME).replace('.0.', '.1.'));
  await back(tab);
  await answered(tab, 1);
  await pass(tab, 3);
  await see(tab, false);
  await answered(tab, 2);
  assert.deepEqual(noted(tab).map((call) => call.status), [409, 409]);
  assert.deepEqual(await stored.rows('activity'), []);
});

test('a sign-in in another tab: the visit begins when the script sees it, and nothing from before is counted',
  LIMIT, async () => {
    const ada = await member('Ada', RECORD);
    for (const [by, notice, told] of [
      ['focus', (tab) => back(tab), ['open']],
      ['visibilitychange', (tab) => see(tab), ['open']],
      ['mark', (tab) => tab.eval("window.account.mark('dayhike', document.querySelector('#slot'))"), ['open']],
      ['note', (tab) => tab.eval("window.account.note('sample', 'one')"), ['open', 'chapter']],
    ]) {
      await stored.empty();
      const again = await member('Ada', RECORD);
      const tab = await playing();
      await pass(tab, 10);
      await give(tab, again);
      await notice(tab);
      await answered(tab, told.length);
      assert.deepEqual(await kinds(tab), told, by);
      await pass(tab, 2);
      await see(tab, false);
      await answered(tab, told.length + 1);
      assert.deepEqual(await minutesOf(ada), [2], by);
    }
  });

test('somebody else signs in in another tab: they have a visit of their own with none of the time before, and '
  + 'the row of the first one keeps what it had', LIMIT, async () => {
  const ada = await member('Ada', RECORD);
  const cleo = await member('Cleo', RECORD);
  const tab = await playing({ as: ada });
  await answered(tab, 1);
  await pass(tab, 3);
  await see(tab, false);
  await answered(tab, 2);
  await see(tab);
  await pass(tab, 5);
  // This page is not told of it until it is put away.
  await give(tab, cleo);
  await see(tab, false);
  await answered(tab, 3);
  assert.deepEqual(await kinds(tab), ['open', 'minutes', 'open']);
  await see(tab);
  await pass(tab, 2);
  await see(tab, false);
  await answered(tab, 4);
  assert.deepEqual([await minutesOf(ada), await minutesOf(cleo)], [[3], [2]]);
  const [first, , second] = await sent(tab);
  assert.notEqual(first.visit, second.visit);
});

test('the record is emptied on the account page in another tab: back on the title there is a new row, which '
  + 'counts from then on', LIMIT, async () => {
  const ada = await member('Ada', RECORD);
  const tab = await playing({ as: ada });
  await answered(tab, 1);
  await pass(tab, 3);
  await see(tab, false);
  await answered(tab, 2);
  await see(tab);
  await pass(tab, 4);

  const account = await open('/?back=sample', { beside: tab });
  await shown(account, 'account');
  await account.click('#forget');
  await says(account, 'record-says', 'forgotten');
  assert.deepEqual(await rowsOf(ada), []);

  await back(tab);
  await answered(tab, 3);
  assert.deepEqual(await minutesOf(ada), [0]);
  await pass(tab, 2);
  await see(tab, false);
  await answered(tab, 4);
  assert.deepEqual(await minutesOf(ada), [2]);
});

test('the record is switched off, or they sign out, in another tab during a visit: nothing more is sent', LIMIT,
  async () => {
    const switchOff = async (account) => {
      await account.click('#record');
      await says(account, 'record-says', 'off');
    };
    const signOut = async (account) => {
      await account.click('#out');
      await shown(account, 'out');
    };
    for (const [what, how] of [['switched off', switchOff], ['signed out', signOut]]) {
      await stored.empty();
      const ada = await member('Ada', RECORD);
      const tab = await playing({ as: ada });
      await answered(tab, 1);
      await pass(tab, 3);
      await see(tab, false);
      await answered(tab, 2);
      await see(tab);
      await pass(tab, 4);
      const account = await open('/?back=sample', { beside: tab });
      await shown(account, 'account');
      await how(account);
      // This page has not looked since: the note is the first to.
      await tab.eval("window.account.note('sample', 'one')");
      await see(tab, false);
      await tab.eval("window.dispatchEvent(new Event('pagehide'))");
      assert.equal((await sent(tab)).length, 2, what);
    }
  });

test('the visit begins when the script has loaded, also where mark is called later', LIMIT, async () => {
  const ada = await member('Ada', RECORD);
  const tab = await playing({ as: ada });
  await answered(tab, 1);
  // The script once more, as a page has it that has not called mark yet.
  await tab.eval(`import('${origin()}/v1/account.js?late').then((late) => { window.late = late; })`);
  await pass(tab, 3);
  await tab.eval("window.late.mark('noisefloor', document.body.appendChild(document.createElement('div')))");
  await answered(tab, 2);
  await see(tab, false);
  await answered(tab, 4);
  assert.deepEqual(
    (await rowsOf(ada)).map((row) => `${row.title} ${row.minutes}`).sort(), ['dayhike 3', 'noisefloor 3'],
  );
});

test('a title is told as opened once however many slots it has, and each title of the visit is told its minutes',
  LIMIT, async () => {
    const ada = await member('Ada', RECORD);
    const tab = await playing({ as: ada });
    await answered(tab, 1);
    await anotherSlot(tab, 'dayhike');
    await tab.eval("window.account.mark('dayhike', document.querySelector('#slot'))");
    assert.equal((await sent(tab)).length, 1);
    await anotherSlot(tab, 'noisefloor');
    await answered(tab, 2);
    await pass(tab, 3);
    await see(tab, false);
    await answered(tab, 4);
    assert.deepEqual(
      (await rowsOf(ada)).map((row) => `${row.title} ${row.minutes}`).sort(), ['dayhike 3', 'noisefloor 3'],
    );
  });

test('a title that is marked while the page is put away is told the minutes of the visit at once', LIMIT, async () => {
  const ada = await member('Ada', RECORD);
  const tab = await playing({ as: ada });
  await answered(tab, 1);
  await pass(tab, 3);
  await see(tab, false);
  await answered(tab, 2);
  await anotherSlot(tab, 'noisefloor');
  await answered(tab, 4);
  assert.deepEqual(
    (await rowsOf(ada)).map((row) => `${row.title} ${row.minutes}`).sort(), ['dayhike 3', 'noisefloor 3'],
  );
});

test('where no name can be made for a visit, the mark is drawn, nothing is thrown and nothing is told', LIMIT,
  async () => {
    const ada = await member('Ada', RECORD);
    const tab = await playing({ as: ada, first: "crypto.getRandomValues = () => { throw new Error('no crypto'); };" });
    assert.deepEqual(await drawn(tab), circle('A'));
    assert.equal(await at(tab, "window.account.note('sample', 'one') === undefined"), true);
    await pass(tab, 3);
    await see(tab, false);
    assert.deepEqual([await sent(tab), noted(tab)], [[], []]);
  });

test('where the browser cannot send a note, or does not, the mark is drawn and nothing is thrown', LIMIT,
  async () => {
    const ada = await member('Ada', RECORD);
    for (const [what, how] of [
      ['there is no sendBeacon', 'undefined'], ['it gives false', '() => false'],
      ['it throws', "() => { throw new TypeError('refused'); }"],
    ]) {
      const tab = await playing({ as: ada, first: `navigator.sendBeacon = ${how};` });
      assert.deepEqual(await drawn(tab), circle('A'), what);
      assert.equal(await at(tab, "window.account.note('sample', 'one') === undefined"), true, what);
      await pass(tab, 3);
      await see(tab, false);
      assert.deepEqual([noted(tab), await rowsOf(ada)], [[], []], what);
    }
  });

// ---- the menu ----------------------------------------------------------------

// The lines once the window has come: none says that a tab opens.
const SIGN_IN = ['Sign in', null];
const FAILED = "That didn't work. Try\u00a0again in a moment.";
const shut = { open: false, expanded: 'false' };
const isShut = async (tab, what) => {
  const { open: is, expanded } = await menu(tab);
  assert.deepEqual({ open: is, expanded }, shut, what);
};

// Runs in the page: where the parts of the menu are, and the window they are in.
function places() {
  const root = document.querySelector('#slot').firstElementChild.shadowRoot;
  const rect = (element) => {
    const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
    return { x, y, width, height, right, bottom };
  };
  const box = root.querySelector('[role="group"]');
  return {
    circle: rect(root.querySelector('button')), box: rect(box),
    lines: [...box.querySelectorAll('button')].map(rect),
    window: [document.documentElement.clientWidth, document.documentElement.clientHeight],
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
  };
}

const moveSlot = (tab, x, y) => tab.eval(
  `document.querySelector('#slot').style.cssText = 'left: ${x}px; top: ${y}px; right: auto'`,
);

test('a press on the circle opens its menu: with nobody signed in that line and "Sign in", with somebody that line, '
  + '"View profile" and "Sign out"; nothing is asked of any server, no tab opens and nothing looks focused', LIMIT,
  async () => {
    for (const [value, says, lines] of [
      [undefined, "You're not signed in.", [SIGN_IN]],
      ['_.0.5', "You're not signed in.", [SIGN_IN]],
      ['C.0.5', "You're signed in.", [['View profile', null], ['Sign out', null]]],
    ]) {
      for (const by of ['click', 'tap']) {
        const tab = await titlePage(value);
        await tab.eval(NOTED);
        assert.equal(await at(tab, `${BUTTON}.getAttribute('aria-expanded')`), 'false');
        await tab[by]('#slot');
        await opened(tab);
        await windowCame(tab);
        assert.deepEqual(await menu(tab), { open: true, expanded: 'true', says, lines, focus: null }, `${value} ${by}`);
        assert.deepEqual(await at(tab, `{
          const button = ${BUTTON};
          const root = button.getRootNode();
          const box = root.getElementById(button.getAttribute('aria-controls'));
          return [box.getAttribute('role'), box.getAttribute('aria-label'), box.querySelector('button svg'),
            box.querySelector('[role="menu"], [role="menuitem"]'), box.querySelector('p').getAttribute('aria-live'),
            root.activeElement, document.activeElement === document.body,
            button.getAttribute('aria-label')];
        }`), ['group', 'Account', null, null, 'polite', null, true, value === 'C.0.5' ? 'Your account' : 'Sign in']);
        assert.deepEqual([await at(tab, 'window.asked'), tab.calls, (await tabsOf(tab)).length], [[], [], 1]);
      }
    }
  });

/** The open menu is where it belongs for its circle and its window. `tall` is how high it is. */
async function placed(tab, where, tall) {
  const { circle: c, box, lines, window: [w, h], scroll } = await tab.eval(`(${places})()`);
  assert.equal(box.width, 228, where);
  assert.ok(lines.every((each) => each.height === 44), where);
  assert.ok(box.x >= 8 && box.y >= 8 && box.right <= w - 8 && box.bottom <= h - 8,
    `${where}: ${JSON.stringify(box)}`);
  assert.deepEqual(scroll, [w, h], `${where}: the page is made no larger`);
  // Where there is room under the circle it stands there, else above where there is room. It covers the
  // circle only where no side has room for it, as of a circle in the middle of the smallest window.
  const apart = box.right <= c.x || box.x >= c.right || box.bottom <= c.y || box.y >= c.bottom;
  const room = c.bottom + 6 + tall <= h - 8 || c.y - 6 - tall >= 8 || c.x - 6 - 228 >= 8
    || c.right + 6 + 228 <= w - 8;
  assert.ok(apart || !room, `${where}: it covers the circle: ${JSON.stringify(box)}`);
  if (c.bottom + 6 + tall <= h - 8) assert.equal(box.y, c.bottom + 6, where);
  else if (c.y - 6 - tall >= 8) assert.equal(box.bottom, c.y - 6, where);
  const below = box.y === c.bottom + 6 || box.bottom === c.y - 6;
  if (below && c.right - 228 >= 8 && c.right <= w - 8) assert.equal(box.right, c.right, where);
  else if (below && c.right - 228 < 8 && c.x >= 8 && c.x + 228 <= w - 8) assert.equal(box.x, c.x, where);
}

// The menu is 228 px wide with lines of 44 px, 6 px under the circle with their right edges together; it is turned or
// put above where the window has no room, and keeps 8 px from the edges of any window from 320 by 265 px.
async function menuFits(width, height) {
  for (const value of [undefined, 'C.0.5']) {
    const tab = await titlePage(value, { width, height });
    tab.answer('/api/out', 'cut');
    const xs = [0, 8, Math.round(width / 2) - 22, width - 52, width - 44];
    const ys = [0, 8, Math.round(height / 2) - 22, height - 52, height - 44];
    for (const x of xs) {
      for (const y of ys) {
        const where = `${width} by ${height}, circle at ${x} ${y}, ${value}`;
        await moveSlot(tab, x, y);
        await tab.eval(`${BUTTON}.click()`);
        await opened(tab);
        await placed(tab, where, value ? 138 : 94);
        // A sign-out that fails takes a second line to say so, and the menu is placed again for it.
        if (value) {
          const calls = outCalls(tab).length;
          await tab.eval(`${BUTTON}.getRootNode().querySelectorAll('[role="group"] button')[1].click()`);
          await until(async () => (await menu(tab)).says === FAILED && outCalls(tab)[calls]?.to, where);
          await placed(tab, `${where}, after a failure`, 156);
        }
        await tab.eval(`${BUTTON}.click()`);
        await opened(tab, false);
      }
    }
    await tab.close();
  }
}
test('in a window of 1280 by 800 px the menu has its size and its place, wherever the circle is', LIMIT,
  () => menuFits(1280, 800));
test('in a window of 390 by 844 px the menu has its size and its place, wherever the circle is', LIMIT,
  () => menuFits(390, 844));
test('in a window of 320 by 568 px the menu has its size and its place, wherever the circle is', LIMIT,
  () => menuFits(320, 568));
test('in a window of 751 by 265 px the menu has its size and its place, wherever the circle is', LIMIT,
  () => menuFits(751, 265));
test('in a window of 320 by 265 px the menu has its size and its place, wherever the circle is', LIMIT,
  () => menuFits(320, 265));

test('where a title makes its slot larger or smaller with zoom, the menu is as much larger or smaller, at the circle '
  + 'and in the window; a slot that is only drawn larger leaves the menu its size', LIMIT, async () => {
  for (const [width, height, on, rule, by] of [
    [2560, 1440, '#slot', 'zoom: 1.33', 1.33], [3840, 2160, '#slot', 'zoom: 2', 2],
    [1280, 800, '#slot', 'zoom: .75', 0.75], [1920, 1080, 'body', 'zoom: 1.5', 1.5], [1280, 800, '#slot', 'transform: scale(1.5); margin: 24px', 1],
  ]) {
    const tab = await titlePage(undefined, { width, height });
    await noTab(tab);
    await tab.eval(`document.head.insertAdjacentHTML('beforeend', '<style>${on} { ${rule}; }</style>')`);
    // At the top right, as a title has it, then at the bottom left, where it turns and stands above.
    for (const [side, at_] of [['top right', ''], ['bottom left', 'left: 8px; right: auto; top: auto; bottom: 8px']]) {
      const where = `${rule} on ${on}, ${side}`;
      await tab.eval(`document.querySelector('#slot').style.cssText = '${at_}'`);
      await tab.click('#slot');
      await opened(tab);
      const { circle: c, box, lines, window: [w, h] } = await tab.eval(`(${places})()`);
      const near = (one, other, what) => assert.ok(Math.abs(one - other) <= 2,
        `${where}: ${what}: ${JSON.stringify({ circle: c, box })}`);
      near(box.width, 228 * by, 'its width');
      near(lines[0].height, 44 * by, 'its line');
      assert.ok(box.x >= 0 && box.y >= 0 && box.right <= w && box.bottom <= h, `${where}: ${JSON.stringify(box)}`);
      if (side === 'top right') {
        near(box.y, c.bottom + 6, 'under the circle');
        near(box.right, c.right, 'right edges together');
      } else {
        near(box.bottom, c.y - 6, 'above the circle');
        near(box.x, c.x, 'left edges together');
      }
      await tab.click(line());
      await opened(tab, false);
    }
    assert.equal(await at(tab, 'window.asked.length'), 2);
  }
});

// Runs before the page's own scripts: what a title hears of a press, in bubbling, on its window and on a canvas
// over the whole page, as of a game that starts on any press.
const PRESSES = `window.got = [];
for (const type of ['click', 'auxclick', 'dblclick', 'contextmenu', 'pointerdown', 'pointerup', 'pointermove',
  'mousedown', 'mouseup', 'mousemove', 'touchstart', 'touchmove', 'touchend']) {
  addEventListener(type, (event) => window.got.push(type));
}
addEventListener('DOMContentLoaded', () => {
  if (!document.querySelector('#slot')) return;
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.style.cssText = 'position: fixed; inset: 0; width: 100%; height: 100%; z-index: 5';
  document.querySelector('#slot').style.zIndex = 6;
});`;
const got = (tab) => tab.eval('window.got.splice(0)');
const FAR = { x: 300, y: 600 };

test('a press outside only closes the menu and the title does not hear it; the press after it is the title\'s', LIMIT,
  async () => {
    for (const [what, press, release] of [
      ['a click', (tab, where) => tab.click(where)], ['a tap', (tab, where) => tab.tap(where)],
      ['a right press', (tab, where) => tab.click(where, undefined, { button: 'right' })],
      ['a middle press', (tab, where) => tab.click(where, undefined, { button: 'middle' })],
      ["a click on the circle's place", (tab) => tab.click('#slot')],
      ["a tap on the circle's place", (tab) => tab.tap('#slot')],
      ['a click on the line of text', (tab) => tab.click('#slot >>> [role="group"] p'), 'stays'],
    ]) {
      const tab = await titlePage(undefined, { first: PRESSES });
      await tab.click('#slot');
      await opened(tab);
      await got(tab);
      await press(tab, FAR);
      await opened(tab, release === 'stays');
      assert.deepEqual(await got(tab), [], what);
      if (release) continue;
      await isShut(tab, what);
      await tab.click(FAR);
      const after = await got(tab);
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        assert.ok(after.includes(type), `${what}: then ${type} is the title's`);
      }
    }
  });

test('the second press of a double press beside the menu is not the title\'s either', LIMIT, async () => {
  const tab = await titlePage(undefined, { first: PRESSES });
  await tab.click('#slot');
  await opened(tab);
  await got(tab);
  await tab.click(FAR, undefined, { twice: true });
  await opened(tab, false);
  assert.deepEqual(await got(tab), []);
  await tab.click(FAR);
  assert.ok((await got(tab)).includes('click'));
});

test('a menu that is leaving cannot be pressed', LIMIT, async () => {
  const tab = await titlePage('C.0.5', { first: PRESSES });
  await tab.click('#slot');
  await opened(tab);
  // Asked in the same turn as the close, while it still moves. Where its line was, the press is now for what holds the
  // menu, which keeps it from the title under it.
  assert.deepEqual(await at(tab, `{
    const button = ${BUTTON};
    const root = button.getRootNode();
    const box = root.querySelector('[role="group"]');
    const { x, y } = box.querySelector('button').getBoundingClientRect();
    button.click();
    const under = root.elementFromPoint(x + 20, y + 20);
    return [box.getAnimations().length > 0, box.inert, under === box.parentNode];
  }`), [true, true, true]);
  await opened(tab, false);
});

// Runs before the page's own scripts: the keys that reach a title, in bubbling on its window and on what has the
// keyboard, and in the capture phase on its window and document.
const KEYS = `window.keys = [];
window.captured = [];
for (const type of ['keydown', 'keypress', 'keyup']) {
  addEventListener(type, (event) => window.keys.push(type + ' ' + event.key));
  document.addEventListener(type, (event) => window.keys.push(type + ' ' + event.key + ' on document'));
  addEventListener(type, (event) => window.captured.push(type + ' ' + event.key), true);
}`;
const keys = (tab) => tab.eval('window.keys.splice(0)');
const focusOf = async (tab) => (await menu(tab)).focus;

test('opened by the keyboard, the first line has the focus with its ring; Tab and the arrows stay inside, Esc gives '
  + 'the focus back to the mark, and the title hears none of those keys except in the capture phase', LIMIT, async () => {
  const tab = await titlePage('C.0.5', { first: KEYS });
  await noTab(tab);
  await reach(tab);
  await keys(tab);
  await tab.press('Enter');
  await opened(tab);
  assert.equal(await focusOf(tab), 'View profile');
  assert.notEqual(await at(tab, `getComputedStyle(${BUTTON}.getRootNode().activeElement).outlineStyle`), 'none');
  const walk = async (key, expected) => {
    await tab.press(key);
    assert.equal(await focusOf(tab), expected, key);
  };
  await walk('ArrowDown', 'Sign out');
  await walk('ArrowDown', 'View profile');
  await walk('ArrowUp', 'Sign out');
  await walk('ArrowRight', 'View profile');
  await walk('ArrowLeft', 'Sign out');
  await walk('Tab', 'View profile');
  await walk('Tab', 'Sign out');
  await walk('Shift+Tab', 'View profile');
  await walk('Shift+Tab', 'Sign out');
  await tab.press('A');
  await tab.press('Escape');
  await opened(tab, false);
  assert.equal(await at(tab, `${BUTTON}.getRootNode().activeElement === ${BUTTON}`), true);
  assert.deepEqual(await keys(tab), []);
  const captured = await at(tab, 'window.captured.splice(0)');
  for (const each of ['keydown Escape', 'keyup Escape', 'keydown ArrowDown', 'keydown Tab', 'keypress a']) {
    assert.ok(captured.includes(each), `${each} is heard in the capture phase`);
  }
  // Closed, it takes no key of the title's.
  await tab.press('A');
  assert.deepEqual(await keys(tab), ['keydown a on document', 'keydown a', 'keypress a on document', 'keypress a',
    'keyup a on document', 'keyup a']);
});

test("a key that the title had down when the menu opened stays the title's, and one that closed the menu stays the "
  + "menu's for as long as it is held", LIMIT, async () => {
  const tab = await titlePage('C.0.5', { first: KEYS });
  await tab.eval(CANVAS);
  await tab.press('ArrowDown', async (repeat) => {
    await tab.click('#slot');
    await opened(tab);
    await repeat();
  });
  const heard = await keys(tab);
  assert.equal(heard.filter((each) => each === 'keyup ArrowDown').length, 1, 'the title hears it let go');
  assert.equal((await menu(tab)).focus, null);

  await tab.press('Escape', async (repeat) => {
    await repeat();
    await repeat();
  });
  await opened(tab, false);
  assert.deepEqual(await keys(tab), []);
});

test('a choice by the keyboard opens the tab, closes the menu and gives the focus back, and a held Enter presses '
  + 'nothing in it', LIMIT, async () => {
  const tab = await titlePage(undefined, { first: KEYS });
  await noTab(tab);
  await reach(tab);
  await tab.press('Enter', async (repeat) => { await repeat(); await repeat(); });
  await opened(tab);
  assert.deepEqual([await at(tab, 'window.asked.length'), await focusOf(tab)], [0, 'Sign in']);
  await keys(tab);
  await tab.press('Space');
  await opened(tab, false);
  assert.equal(await at(tab, 'window.asked.length'), 1);
  assert.equal(await at(tab, `${BUTTON}.getRootNode().activeElement === ${BUTTON}`), true);
  assert.deepEqual(await keys(tab), []);
});

test('Enter that is still held when a choice has closed the menu does not press the circle again', LIMIT, async () => {
  const ada = await member('Ada');
  for (const [as, name] of [[null, 'Sign in'], [ada, 'Sign out']]) {
    const tab = await titlePage(undefined, { first: KEYS });
    await noTab(tab);
    if (as) {
      await give(tab, as);
      await back(tab);
      await becomes(tab, circle('A'));
    }
    await reach(tab);
    await tab.press('Enter');
    await opened(tab);
    if (as) await tab.press('ArrowDown');
    assert.equal(await focusOf(tab), name);
    await keys(tab);
    await tab.press('Enter', async (repeat) => {
      await opened(tab, false);
      await repeat();
      await repeat();
    });
    await isShut(tab, name);
    assert.deepEqual(await keys(tab), [], name);
    // The next press of it is a press.
    await tab.press('Enter');
    await opened(tab);
  }
});

test("opened by a pointer, the title's focus stays: Esc, the arrows and Tab are the menu's and not the title's, and "
  + 'the focus goes back to the title', LIMIT, async () => {
  for (const key of ['ArrowDown', 'Tab', 'ArrowUp']) {
    const tab = await titlePage('C.0.5', { first: KEYS });
    await noTab(tab);
    await tab.eval(`${CANVAS}
      window.typed = [];
      canvas.addEventListener('keyup', (event) => window.typed.push(event.key));`);
    await tab.click('#slot');
    await opened(tab);
    assert.equal(await at(tab, 'document.activeElement.localName'), 'canvas');
    await keys(tab);
    await tab.press(key);
    assert.equal(await focusOf(tab), key === 'ArrowUp' ? 'Sign out' : 'View profile', key);
    await tab.press('Escape');
    await opened(tab, false);
    assert.equal(await at(tab, 'document.activeElement.localName'), 'canvas', key);
    assert.deepEqual([await keys(tab), await at(tab, 'window.typed')], [[], []], key);

    // Esc alone closes it too, and a choice from the keyboard goes back to the canvas as well.
    await tab.click('#slot');
    await opened(tab);
    await tab.press('Escape');
    await opened(tab, false);
    await tab.click('#slot');
    await opened(tab);
    await tab.press(key);
    await tab.press(key === 'ArrowUp' ? 'ArrowUp' : 'Enter');
    if (key === 'ArrowUp') await tab.press('Enter');
    await opened(tab, false);
    assert.equal(await at(tab, 'document.activeElement.localName'), 'canvas', key);
    assert.deepEqual(await keys(tab), [], key);
    assert.equal(await at(tab, 'window.asked.length'), 1, key);
  }
});

test('where the slot is hidden, made inert or taken out, or moves, or the page scrolls or the window changes size, '
  + 'the menu closes', LIMIT, async () => {
  const slot = "document.querySelector('#slot')";
  for (const [what, how] of [
    ['display: none', (tab) => tab.eval(`${slot}.style.display = 'none'`)],
    ['visibility: hidden', (tab) => tab.eval(`${slot}.style.visibility = 'hidden'`)],
    ['inert', (tab) => tab.eval(`${slot}.inert = true`)],
    ['inert around it', (tab) => tab.eval('document.body.inert = true')],
    ['taken out', (tab) => tab.eval(`${slot}.remove()`)],
    ['its mark taken out', (tab) => tab.eval(`${slot}.replaceChildren()`)],
    ['moved', (tab) => tab.eval(`${slot}.style.top = '30px'`)],
    ['scrolled', (tab) => tab.eval(`document.body.style.height = '3000px'; ${slot}.style.position = 'absolute';
      window.scrollTo(0, 5)`)],
    ['a smaller window', (tab) => tab.resize(1000, 700)],
  ]) {
    const tab = await titlePage(undefined);
    await tab.click('#slot');
    await opened(tab);
    await tab.eval(`window.kept = ${slot}.firstElementChild.shadowRoot`);
    await how(tab);
    await until(() => at(tab, `window.kept.querySelector('button').getAttribute('aria-expanded') === 'false'
      && !window.kept.querySelector('[role="group"]').checkVisibility()`), what);
    // And the page is the title's again.
    assert.equal(await at(tab, 'document.elementFromPoint(300, 600).getRootNode() === document'), true, what);
  }
});

test('where the cookie comes to say somebody else or nobody, an open menu closes, also with no event', LIMIT,
  async () => {
    for (const [from, to] of [
      ['C.0.5', 'C.0.9'], ['C.0.5', 'D.0.9'], ['C.0.5', undefined], [undefined, 'C.0.5'],
    ]) {
      const tab = await titlePage(from);
      await tab.click('#slot');
      await opened(tab);
      if (to) await setMark(tab, to);
      else await tab.eval(`document.cookie = '${NAME}=; Domain=csarko.localhost; Max-Age=0; Path=/'`);
      await opened(tab, false);
      await isShut(tab, `${from} to ${to}`);
    }
  });

/** Notes what the circle is called each time it is given the focus from here on. */
const nameAtFocus = (tab) => tab.eval(`window.named = [];
  ${BUTTON}.addEventListener('focus', () => window.named.push(${BUTTON}.getAttribute('aria-label')))`);

test('where the cookie changes under a menu that has the keyboard, the circle has its new name as the focus comes back',
  LIMIT, async () => {
    const tab = await titlePage('C.0.5');
    await reach(tab);
    await tab.press('Enter');
    await opened(tab);
    await nameAtFocus(tab);
    await tab.eval(`document.cookie = '${NAME}=; Domain=csarko.localhost; Max-Age=0; Path=/'`);
    await opened(tab, false);
    assert.deepEqual(await at(tab, 'window.named'), ['Sign in']);
  });

test('where another site has put a session cookie of its own in the way, one press of "Sign out" still signs out',
  LIMIT, async () => {
    const ada = await member('Ada');
    const tab = await titlePage(undefined);
    await give(tab, ada);
    await tab.setCookies([{ name: '__session', value: 'stray', domain: '.csarko.localhost', path: '/', secure: true }]);
    await back(tab);
    await becomes(tab, circle('A'));
    await tab.click('#slot');
    await opened(tab);
    await tab.click(line(2));
    await becomes(tab, outline);
    await opened(tab, false);
    assert.deepEqual(outCalls(tab).map((call) => call.status), [409, 200]);
    assert.deepEqual(await stored.rows('sessions'), []);
  });

const outCalls = (tab) => tab.calls.filter((call) => call.path === '/api/out');

test('where the account pages have to ask about an address first, "Sign out" says so and the person is signed in '
  + 'still', LIMIT, async () => {
  const ada = await member('Ada');
  const tab = await titlePage(undefined);
  await give(tab, ada);
  await back(tab);
  await becomes(tab, circle('A'));
  tab.answer('/api/out', { status: 409, body: { error: 'unconfirmed' } });
  await tab.click('#slot');
  await opened(tab);
  await tab.click(line(2));
  await until(async () => (await menu(tab)).says === 'Sign out in your profile.');
  await pass(tab, 1);
  assert.equal(outCalls(tab).length, 2);
  assert.ok(await session(tab));
});
const anotherMark = (tab) => tab.eval(`window.account.mark('dayhike',
  document.body.appendChild(Object.assign(document.createElement('div'), { id: 'pause' })))`);
const session = async (tab) => (await tab.cookies()).find((each) => each.name === '__session');

test('"Sign out" ends the session of this browser alone, closes the menu and leaves every circle an outline, and '
  + 'nothing more is told of the visit', LIMIT, async () => {
  for (const by of ['click', 'tap', 'keys']) {
    await stored.empty();
    const ada = await member('Ada', RECORD);
    await member('Ada');
    const tab = await playing({ as: ada });
    await answered(tab, 1);
    await anotherMark(tab);
    await pass(tab, 5);
    if (by === 'keys') {
      await at(tab, `${BUTTON}.focus()`);
      await nameAtFocus(tab);
      await tab.press('Enter');
      await opened(tab);
      await tab.press('ArrowDown');
      await tab.press('Enter');
    } else {
      await tab[by]('#slot');
      await opened(tab);
      await tab[by](line(2));
    }
    await until(() => outCalls(tab)[0]?.status === 200, by);
    await opened(tab, false);
    await becomes(tab, outline);
    await becomes(tab, outline, '#pause');
    assert.deepEqual(outCalls(tab).map((call) => call.body), [{}], by);
    assert.equal(await session(tab), undefined);
    assert.equal(await at(tab, 'document.cookie'), '');
    assert.equal((await stored.rows('sessions')).length, 1, 'the other browser is signed in still');
    if (by === 'keys') {
      assert.equal(await at(tab, `${BUTTON}.getRootNode().activeElement === ${BUTTON}`), true);
      // What a screen reader is given as the focus comes back.
      assert.deepEqual(await at(tab, 'window.named'), ['Sign in']);
    }
    await see(tab, false);
    await back(tab);
    await tab.eval("window.account.note('sample', 'one')");
    assert.equal((await sent(tab)).length, 1, `${by}: nothing is told afterwards`);
  }
});

test('while a sign-out is under way its line cannot be pressed again; one that fails says so, and the person is '
  + 'signed in still and can try again', LIMIT, async () => {
  const ada = await member('Ada');
  const tab = await titlePage(undefined, { first: SHORT(10_000, 2_000) });
  await give(tab, ada);
  await back(tab);
  const held = onHold('cut');
  tab.answer('/api/out', held.how);
  await tab.click('#slot');
  await opened(tab);
  await tab.click(line(2));
  const disabled = () => at(tab, `${BUTTON}.getRootNode().querySelectorAll('[role="group"] button')[1]
    .getAttribute('aria-disabled')`);
  assert.equal(await disabled(), 'true');
  await tab.click(line(2));
  // Also in a menu that is opened anew.
  await tab.click('#slot');
  await opened(tab, false);
  await tab.click('#slot');
  await opened(tab);
  assert.equal(await disabled(), 'true');
  await tab.click(line(2));
  assert.equal(outCalls(tab).length, 1);

  // Ten seconds, shortened here, without an answer count as failed.
  await until(async () => (await menu(tab)).says === FAILED, 'it says that it failed');
  assert.notEqual(await disabled(), 'true');
  assert.deepEqual(await drawn(tab), circle('A'));
  assert.equal((await menu(tab)).open, true);
  held.release();

  // An answer that is no yes says the same.
  tab.answer('/api/out', 'cut');
  await tab.click(line(2));
  await until(() => outCalls(tab).length === 2 && outCalls(tab)[1].to !== null);
  await until(async () => (await menu(tab)).says === FAILED && await disabled() !== 'true');
  assert.equal((await stored.rows('sessions')).length, 1);

  // Closed and opened again it says what is true.
  await tab.click('#slot');
  await opened(tab, false);
  await tab.click('#slot');
  await opened(tab);
  assert.equal((await menu(tab)).says, "You're signed in.");
  tab.answer('/api/out', () => null);
  await tab.click(line(2));
  await becomes(tab, outline);
  await opened(tab, false);
  assert.deepEqual(await stored.rows('sessions'), []);
});

// Runs in the page: how the menu looks.
function menuLooks() {
  const root = document.querySelector('#slot').firstElementChild.shadowRoot;
  const box = root.querySelector('[role="group"]');
  const of = (element) => getComputedStyle(element);
  const [first, second] = box.querySelectorAll('button');
  const line = (element) => [of(element).fontFamily, of(element).fontSize, of(element).fontWeight,
    of(element).lineHeight, of(element).letterSpacing, of(element).textTransform, of(element).color,
    of(element).height, of(element).padding, of(element).borderRadius];
  return {
    box: [of(box).backgroundColor, of(box).borderColor, of(box).borderRadius, of(box).boxShadow, of(box).padding,
      of(box).width],
    text: line(box.querySelector('p')), first: line(first), lit: of(first).backgroundColor,
    second: line(second), unlit: of(second).backgroundColor,
  };
}

test("the menu wears the dark colours of the games unless the slot gives its own, and a title's rules stay out", LIMIT,
  async () => {
    const tab = await titlePage('C.0.5');
    await tab.click('#slot');
    await opened(tab);
    const before = await tab.eval(`(${menuLooks})()`);
    assert.deepEqual(before.box, ['rgba(16, 16, 20, 0.94)', 'rgba(255, 255, 255, 0.18)', '14px',
      'rgba(0, 0, 0, 0.5) 0px 12px 32px 0px', '6px', '228px']);
    assert.deepEqual([before.text[0], before.text[1], before.text[6]],
      ['system-ui, sans-serif', '13px', 'rgba(255, 255, 255, 0.72)']);
    assert.deepEqual([before.first[1], before.first[2], before.first[6], before.first[7], before.first[9]],
      ['15px', '500', 'rgb(255, 255, 255)', '44px', '9px']);
    assert.deepEqual([before.lit, before.unlit], ['rgba(255, 255, 255, 0.1)', 'rgba(0, 0, 0, 0)']);
    await tab.eval(`document.head.insertAdjacentHTML('beforeend', '<style>body { color: red; letter-spacing: 9px;'
      + ' text-transform: uppercase; font: italic 700 30px/3 monospace; direction: rtl; }'
      + ' * { fill: red; font-family: fantasy; box-sizing: content-box; }'
      + ' p, button, div { margin: 40px; width: 999px; color: red; background: red; }</style>')`);
    assert.deepEqual(await tab.eval(`(${menuLooks})()`), before);
    assert.equal(await at(tab, `getComputedStyle(${BUTTON}.getRootNode().querySelector('[role="group"]')).direction`),
      'ltr');

    await tab.eval(`const slot = document.querySelector('#slot').style;
      for (const [name, colour] of [['ground', '1, 2, 3'], ['edge', '4, 5, 6'], ['ink', '7, 8, 9'],
        ['muted', '10, 11, 12'], ['lit', '13, 14, 15'], ['shadow', '16, 17, 18']]) {
        slot.setProperty('--acct-menu-' + name, 'rgb(' + colour + ')');
      }`);
    const own = await tab.eval(`(${menuLooks})()`);
    assert.deepEqual([own.box[0], own.box[1], own.box[3], own.first[6], own.text[6], own.lit],
      ['rgb(1, 2, 3)', 'rgb(4, 5, 6)', 'rgb(16, 17, 18) 0px 12px 32px 0px', 'rgb(7, 8, 9)', 'rgb(10, 11, 12)',
        'rgb(13, 14, 15)']);
  });

test('one line of the menu is lit at a time: the first, or the one under the pointer', LIMIT, async () => {
  const tab = await titlePage('C.0.5');
  await tab.click('#slot');
  await opened(tab);
  const lit = async () => {
    const found = await tab.eval(`(${menuLooks})()`);
    return [found.lit, found.unlit].map((colour) => colour !== 'rgba(0, 0, 0, 0)');
  };
  assert.deepEqual(await lit(), [true, false]);
  // A right press moves the pointer there and presses nothing.
  await tab.click(line(2), undefined, { button: 'right' });
  assert.deepEqual(await lit(), [false, true]);
  await tab.click(line(1), undefined, { button: 'right' });
  assert.deepEqual(await lit(), [true, false]);
});

test('the text of the menu is 4.5:1 at least on its dark ground, over black and over white', LIMIT, async () => {
  const tab = await titlePage('C.0.5');
  await tab.click('#slot');
  await opened(tab);
  const { box: [ground], text, first, lit } = await tab.eval(`(${menuLooks})()`);
  const parse = (colour) => colour.match(/[\d.]+/g).map(Number);
  const over = ([r, g, b, a = 1], under) => [r, g, b].map((part, i) => part * a + under[i] * (1 - a));
  const light = (colour) => colour.map((part) => part / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
    .reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  for (const behind of [[0, 0, 0], [255, 255, 255]]) {
    const plain = over(parse(ground), behind);
    for (const [ink, under] of [[text[6], plain], [first[6], plain], [first[6], over(parse(lit), plain)]]) {
      const found = contrast(over(parse(ink), under), under);
      assert.ok(found >= 4.5, `${ink} on ${under}: ${found}`);
    }
  }
});

test('the menu grows from the circle and fades in 200 ms and leaves in 150 ms, on the curves of the site, and '
  + 'under reduced motion does neither', LIMIT, async () => {
  for (const reducedMotion of [false, true]) {
    const tab = await titlePage(undefined, { reducedMotion });
    const moving = () => at(tab, `{
      const button = ${BUTTON};
      button.click();
      const box = button.getRootNode().querySelector('[role="group"]');
      const style = getComputedStyle(box);
      return [style.animationDuration, style.animationTimingFunction, style.transformOrigin];
    }`);
    const [inTime, inCurve, origin_] = await moving();
    await opened(tab);
    const [outTime, outCurve] = await moving();
    await opened(tab, false);
    assert.deepEqual([inTime, outTime], reducedMotion ? ['0s', '0s'] : ['0.2s', '0.15s']);
    assert.deepEqual([inCurve, outCurve],
      ['cubic-bezier(0.05, 0.7, 0.1, 1)', 'cubic-bezier(0.3, 0, 0.8, 0.15)']);
    // The corner of the box that is at the circle, which is at the top right of the page.
    assert.equal(origin_, '228px 0px');
  }
});

test("no stacking, clipping or transform of the title's cuts the menu, which lies over the whole page", LIMIT,
  async () => {
    const BOXED = `addEventListener('DOMContentLoaded', () => {
      const slot = document.querySelector('#slot');
      if (!slot) return;
      const box = document.createElement('div');
      box.style.cssText = 'position: fixed; top: 8px; right: 8px; width: 44px; height: 44px; overflow: hidden;'
        + ' transform: scale(1); z-index: 1; isolation: isolate';
      slot.before(box);
      box.append(slot);
      slot.style.cssText = 'position: static';
      const over = document.body.appendChild(document.createElement('div'));
      over.style.cssText = 'position: fixed; inset: 60px 0 0; z-index: 2147483647';
    });`;
    const tab = await titlePage(undefined, { first: BOXED });
    await noTab(tab);
    await tab.click('#slot');
    await opened(tab);
    await tab.click(line());
    assert.equal(await at(tab, 'window.asked.length'), 1);
  });

test('a browser without popovers gets the menu as a fixed box with a high z-index', LIMIT, async () => {
  const tab = await titlePage(undefined, { first: 'delete HTMLElement.prototype.showPopover; '
    + `delete HTMLElement.prototype.hidePopover;${PRESSES}` });
  await noTab(tab);
  await isShut(tab, 'not before it is pressed');
  await tab.click('#slot');
  await opened(tab);
  assert.deepEqual(await at(tab, `{
    const layer = ${BUTTON}.getRootNode().querySelector('[role="group"]').parentNode;
    const { position, zIndex } = getComputedStyle(layer);
    return [layer.matches(':popover-open'), position, zIndex];
  }`), [false, 'fixed', '2147483647']);
  await tab.click(line());
  assert.equal(await at(tab, 'window.asked.length'), 1);
  await opened(tab, false);

  // A press beside it closes it there too, and the title hears nothing of it.
  await tab.click('#slot');
  await opened(tab);
  await got(tab);
  await tab.click(FAR);
  await opened(tab, false);
  await isShut(tab, 'a press outside');
  assert.deepEqual(await got(tab), []);
});

// ---- the account pages -------------------------------------------------------

// The first page and /signin as a title links to them: without that they are the store's window now.
const HOME = '/?back=dayhike';
const SIGNIN = '/signin?title=dayhike';
const PAGES = [HOME, SIGNIN, '/terms', '/nowhere'];

/** A tab on an account page with this mark, or with somebody signed in. */
async function accountPageAt(pathname, { value, as, ...options } = {}) {
  await ready();
  const tab = await open('/privacy', { as, ...options });
  if (value !== undefined) await setMark(tab, value);
  await tab.go(`${origin()}${pathname}`);
  if (pathname === HOME) await tab.wait("!document.querySelector('[data-view=\"loading\"]:not([hidden])')");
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
  // The skip link, the logo, Games, Films and then the circle.
  for (let press = 0; press < 5; press += 1) await tab.press('Tab');
  assert.deepEqual(await at(tab, `{
    const { outlineStyle, borderRadius } = getComputedStyle(document.activeElement);
    return [document.activeElement.id, outlineStyle, borderRadius];
  }`), ['me', 'solid', '50%']);
});

test('after "Sign out" the circle is gone', LIMIT, async () => {
  const cleo = await member('Cleo');
  const tab = await accountPageAt(HOME, { as: cleo });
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
    for (const pathname of [SIGNIN, '/terms', '/nowhere']) {
      const without = await accountPageAt(pathname, { width });
      // /signin asks who is signed in where there is a mark, and a mark that nobody holds would go. That of a
      // browser that has only paid stays, and so does the page.
      const answers = pathname === SIGNIN ? { '/api/me': { status: 200, body: { person: null } } } : {};
      const withIt = await accountPageAt(pathname, { width, value: 'C.0.5', answers });
      await settled(without);
      await settled(withIt);
      assert.equal((await bar(withIt)).seen, true);
      assert.deepEqual(await places(withIt), await places(without), `${pathname} at ${width} px`);
      assert.equal(await at(withIt, 'document.documentElement.scrollWidth'), width, pathname);
    }
  }
});

test('the mark of a browser that is paying keeps /signin where it is and brings no look at a late answer', LIMIT,
  async () => {
    const tab = await accountPageAt('/signin?why=late', { value: '_.0.5' });
    await visible(tab, '#ready');
    await says(tab, 'why', 'late');
    await visible(tab, '#google');
    // Only the call that wakes the service.
    assert.deepEqual(paths(tab), ['me']);
    // At / the service is asked for whoever has any mark.
    await tab.go(`${origin()}${HOME}`);
    await shown(tab, 'ended');
    assert.equal(paths(tab)[0], 'me');
  });
