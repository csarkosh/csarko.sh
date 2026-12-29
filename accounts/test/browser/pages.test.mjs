// The account pages in a real browser, built into a folder of the test's own and served by the local copy.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../../build.mjs';
import { copyOf } from '../../copies.mjs';
import { startLocal } from '../../dev.mjs';
import { freePort } from '../helpers.mjs';
import { launch } from './chrome.mjs';

const folder = mkdtempSync(path.join(tmpdir(), 'accounts-browser-'));
let local;
let chrome;

before(async () => {
  await build(copyOf('local'), pathToFileURL(`${folder}/`));
  local = await startLocal({ port: await freePort(), folder });
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  await local?.close();
  rmSync(folder, { recursive: true, force: true });
});

/** A tab of its own on a page of the local copy. */
const open = (pathname, options) => chrome.open(`${local.origin}${pathname}`, options);

/**
 * A page as it is written, for a look at any of its states: no script of its own runs, so none changes what
 * is shown, and what stands there for a browser without scripts is taken out.
 */
async function still(pathname, options) {
  const tab = await open(pathname, { ...options, scripts: false });
  await tab.eval("document.querySelectorAll('noscript').forEach((each) => each.remove())");
  return tab;
}

// Google's colours for its button, from its branding guidelines: ground, line and text.
const GOOGLE = {
  dark: ['#131314', '#8e918f', '#e3e3e3'],
  light: ['#ffffff', '#747775', '#1f1f1f'],
};
// As a browser gives a colour.
const rgb = (hex) => `rgb(${hex.slice(1).match(/../g).map((part) => parseInt(part, 16)).join(', ')})`;

test('the button says exactly "Continue with Google", is 44 px or taller and has Google\'s colours', async () => {
  for (const dark of [false, true]) {
    const tab = await still('/signin', { dark });
    await tab.eval("document.querySelector('#ready').hidden = false");
    assert.equal(await tab.text('#google'), 'Continue with Google');
    assert.ok(await tab.eval("document.querySelector('#google').getBoundingClientRect().height") >= 44);
    const colours = await tab.eval(`(() => {
      const style = getComputedStyle(document.querySelector('#google'));
      return [style.backgroundColor, style.borderColor, style.color];
    })()`);
    assert.deepEqual(colours, GOOGLE[dark ? 'dark' : 'light'].map(rgb), dark ? 'dark' : 'light');
    const logo = await tab.eval(`(async () => {
      const element = document.querySelector('.google-logo');
      const file = new Image();
      file.src = /url\\("(.*)"\\)/.exec(getComputedStyle(element).backgroundImage)[1];
      await file.decode();
      const { width, height } = element.getBoundingClientRect();
      return { name: new URL(file.src).pathname, loaded: file.naturalWidth > 0, width, height };
    })()`);
    assert.match(logo.name, dark ? /^\/assets\/google-dark\./ : /^\/assets\/google-light\./);
    assert.deepEqual([logo.loaded, logo.width, logo.height], [true, 20, 20]);
    await tab.close();
  }
});

const WIDTHS = [320, 360, 390, 768, 1440];

// Runs in the page: what is wider than the screen, cut off, or too low to press.
function faults() {
  const root = document.documentElement;
  const name = (element) => `<${element.localName}${element.id && ` id="${element.id}"`}${
    element.className && ` class="${element.className}"`}> ${element.textContent.trim().slice(0, 30)}`;
  const shown = [...document.querySelectorAll('body *:not(.skip-link)')].filter((element) => (
    element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().width > 0
  ));
  const found = root.scrollWidth > root.clientWidth ? [`the page is ${root.scrollWidth} px wide`] : [];
  for (const element of shown) {
    const box = element.getBoundingClientRect();
    if (box.left < -0.5 || box.right > root.clientWidth + 0.5) found.push(`sticks out: ${name(element)}`);
    if (element.matches('button, input, select, a.btn')) {
      const around = element.parentElement.getBoundingClientRect();
      const cut = box.left < around.left - 0.5 || box.right > around.right + 0.5
        || (element.matches('button, a.btn') && element.scrollWidth > element.clientWidth);
      if (cut) found.push(`cut off: ${name(element)}`);
    }
    // A link inside a sentence is as high as its line. A box, a switch or a choice is pressed by its label too.
    if (element.matches('footer a, .app-name, .app-bar a, a.btn, button, input, select')) {
      const ticked = element.matches('[type="checkbox"], [type="radio"]');
      const pressed = ticked ? element.closest('label') ?? element : element;
      const { height } = pressed.getBoundingClientRect();
      if (height < 44) found.push(`${height} px high: ${name(element)}`);
    }
  }
  return found;
}

