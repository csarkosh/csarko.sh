// The front pages in a real browser, built into a folder of the test's own and served by the local copy of
// the account site, whose games. and films. hosts serve them. They list docs/ as it is and one made-up game
// more, not out yet and with no preview, as a new one may be: its card has no link and no picture.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as buildAccounts } from '../../accounts/build.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { startLocal } from '../../accounts/dev.mjs';
import { createBrowser, freePort, signIn } from '../../accounts/test/helpers.mjs';
import { launch } from '../../accounts/test/browser/chrome.mjs';
import { build } from '../build.mjs';
import { translatePage } from '../../words/translate.mjs';

// The made-up games have no translations.
process.env.WORDS_MISSING = 'mark';

const folder = mkdtempSync(path.join(tmpdir(), 'fronts-browser-'));
const PAGES = { games: '/home', films: '/' };
const DOCS = new URL('../../docs/', import.meta.url);
const docs = pathToFileURL(`${folder}/docs/`);
const MADE_UP = 'a-coming-game';
// And one that is sold, as the local copy sells Noise Floor.
const PAID = 'a-paid-game';
const locals = {}; // `up` has the accounts site, `down` one that answers 503
const down = [];
const asked = [];
let chrome;

/** Builds both pages for the accounts site at `origin` and serves them on the local games. and films. hosts. */
async function start(name, origin) {
  const port = await freePort();
  const at = (host) => `http://${host}.csarko.localhost:${port}`;
  const copy = { ...copyOf('local'), origin: origin ?? at('accounts'), games: at('games'), films: at('films') };
  const into = (part) => pathToFileURL(`${folder}/${name}/${part}/`);
  await buildAccounts(copy, into('accounts'));
  for (const which of Object.keys(PAGES)) await build(which, copy, into('fronts'), docs);
  const local = await startLocal({ port, folder: path.join(folder, name, 'accounts'), copy });
  return { ...local, url: (which) => `${at(which)}${PAGES[which]}` };
}

