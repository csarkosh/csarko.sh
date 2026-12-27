// The front pages of games. and films. as the build writes them. The lists of games and films are read
// from docs/, so one added there does not break these tests.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { cardLink, escapeHtml, FILM_NOTICE, loadFilm, loadGame, sortProjects } from '../../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { titleOf } from '../../accounts/titles.mjs';
import { build } from '../build.mjs';
import { priceLine } from '../page.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const out = mkdtempSync(path.join(tmpdir(), 'fronts-pages-'));
const folder = (copy) => pathToFileURL(`${out}/${copy}/`);

// `under` is the path below the site's root that holds the page's files.
const PAGES = {
  games: { docs: 'games', load: loadGame, under: 'home/', marker: 'app-preview', other: 'films' },
  films: { docs: 'films', load: loadFilm, under: '', marker: 'film-poster', other: 'games' },
};

before(async () => {
  for (const copy of ['live', 'test']) {
    for (const which of Object.keys(PAGES)) await build(which, copyOf(copy), folder(copy));
  }
});
after(() => rmSync(out, { recursive: true, force: true }));

const site = (which, copy = 'live') => path.join(out, copy, 'public', which);
const file = (which, name, copy) => readFileSync(path.join(site(which, copy), PAGES[which].under, name), 'utf8');
const page = (which, copy) => file(which, 'index.html', copy);

