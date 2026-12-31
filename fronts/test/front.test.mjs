// The store page's cards and the account's mark in a real browser, built into a folder of the test's own and
// served by the local copy of the account site, whose store. host serves it. It lists docs/ as it is and two
// made-up games more: one not out yet and with no preview, as a new one may be (its card has no link and no
// picture), and one that is sold, as the local copy sells Noise Floor. The bar, the sections and the landscapes
// are held in store-front.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as buildAccounts } from '../../accounts/build.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { startLocal } from '../../accounts/dev.mjs';
import { createBrowser, freePort, signIn } from '../../accounts/test/helpers.mjs';
import { launch } from '../../accounts/test/browser/chrome.mjs';
import { build } from '../build.mjs';
import { LANGUAGES } from '../../words/languages.mjs';

// The made-up games have no translations.
process.env.WORDS_MISSING = 'mark';

const folder = mkdtempSync(path.join(tmpdir(), 'fronts-browser-'));
const DOCS = new URL('../../docs/', import.meta.url);
const docs = pathToFileURL(`${folder}/docs/`);
const MADE_UP = 'a-coming-game';
const PAID = 'a-paid-game';
let local;
let chrome;

before(async () => {
  for (const kind of ['games', 'films']) cpSync(new URL(`${kind}/`, DOCS), new URL(`${kind}/`, docs), { recursive: true });
  for (const [slug, account] of [[MADE_UP, 'dayhike'], [PAID, 'noisefloor']]) {
    writeFileSync(new URL(`games/${slug}.md`, docs),
      `---\ndescription: A made-up game, with a description long enough to pass the seventy characters.\nstatus: in-development\ntags: TypeScript\naccount: ${account}\n---\n# A game\n\nText.\n`);
  }
  const port = await freePort();
  const at = (host) => `http://${host}.csarko.localhost:${port}`;
  const copy = { ...copyOf('local'), origin: at('accounts'), games: at('games'), films: at('films'), store: at('store') };
  const into = (part) => pathToFileURL(`${folder}/${part}/`);
  await buildAccounts(copy, into('accounts'));
  await build('store', copy, into('fronts'), docs);
  local = { ...await startLocal({ port, folder: path.join(folder, 'accounts'), copy }), url: `${at('store')}/` };
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  await local?.close();
  rmSync(folder, { recursive: true, force: true });
});

// What a visitor sees: every card with its price and link, the links of the bar and the foot, and where each is.
const SEEN = `(() => {
  const box = (element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const seen = element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && width > 0 && height > 0;
    return seen ? [x, y, width, height].map(Math.round).join(' ') : 'not seen';
  };
  // A game with nowhere to play it yet has no link.
  const link = (a) => a && { words: a.innerText.trim() || a.querySelector('img')?.alt, href: a.href, box: box(a) };
  return {
    cards: [...document.querySelectorAll('main li.card')].map((li) => ({
      id: li.id, box: box(li), price: li.querySelector('.price').innerText, priceBox: box(li.querySelector('.price')),
      link: link(li.querySelector('.card-link')),
      picture: li.querySelector('img') ? box(li.querySelector('img')) : 'none',
    })),
    logo: box(document.querySelector('header button.app-name')),
    bar: [...document.querySelectorAll('header a')].map(link),
    foot: [...document.querySelectorAll('footer a')].map(link),
  };
})()`;
const LOADED = "[...document.images].every((image) => image.complete && image.naturalWidth > 0)";
// What the browser says of a request that got no page: the beacon has nowhere to go here.
const beacon = (problem) => /\/v$/.test(problem);

test('a game with nowhere to play it and no preview yet has a whole card all the same', async () => {
  for (const width of [390, 1280]) {
    const tab = await chrome.open(local.url, { width, scripts: false });
    const coming = (await tab.eval(SEEN)).cards.find((card) => card.id === MADE_UP);
    assert.deepEqual([coming.link, coming.picture], [null, 'none'], `${width}`);
    assert.ok(coming.box !== 'not seen' && coming.priceBox !== 'not seen', `${width}`);
    await tab.wait(LOADED);
    assert.deepEqual(tab.problems, []);
    await tab.close();
  }
});

