// The bar's logo in a real browser: pressed, somebody comes out of it, dances and goes back in. The page's
// frames are played by hand, so that no test waits for a dance.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as buildAccounts } from '../../accounts/build.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { startLocal } from '../../accounts/dev.mjs';
import { freePort } from '../../accounts/test/helpers.mjs';
import { launch } from '../../accounts/test/browser/chrome.mjs';
import { build } from '../build.mjs';

const folder = mkdtempSync(path.join(tmpdir(), 'fronts-logo-'));
const PAGES = { games: '/home', films: '/' };
const LOGO = '.app-name';
// A way out, a dance, a way back and the logo's settling take no longer.
const ALL = 6.1;
let local;
let at;
let chrome;

before(async () => {
  const port = await freePort();
  at = (host) => `http://${host}.csarko.localhost:${port}`;
  const copy = { ...copyOf('local'), origin: at('accounts'), games: at('games'), films: at('films') };
  const into = (part) => pathToFileURL(`${folder}/${part}/`);
  await buildAccounts(copy, into('accounts'));
  for (const which of Object.keys(PAGES)) await build(which, copy, into('fronts'));
  local = await startLocal({ port, folder: path.join(folder, 'accounts'), copy });
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  await local?.close();
  rmSync(folder, { recursive: true, force: true });
});

// Frames come when a test plays them: `play(seconds)`, 60 a second, and says whether he is still there.
const CLOCK = `{
  let now = 1000;
  let asked = [];
  window.requestAnimationFrame = (frame) => asked.push(frame);
  window.play = (seconds, step = 1000 / 60) => {
    for (const end = now + seconds * 1000; now < end - 0.01;) {
      now += step;
      const due = asked;
      asked = [];
      due.forEach((frame) => frame(now));
    }
    return document.querySelectorAll('canvas').length === 1;
  };
}`;
const open = async (which = 'games', options = {}) => {
  const tab = await chrome.open(`${at(which)}${PAGES[which]}`, { first: CLOCK, ...options });
  await tab.wait("document.querySelector('#mark > *') && document.fonts.status === 'loaded'");
  return tab;
};
const OUT = "document.querySelectorAll('canvas').length === 1";
const fetched = "performance.getEntriesByType('resource').map(({ name }) => new URL(name)).filter(({ pathname }) => pathname.includes('/dance/')).map(({ pathname }) => pathname.split('/').at(-1)).sort()";
const inked = `(() => {
  const canvas = document.querySelector('canvas');
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  let last = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 40) { sum = (sum * 31 + i) % 1000003; last = i; }
  return last && sum;
})()`;
// Everything on the page and where it is, but for the logo, which may move.
const boxes = `JSON.stringify([...document.querySelectorAll('body *:not(canvas, ${LOGO} *)')].map((element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return [element.localName, x, y, width, height];
}))`;
// But for the counting of visits.
const asked = "performance.getEntriesByType('resource').filter(({ name }) => !name.endsWith('/v')).length";
const own = (tab) => tab.problems.filter((problem) => !/\/v$/.test(problem));

test('nothing of him is fetched until somebody points at the logo', async () => {
  for (const [which, how] of [['games', "dispatchEvent(new PointerEvent('pointerenter'))"], ['films', 'focus()']]) {
    const tab = await open(which);
    assert.deepEqual(await tab.eval(fetched), [], which);
    await tab.eval(`document.querySelector('${LOGO}').${how}`);
    await tab.wait(`${fetched}.length === 4`);
    assert.deepEqual(await tab.eval(fetched), ['body.js', 'figure.js', 'moves.js', 'show.js'], which);
    assert.equal(await tab.eval(OUT), false, `${which}: he waits for the press`);
    await tab.close();
  }
});

test('a press leads nowhere: he comes out, is drawn, and is gone again, and nothing on the page moves', async () => {
  for (const which of Object.keys(PAGES)) {
    const tab = await open(which);
    const place = '[location.href, history.length].join()';
    const here = await tab.eval(place);
    const before = await tab.eval(boxes);
    await tab.click(LOGO);
    await tab.wait(OUT);
    const requests = await tab.eval(asked);
    for (let i = 0; i < 8; i += 1) {
      assert.equal(await tab.eval('play(0.4)'), true, `${which}: he is out`);
      assert.ok(await tab.eval(inked), `${which}: and to be seen`);
      assert.equal(await tab.eval(boxes), before, which);
    }
    assert.deepEqual(await tab.eval(`(() => {
      const { pointerEvents, position } = getComputedStyle(document.querySelector('canvas'));
      return [pointerEvents, position, document.querySelector('canvas').getAttribute('aria-hidden')];
    })()`), ['none', 'absolute', 'true']);
    assert.equal(await tab.eval(`play(${ALL - 3.2})`), false, `${which}: he is back in`);
    assert.equal(await tab.eval(boxes), before, which);
    assert.equal(await tab.eval(`document.querySelector('${LOGO} img').style.length`), 0, 'the logo is as it was');
    assert.equal(await tab.eval(place), here);
    assert.equal(await tab.eval(asked), requests, 'he asks for nothing');
    assert.deepEqual(await tab.eval('[localStorage.length, sessionStorage.length, document.cookie]'), [0, 0, '']);
    assert.deepEqual(own(tab), [], which);
    await tab.close();
  }
});