// Runs in the page: shows one state alone, with all that is hidden inside it, and gives its name.
function alone(selector, index) {
  const states = [...document.querySelectorAll(selector)];
  states.forEach((state, i) => { state.hidden = i !== index; });
  states[index].querySelectorAll('[hidden]').forEach((inside) => { inside.hidden = false; });
  return states[index].dataset.view ?? states[index].id;
}

// Each page, with what holds its states and how many it has. A page without any is looked at as it is.
const STATES = [
  ['/', '[data-view]', 12], ['/finish', '[data-view]', 10], ['/signin', '#ready', 1], ['/terms'], ['/404'],
];

test('no state of any page is wider than the screen, from 320 to 1440 px', async () => {
  for (const width of WIDTHS) {
    for (const [pathname, selector, count = 0] of STATES) {
      const tab = await still(pathname, { width });
      if (selector) {
        assert.equal(await tab.eval(`document.querySelectorAll('${selector}').length`), count, pathname);
        for (let index = 0; index < count; index += 1) {
          const state = await tab.eval(`(${alone})('${selector}', ${index})`);
          assert.deepEqual(await tab.eval(`(${faults})()`), [], `${pathname} ${state} at ${width} px`);
        }
      } else {
        assert.deepEqual(await tab.eval(`(${faults})()`), [], `${pathname} at ${width} px`);
      }
      await tab.close();
    }
  }
});

// Runs in the page: gives each button, field and switch that is to be seen a name to be told by.
function toStopAt() {
  const all = [...document.querySelectorAll('main :is(button, input, select, a.btn)')]
    .filter((element) => element.checkVisibility({ visibilityProperty: true }));
  return all.map((element, index) => {
    element.dataset.stop = `${index} ${element.id || element.textContent.trim()}`;
    return element.dataset.stop;
  });
}

// Runs in the page: what has the focus, and whether an outline shows that.
function focusedNow() {
  const element = document.activeElement;
  const { outlineStyle, outlineWidth } = getComputedStyle(element);
  return [element.dataset.stop ?? null, outlineStyle !== 'none' && parseFloat(outlineWidth) > 0];
}

test('the keyboard finds an outline at every button, field and switch of /signin and of the account', async () => {
  // Each page with the state that is looked at, all that is in it shown, and how much there is to stop at.
  const LOOKED_AT = [['/signin', '#ready', 'ready', 10], ['/', '[data-view]', 'account', 21]];
  for (const [pathname, selector, which, count] of LOOKED_AT) {
    const tab = await still(pathname);
    const index = await tab.eval(`[...document.querySelectorAll('${selector}')]
      .findIndex((each) => (each.dataset.view ?? each.id) === '${which}')`);
    await tab.eval(`(${alone})('${selector}', ${index})`);
    // Save is off until the country is changed.
    await tab.eval("document.querySelectorAll('main :disabled').forEach((each) => { each.disabled = false; })");
    const names = await tab.eval(`(${toStopAt})()`);
    assert.equal(names.length, count, pathname);
    const outlined = {};
    // More presses than the page has places to stop at, the links among them.
    for (let press = 0; press < 40; press += 1) {
      await tab.press('Tab');
      const [name, outline] = await tab.eval(`(${focusedNow})()`);
      if (name !== null) outlined[name] = outline;
    }
    assert.deepEqual(outlined, Object.fromEntries(names.map((name) => [name, true])), pathname);
    await tab.close();
  }
});

