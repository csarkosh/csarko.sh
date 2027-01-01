// The store page in a real browser, built into a folder of the test's own and served on the local store. host: the
// bar that stays, the two sections and their links, the old addresses that arrive, and the two landscapes. It
// lists docs/ as it is and one made-up game more, which is sold, as the local copy sells Noise Floor.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build as buildAccounts } from '../../accounts/build.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { startLocal } from '../../accounts/dev.mjs';
import { freePort } from '../../accounts/test/helpers.mjs';
import { launch } from '../../accounts/test/browser/chrome.mjs';
import { build } from '../build.mjs';
import { translatePage } from '../../words/translate.mjs';

// The made-up game has no translations.
process.env.WORDS_MISSING = 'mark';

const folder = mkdtempSync(path.join(tmpdir(), 'fronts-store-browser-'));
const DOCS = new URL('../../docs/', import.meta.url);
const docs = pathToFileURL(`${folder}/docs/`);
const PAID = 'a-paid-game';
const locals = {}; // `up` has the accounts site, `down` one that answers 503
const down = [];
const asked = [];
let chrome;

/** Builds the store page for the accounts site at `origin` and serves it on the local store. host. */
async function start(name, origin) {
  const port = await freePort();
  const at = (host) => `http://${host}.csarko.localhost:${port}`;
  const copy = { ...copyOf('local'), origin: origin ?? at('accounts'), games: at('games'), films: at('films'), store: at('store') };
  const into = (part) => pathToFileURL(`${folder}/${name}/${part}/`);
  await buildAccounts(copy, into('accounts'));
  await build('store', copy, into('fronts'), docs);
  const local = await startLocal({ port, folder: path.join(folder, name, 'accounts'), copy });
  return { ...local, url: `${at('store')}/` };
}

before(async () => {
  for (const kind of ['games', 'films']) cpSync(new URL(`${kind}/`, DOCS), new URL(`${kind}/`, docs), { recursive: true });
  writeFileSync(new URL(`games/${PAID}.md`, docs),
    '---\ndescription: A made-up game, with a description long enough to pass the seventy characters.\nstatus: in-development\ntags: TypeScript\naccount: noisefloor\n---\n# A game\n\nText.\n');
  const port = await freePort();
  for (const host of ['127.0.0.1', '::1']) {
    const server = createServer((req, res) => {
      asked.push(req.url);
      res.writeHead(503).end();
    });
    await once(server.listen(port, host), 'listening');
    down.push(server);
  }
  locals.down = await start('down', `http://accounts.csarko.localhost:${port}`);
  locals.up = await start('up');
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  for (const local of Object.values(locals)) await local.close();
  for (const server of down) {
    server.closeAllConnections();
    server.close();
  }
  rmSync(folder, { recursive: true, force: true });
});

// What the browser says of a request that got no page: the beacon has nowhere to go here.
const beacon = (problem) => /\/v$/.test(problem);
const open = (options, to = '') => chrome.open(`${locals.up.url}${to}`, options);
const MARKED = "[...document.querySelectorAll('.app-bar [aria-current]')].map((a) => `${a.textContent} ${a.getAttribute('aria-current')}`).join()";
const LINK = (id) => `.app-bar a[href="#${id}"]`;
// The frames of a while, so that whatever a press or a scroll starts is over.
const settled = `new Promise((done) => {
  let last = -1;
  let same = 0;
  const step = () => {
    same = scrollY === last ? same + 1 : 0;
    last = scrollY;
    if (same > 12) done(scrollY);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})`;
const top = (selector) => `Math.round(document.querySelector('${selector}').getBoundingClientRect().top)`;
const jump = (y) => `scrollTo({ top: ${y}, behavior: 'instant' })`;
// Where the page comes to rest, asked from here: with scripts off the page runs no frames of its own.
async function rested(tab) {
  let last = -1;
  for (let same = 0; same < 3; await delay(100)) {
    const now = await tab.eval('scrollY');
    same = now === last ? same + 1 : 0;
    last = now;
  }
}
const frames = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';