test('the logo works by Enter and by Space', async () => {
  for (const key of ['Enter', 'Space']) {
    const tab = await open();
    await tab.eval(`document.querySelector('${LOGO}').focus()`);
    await tab.press(key);
    await tab.wait(OUT);
    assert.equal(await tab.eval('play(1)'), true, key);
    await tab.close();
  }
});

// The first press comes from the test, with parts of its own choice that are counted; the others are a visitor's.
const chosen = (dance = 0, way = 0) => `(async () => {
  const from = new URL('dance/', document.querySelector('script[type=module]').src);
  const { press } = await import(new URL('show.js', from));
  const { BACK, DANCES, OUT } = await import(new URL('moves.js', from));
  window.dances = 0;
  press(document.querySelector('${LOGO}'), {
    out: () => OUT[${way}], back: () => BACK[${way}], dance: () => { window.dances += 1; return DANCES[(${dance} + window.dances - 1) % 12]; },
  });
})()`;

test('a press while he is out sends him home, and one more dance follows however often it is pressed', async () => {
  // A dance that was not seen is not used up.
  for (const [when, seconds, drawn] of [['on his way out', 0.4, 1], ['in the dance', 2.5, 2]]) {
    const tab = await open();
    await tab.eval(chosen(3));
    await tab.eval(`play(${seconds})`);
    for (let i = 0; i < 4; i += 1) await tab.click(LOGO);
    assert.equal(await tab.eval('dances'), 1, when);
    // Home within a second, the logo settles, and the next is under way.
    assert.equal(await tab.eval('play(1.4)'), true, when);
    assert.equal(await tab.eval('dances'), drawn, when);
    assert.equal(await tab.eval(`play(${ALL})`), false, `${when}: only one waits`);
    assert.equal(await tab.eval('dances'), drawn, when);
    assert.deepEqual(own(tab), [], when);
    await tab.close();
  }
});

test('a page that was put away goes on where it stopped', async () => {
  const tab = await open();
  await tab.eval(chosen());
  await tab.eval('play(2)');
  assert.equal(await tab.eval('play(60, 60000)'), true, 'a minute without a frame is no more than one frame');
  assert.equal(await tab.eval('play(2)'), true);
  assert.equal(await tab.eval(`play(${ALL})`), false);
  await tab.close();
});

test('with reduced motion he only stands in a pose, another at each press', async () => {
  const tab = await open('games', { reducedMotion: true });
  await tab.click(LOGO);
  await tab.wait(OUT);
  await tab.eval('play(0.1)');
  const pose = await tab.eval(inked);
  assert.ok(pose);
  await tab.eval('play(1.5)');
  assert.equal(await tab.eval(inked), pose, 'he does not move');
  assert.equal(await tab.eval(`document.querySelector('${LOGO} img').style.transform`), '', 'nor does the logo');
  await tab.click(LOGO);
  assert.equal(await tab.eval('play(1.5)'), true, 'two seconds from the last press');
  assert.notEqual(await tab.eval(inked), pose);
  assert.equal(await tab.eval('play(0.6)'), false);
  await tab.close();
});

test('asked for less motion while he dances, he is gone at once', async () => {
  // The setting, in the hands of the test.
  const setting = `const real = window.matchMedia.bind(window);
    window.calm = Object.assign(new EventTarget(), { matches: false });
    window.matchMedia = (query) => (query.includes('reduced-motion') ? window.calm : real(query));`;
  const tab = await open('games', { first: `${CLOCK} ${setting}` });
  await tab.eval(chosen());
  assert.equal(await tab.eval('play(2)'), true);
  await tab.eval("window.calm.matches = true; window.calm.dispatchEvent(new Event('change'))");
  assert.equal(await tab.eval(OUT), false);
  assert.equal(await tab.eval(`document.querySelector('${LOGO} img').style.length`), 0);
  await tab.close();
});