// Whether what a page says of scripts that never come is to be seen, and whether it takes a place in the page.
const stuck = (tab) => tab.eval(`(() => {
  const line = document.querySelector('#stuck');
  return [line.checkVisibility({ visibilityProperty: true }), getComputedStyle(line).display !== 'none'];
})()`);

test('where a script never comes, a page says after ten seconds what to do, and not before', async () => {
  const broken = mkdtempSync(path.join(tmpdir(), 'accounts-broken-'));
  await build(copyOf('local'), pathToFileURL(`${broken}/`));
  rmSync(path.join(broken, 'public', 'local', 'client', 'call.js'));
  const without = await startLocal({ port: await freePort(), folder: broken });
  try {
    for (const pathname of ['/', '/signin', '/finish']) {
      const tab = await chrome.open(`${without.origin}${pathname}`);
      // Its animation is moved to the moment that is asked about, so that nothing waits for it.
      const after = async (ms) => {
        await tab.eval(`(() => {
          const wait = document.getAnimations().find((each) => each.animationName === 'stuck');
          wait.pause();
          wait.currentTime = ${ms};
        })()`);
        return stuck(tab);
      };
      assert.deepEqual(await after(0), [false, true], pathname);
      assert.deepEqual(await after(9_999), [false, true], pathname);
      assert.deepEqual(await after(10_000), [true, true], pathname);
      assert.equal(await tab.text('#stuck'), 'This is taking too long. Load the page again.', pathname);
      await tab.close();
    }
  } finally {
    await without.close();
    rmSync(broken, { recursive: true, force: true });
  }
});

test('a page that is only read lacks nothing without its script but the circle, and says nothing of it', async () => {
  const broken = mkdtempSync(path.join(tmpdir(), 'accounts-broken-'));
  await build(copyOf('local'), pathToFileURL(`${broken}/`));
  rmSync(path.join(broken, 'public', 'local', 'client', 'bar.js'));
  const without = await startLocal({ port: await freePort(), folder: broken });
  try {
    for (const pathname of ['/terms', '/privacy', '/refunds', '/404']) {
      const tab = await chrome.open(`${without.origin}${pathname}`);
      assert.equal(await tab.eval("document.querySelector('#stuck')"), null, pathname);
      assert.equal(await tab.eval("getComputedStyle(document.querySelector('#me')).visibility"), 'hidden', pathname);
      await tab.close();
    }
  } finally {
    await without.close();
    rmSync(broken, { recursive: true, force: true });
  }
});

test('a script that does come takes that away, and without scripts it is never there', async () => {
  for (const pathname of ['/', '/signin', '/finish']) {
    for (const scripts of [true, false]) {
      const tab = await open(pathname, { scripts });
      assert.deepEqual(await stuck(tab), [false, false], `${pathname}, scripts ${scripts}`);
      await tab.close();
    }
  }
});

test('without scripts / says what an account is for, and /signin and /finish say that signing in needs '
  + 'them', async () => {
  const home = await open('/', { scripts: false });
  const about = 'One account for the games on games.csarko.sh and the films on films.csarko.sh.';
  assert.ok((await home.text()).replace(/\s+/g, ' ').includes(about));
  for (const pathname of ['/signin', '/finish']) {
    const tab = await open(pathname, { scripts: false });
    const said = await tab.text();
    assert.match(said, /Signing in needs JavaScript\./, pathname);
    assert.doesNotMatch(said, /Continue with Google|Make my account|One moment/, pathname);
  }
});