const projectsOf = (which) => {
  const { docs, load } = PAGES[which];
  const dir = path.join(ROOT, 'docs', docs);
  return sortProjects(readdirSync(dir).filter((name) => name.endsWith('.md'))
    .map((name) => load(name, readFileSync(path.join(dir, name), 'utf8'))));
};
const slugs = (html) => [...html.matchAll(/<li class="card[^"]*" id="([^"]+)"/g)].map((match) => match[1]);
const cardOf = (html, slug) => new RegExp(`<li class="card[^"]*" id="${slug}"[\\s\\S]*?\\n      </li>`).exec(html)[0];
const between = (html, marker, slug) => new RegExp(`<!-- generated:${marker}:${slug} -->([\\s\\S]*?)<!-- /generated:${marker}:${slug} -->`).exec(html)[1].trim();

test('games. lists the games of docs/games and films. the films of docs/films, in their order', () => {
  for (const which of Object.keys(PAGES)) {
    assert.deepEqual(slugs(page(which)), projectsOf(which).map((project) => project.slug), which);
  }
  for (const [own, slug] of [['games', 'day-hike'], ['films', 'the-last-trail']]) {
    assert.ok(slugs(page(own)).includes(slug), `${slug} is on ${own}.`);
    assert.ok(!slugs(page(PAGES[own].other)).includes(slug), `${slug} is on no other page`);
  }
});

// A card has a link only if its file says where to play or watch, and a picture only if it has an `alt`
// (a game may have neither yet).
function assertCard(html, which, project) {
  const { marker, under } = PAGES[which];
  const card = cardOf(html, project.slug);
  const title = project.account === undefined ? null : titleOf(project.account, 'live');
  assert.ok(card.includes(`<h2 class="project-title">${project.titleHtml}</h2>`), project.slug);
  assert.ok(card.includes(`<p>${escapeHtml(project.description)}</p>`), project.slug);
  assert.ok(card.includes(`<p class="price">${escapeHtml(priceLine(title, copyOf('live')))}</p>`), project.slug);
  assert.equal(card.includes(FILM_NOTICE), which === 'films', project.slug);
  const address = project.play ?? project.watch;
  if (address) {
    assert.ok(card.includes(cardLink(project)), project.slug);
    assert.ok(card.includes(`href="${escapeHtml(address)}"`), project.slug);
    assert.match(card, which === 'games' ? />Play in your browser <svg/ : />Watch on YouTube <svg/);
  } else {
    assert.ok(!card.includes('<a '), `${project.slug} has no link`);
  }
  if (project.alt) {
    // The picture is the one of /projects, with its files where this page has them.
    const projectsHtml = readFileSync(path.join(ROOT, 'public/projects/index.html'), 'utf8');
    const finished = between(projectsHtml, marker, project.slug).replaceAll('/assets/', `/${under}assets/`);
    assert.ok(finished.startsWith('<picture'), project.slug);
    assert.equal(between(card, marker, project.slug), finished, project.slug);
  } else {
    assert.ok(!card.includes('<picture'), `${project.slug} has no picture`);
  }
}

test('a card has its picture, title, description, price line and link', () => {
  for (const which of Object.keys(PAGES)) {
    for (const project of projectsOf(which)) assertCard(page(which), which, project);
  }
});

test('a game may have no link or no picture yet, and one still in development says so', async () => {
  const docs = path.join(out, 'new-games');
  mkdirSync(path.join(docs, 'games'), { recursive: true });
  const made = (slug, status, more = '') => {
    const text = `---\ndescription: A made-up game, with a description long enough to pass the seventy characters.\nstatus: ${status}\ntags: TypeScript\n${more}---\n# A game\n\nText.\n`;
    writeFileSync(path.join(docs, 'games', `${slug}.md`), text);
    return loadGame(`${slug}.md`, text);
  };
  const coming = made('a-coming-game', 'in-development', 'account: dayhike\n');
  const bare = made('a-bare-game', 'playable', 'play: https://games.csarko.sh/dayhike/\naccount: dayhike\n');
  await build('games', copyOf('live'), folder('new'), pathToFileURL(`${docs}/`));
  const html = page('games', 'new');
  for (const project of [coming, bare]) assertCard(html, 'games', project);
  assert.ok(cardOf(html, coming.slug).includes('<p class="project-kicker">In development</p>'), 'it is not out yet');
  assert.ok(!cardOf(html, bare.slug).includes('project-kicker'), 'a playable game needs no such line');
});

// A card adds about 3 KB and a page has the HTML budget of any page, so these are compacted, as /projects is.
test('the styles and structured data of a page are compacted', () => {
  for (const which of Object.keys(PAGES)) {
    const styles = /\/\* \/generated:fonts \*\/([\s\S]*?)<\/style>/.exec(page(which))[1].trim();
    assert.ok(!styles.includes('/*'), `${which}: no comments`);
    assert.ok(!/^[ \t]/m.test(styles), `${which}: no indents`);
    const data = /<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/.exec(page(which))[1];
    assert.equal(data, JSON.stringify(JSON.parse(data)).replace(/</g, '\\u003c'), which);
  }
});

test('every file a page names is in its folder, and the games page keeps its own under /home/', () => {
  for (const [which, { under }] of Object.entries(PAGES)) {
    const named = [...new Set(page(which).match(/(?<=["\s,(])\/[\w./-]+\.(?:avif|webp|jpg|png|svg|ico|woff2|js)/g))];
    assert.ok(named.some((url) => url.endsWith('.woff2')) && named.some((url) => url.endsWith('.avif')), which);
    const missing = named.filter((url) => !existsSync(path.join(site(which), url)));
    assert.deepEqual(missing, [], which);
    // The icons stand at the root, where a browser asks for them.
    const elsewhere = named.filter((url) => !url.startsWith(`/${under}`) && !/^\/(favicon|apple-touch-icon)/.test(url));
    assert.deepEqual(elsewhere, [], which);
  }
  assert.ok(!existsSync(path.join(site('games'), 'assets')), 'nothing of the games page is in /assets/');
});

test('the price line: free, or the price of all of it when the title has one and is on sale', () => {
  const live = copyOf('live');
  assert.equal(priceLine(titleOf('dayhike', 'live'), live), 'Free');
  assert.equal(priceLine(titleOf('noisefloor', 'live'), live), 'Free'); // not on sale there yet
  assert.equal(priceLine(titleOf('noisefloor', 'test'), copyOf('test')), 'Free to start, $3.99 for all of it');
  assert.equal(priceLine(null, live), 'Free'); // a film without an account title
});

test('an account key that names no title stops the build and names the file', async () => {
  const docs = path.join(out, 'docs');
  mkdirSync(path.join(docs, 'games'), { recursive: true });
  writeFileSync(path.join(docs, 'games/a-game.md'), '---\ndescription: A made-up game, with a description long enough to pass the seventy characters.\nstatus: playable\ntags: TypeScript\naccount: nosuchtitle\n---\n# A game\n\nText.\n');
  await assert.rejects(build('games', copyOf('live'), folder('bad'), pathToFileURL(`${docs}/`)),
    /^Error: docs\/games\/a-game\.md: account "nosuchtitle" names no title/);
  assert.ok(!existsSync(site('games', 'bad')), 'nothing is written');
});

// A docs folder of the test's own with one made-up project in it.
function madeDocs(name, kind, slug, more) {
  const docs = path.join(out, name);
  mkdirSync(path.join(docs, kind), { recursive: true });
  const about = 'description: A made-up project, with a description long enough to pass the seventy characters.\n';
  const fields = kind === 'games' ? 'status: playable\ntags: TypeScript\n'
    : 'watch: https://www.youtube.com/shorts/C1XsDuJE4MQ\nreleased: 2026-10-29\nruntime: 0:56\nalt: A made-up poster.\ntags: Horror\nmodel: Video model: Veo 3.1\n';
  writeFileSync(path.join(docs, kind, `${slug}.md`), `---\n${about}${fields}${more}---\n# A project\n\nText.\n`);
  return pathToFileURL(`${docs}/`);
}

test('a game that does not name its own title stops the build and names the file', async () => {
  const cases = [
    ['no-account', 'games', '', /^Error: docs\/games\/a-project\.md: .*add "account: <id>"/],
    ['film-title', 'games', 'account: films\n', /^Error: docs\/games\/a-project\.md: account "films" .*front, not a game/],
    ['game-title', 'films', 'account: dayhike\n', /^Error: docs\/films\/a-project\.md: account "dayhike" .*game, not a film/],
    ['other-path', 'games', 'play: https://games.csarko.sh/downbelow/\naccount: dayhike\n',
      /^Error: docs\/games\/a-project\.md: play is at \/downbelow\/, but .*"dayhike".* \/dayhike\//],
  ];
  for (const [name, kind, more, message] of cases) {
    const docs = madeDocs(name, kind, 'a-project', more);
    await assert.rejects(build(kind, copyOf('live'), folder(name), docs), message, name);
    assert.ok(!existsSync(site(kind, name)), `${name}: nothing is written`);
  }
  // Only the paths are compared (a game may still name an old host), and a film needs no title.
  await build('games', copyOf('live'), folder('old-host'),
    madeDocs('old-host-docs', 'games', 'a-project', 'play: https://game.csarko.sh/dayhike/\naccount: dayhike\n'));
  // The poster's words are the real film's, or the picture check would stop this build.
  const real = readFileSync(path.join(ROOT, 'docs/films/the-last-trail.md'), 'utf8');
  const docs = path.join(out, 'free-film-docs', 'films');
  mkdirSync(docs, { recursive: true });
  writeFileSync(path.join(docs, 'the-last-trail.md'), real);
  await build('films', copyOf('live'), folder('free-film'), pathToFileURL(`${path.dirname(docs)}/`));
  assert.ok(cardOf(page('films', 'free-film'), 'the-last-trail').includes('<p class="price">Free</p>'));
});

test('a picture whose words are not the file\'s stops the build', async () => {
  const docs = madeDocs('stale-alt', 'games', 'day-hike', 'account: dayhike\nalt: Other words than the picture has\n');
  await assert.rejects(build('games', copyOf('live'), folder('stale'), docs), /alt.*day-hike.*generate-assets\.sh|day-hike.*alt.*generate-assets\.sh/);
  assert.ok(!existsSync(site('games', 'stale')), 'nothing is written');
});

test('a title\'s price reaches its card where it is on sale', async () => {
  const docs = madeDocs('paid', 'games', 'a-project', 'play: https://games.csarko.sh/noisefloor/\naccount: noisefloor\n');
  for (const [copy, line] of [['local', 'Free to start, $3.99 for all of it'], ['live', 'Free']]) {
    await build('games', copyOf(copy), folder(`paid-${copy}`), docs);
    assert.ok(cardOf(page('games', `paid-${copy}`), 'a-project').includes(`<p class="price">${line}</p>`), copy);
  }
});

// csarko.sh's admin checks the paths visited on a host against that host's sitemap.
test('films. has a robots.txt and a sitemap of its one page, at its copy\'s address', async () => {
  await build('films', copyOf('local'), folder('local'));
  for (const copy of ['live', 'local']) {
    const { films } = copyOf(copy);
    assert.equal(file('films', 'robots.txt', copy), `User-agent: *\nAllow: /\n\nSitemap: ${films}/sitemap.xml\n`, copy);
    assert.equal(file('films', 'sitemap.xml', copy),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${films}/</loc>\n  </url>\n</urlset>\n`, copy);
    assert.ok(page('films', copy).includes(`<link rel="canonical" href="${films}/"`), copy);
  }
});

test('both pages are canonical at their own root, /home/index.html included', () => {
  for (const which of Object.keys(PAGES)) {
    for (const copy of ['live', 'test']) {
      const canonicals = [...page(which, copy).matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((match) => match[1]);
      assert.deepEqual(canonicals, [`${copyOf(copy)[which]}/`], `${which}, ${copy}`);
    }
  }
});

test('the games page counts visits through https://csarko.sh/v, the films page through /v', () => {
  for (const [which, beacon] of [['games', 'https://csarko.sh/v'], ['films', '/v']]) {
    const { under } = PAGES[which];
    const scripts = [...page(which).matchAll(/<script\b(?![^>]*ld\+json)([^>]*)>/g)].map((match) => match[1].trim()
      .replace(/\.[0-9a-f]{8}\.js/, '.js'));
    assert.deepEqual(scripts, [
      `type="module" src="/${under}front.js"`,
      `defer src="/${under}assets/visits.js" data-visits="${beacon}"`,
      `defer src="/${under}assets/vitals.js"`,
    ], which);
  }
});

test('the dancer\'s files are in their folder, name no address outside it, and weigh little', () => {
  for (const [which, { under }] of Object.entries(PAGES)) {
    const dir = path.join(site(which), under, 'dance');
    const files = readdirSync(dir).map((name) => readFileSync(path.join(dir, name), 'utf8'));
    assert.ok(files.length > 0 && files.every((code) => !/https?:|fetch\(|storage|cookie/i.test(code)), which);
    assert.match(file(which, 'front.js'), /import\('\.\/dance\/show\.js'\)/);
    // As they go over the wire.
    assert.ok(files.reduce((sum, code) => sum + gzipSync(code).length, 0) < 24_000, which);
    assert.ok(!page(which).includes('dance/'), 'the page itself does not fetch them');
  }
});

test('front.js names one address outside the site, the copy\'s account.js', () => {
  for (const which of Object.keys(PAGES)) {
    for (const copy of ['live', 'test']) {
      const code = file(which, 'front.js', copy);
      assert.deepEqual(code.match(/(?:https?:)?\/\/[\w-]+\.[^\s'"`)]+/g), [`${copyOf(copy).origin}/v1/account.js`], `${which}, ${copy}`);
    }
  }
});

test('both pages link Terms, Privacy, Refunds and Support at the copy\'s accounts address', () => {
  for (const which of Object.keys(PAGES)) {
    for (const copy of ['live', 'test']) {
      const footer = /<footer>[\s\S]*<\/footer>/.exec(page(which, copy))[0];
      const links = [...footer.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((match) => [match[2], match[1]]);
      const { origin } = copyOf(copy);
      assert.deepEqual(links, [['Terms', `${origin}/terms`], ['Privacy', `${origin}/privacy`],
        ['Refunds', `${origin}/refunds`], ['Support', `${origin}/terms#support`]], `${which}, ${copy}`);
    }
  }
});

test('each page has its heading and lead, and a bar with the logo, both pages, its own marked, and the mark\'s place', () => {
  const words = {
    games: ['Games', 'Horror games that run in your browser. Nothing to install.'],
    films: ['Films', 'Short horror films.'],
  };
  const { games, films } = copyOf('live');
  for (const [which, [heading, lead]] of Object.entries(words)) {
    const html = page(which);
    assert.ok(html.includes(`<h1>${heading}</h1>`), which);
    assert.ok(html.includes(`<p class="lead">${lead}</p>`), which);
    const bar = /<header class="app-bar">[\s\S]*?<\/header>/.exec(html)[0];
    // Both pages carry the same links in the same order, so a link stays where it is.
    assert.deepEqual([...bar.matchAll(/<a [^>]*href="([^"]*)"([^>]*)>(?:<img [^>]*alt="([^"]*)"[^>]*>|([^<]*))<\/a>/g)]
      .map(([, href, more, alt, text]) => [alt ?? text, href, more.trim()]), [
      ['Games', `${games}/`, which === 'games' ? 'aria-current="page"' : ''],
      ['Films', `${films}/`, which === 'films' ? 'aria-current="page"' : ''],
    ], which);
    // The logo leads nowhere: it dances. It is the site's with its two colours in each other's place.
    const logo = `${which === 'games' ? 'home/' : ''}logo.svg`;
    assert.ok(bar.includes(`<button type="button" class="app-name" aria-label="csarko.sh: make the logo dance"><img src="/${logo}" alt="" width="32" height="32" /></button>`), which);
    const [tile, letters] = [/<rect [^>]*fill="([^"]*)"/, /<text [^>]*fill="([^"]*)"/];
    const [favicon, own] = ['favicon.svg', logo].map((file) => readFileSync(path.join(site(which), file), 'utf8'));
    assert.deepEqual([tile.exec(own)[1], letters.exec(own)[1]], ['#7dd3c0', '#0a0b0e'], which);
    assert.equal(own.replace(/#\w{6}/g, ''), favicon.replace(/#\w{6}/g, ''), `${which}: nothing else differs`);
    assert.ok(bar.includes(`<span class="mark" id="mark" data-title="${which}"></span>`), which);
  }
});

test('each page gives the menu of the mark the colours of the site, dark and light, with text at 4.5:1 at least', () => {
  const rgba = (colour) => (colour.startsWith('#')
    ? [...colour.slice(1).matchAll(/../g)].map(([pair]) => parseInt(pair, 16))
    : colour.match(/[\d.]+/g).map(Number));
  const over = ([r, g, b, a = 1], under) => [r, g, b].map((part, i) => part * a + under[i] * (1 - a));
  const light = (colour) => colour.map((part) => part / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
    .reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  for (const which of Object.keys(PAGES)) {
    const html = page(which);
    const mark = /\.mark\s*\{([^}]*)\}/.exec(html)[1];
    for (const [name, token] of [['ground', 'surface'], ['edge', 'border'], ['ink', 'text'], ['muted', 'muted'],
      ['lit', 'accent-soft'], ['shadow', 'menu-shadow']]) {
      assert.match(mark, new RegExp(`--acct-menu-${name}:\\s*var\\(--${token}\\)`), `${which}: ${name}`);
    }
    const dark = /(?<![\w-]):root\s*\{([^}]*)\}/.exec(html)[1];
    const lightBlock = /prefers-color-scheme:\s*light\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(html)[1];
    for (const [theme, block] of [['dark', dark], ['light', lightBlock]]) {
      const value = (token) => new RegExp(`--${token}:\\s*([^;]+);`).exec(block)?.[1].trim();
      assert.ok(value('menu-shadow'), `${which}, ${theme}`);
      const surface = over(rgba(value('surface')), [0, 0, 0]);
      const lit = over(rgba(value('accent-soft')), surface);
      for (const [ink, ground] of [['text', surface], ['muted', surface], ['text', lit]]) {
        const found = contrast(rgba(value(ink)), ground);
        assert.ok(found >= 4.5, `${which}, ${theme}: --${ink} on ${ground}: ${found}`);
      }
    }
  }
});

test('films. answers a missing address with a page that leads home; games. has no 404.html', () => {
  const missing = readFileSync(path.join(site('films'), '404.html'), 'utf8');
  assert.ok(missing.includes('<meta name="robots" content="noindex" />'));
  assert.ok(missing.includes('<a class="home" href="/">Films</a>'));
  // The site's own sentence speaks of csarko.sh and its home page, and this button leads elsewhere.
  assert.ok(missing.includes('<p>The link may be old.</p>'));
  assert.ok(!/<script\b/.test(missing), 'no script');
  assert.ok(!existsSync(path.join(site('games'), '404.html')), 'its stray.html takes that place');
});