// Every card with its price, link and picture, the links of the bar and the foot, and where each is on the page.
const SEEN = `(() => {
  const box = (element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const seen = element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && width > 0 && height > 0;
    return seen ? [x + scrollX, y + scrollY, width, height].map(Math.round).join(' ') : 'not seen';
  };
  return {
    cards: [...document.querySelectorAll('main li.card')].map((li) => ({
      id: li.id, box: box(li), price: li.querySelector('.price').innerText, priceBox: box(li.querySelector('.price')),
      link: li.querySelector('.card-link')?.href ?? null,
      picture: li.querySelector('img') ? box(li.querySelector('img')) : 'none',
    })),
    words: [...document.querySelectorAll('h2, .lead')].map(box),
    bar: [...document.querySelectorAll('header.app-bar a')].map((a) => [a.textContent, a.getAttribute('href'), box(a)]),
    foot: [...document.querySelectorAll('footer a')].map((a) => a.textContent),
  };
})()`;

test('with scripts off every card, price line and link is there, and Games and Films still jump', async () => {
  for (const width of [390, 1280]) {
    const tab = await open({ width, scripts: false });
    const { cards, words, bar, foot } = await tab.eval(SEEN);
    assert.ok(cards.length >= 6, `${cards.length} cards`);
    for (const card of cards) {
      assert.ok(card.price.startsWith('Free'), `${card.id}: ${card.price}`);
      if (card.link) assert.ok(card.link.startsWith('https://'), card.id);
      for (const box of [card.box, card.priceBox, card.picture]) assert.notEqual(box, 'not seen', `${card.id} at ${width}`);
    }
    assert.ok(words.every((box) => box !== 'not seen'));
    assert.deepEqual(bar.map(([words_, href]) => [words_, href]), [['Games', '#games'], ['Films', '#films']]);
    assert.deepEqual(foot, ['Terms', 'Privacy', 'Support']);
    // Nothing tells this page that it is scrolled, so the bar has its ground from the start.
    assert.equal(await tab.eval("getComputedStyle(document.querySelector('.app-bar'), '::before').opacity"), '1');
    for (const id of ['films', 'games']) {
      await tab.click(LINK(id));
      await tab.wait(`location.hash === '#${id}'`);
      await rested(tab);
      const heading = await tab.eval(top(`#${id}-heading`));
      assert.ok(heading >= 68 && heading < 220, `${id} at ${width}: ${heading}`);
    }
    await tab.close();
  }
});

test('with accounts answering 503 the page is the same, and nothing moves', async () => {
  const still = await chrome.open(locals.down.url, { width: 390, scripts: false });
  const before = await still.eval(SEEN);
  await still.close();
  asked.length = 0;
  const tab = await chrome.open(locals.down.url, { width: 390 });
  for (const end = Date.now() + 10_000; !asked.includes('/v1/account.js') && Date.now() < end;) await tab.later(50);
  assert.ok(asked.includes('/v1/account.js'));
  await tab.later(500);
  assert.deepEqual(await tab.eval(SEEN), before);
  assert.equal(await tab.eval(`new Promise((done) => {
    let moved = 0;
    new PerformanceObserver((list) => list.getEntries().forEach((shift) => { moved += shift.value; }))
      .observe({ type: 'layout-shift', buffered: true });
    setTimeout(() => done(moved), 100);
  })`), 0);
  assert.deepEqual(tab.problems.filter((problem) => !/^(Failed to load resource|Access to script)/.test(problem) && !beacon(problem)), []);
  await tab.close();
});

// What a section's cards and hero measure.
const LAID = `(() => {
  const rect = (element) => element.getBoundingClientRect();
  return {
    wide: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    sections: ['games', 'films'].map((id) => {
      const section = document.getElementById(id);
      const cards = [...section.querySelectorAll('li.card')];
      const media = cards.map((li) => li.querySelector('.project-media')).filter(Boolean);
      const titles = cards.filter((li) => li.querySelector('.project-media')).map((li) => li.querySelector('.project-title'));
      return {
        id,
        columns: getComputedStyle(section.querySelector('.project-list')).gridTemplateColumns.split(' ').length,
        media: [...new Set(media.map((box) => Math.round(rect(box).width)))],
        shape: getComputedStyle(media[0].querySelector('picture')).aspectRatio,
        // How much of a picture's width its frame leaves, in percent.
        shown: media.map((box) => { const img = box.querySelector('img'); return Math.round(rect(img).width / (rect(img).height * img.width / img.height) * 100); }),
        titles: titles.map((title) => rect(title).width > 1),
        outside: cards.filter((li) => [...li.querySelectorAll('.tags li, .facts dd, .price, .card-link, .film-notice')]
          .some((part) => rect(part).right > rect(li).right || rect(part).bottom > rect(li).bottom)).map((li) => li.id),
        hero: rect(section.querySelector('.hero')).toJSON(),
        below: rect(section.querySelector('.hero')).bottom - rect(section.querySelector('.lead')).bottom,
        top: rect(section).top,
        bottom: rect(section).bottom,
      };
    }),
  };
})()`;