test("the mark's menu wears the page's colours, in the dark and in the light theme", async () => {
  for (const dark of [true, false]) {
    const at = dark ? 'dark' : 'light';
    const tab = await chrome.open(local.url, { dark });
    await tab.wait("document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')");
    const found = await tab.eval(`(() => {
      const root = document.querySelector('#mark > *').shadowRoot;
      root.querySelector('button').click();
      const box = root.querySelector('[role="group"]');
      const of = (element, name) => getComputedStyle(element)[name];
      const body = document.body.appendChild(document.createElement('i'));
      const token = (name) => {
        body.style.color = 'var(' + name + ')';
        return of(body, 'color');
      };
      return {
        menu: [of(box, 'backgroundColor'), of(box, 'borderTopColor'), of(box.querySelector('button'), 'color'),
          of(box.querySelector('p'), 'color'), of(box.querySelector('button'), 'backgroundColor'),
          of(box, 'boxShadow').replace(/ 0px 12px 32px.*/, '')],
        site: ['--surface', '--border', '--text', '--muted', '--accent-soft', '--menu-shadow'].map(token),
      };
    })()`);
    assert.deepEqual(found.menu, found.site, at);
    assert.deepEqual(tab.problems.filter((problem) => !beacon(problem)), [], at);
    await tab.close();
  }
});

test('the mark sits in the bar at 320, 390 and 1280 px without a horizontal scroll', async () => {
  for (const width of [320, 390, 1280]) {
    const still = await chrome.open(local.url, { width, scripts: false });
    const before = await still.eval(SEEN);
    await still.close();

    const tab = await chrome.open(local.url, { width });
    await tab.wait("document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')");
    const found = await tab.eval(`(() => {
      const rect = (element) => element.getBoundingClientRect().toJSON();
      const slot = document.querySelector('#mark');
      const button = slot.firstElementChild.shadowRoot.querySelector('button');
      return {
        slot: rect(slot), button: rect(button), bar: rect(document.querySelector('.app-bar')),
        name: button.getAttribute('aria-label'),
        last: rect(document.querySelector('.app-bar ul')).right,
        scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth,
      };
    })()`);
    const at = `${width}`;
    assert.equal(found.name, 'Sign in', at);
    assert.deepEqual([found.button.width, found.button.height], [44, 44], at);
    assert.deepEqual([found.button.x, found.button.y], [found.slot.x, found.slot.y], at);
    assert.ok(found.button.top >= found.bar.top && found.button.bottom <= found.bar.bottom, at);
    assert.ok(found.button.left >= found.last && found.button.right <= found.width, at);
    assert.equal(found.scroll, found.width, `${at}: no horizontal scroll`);
    // Drawing it moves nothing.
    assert.deepEqual(await tab.eval(SEEN), before, at);
    assert.deepEqual(tab.problems.filter((problem) => !beacon(problem)), [], at);
    await tab.close();
  }
});

const PRICES = "Object.fromEntries([...document.querySelectorAll('main li.card')].map((li) => [li.id, li.querySelector('.price').innerText]))";
const DRAWN = "document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')";