test('an unticked box is empty with a line round it, 3:1 against the page, in both themes; a ticked one is filled',
  async () => {
    const tab = await open('/signin');
    await tab.wait("document.querySelector('#keep').checkVisibility()");
    for (const theme of ['dark', 'light']) {
      await tab.scheme(theme);
      const box = () => tab.eval(`(() => { const box = document.querySelector('#keep');
        const light = (color) => color.match(/[\\d.]+/g).slice(0, 3).map((part) => part / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
          .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
        const style = getComputedStyle(box);
        const [a, b] = [light(style.borderTopColor), light(getComputedStyle(document.body).backgroundColor)].sort();
        return { look: style.appearance, fill: style.backgroundColor, contrast: (b + 0.05) / (a + 0.05) }; })()`);
      await tab.eval("document.querySelector('#keep').checked = false");
      const off = await box();
      assert.equal(off.look, 'none', theme);
      assert.equal(off.fill, 'rgba(0, 0, 0, 0)', theme);
      assert.ok(off.contrast >= 3, `${theme} ${off.contrast}`);
      await tab.eval("document.querySelector('#keep').checked = true");
      assert.notEqual((await box()).fill, off.fill, theme);
    }
  });

// Sizes of the screens that the landscape of /signin is looked at on.
const SCREENS = [[320, 700], [390, 844], [768, 1024], [1280, 720], [1440, 900]];

/** /signin with its picture drawn for the day `date`, and nothing in it moving. */
async function landscape(date, options) {
  const tab = await open('/signin', {
    reducedMotion: true,
    first: `document.addEventListener('readystatechange', () => {
      document.querySelector('[data-scene]')?.setAttribute('data-date', '${date}');
    });`,
    ...options,
  });
  await tab.wait("document.querySelector('.scene.on canvas') && document.querySelector('#ready').checkVisibility()");
  return tab;
}

test('/signin: the landscape is behind the bar, the form in a column at its left, or above it on a phone', async () => {
  for (const [width, height] of SCREENS) {
    const tab = await landscape('2026-12-29', { width, height });
    const at = `${width} x ${height}`;
    const places = await tab.eval(`(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        scene: box('.scene'), bar: box('.app-bar'), form: box('[data-calm="box"]'), footer: box('footer'),
        hats: document.querySelectorAll('.app-bar .hat').length,
        wide: document.documentElement.scrollWidth,
      };
    })()`);
    const { scene, bar, form, footer } = places;
    assert.equal(places.wide, width, at);
    assert.deepEqual([scene.top, scene.left, scene.width, bar.height], [0, 0, width, 68], at);
    // The landscape is behind the bar, not over it.
    assert.ok(await tab.eval(`(() => {
      const logo = document.querySelector('.app-name');
      const { x, y } = logo.getBoundingClientRect();
      return logo.contains(document.elementFromPoint(x + 22, y + 22));
    })()`), at);
    if (width <= 640) {
      assert.equal(form.width, width - 40, at);
      // The houses and the trees have the room under the words to themselves.
      assert.ok(scene.bottom - form.bottom >= 330, `${at}: ${scene.bottom - form.bottom}`);
    } else {
      assert.equal(form.width, 400, at);
      assert.ok(scene.height >= 620 && footer.top >= scene.bottom, `${at}: ${scene.height}`);
    }
    await tab.close();
  }
});

test('/signin: the page is as tall before its script shows the form as after, so nothing jumps', async () => {
  const jumps = [];
  for (const [width, height] of [...SCREENS, [360, 640], [641, 600], [1280, 600]]) {
    const [plain, ready] = [await still('/signin', { width, height }), await landscape('2026-12-29', { width, height })];
    const tall = (tab) => tab.eval("Math.round(document.querySelector('.scene').getBoundingClientRect().height)");
    const [before, after] = [await tall(plain), await tall(ready)];
    if (before !== after) jumps.push({ width, height, before, after });
    await plain.close();
    await ready.close();
  }
  assert.deepEqual(jumps, []);
});

test('/signin: if its script never comes, that is said where the form would stand', async () => {
  for (const [width, left, right] of [[320, 20, 300], [390, 20, 370], [1280, 104, 504]]) {
    const tab = await still('/signin', { width, height: 700 });
    const [stuck, form] = await tab.eval(`['#stuck', '[data-calm="box"]']
      .map((selector) => document.querySelector(selector).getBoundingClientRect().toJSON())`);
    assert.deepEqual([stuck.top, stuck.left], [form.top, left], `${width}`);
    assert.ok(stuck.right <= right, `${width}: ${stuck.right}`);
    await tab.close();
  }
});