test('each section is laid out as its page was, from 320 to 1440 px, the films right after the games', async () => {
  for (const [width, columns] of [[320, 1], [390, 1], [768, 1], [1120, 1], [1121, 2], [1280, 2], [1440, 2]]) {
    const tab = await open({ width, scripts: false });
    const { wide, sections: [games, films] } = await tab.eval(LAID);
    assert.equal(wide[0], wide[1], `${width}: no horizontal scroll`);
    for (const section of [games, films]) {
      const at = `${section.id} at ${width}`;
      assert.equal(section.columns, columns, at);
      assert.deepEqual(section.media, [width > 640 ? 212 : 128], at);
      assert.deepEqual(section.outside, [], at);
      if (width <= 640) assert.ok(section.below >= 330, at);
      else assert.ok(section.hero.height >= 560 && section.hero.height <= 720, `${at}: ${section.hero.height}`);
    }
    // A game's cover carries its title, which must stay whole; a film's title stands in words.
    assert.deepEqual([games.shape, films.shape], ['2 / 3', '3 / 4'], `${width}`);
    assert.ok(games.shown.every((part) => part >= 93), `${width}: ${games.shown}`);
    assert.ok(games.titles.every((seen) => !seen) && films.titles.every(Boolean), `${width}`);
    // The games' hero starts under the bar, the films' where the games end.
    assert.deepEqual([games.top, games.hero.top, films.hero.top - games.bottom], [0, 0, 0], `${width}`);
    await tab.close();
  }
});

test('the bar stays at the top, bare there and with a ground once the page is scrolled, and nothing moves for it', async () => {
  for (const [width, dark] of [[320, true], [1280, false]]) {
    const tab = await open({ width, dark });
    const bar = `(() => {
      const bar = document.querySelector('.app-bar');
      const ground = getComputedStyle(bar, '::before');
      const { top, height } = bar.getBoundingClientRect();
      return [Math.round(top), Math.round(height), Number(ground.opacity), ground.borderBottomWidth];
    })()`;
    const words = "[...document.querySelectorAll('h2, .lead, li.card')].map((e) => Math.round(e.getBoundingClientRect().top + scrollY)).join()";
    await tab.wait("document.querySelector('#mark > *')");
    const laid = await tab.eval(words);
    assert.deepEqual(await tab.eval(bar), [0, 68, 0, '1px']);
    await tab.eval(jump(900));
    await tab.wait("getComputedStyle(document.querySelector('.app-bar'), '::before').opacity === '1'");
    assert.deepEqual(await tab.eval(bar), [0, 68, 1, '1px']);
    assert.equal(await tab.eval(words), laid);
    // What is on top at the middle of the bar is the bar.
    assert.equal(await tab.eval(`Boolean(document.elementFromPoint(${width / 2}, 34).closest('.app-bar'))`), true);
    await tab.eval(jump(0));
    await tab.wait("getComputedStyle(document.querySelector('.app-bar'), '::before').opacity === '0'");
    await tab.close();
  }
});

const FOCUSED = `(() => {
  const at = document.activeElement;
  return at.matches('#mark > *') ? 'mark' : at.textContent.trim() || at.className;
})()`;
const still = (element) => `${element}.focus({ preventScroll: true })`;