test('the page shows "Yours" on an owned title, and US$2.99 outside the US', async () => {
  const { stripe } = local.fakes;
  const { url } = local;
  // English, so that the page is the English one, and away from the US.
  const away = await chrome.open(url, { language: 'en-DE', zone: 'Europe/Berlin' });
  await away.wait(`(${PRICES})['${PAID}'] === 'Free to start, US$2.99 for all of it'`);
  assert.equal((await away.eval(PRICES))['day-hike'], 'Free');
  await away.close();

  const ada = createBrowser(local.origin);
  await signIn(ada);
  const { body: me } = await ada.call('/api/me', {});
  const { body } = await ada.call('/api/checkout', { title: 'noisefloor', number: me.person.number });
  stripe.pay(body.id, { country: 'US' });
  await stripe.send('checkout.session.completed', body.id);

  for (const dark of [true, false]) {
    const tab = await chrome.open('about:blank', { dark });
    const cookie = { path: '/', secure: true, sameSite: 'Lax' };
    const mark = copyOf('local').hintCookie;
    await tab.setCookies([
      { ...cookie, name: '__session', value: ada.cookie('__session'), url: local.origin, httpOnly: true },
      { ...cookie, name: mark, value: ada.cookie(mark), domain: '.csarko.localhost' },
    ]);
    await tab.go(url);
    await tab.wait(DRAWN);
    await tab.wait("document.querySelector('.yours') !== null");
    const found = await tab.eval(PRICES);
    assert.equal(found[PAID], 'Yours');
    assert.deepEqual(Object.entries(found).filter(([id, line]) => id !== PAID && line === 'Yours'), []);
    const colours = await tab.eval(`(() => {
      const probe = document.body.appendChild(document.createElement('i'));
      const token = (name) => { probe.style.color = 'var(' + name + ')'; return getComputedStyle(probe).color; };
      const style = getComputedStyle(document.querySelector('.yours'));
      return [[style.color, style.backgroundColor, style.borderTopColor], ['--accent', '--accent-soft', '--accent-border'].map(token)];
    })()`);
    assert.deepEqual(colours[0], colours[1]);
    // "Yours" goes with the sign-out, without a reload: one in another tab takes the mark's cookie away, and the
    // other is from this page's own mark, which ends the session.
    await tab.eval('window.same = true');
    if (dark) {
      await tab.eval(`document.cookie = '${mark}=; domain=.csarko.localhost; path=/; secure; max-age=0'`);
    } else {
      await tab.eval("document.querySelector('#mark > *').shadowRoot.querySelector('button').click()");
      await tab.eval(`[...document.querySelector('#mark > *').shadowRoot.querySelectorAll('.box button')]
        .find((button) => button.textContent === 'Sign out').click()`);
    }
    await tab.wait("document.querySelector('.yours') === null");
    assert.equal((await tab.eval(PRICES))[PAID], 'Free to start, $2.99 for all of it');
    assert.equal(await tab.eval('window.same'), true);
    assert.deepEqual(tab.problems.filter((problem) => !beacon(problem)), []);
    await tab.close();
  }
});

test('a card in focus lifts a little, whole, and nothing moves under less motion', async () => {
  const at = `(() => {
    const card = document.querySelector('main li.card');
    return ['.project-media', '.project-desc', '.card-link'].map((part) => Math.round(card.querySelector(part).getBoundingClientRect().top));
  })()`;
  for (const reducedMotion of [false, true]) {
    const tab = await chrome.open(local.url, { width: 1280, reducedMotion });
    const places = await tab.eval(at);
    await tab.eval("document.querySelector('main li.card .card-link').focus({ preventScroll: true })");
    // Longer than the lift takes.
    await tab.eval('new Promise((done) => setTimeout(done, 600))');
    assert.deepEqual(await tab.eval(at), places.map((top) => top - (reducedMotion ? 0 : 2)), `less motion ${reducedMotion}`);
    await tab.close();
  }
});

// In the words the page really has, in every language it is built in.
test('the cards of the page in each language hold their words at 320 px', async () => {
  for (const { code, html: lang } of LANGUAGES) {
    const tab = await chrome.open(`${local.url}l/${code}/index.html`, { width: 320, scripts: false });
    const found = await tab.eval(`(() => {
      const right = (element) => Math.round(element.getBoundingClientRect().right);
      return {
        lang: document.documentElement.lang,
        wide: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
        // Nothing of a card sticks out of it.
        out: [...document.querySelectorAll('main li.card')].flatMap((card) => [...card.querySelectorAll('.project-body *:not(svg, path)')]
          .filter((part) => right(part) > right(card) + 1).map((part) => [card.id, part.tagName, part.textContent.trim().slice(0, 40)].join(' '))),
      };
    })()`);
    assert.equal(found.lang, lang);
    assert.equal(found.wide[0], found.wide[1], `${code}: no horizontal scroll`);
    assert.deepEqual(found.out, [], code);
    await tab.close();
  }
});

test('a page in another language shows its own "Yours" and price', async () => {
  const tab = await chrome.open(`${local.url}l/de/index.html`);
  await tab.wait(`/^Kostenlos starten, alles für (US)?\\$2[.,]99$/.test(document.querySelector('#${PAID} .price').innerText.replaceAll('\\u00a0', ' '))`);
  assert.equal(await tab.eval("document.querySelector('#yours').content.textContent"), 'Gehört dir');
  await tab.close();
});