test('he crosses neither the links of the bar nor the word, and is not printed', async () => {
  // What of the canvas is drawn on inside the text of the bar's links, or the heading's word where he is beside it.
  const covered = `(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return 0;
    const from = canvas.getBoundingClientRect();
    const scale = canvas.width / from.width;
    let most = 0;
    for (const element of [...document.querySelectorAll('.app-bar ul a'), ...(innerWidth > 1000 ? [document.querySelector('h1')] : [])]) {
      const range = document.createRange();
      range.selectNodeContents(element);
      let { left, top, width, height } = range.getBoundingClientRect();
      if (element.localName === 'h1') {
        // The letters themselves: the line is taller.
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = getComputedStyle(element).font;
        const letters = ctx.measureText('H');
        top += height - letters.fontBoundingBoxDescent - letters.actualBoundingBoxAscent;
        height = letters.actualBoundingBoxAscent;
      }
      const [x, y] = [Math.max(0, left - from.left), Math.max(0, top - from.top)];
      const [wide, high] = [Math.min(from.width, left + width - from.left) - x, Math.min(from.height, top + height - from.top) - y];
      if (wide < 1 || high < 1) continue;
      const { data } = canvas.getContext('2d').getImageData(x * scale, y * scale, wide * scale, high * scale);
      for (let i = 3; i < data.length; i += 4) most = Math.max(most, data[i]);
    }
    return most;
  })()`;
  for (const which of Object.keys(PAGES)) {
    for (const width of [1280, 390, 320]) {
      const tab = await open(which, { width });
      for (const way of [0, 1, 2]) {
        await tab.eval(chosen(way, way));
        const seen = await tab.eval(`Array.from({ length: ${Math.ceil(ALL * 30)} }, () => { play(1 / 30); return ${covered}; })`);
        const at = seen.findIndex((ink) => ink > 40);
        assert.equal(at, -1, `${which}, ${width} px, way ${way}: at ${(at / 30).toFixed(2)} s`);
      }
      await tab.close();
    }
  }
  const tab = await open();
  assert.equal(await tab.eval(`[...document.styleSheets].flatMap(({ cssRules }) => [...cssRules])
    .filter(({ media }) => media?.mediaText === 'print').flatMap(({ cssRules }) => [...cssRules])
    .find(({ selectorText }) => selectorText === 'canvas')?.style.display`), 'none');
  await tab.close();
});

test('he dances in a browser that cannot draw a rounded box', async () => {
  const tab = await open('games', { first: `${CLOCK} delete CanvasRenderingContext2D.prototype.roundRect;` });
  await tab.click(LOGO);
  await tab.wait(OUT);
  assert.equal(await tab.eval('play(2)'), true);
  assert.ok(await tab.eval(inked));
  await tab.close();
});

// On a narrow window, with the text twice as large too, and while the page changes under him.
test('the page gets no wider, and he stays with the word when it moves', async () => {
  for (const [width, larger] of [[320, 1], [320, 2], [390, 2], [1280, 1]]) {
    const at = `${width} px, text ${larger * 100} %`;
    const tab = await open('games', { width });
    await tab.eval(`(() => {
      const all = [...document.querySelectorAll('h1, .lead')].map((element) => [element, parseFloat(getComputedStyle(element).fontSize)]);
      all.forEach(([element, size]) => { element.style.fontSize = size * ${larger} + 'px'; });
    })()`);
    const size = '[document.documentElement.scrollWidth, document.documentElement.scrollHeight].join()';
    const before = await tab.eval(size);
    await tab.eval(chosen(4));
    for (let i = 0; i < 12; i += 1) {
      await tab.eval('play(0.4)');
      assert.equal(await tab.eval(size), before, at);
    }
    await tab.close();
  }
  const tab = await open();
  await tab.eval(chosen());
  await tab.eval('play(2)');
  const right = "document.querySelector('canvas').getBoundingClientRect().right";
  const before = await tab.eval(right);
  await tab.eval("document.querySelector('h1').style.marginLeft = '100px'; play(0.05)");
  assert.equal(await tab.eval(right), before + 100);
  await tab.close();
});

test('where his script does not come the page stays as it is, and the next press asks again', async () => {
  const tab = await open();
  const gone = path.join(folder, 'fronts/public/games/home/dance');
  renameSync(gone, `${gone}-away`);
  try {
    await tab.click(LOGO);
    await tab.wait("performance.getEntriesByType('resource').some(({ name }) => name.endsWith('/dance/show.js'))");
    await tab.eval('new Promise((done) => { setTimeout(done, 200); })');
    assert.equal(await tab.eval('play(0.2)'), false);
    assert.deepEqual(own(tab).filter((problem) => !/^Failed to load/.test(problem)), [], 'nothing is thrown');
  } finally {
    renameSync(`${gone}-away`, gone);
  }
  await tab.click(LOGO);
  await tab.wait(OUT);
  await tab.close();
});

test('if anything goes wrong he is taken away, and the logo works at the next press', async () => {
  const tab = await open();
  await tab.eval(chosen());
  await tab.eval('play(1.5)');
  await tab.eval('window.kept = CanvasRenderingContext2D.prototype.stroke; CanvasRenderingContext2D.prototype.stroke = () => { throw new Error("no"); }; 1');
  assert.equal(await tab.eval('play(0.1)'), false);
  assert.equal(await tab.eval(`document.querySelector('${LOGO} img').style.length`), 0);
  await tab.eval('CanvasRenderingContext2D.prototype.stroke = window.kept; 1');
  await tab.click(LOGO);
  await tab.wait(OUT);
  assert.equal(await tab.eval('play(1)'), true);
  assert.deepEqual(own(tab), []);
  await tab.close();
});