test('the keyboard goes about the stuck bar without the page scrolling, and a card it comes to stays clear of the bar', async () => {
  for (const [width, height] of [[1280, 800], [390, 720]]) {
    const tab = await open({ width, height });
    await tab.wait("document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')");
    await tab.eval(jump(1200));
    await tab.eval(still("document.querySelector('.app-name')"));
    for (const [key, on] of [['Tab', 'Games'], ['Tab', 'Films'], ['Tab', 'mark'], ['Shift+Tab', 'Films'], ['Shift+Tab', 'Games']]) {
      await tab.press(key);
      assert.equal(await tab.eval(FOCUSED), on);
      assert.equal(await tab.eval(settled), 1200, `${key} to ${on} at ${width}`);
    }
    // From a card up into the bar, too.
    await tab.eval(jump(0));
    await tab.eval(jump("document.querySelector('main .card-link').getBoundingClientRect().top - 300"));
    const at = await tab.eval(settled);
    await tab.eval(still("document.querySelector('main .card-link')"));
    await tab.press('Shift+Tab');
    assert.equal(await tab.eval(FOCUSED), 'mark');
    assert.equal(await tab.eval(settled), at, `${width}`);
    // A card's link that the bar covers is brought out from under it.
    await tab.eval(jump("scrollY + document.querySelectorAll('main .card-link')[1].getBoundingClientRect().top - 30"));
    await tab.eval(still("document.querySelector('main .card-link')"));
    await tab.press('Tab');
    await tab.eval(settled);
    assert.ok(await tab.eval('document.activeElement.getBoundingClientRect().top') >= 68, `${width}`);
    await tab.close();
  }
});

// Each change of the marked link from here on.
const WATCH = `window.marks = [];
  new MutationObserver(() => marks.push(${MARKED}))
    .observe(document.querySelector('.app-bar ul'), { subtree: true, attributeFilter: ['aria-current'] });`;

test('a press on Films marks it at once and for the whole way there, and Back goes back up', async () => {
  for (const width of [390, 1280]) {
    const tab = await open({ width });
    assert.equal(await tab.eval(MARKED), 'Games true');
    await tab.eval(WATCH);
    await tab.click(LINK('films'));
    assert.equal(await tab.eval(MARKED), 'Films true', 'at once');
    await tab.eval(settled);
    assert.deepEqual(await tab.eval('[location.hash, [...new Set(marks)].join()]'), ['#films', 'Films true'], 'never anything else on the way');
    assert.ok(await tab.eval(top('#films-heading')) >= 68);
    assert.ok(await tab.eval(top('#films-heading')) < 220);
    assert.ok(Math.abs(await tab.eval(top('#films')) - 92) <= 1);
    // And back to Games by its link, which passes nothing else either.
    await tab.eval('marks.length = 0');
    await tab.click(LINK('games'));
    await tab.eval(settled);
    assert.deepEqual(await tab.eval('[location.hash, scrollY, [...new Set(marks)].join()]'), ['#games', 0, 'Games true']);
    await tab.eval('history.back()');
    await tab.wait(`location.hash === '#films' && ${MARKED} === 'Films true'`);
    await rested(tab);
    assert.ok(Math.abs(await tab.eval(top('#films')) - 92) <= 1);
    await tab.eval('history.back()');
    await tab.wait(`location.hash === '' && scrollY === 0 && ${MARKED} === 'Games true'`);
    assert.deepEqual(await tab.eval(`[location.hash, scrollY, ${MARKED}]`), ['', 0, 'Games true']);
    assert.deepEqual(tab.problems.filter((problem) => !beacon(problem)), []);
    await tab.close();
  }
});

test('Films is marked once its section is above 40 % of the window, or the page is at its end', async () => {
  const tab = await open({ width: 1280, height: 800 });
  const films = await tab.eval("document.querySelector('#films').getBoundingClientRect().top + scrollY");
  for (const [at, marked] of [[0.45, 'Games'], [0.35, 'Films'], [0.45, 'Games']]) {
    await tab.eval(jump(films - 800 * at));
    await tab.eval(frames);
    assert.equal(await tab.eval(MARKED), `${marked} true`, `${at}`);
  }
  const rest = await tab.eval('document.documentElement.scrollHeight') - films;
  await tab.close();
  // A window so tall that the films, however many there are, never come up to 40 % of it.
  const tall = await open({ width: 1280, height: Math.ceil(rest / 0.6) + 200 });
  await tall.eval(jump('document.documentElement.scrollHeight'));
  await tall.eval(frames);
  assert.ok(await tall.eval("document.querySelector('#films').getBoundingClientRect().top > innerHeight * 0.4"));
  assert.equal(await tall.eval(MARKED), 'Films true');
  await tall.close();
});

test('a visitor who scrolls by hand takes the mark back from the link pressed', async () => {
  const tab = await open({ width: 1280 });
  await tab.click(LINK('films'));
  await tab.eval(`dispatchEvent(new WheelEvent('wheel')); ${jump(100)}`);
  await tab.eval(frames);
  assert.equal(await tab.eval(MARKED), 'Games true');
  await tab.close();
});