// Runs in the page: puts /signin into one of the states that its script has, with all that it can say there.
function state(name) {
  const at = (id) => document.getElementById(id);
  for (const id of ['ways', 'email-way', 'no-google']) at(id).hidden = name !== 'ways';
  at('code-block').hidden = name !== 'code';
  at('elsewhere').hidden = name !== 'elsewhere';
  at('here').hidden = false;
  // The longest sentence of each place.
  for (const place of document.querySelectorAll('main .say')) {
    const said = [...place.children].sort((a, b) => b.textContent.length - a.textContent.length);
    said.forEach((each, i) => { each.hidden = i > 0; });
  }
}

// Runs in the page: each run of words with the worst contrast of its colour against what is behind it: the ground
// of an element that has one, or else the picture, of which the worst hundredth of the pixels is passed over, which
// is a star or the like.
function contrasts() {
  const light = ([r, g, b]) => [r, g, b].map((v) => v / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const picture = document.querySelector('.scene canvas');
  const origin = picture.getBoundingClientRect();
  const ratio = picture.width / origin.width;
  const context = picture.getContext('2d');
  const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  const found = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!node.textContent.trim() || element.localName === 'option'
      || !element.checkVisibility({ visibilityProperty: true })) continue;
    const numbers = (colour) => colour.match(/[\d.]+/g).map(Number);
    const ink = light(numbers(getComputedStyle(element).color).slice(0, 3));
    const ratioTo = (behind) => {
      const [a, b] = [ink, light(behind)].sort();
      return (b + 0.05) / (a + 0.05);
    };
    const range = document.createRange();
    range.selectNodeContents(node);
    let holder = element;
    // A colour with no alpha of its own has three numbers.
    const solid = (each) => (numbers(getComputedStyle(each).backgroundColor)[3] ?? 1) === 1;
    while (holder.localName !== 'main' && !solid(holder)) holder = holder.parentElement;
    const against = holder.localName !== 'main'
      ? [ratioTo(numbers(getComputedStyle(holder).backgroundColor))]
      : [...range.getClientRects()].flatMap((rect) => {
        const { data } = context.getImageData((rect.x - origin.x) * ratio, (rect.y - origin.y) * ratio,
          rect.width * ratio, rect.height * ratio);
        return Array.from({ length: data.length / 4 }, (_, i) => ratioTo(data.slice(i * 4, i * 4 + 3)));
      }).sort((a, b) => a - b);
    found.push({
      words: node.textContent.trim().slice(0, 30),
      contrast: Math.round(against[Math.floor(against.length / 100)] * 100) / 100,
      at: Math.round(range.getBoundingClientRect().bottom),
    });
  }
  return found;
}

// A day of each sky of look/draw.js.
const DAYS = ['2026-12-29', '2026-04-15', '2026-07-15', '2026-10-10', '2026-10-31', '2026-06-21', '2026-01-20'];

test('/signin: every word is 4.5:1 against what it stands on, in both themes and on each sky', async () => {
  const faint = [];
  for (const [width, height] of SCREENS) {
    for (const date of DAYS) {
      for (const dark of [true, false]) {
        const tab = await landscape(date, { width, height, dark });
        for (const name of ['as it is', 'ways', 'code', 'elsewhere']) {
          if (name !== 'as it is') {
            await tab.eval(`(${state})('${name}')`);
            // The picture is drawn again once the page has its new height.
            await tab.eval('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
          }
          const words = await tab.eval(`(${contrasts})()`);
          faint.push(...words.filter((each) => each.contrast < 4.5)
            .map((each) => ({ ...each, screen: `${width}x${height}`, name, date, dark })));
        }
        await tab.close();
      }
    }
  }
  assert.deepEqual(faint, []);
});
