// The one page of games and films on store., as the build writes it. Its cards are held to those of the two pages
// it takes the place of, so that nothing of a card changes on the way but the level of its heading.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { copyOf } from '../../accounts/copies.mjs';
import { sceneScript } from '../../look/build.mjs';
import { LANGUAGES } from '../../words/languages.mjs';
import { build } from '../build.mjs';

const out = mkdtempSync(path.join(tmpdir(), 'fronts-store-'));
const folder = (copy) => pathToFileURL(`${out}/${copy}/`);
const SECTIONS = { games: { old: 'home/index.html', place: 'harbor' }, films: { old: 'index.html', place: 'drivein' } };

before(async () => {
  for (const copy of ['live', 'local']) await build('store', copyOf(copy), folder(copy));
  for (const which of Object.keys(SECTIONS)) await build(which, copyOf('live'), folder('live'));
});
after(() => rmSync(out, { recursive: true, force: true }));

const site = (which = 'store', copy = 'live') => path.join(out, copy, 'public', which);
const file = (name, which, copy) => readFileSync(path.join(site(which, copy), name), 'utf8');
const page = (copy) => file('index.html', 'store', copy);
const oldPage = (which) => file(SECTIONS[which].old, which);
const sectionOf = (html, id) => new RegExp(`<section id="${id}"[\\s\\S]*?</section>`).exec(html)[0];
const cardsOf = (html) => [...html.matchAll(/<li class="card[^"]*" id="[^"]+"[\s\S]*?\n {6}<\/li>/g)].map((match) => match[0]);
const dataOf = (html) => JSON.parse(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/.exec(html)[1])['@graph'];

test('the page is games and then films, with one heading for a screen reader and one to be seen for each', () => {
  const html = page();
  assert.deepEqual([...html.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]), ['games', 'films']);
  assert.deepEqual([...html.matchAll(/<h1\b[^>]*>[^<]*<\/h1>/g)].map((match) => match[0]), ['<h1 class="sr-only">Games and films</h1>']);
  assert.deepEqual([...html.matchAll(/<h2\b[^>]*>([^<]*)<\/h2>/g)].map((match) => match[1]), ['Games', 'Films']);
  for (const [id, lead] of [['games', 'Horror games to play in your browser, alone or with a friend.'], ['films', "Short horror films I've created with AI."]]) {
    const section = sectionOf(html, id);
    assert.match(section, new RegExp(`^<section id="${id}" aria-labelledby="${id}-heading">\\s*<header class="hero">\\s*`
      + `<div class="scene" data-scene data-place="${SECTIONS[id].place}" aria-hidden="true"></div>\\s*<div class="wrap">\\s*`
      + `<h2 id="${id}-heading" data-calm>`), id);
    assert.ok(section.includes(`<p class="lead" data-calm>${lead}</p>`), id);
  }
});

test('each section has the cards its old page has, their titles a level down and their files at the root', () => {
  for (const which of Object.keys(SECTIONS)) {
    const old = cardsOf(oldPage(which)).map((card) => card
      .replace(/<h2 class="project-title"([^>]*)>([\s\S]*?)<\/h2>/, '<h3 class="project-title"$1>$2</h3>')
      .replaceAll('/home/assets/', '/assets/'));
    // Only the first game's picture is near the first screen.
    if (which === 'films') old[0] = old[0].replace('decoding="async"', 'loading="lazy" decoding="async"');
    const cards = cardsOf(sectionOf(page(), which));
    assert.ok(cards.length >= 1, which);
    assert.deepEqual(cards.map((card) => card.replace(/\s*loading="lazy"/g, '')), old.map((card) => card.replace(/\s*loading="lazy"/g, '')), which);
  }
});

test('the first game\'s picture is the only one that is not lazy', () => {
  const images = [...page().matchAll(/<img\b[^>]*decoding="async"[^>]*>/g)].map((match) => match[0]);
  assert.ok(images.length > 2);
  assert.ok(!images[0].includes('loading="lazy"'));
  assert.ok(images.slice(1).every((img) => img.includes('loading="lazy"')));
});

test('its own title and description, the store\'s address, and structured data that holds both lists', () => {
  for (const copy of ['live', 'local']) {
    const html = page(copy);
    const url = `${copyOf(copy).store}/`;
    const description = 'Horror games to play in your browser, alone or with a friend. Short horror films I&#39;ve created with AI.';
    assert.ok(html.includes('<title>Games and films by Cyrus Sarkosh</title>'), copy);
    assert.match(html, /<meta property="og:title" content="Games and films by Cyrus Sarkosh"/);
    assert.ok(html.includes(`<meta name="description" content="${description.replace('&#39;', "'")}"`)
      || html.includes(`<meta name="description" content="${description}"`), copy);
    assert.ok(html.includes(`<link rel="canonical" href="${url}"`), copy);
    const [shown] = dataOf(html);
    assert.deepEqual([shown['@type'], shown.url, shown.name], ['CollectionPage', url, 'Games and films'], copy);
    assert.equal(shown.mainEntity.length, 2);
  }
  const lists = dataOf(page())[0].mainEntity;
  Object.keys(SECTIONS).forEach((which, i) => {
    assert.deepEqual(lists[i], dataOf(oldPage(which))[0].mainEntity, which);
  });
});