// Where the bar's links are, to press them there: the bar stays, and a press on the element itself would first
// bring it to the middle of the window, which ends a scroll.
const places = (tab) => tab.eval(`Object.fromEntries([...document.querySelectorAll('.app-bar ul a')].map((a) => {
  const { x, y, width, height } = a.getBoundingClientRect();
  return [a.hash.slice(1), { x: x + width / 2, y: y + height / 2 }];
}))`);
const changes = 'marks.filter((mark, i) => mark !== marks[i - 1]).join()';
const END = 'document.documentElement.scrollHeight - innerHeight';

test('a press on the other link while the page still scrolls marks it at once, and nothing else after it', async () => {
  const tab = await open({ width: 1280 });
  const at = await places(tab);
  for (const [from, first, moving, then, names] of [
    [0, 'films', 'scrollY > 500', 'games', 'Films true,Games true'],
    [END, 'games', `scrollY < ${END} - 500`, 'films', 'Games true,Films true'],
  ]) {
    await tab.eval(jump(from));
    await tab.eval(settled);
    await tab.eval(WATCH);
    await tab.click(at[first]);
    await tab.wait(moving);
    await tab.click(at[then]);
    await tab.eval(settled);
    assert.equal(await tab.eval(changes), names);
  }
  // A scroll away from where the press leads, once under way, is the visitor's own.
  await tab.eval(jump(0));
  await tab.eval(settled);
  await tab.click(at.films);
  await tab.wait('scrollY > 500');
  await tab.eval(jump(0));
  await tab.eval(frames);
  assert.equal(await tab.eval(MARKED), 'Games true');
  await tab.close();
});

test('a tap on a link is no scroll by hand, and a finger that drags is one', async () => {
  const tab = await open({ width: 390, height: 720 });
  const at = await places(tab);
  await tab.eval(WATCH);
  await tab.tap(at.films);
  await tab.wait('scrollY > 500');
  await tab.tap(at.films);
  await tab.eval(settled);
  assert.equal(await tab.eval(changes), 'Films true');
  await tab.tap(at.games);
  await tab.eval(`dispatchEvent(new Event('touchmove'))`);
  assert.equal(await tab.eval(MARKED), 'Films true', 'the page has not moved yet, and the finger has');
  await tab.close();
});

test('in a window very low or very tall the link pressed stays the marked one', async () => {
  const low = await open({ width: 320, height: 200, reducedMotion: true });
  await low.click((await places(low)).films);
  await low.later(300);
  await low.eval(frames);
  assert.equal(await low.eval(MARKED), 'Films true');
  await low.close();
  // Windows that the whole page fits in, so that no press scrolls them.
  for (const [height, id, name] of [[3600, 'films', 'Films'], [4600, 'games', 'Games']]) {
    const tab = await open({ width: 1280, height });
    assert.equal(await tab.eval('document.documentElement.scrollHeight - innerHeight'), 0, `${height}`);
    await tab.click((await places(tab))[id]);
    // Longer than a press waits for its scroll to start.
    await delay(1300);
    assert.equal(await tab.eval(MARKED), `${name} true`, `${height}`);
    await tab.close();
  }
});

test('under reduced motion a press jumps, and the mark changes with no transition', async () => {
  const tab = await open({ width: 1280, reducedMotion: true });
  await tab.click(LINK('films'));
  await tab.eval(frames);
  assert.ok(Math.abs(await tab.eval(top('#films')) - 92) <= 1);
  assert.equal(await tab.eval(MARKED), 'Films true');
  assert.equal(await tab.eval("getComputedStyle(document.querySelector('.app-bar ul a')).transitionDuration"), '0s');
  await tab.close();
});

test('an old address with its query behind the fragment is put right before the visit is counted', async () => {
  const SENT = `window.sent = [];
    navigator.sendBeacon = (url, body) => { sent.push(JSON.parse(body)); return true; };`;
  for (const [address, expected, section] of [
    ['#films?ref=old', '/?ref=old#films', 'films'], ['#games?ref=old', '/?ref=old#games', 'games'],
    ['?utm_source=a#films?ref=old', '/?utm_source=a&ref=old#films', 'films'],
  ]) {
    const tab = await open({ first: SENT }, address);
    await tab.wait("sent.some(({ n }) => n === 'view')");
    await tab.eval(settled);
    assert.equal(await tab.eval('location.pathname + location.search + location.hash'), expected);
    assert.equal(await tab.eval("sent.find(({ n }) => n === 'view').cr"), 'old', address);
    if (section === 'films') assert.ok(Math.abs(await tab.eval(top('#films')) - 92) <= 1, address);
    else assert.equal(await tab.eval('scrollY'), 0, address);
    assert.equal(await tab.eval(MARKED), section === 'films' ? 'Films true' : 'Games true', address);
    await tab.close();
  }
  // Nothing else in an address is touched.
  for (const address of ['#films', '#support?ref=x', '?ref=y']) {
    const tab = await open({}, address);
    assert.equal(await tab.eval('location.search + location.hash'), address);
    await tab.close();
  }
});