before(async () => {
  for (const kind of Object.keys(PAGES)) cpSync(new URL(`${kind}/`, DOCS), new URL(`${kind}/`, docs), { recursive: true });
  writeFileSync(new URL(`games/${MADE_UP}.md`, docs),
    '---\ndescription: A made-up game, with a description long enough to pass the seventy characters.\nstatus: in-development\ntags: TypeScript\naccount: dayhike\n---\n# A game\n\nText.\n');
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

test('with scripts off every card, price line and link is there', async () => {
  for (const which of Object.keys(PAGES)) {
    for (const width of [390, 1280]) {
      const tab = await chrome.open(locals.up.url(which), { width, scripts: false });
      const { cards, logo, bar, foot } = await tab.eval(SEEN);
      assert.ok(cards.length >= 2, which);
      for (const card of cards) {
        assert.ok(card.price.startsWith('Free'), `${card.id}: ${card.price}`);
        if (card.link) assert.ok(card.link.href.startsWith('https://'), card.id);
        for (const box of [card.box, card.priceBox, card.link?.box, card.picture]) {
          assert.notEqual(box, 'not seen', `${which} at ${width}: ${card.id}`);
        }
      }
      // These two are out, each with its link and its picture.
      const own = cards.find((card) => card.id === (which === 'games' ? 'day-hike' : 'the-last-trail'));
      assert.ok(own.link && own.picture !== 'none', which);
      if (which === 'games') {
        const coming = cards.find((card) => card.id === MADE_UP);
        assert.deepEqual([coming.link, coming.picture], [null, 'none']);
      }
      assert.deepEqual(bar.map((a) => a.words), ['Games', 'Films']);
      assert.notEqual(logo, 'not seen', `${which} at ${width}`);
      assert.deepEqual(foot.map((a) => a.words), ['Terms', 'Privacy', 'Support']);
      assert.ok([...bar, ...foot].every((a) => a.box !== 'not seen'), `${which} at ${width}`);
      await tab.wait(LOADED);
      assert.deepEqual(tab.problems, []);
      await tab.close();
    }
  }
});

test('with accounts answering 503 the page is the same, nothing moves, and the console holds no uncaught error', async () => {
  for (const which of Object.keys(PAGES)) {
    const still = await chrome.open(locals.down.url(which), { width: 390, scripts: false });
    const before = await still.eval(SEEN);
    await still.close();

    asked.length = 0;
    const tab = await chrome.open(locals.down.url(which), { width: 390 });
    for (const end = Date.now() + 10_000; !asked.includes('/v1/account.js') && Date.now() < end;) await tab.later(50);
    assert.ok(asked.includes('/v1/account.js'), 'the page asked for account.js');
    await tab.later(500);
    assert.deepEqual(await tab.eval(SEEN), before, which);
    assert.equal(await tab.eval("document.querySelector('#mark').childElementCount"), 0, 'the slot stays empty');
    assert.equal(await tab.eval(`new Promise((done) => {
      let moved = 0;
      new PerformanceObserver((list) => list.getEntries().forEach((shift) => { moved += shift.value; }))
        .observe({ type: 'layout-shift', buffered: true });
      setTimeout(() => done(moved), 100);
    })`), 0, `${which}: nothing moves`);
    // The browser's own lines about what it could not load are all there is.
    const own = tab.problems.filter((problem) => !/^(Failed to load resource|Access to script)/.test(problem) && !beacon(problem));
    assert.deepEqual(own, [], which);
    await tab.close();
  }
});

test('the bar has the logo, Games and Films on its left, and only the page you are on is lit', async () => {
  const look = `(() => [...document.querySelectorAll('.app-bar .app-name, .app-bar a')].map((a) => {
    const lit = getComputedStyle(a, '::before');
    const { left, right, height } = a.getBoundingClientRect();
    const painted = lit.content !== 'none' && lit.backgroundColor !== 'rgba(0, 0, 0, 0)';
    return { left, right, height, colour: getComputedStyle(a).color, lit: painted ? lit.backgroundColor : null };
  }))()`;
  for (const which of Object.keys(PAGES)) {
    for (const width of [320, 1280]) {
      for (const dark of [true, false]) {
        const at = `${which} at ${width}, ${dark ? 'dark' : 'light'}`;
        const tab = await chrome.open(locals.up.url(which), { width, dark, scripts: false });
        const [logo, games, films] = await tab.eval(look);
        await tab.wait("document.querySelector('.app-name img').naturalWidth > 0");
        const [current, other] = which === 'games' ? [games, films] : [films, games];
        assert.ok(logo.right <= games.left && games.right <= films.left, at);
        assert.ok(films.right - logo.left < 220, `${at}: together at the left`);
        assert.ok([logo, games, films].every((a) => a.height >= 44), `${at}: each can be tapped`);
        assert.ok(current.lit && !/, 0\)$/.test(current.lit), at);
        assert.deepEqual([logo.lit, other.lit], [null, null], at);
        assert.notEqual(current.colour, other.colour, at);
        await tab.close();
      }
    }
  }
});

test("the mark's menu wears the page's colours, in the dark and in the light theme", async () => {
  for (const which of Object.keys(PAGES)) {
    for (const dark of [true, false]) {
      const at = `${which}, ${dark ? 'dark' : 'light'}`;
      const tab = await chrome.open(locals.up.url(which), { dark });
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
  }
});

test('the mark sits in the bar at 320, 390 and 1280 px without a horizontal scroll', async () => {
  for (const which of Object.keys(PAGES)) {
    for (const width of [320, 390, 1280]) {
      const still = await chrome.open(locals.up.url(which), { width, scripts: false });
      const before = await still.eval(SEEN);
      await still.close();

      const tab = await chrome.open(locals.up.url(which), { width });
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
      const at = `${which} at ${width}`;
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
  }
});

const PRICES = "Object.fromEntries([...document.querySelectorAll('main li.card')].map((li) => [li.id, li.querySelector('.price').innerText]))";
const DRAWN = "document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')";

test('the front page shows "Yours" on an owned title, and US$2.99 outside the US', async () => {
  const stripe = locals.up.fakes.stripe;
  const url = locals.up.url('games');
  // English, so that the page is the English one, and away from the US.
  const away = await chrome.open(url, { language: 'en-DE', zone: 'Europe/Berlin' });
  await away.wait(`(${PRICES})['${PAID}'] === 'Free to start, US$2.99 for all of it'`);
  assert.equal((await away.eval(PRICES))['day-hike'], 'Free');
  await away.close();

  const ada = createBrowser(locals.up.origin);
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
      { ...cookie, name: '__session', value: ada.cookie('__session'), url: locals.up.origin, httpOnly: true },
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

// What a card and the hero measure, from 320 to 1440 px.
const LAID = `(() => {
  const rect = (element) => element.getBoundingClientRect();
  const cards = [...document.querySelectorAll('main li.card')];
  const media = cards.map((li) => li.querySelector('.project-media')).filter(Boolean);
  return {
    wide: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    columns: getComputedStyle(document.querySelector('.project-list')).gridTemplateColumns.split(' ').length,
    media: media.map((box) => Math.round(rect(box).width)),
    // How much of a picture's width its frame leaves, in percent.
    shown: media.map((box) => { const img = box.querySelector('img'); return Math.round(rect(img).width / (rect(img).height * img.width / img.height) * 100); }),
    // The parts of a card stay inside it.
    outside: cards.filter((li) => [...li.querySelectorAll('.tags li, .facts dd, .price, .card-link')]
      .some((part) => rect(part).right > rect(li).right || rect(part).bottom > rect(li).bottom)).map((li) => li.id),
    hero: rect(document.querySelector('.hero')).toJSON(),
    words: rect(document.querySelector('.hero .lead')).bottom,
    links: [...document.querySelectorAll('.card-link, footer a')].map((a) => rect(a).right),
    // A press on a tag is a press on the card's link. Last, since it scrolls.
    missed: cards.filter((li) => {
      const tag = li.querySelector('.card-link') && li.querySelector('.tags li');
      if (!tag) return false;
      tag.scrollIntoView({ block: 'center', behavior: 'instant' });
      const { x, y, width, height } = rect(tag);
      return document.elementFromPoint(x + width / 2, y + height / 2) !== li.querySelector('.card-link');
    }).map((li) => li.id),
  };
})()`;

test('the cards stand in their columns, their pictures in their shape, and nothing runs off the side', async () => {
  const columns = { games: [[320, 1], [640, 1], [1120, 1], [1121, 2], [1440, 2]], films: [[320, 1], [640, 1], [1120, 1], [1121, 2], [1440, 2]] };
  for (const [which, widths] of Object.entries(columns)) {
    for (const [width, expected] of widths) {
      const at = `${which} at ${width}`;
      const tab = await chrome.open(locals.up.url(which), { width, scripts: false });
      const found = await tab.eval(LAID);
      assert.equal(found.wide[0], found.wide[1], `${at}: no horizontal scroll`);
      assert.equal(found.columns, expected, at);
      assert.deepEqual([...new Set(found.media)], [width > 640 ? 212 : 128], at);
      assert.deepEqual([found.outside, found.missed], [[], []], at);
      // A game's cover has its title in it, which must stay whole.
      if (which === 'games') assert.ok(found.shown.every((part) => part >= 93), `${at}: ${found.shown}`);
      assert.ok(found.links.every((right) => right <= found.wide[1]), at);
      // The hero starts under the bar. On a phone the landscape has its own room below the words.
      assert.equal(found.hero.top, 0, at);
      if (width <= 640) assert.ok(found.hero.bottom - found.words >= 330, at);
      else assert.ok(found.hero.height >= 560 && found.hero.height <= 720, `${at}: ${found.hero.height}`);
      await tab.close();
    }
  }
});

test('a card in focus lifts a little, whole, and nothing moves under less motion', async () => {
  const at = `(() => {
    const card = document.querySelector('main li.card');
    return ['.project-media', '.project-desc', '.card-link'].map((part) => Math.round(card.querySelector(part).getBoundingClientRect().top));
  })()`;
  for (const which of Object.keys(PAGES)) {
    for (const reducedMotion of [false, true]) {
      const tab = await chrome.open(locals.up.url(which), { width: 1280, reducedMotion });
      const places = await tab.eval(at);
      await tab.eval("document.querySelector('main li.card .card-link').focus({ preventScroll: true })");
      // Longer than the lift takes.
      await tab.eval('new Promise((done) => setTimeout(done, 600))');
      assert.deepEqual(await tab.eval(at), places.map((top) => top - (reducedMotion ? 0 : 2)), `${which}, less motion ${reducedMotion}`);
      await tab.close();
    }
  }
});

// The sky of the style sheet, which stands there without the script and before it: its colour where the lead
// ends, against the lead's own. The window is wide and low, where the words reach furthest down the sky.
const ON_SKY = `(() => {
  const scene = document.querySelector('.scene');
  const lead = document.querySelector('.hero .lead');
  const image = getComputedStyle(scene).backgroundImage;
  const stops = [...image.matchAll(/rgb\\(([^)]*)\\)(?: ([\\d.]+)%)?/g)]
    .map(([, rgb, at], i, all) => [at === undefined ? i / (all.length - 1) : at / 100, rgb.split(',').map(Number)]);
  const box = scene.getBoundingClientRect();
  const at = (lead.getBoundingClientRect().bottom - box.top) / box.height;
  const next = stops.findIndex(([stop]) => stop >= at);
  const [[from, one], [to, two]] = [stops[next - 1], stops[next]];
  const light = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0.05);
  const sky = light(one.map((v, i) => v + (two[i] - v) * (at - from) / (to - from)));
  const words = light(getComputedStyle(lead).color.match(/\\d+/g).map(Number));
  return Math.max(sky, words) / Math.min(sky, words);
})()`;

test('the words over the sky are 4.5:1 without the script too, in both themes', async () => {
  for (const which of Object.keys(PAGES)) {
    for (const dark of [true, false]) {
      for (const [width, height] of [[1440, 640], [1024, 600], [901, 700], [390, 844], [320, 568]]) {
        const tab = await chrome.open(locals.up.url(which), { width, height, dark, scripts: false });
        const ratio = await tab.eval(ON_SKY);
        assert.ok(ratio >= 4.5, `${which}, ${width}x${height}, ${dark ? 'dark' : 'light'}: ${ratio}`);
        await tab.close();
      }
    }
  }
});

// Words as long as real ones get, for what a card and the bar are tight on.
const LONG = {
  Games: 'Juegos', Films: 'Pel\u00edculas',
  'Free': 'Kostenlos',
  'Free to start, <1/> for all of it': 'Der Anfang ist kostenlos, alles zusammen kostet <1/>',
  'Yours': 'Freigeschaltet',
  '<1>About <2/> min</1>\u00a0\u00b7 <3>Released <4/></3>': '<1>Ungef\u00e4hr <2/> Minuten</1>\u00a0\u00b7 <3>Ver\u00f6ffentlicht am <4/></3>',
  'Play in your <1>browser <2/></1>': 'Direkt im <1>Webbrowser <2/></1> spielen',
};

test('a page in another language fits at 320 px, and shows its own "Yours" and price', async () => {
  for (const which of Object.keys(PAGES)) {
    const built = path.join(folder, 'up/fronts/public', which, which === 'games' ? 'home' : '');
    const english = readFileSync(path.join(built, 'index.html'), 'utf8');
    writeFileSync(path.join(built, 'l/de/index.html'), translatePage(english, 'de', { words: LONG }));
    const url = `${locals.up.url(which).replace(/\/$/, '')}/l/de/index.html`;
    const tab = await chrome.open(url, { width: 320 });
    await tab.wait(DRAWN);
    const found = await tab.eval(`(() => {
      const right = (element) => Math.round(element.getBoundingClientRect().right);
      return {
        lang: document.documentElement.lang,
        wide: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
        bar: [...document.querySelectorAll('.app-bar ul a')].map((a) => [a.getClientRects().length, Math.round(a.getBoundingClientRect().height), right(a)]),
        mark: document.querySelector('#mark').getBoundingClientRect().left,
        // Nothing of a card sticks out of it.
        out: [...document.querySelectorAll('main li.card')].flatMap((card) => [...card.querySelectorAll('.project-body *:not(svg, path)')]
          .filter((part) => right(part) > right(card) + 1).map((part) => card.id + ' ' + part.className)),
      };
    })()`);
    assert.equal(found.lang, 'de', which);
    assert.equal(found.wide[0], found.wide[1], `${which}: no horizontal scroll`);
    assert.ok(found.bar.every(([, height, right]) => height === 44 && right <= found.mark), `${which}: ${JSON.stringify(found.bar)}`);
    assert.deepEqual(found.out, [], which);
    if (which === 'games') {
      await tab.wait(`document.querySelector('#${PAID} .price').innerText === 'Der Anfang ist kostenlos, alles zusammen kostet US$2.99' || document.querySelector('#${PAID} .price').innerText === 'Der Anfang ist kostenlos, alles zusammen kostet $2.99'`);
      assert.equal(await tab.eval("document.querySelector('#yours').content.textContent"), 'Freigeschaltet');
    }
    await tab.close();
  }
});