test('the bar links its two sections, games marked before any script, and asks for the store\'s mark', () => {
  const bar = /<header class="app-bar">[\s\S]*?<\/header>/.exec(page())[0];
  assert.deepEqual([...bar.matchAll(/<a href="([^"]*)"([^>]*)>([^<]*)<\/a>/g)].map(([, href, more, text]) => [text, href, more.trim()]),
    [['Games', '#games', 'aria-current="true"'], ['Films', '#films', '']]);
  assert.ok(bar.includes('<button type="button" class="app-name" aria-label="csarko.sh: make the logo dance">'));
  assert.ok(bar.includes('<span class="mark" id="mark" data-title="store"></span>'));
});

test('one script of its own, a landscape\'s script for each section, and visits counted on its own host', () => {
  const scripts = [...page().matchAll(/<script\b(?![^>]*ld\+json)([^>]*)>/g)].map((match) => match[1].trim().replace(/\.[0-9a-f]{8}\.js/, '.js'));
  assert.deepEqual(scripts, [
    'type="module" src="/front.js"',
    'type="module" src="/assets/scene-harbor.js"',
    // The landscape below the first screen does not take the line from what is on it.
    'type="module" fetchpriority="low" src="/assets/scene-drivein.js"',
    'defer src="/assets/visits.js" data-visits="/v"',
    'defer src="/assets/vitals.js"',
  ]);
  for (const { place } of Object.values(SECTIONS)) {
    const [name] = new RegExp(`scene-${place}\\.[0-9a-f]{8}\\.js`).exec(page());
    assert.equal(file(`assets/${name}`), sceneScript(place), place);
  }
});

test('the query of an old address is put right before anything else in the page\'s script', () => {
  for (const copy of ['live', 'local']) {
    const code = file('front.js', 'store', copy).replace(/^\s*\/\/.*\n/gm, '').trimStart();
    assert.ok(code.startsWith('const late = '), copy);
    assert.deepEqual(code.match(/(?:https?:)?\/\/[\w-]+\.[^\s'"`)]+/g), [`${copyOf(copy).origin}/v1/account.js`], copy);
  }
});

test('every file the page names is in its folder, and the dancer\'s with them', () => {
  const named = [...new Set(page().match(/(?<=["\s,(])\/[\w./-]+\.(?:avif|webp|jpg|png|svg|ico|woff2|js)/g))];
  assert.ok(named.some((url) => url.endsWith('.woff2')) && named.some((url) => url.endsWith('.avif')));
  assert.deepEqual(named.filter((url) => !existsSync(path.join(site(), url))), []);
  for (const name of ['body.js', 'figure.js', 'moves.js', 'show.js']) assert.ok(existsSync(path.join(site(), 'dance', name)), name);
});

test('a robots.txt and a sitemap of its one page, and a page for unknown addresses that leads home', () => {
  for (const copy of ['live', 'local']) {
    const { store } = copyOf(copy);
    assert.equal(file('robots.txt', 'store', copy), `User-agent: *\nAllow: /\n\nSitemap: ${store}/sitemap.xml\n`);
    assert.deepEqual([...file('sitemap.xml', 'store', copy).matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]), [`${store}/`]);
  }
  const missing = file('404.html');
  assert.ok(missing.includes('<meta name="robots" content="noindex" />'));
  assert.ok(missing.includes('<a class="home" href="/">Games and films</a>'));
  assert.ok(!/<script\b/.test(missing));
});

test('every language has its page and its page for unknown addresses, at the one address', () => {
  for (const { code, html: lang } of LANGUAGES) {
    for (const name of ['index.html', '404.html']) {
      const html = file(`l/${code}/${name}`);
      if (code === 'en') {
        assert.equal(html, file(name), name);
        continue;
      }
      assert.ok(html.includes(`<html lang="${lang}"`), `${code} ${name}`);
      assert.ok(!html.includes(`[${code}] `), `${code} ${name} has a sentence without a translation`);
    }
    if (code === 'en') continue;
    const html = file(`l/${code}/index.html`);
    for (const english of ['<title>Games and films by Cyrus Sarkosh</title>', '>Games and films</h1>', 'created with AI.</p>']) {
      assert.ok(!html.includes(english), `${code}: ${english}`);
    }
    assert.ok(html.includes(`<link rel="canonical" href="${copyOf('live').store}/"`), code);
  }
});