test('each landscape is drawn once, by its own script, and the logo wears one hat', async () => {
  // New Year's Eve has a hat, whatever day the test runs.
  const day = 'const Real = Date; window.Date = class extends Real { constructor(...parts) { super(...(parts.length ? parts : [2026, 11, 31, 12])); } };';
  const tab = await open({ first: day });
  await tab.wait("document.querySelectorAll('.scene.on').length === 2");
  await tab.later(300);
  assert.deepEqual(await tab.eval("[...document.querySelectorAll('.scene')].map((scene) => [scene.dataset.place, scene.querySelectorAll('canvas').length])"),
    [['harbor', 2], ['drivein', 2]]);
  assert.equal(await tab.eval("document.querySelectorAll('.app-name .hat').length"), 1);
  assert.deepEqual(tab.problems.filter((problem) => !beacon(problem)), []);
  await tab.close();
});

// The sky of the style sheet, which stands there without the script and before it: its colour where a lead ends,
// against the lead's own. The films' sky fades in from the page's ground, which its words are as far from.
const ON_SKY = (id) => `(() => {
  const scene = document.querySelector('#${id} .scene');
  const lead = document.querySelector('#${id} .lead');
  const image = getComputedStyle(scene).backgroundImage;
  const stops = [...image.matchAll(/rgb\\(([^)]*)\\)(?: ([\\d.]+)%)?/g)]
    .map(([, rgb, at], i, all) => [at === undefined ? i / (all.length - 1) : at / 100, rgb.split(',').map(Number)]);
  const box = scene.getBoundingClientRect();
  const at = (lead.getBoundingClientRect().bottom - box.top) / box.height;
  const next = stops.findIndex(([stop]) => stop >= at);
  const [[from, one], [to, two]] = [stops[next - 1], stops[next]];
  const light = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0.05);
  const words = light(getComputedStyle(lead).color.match(/\\d+/g).map(Number));
  const contrast = (rgb) => Math.max(light(rgb), words) / Math.min(light(rgb), words);
  const ground = getComputedStyle(document.body).backgroundColor.match(/\\d+/g).map(Number);
  return Math.min(contrast(one.map((v, i) => v + (two[i] - v) * (at - from) / (to - from))), contrast(ground));
})()`;

test('the words over each landscape are 4.5:1 without the script too, in both themes', async () => {
  for (const dark of [true, false]) {
    for (const [width, height] of [[1440, 640], [1024, 600], [901, 700], [390, 844], [320, 568]]) {
      const tab = await open({ width, height, dark, scripts: false });
      for (const id of ['games', 'films']) {
        const ratio = await tab.eval(ON_SKY(id));
        assert.ok(ratio >= 4.5, `${id}, ${width}x${height}, ${dark ? 'dark' : 'light'}: ${ratio}`);
      }
      await tab.close();
    }
  }
});

test("the account's mark sits in the bar, and its menu opens under it with the page scrolled", async () => {
  for (const width of [320, 1280]) {
    const tab = await open({ width });
    await tab.wait("document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')");
    await tab.eval(jump(1200));
    await tab.eval(frames);
    const found = await tab.eval(`(() => {
      const root = document.querySelector('#mark > *').shadowRoot;
      const button = root.querySelector('button');
      const at = button.getBoundingClientRect();
      const on = document.elementFromPoint(at.x + 22, at.y + 22) === document.querySelector('#mark > *');
      button.click();
      const box = root.querySelector('[role="group"]');
      return new Promise((done) => setTimeout(() => done({ on, button: at.toJSON(), menu: box.getBoundingClientRect().toJSON(),
        width: document.documentElement.clientWidth }), 500));
    })()`);
    assert.ok(found.on, `${width}: the mark can be pressed`);
    assert.ok(found.button.top >= 0 && found.button.bottom <= 68, `${width}`);
    assert.ok(found.menu.top >= found.button.bottom - 4 && found.menu.top < 140 && found.menu.height > 40, `${width}: ${JSON.stringify(found)}`);
    assert.ok(found.menu.left >= 0 && found.menu.right <= found.width, `${width}`);
    assert.deepEqual(tab.problems.filter((problem) => !beacon(problem)), []);
    await tab.close();
  }
});

test('where the script of the page does not come, the browser gives the scrolled bar its ground', async () => {
  const built = path.join(folder, 'up/fronts/public/store');
  const whole = readFileSync(path.join(built, 'index.html'), 'utf8');
  const bare = whole.replace(/<script type="module" src="\/front\.js"><\/script>/, '');
  assert.notEqual(bare, whole);
  writeFileSync(path.join(built, 'bare.html'), bare);
  const tab = await open({ width: 1280 }, 'bare.html');
  const ground = "getComputedStyle(document.querySelector('.app-bar'), '::before').opacity";
  await tab.eval(frames);
  assert.equal(await tab.eval(ground), '0');
  await tab.eval(jump(900));
  await tab.eval(frames);
  assert.equal(await tab.eval(ground), '1');
  await tab.close();
});

test('a price is shown as this browser is asked for it', async () => {
  // English, so that the page is the English one, and away from the US.
  const tab = await open({ language: 'en-DE', zone: 'Europe/Berlin' });
  await tab.wait(`document.querySelector('#${PAID} .price').innerText === 'Free to start, US$2.99 for all of it'`);
  await tab.close();
});

// Words as long as real ones get, for what the bar and the headings are tight on.
const LONG = { Games: 'Juegos', Films: 'Pel\u00edculas', 'Games and films': 'Spiele und Filme' };

test('a page in another language fits at 320 px, its bar in one line', async () => {
  const built = path.join(folder, 'up/fronts/public/store');
  writeFileSync(path.join(built, 'l/de/index.html'), translatePage(readFileSync(path.join(built, 'index.html'), 'utf8'), 'de', { words: LONG }));
  const tab = await open({ width: 320 }, 'l/de/index.html');
  await tab.wait("document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')");
  const found = await tab.eval(`(() => ({
    lang: document.documentElement.lang,
    wide: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    bar: [...document.querySelectorAll('.app-bar ul a')].map((a) => [Math.round(a.getBoundingClientRect().height), a.getBoundingClientRect().right]),
    mark: document.querySelector('#mark').getBoundingClientRect().left,
  }))()`);
  assert.equal(found.lang, 'de');
  assert.equal(found.wide[0], found.wide[1]);
  assert.ok(found.bar.every(([height, right]) => height === 44 && right <= found.mark), JSON.stringify(found.bar));
  await tab.close();
});

test('paper gets no landscape, no ground under the bar and a bar that does not stay', async () => {
  const tab = await open({});
  const printed = await tab.eval(`Object.fromEntries([...document.styleSheets].flatMap(({ cssRules }) => [...cssRules])
    .filter(({ media }) => media?.mediaText === 'print').flatMap(({ cssRules }) => [...cssRules])
    .map(({ selectorText, style }) => [selectorText, style.cssText]))`);
  assert.match(printed['.app-bar'], /position: static/);
  assert.match(printed['.app-bar::before'], /display: none/);
  assert.match(printed['.scene'], /display: none/);
  await tab.close();
});

test('the page tells the counter who recolours it, that a controller is used, and what was in use', { timeout: 60_000 }, async () => {
  const tab = await open({ width: 1280, height: 720 });
  try {
    await tab.eval(`window.told = []; const send = window.visits.send; window.visits.send = (n, d) => { told.push([n, d]); send(n, d); }; true`);
    await tab.eval(`window.byPad = true; document.querySelector('.card .stretch').focus({ focusVisible: true }); true`);
    await delay(6500);
    const told = await tab.eval('window.told');
    assert.deepEqual(told.filter(([name]) => name === 'controller'), [['controller', { std: false }]], 'once');
    const seen = told.filter(([name]) => name === 'seen').map(([, data]) => data);
    assert.ok(seen.some((data) => data.at === 'games'));
    assert.ok(seen.some((data) => data.by === 'controller'));
  } finally {
    await tab.close();
  }
});
