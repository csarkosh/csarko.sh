// The cards of the store's page, and what the page takes from the site, as the build writes them. The lists of
// games and films are read from docs/, so one added there does not break these tests. What is the page's own as
// a whole (headings, bar, scripts, files, robots.txt, 404 page, languages) is held in store.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { cardLink, escapeHtml, FILM_NOTICE, loadFilm, loadGame, sortProjects } from '../../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { titleOf } from '../../accounts/titles.mjs';
import { sceneScript } from '../../look/build.mjs';
import { build } from '../build.mjs';
import { factLines, fitPicture, frontPage, priceLine } from '../page.mjs';
import { LANGUAGES } from '../../words/languages.mjs';
import { segmentsOf } from '../../words/translate.mjs';

// The made-up projects of some tests have no translations. The real ones must: see "every language has its pages".
process.env.WORDS_MISSING = 'mark';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const out = mkdtempSync(path.join(tmpdir(), 'fronts-pages-'));
const folder = (copy) => pathToFileURL(`${out}/${copy}/`);

const SECTIONS = {
  games: { load: loadGame, marker: 'app-preview', kind: 'game', place: 'harbor' },
  films: { load: loadFilm, marker: 'film-poster', kind: 'film', place: 'drivein' },
};

before(async () => {
  for (const copy of ['live', 'test']) await build('store', copyOf(copy), folder(copy));
});
after(() => rmSync(out, { recursive: true, force: true }));

const site = (copy = 'live') => path.join(out, copy, 'public/store');
const file = (name, copy) => readFileSync(path.join(site(copy), name), 'utf8');
const page = (copy) => file('index.html', copy);
const section = (which, copy) => new RegExp(`<section id="${which}"[\\s\\S]*?</section>`).exec(page(copy))[0];

const projectsOf = (which) => {
  const dir = path.join(ROOT, 'docs', which);
  return sortProjects(readdirSync(dir).filter((name) => name.endsWith('.md'))
    .map((name) => SECTIONS[which].load(name, readFileSync(path.join(dir, name), 'utf8'))));
};
const slugs = (html) => [...html.matchAll(/<li class="card[^"]*" id="([^"]+)"/g)].map((match) => match[1]);
const cardOf = (html, slug) => new RegExp(`<li class="card[^"]*" id="${slug}"[\\s\\S]*?\\n      </li>`).exec(html)[0];
const between = (html, marker, slug) => new RegExp(`<!-- generated:${marker}:${slug} -->([\\s\\S]*?)<!-- /generated:${marker}:${slug} -->`).exec(html)[1].trim();
// The finished pictures of the cards, as generate-assets.sh writes them, each with an empty alt.
const PICTURES = JSON.parse(readFileSync(path.join(ROOT, 'fronts/pictures.json'), 'utf8'));

test('each section lists the projects of its folder in docs/, in their order', () => {
  for (const which of Object.keys(SECTIONS)) {
    assert.deepEqual(slugs(section(which)), projectsOf(which).map((project) => project.slug), which);
  }
  assert.ok(slugs(section('games')).includes('day-hike'));
  assert.ok(slugs(section('films')).includes('the-last-trail'));
});

// A card has a link only if its file says where to play or watch, and a picture only if it has an `alt`
// (a game may have neither yet).
function assertCard(html, which, project) {
  const { marker, kind } = SECTIONS[which];
  const card = cardOf(html, project.slug);
  const title = project.account === undefined ? null : titleOf(project.account, 'live');
  assert.ok(card.includes(`<h3 class="project-title" id="${project.slug}-title">${project.titleHtml}</h3>`), project.slug);
  assert.ok(card.includes(`<p>${escapeHtml(project.description)}</p>`), project.slug);
  assert.ok(card.includes(`<p class="price">${escapeHtml(priceLine(title, copyOf('live')))}</p>`), project.slug);
  assert.equal(card.includes(FILM_NOTICE), which === 'films', project.slug);
  const address = project.play ?? project.watch;
  if (address) {
    const named = `<a id="${project.slug}-link" aria-labelledby="${project.slug}-link ${project.slug}-title" `;
    // The last word and the arrow stay on one line; otherwise the link is cardLink's.
    assert.match(card, /<span class="last">\S+ <svg[\s\S]*?<\/svg><\/span>/, project.slug);
    const plain = card.replace(/<span class="last">([\s\S]*?<\/svg>)<\/span>/, '$1');
    assert.ok(plain.includes(cardLink(project).replace('<a ', named)), project.slug);
    assert.ok(card.includes(`href="${escapeHtml(address)}"`), project.slug);
    assert.match(plain, which === 'games' ? />Play in your browser <svg/ : />Watch on YouTube <svg/);
  } else {
    assert.ok(!card.includes('<a '), `${project.slug} has no link`);
  }
  // What is not out yet says so in a banner ahead of everything else, and nothing else does.
  assert.equal(/^<li [^>]*>\s*<p class="soon-banner">Coming soon<\/p>/.test(card), project.status === 'coming-soon', project.slug);
  if (project.alt) {
    // The picture is the finished one, fitted to a card, with its file's alt. The first game's is near the first screen.
    let finished = fitPicture(PICTURES[project.slug].replace(' alt=""', () => ` alt="${escapeHtml(project.alt)}"`), kind);
    if (which === 'games' && slugs(html)[0] === project.slug) finished = finished.replace(' loading="lazy"', '');
    assert.ok(finished.startsWith('<picture'), project.slug);
    assert.equal(between(card, marker, project.slug), finished, project.slug);
  } else {
    assert.ok(!card.includes('<picture'), `${project.slug} has no picture`);
  }
}

test('a card has its picture, title, description, price line and link', () => {
  for (const which of Object.keys(SECTIONS)) {
    for (const project of projectsOf(which)) assertCard(section(which), which, project);
  }
});

test('a game\'s card is tall at every width, a phone too, and no wide picture is copied for it', () => {
  const html = section('games');
  for (const project of projectsOf('games')) {
    const picture = between(cardOf(html, project.slug), 'app-preview', project.slug);
    if (!PICTURES[project.slug]?.startsWith('<picture class="portrait">')) continue;
    assert.ok(!picture.includes('max-width: 640px)"'), `${project.slug}: no source for a phone alone`);
    const shown = [...picture.matchAll(/\/assets\/([\w-]+?)(?:-\d+)?\.[0-9a-f]{8}\./g)].map((match) => match[1]);
    assert.ok(shown.length > 0 && shown.every((name) => name.includes('portrait')), `${project.slug}: ${shown}`);
    // The browser picks the file by how wide the picture stands in the card.
    for (const [, sizes] of picture.matchAll(/sizes="([^"]*)"/g)) {
      assert.equal(sizes, '(max-width: 640px) 128px, 212px', project.slug);
    }
  }
  const files = readdirSync(path.join(site(), 'assets')).filter((name) => /\.(avif|webp|jpg)$/.test(name));
  assert.ok(files.length > 0 && files.every((name) => page().includes(`/assets/${name}`)), 'every picture file is named by the page');
});

test('the finished pictures are the cards\' alone, and no file is left of a picture nothing shows', () => {
  const cards = [...projectsOf('games'), ...projectsOf('films')].filter((project) => project.alt).map((project) => project.slug);
  assert.deepEqual(Object.keys(PICTURES).sort(), cards.sort());
  const named = new Set(Object.values(PICTURES).flatMap((html) => [...html.matchAll(/\/assets\/([\w.-]+)/g)].map((match) => match[1])));
  const files = readdirSync(path.join(ROOT, 'public/assets')).filter((name) => /^(?:app|film)-/.test(name));
  assert.deepEqual(files.sort(), [...named].sort());
});

test('public/projects has the stable picture of every project, apps too, and no page', () => {
  const described = ['games', 'films', 'apps'].flatMap((kind) => readdirSync(path.join(ROOT, 'docs', kind))
    .filter((name) => name.endsWith('.md') && !name.endsWith('.install.md'))
    .filter((name) => /^alt:/m.test(readFileSync(path.join(ROOT, 'docs', kind, name), 'utf8')))
    .map((name) => `${name.slice(0, -3)}.jpg`));
  assert.deepEqual(readdirSync(path.join(ROOT, 'public/projects')).sort(), described.sort());
});

test('a finished picture is fitted to its card: a tall one for every game, a poster beside the words', () => {
  const tall = '<picture class="portrait">\n<source media="(max-width: 640px)" type="image/avif" srcset="/wide.avif 480w" sizes="calc(100vw - 94px)" />\n'
    + '<source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset="/wide-dark.avif 480w" />\n'
    + '<source media="(prefers-color-scheme: dark)" srcset="/tall-dark.avif 240w" sizes="240px" />\n<img src="/tall.jpg" alt="x" />\n</picture>';
  const fitted = fitPicture(tall, 'game');
  assert.ok(!fitted.includes('wide'), fitted);
  assert.ok(fitted.includes('<source media="(prefers-color-scheme: dark)" srcset="/tall-dark.avif 240w" sizes="(max-width: 640px)'), fitted);
  // A game with no tall picture keeps its own, which the card crops.
  const wide = '<picture>\n<source srcset="/wide.avif 480w" sizes="calc(100vw - 94px)" />\n<img src="/wide.jpg" alt="x" />\n</picture>';
  assert.equal(fitPicture(wide, 'game'), wide);
  assert.ok(fitPicture(wide, 'film').includes('sizes="(max-width: 640px) 170px, 310px"'));
});

test('every picture has its size, so that nothing shifts', () => {
  const images = [...page().matchAll(/<img\b[^>]*decoding="async"[^>]*>/g)].map((match) => match[0]);
  assert.ok(images.length > 2 && images.every((img) => /width="\d+" height="\d+"/.test(img)));
});

test('links that say the same words have different names for a screen reader', () => {
  const html = page();
  const textOf = (id) => new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</(?:a|h3)>`).exec(html)[1].replace(/<[^>]*>/g, '').trim();
  const names = [...html.matchAll(/<a [^>]*aria-labelledby="([^"]*)"/g)].map((match) => match[1].split(' ').map(textOf).join(' '));
  assert.ok(names.length > 1);
  assert.equal(new Set(names).size, names.length, String(names));
});

test('a game may have no link or no picture yet, and one still in development says so', async () => {
  const docs = emptyDocs('new-games');
  const made = (slug, status, more = '') => {
    const text = `---\ndescription: A made-up game, with a description long enough to pass the seventy characters.\nstatus: ${status}\ntags: TypeScript\n${more}---\n# A game\n\nText.\n`;
    writeFileSync(path.join(docs, 'games', `${slug}.md`), text);
    return loadGame(`${slug}.md`, text);
  };
  const coming = made('a-coming-game', 'in-development', 'account: dayhike\n');
  const bare = made('a-bare-game', 'playable', 'play: https://games.csarko.sh/dayhike/\naccount: dayhike\n');
  await build('store', copyOf('live'), folder('new'), pathToFileURL(`${docs}/`));
  const html = section('games', 'new');
  for (const project of [coming, bare]) assertCard(html, 'games', project);
  assert.ok(cardOf(html, coming.slug).includes('<p class="project-kicker">In development</p>'), 'it is not out yet');
  assert.ok(!cardOf(html, bare.slug).includes('project-kicker'), 'a playable game needs no such line');
});

// A card adds about 3 KB and a page has the HTML budget of any page, so these are compacted.
test('the styles and structured data of the page are compacted', () => {
  const styles = /\/\* \/generated:fonts \*\/([\s\S]*?)<\/style>/.exec(page())[1].trim();
  assert.ok(!styles.includes('/*'), 'no comments');
  assert.ok(!/^[ \t]/m.test(styles), 'no indents');
  const data = /<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/.exec(page())[1];
  assert.equal(data, JSON.stringify(JSON.parse(data)).replace(/</g, '\\u003c'));
});

test('the price line: free, or the price of all of it when the title has one and is on sale', () => {
  const live = copyOf('live');
  assert.equal(priceLine(titleOf('dayhike', 'live'), live), 'Free');
  assert.equal(priceLine(titleOf('noisefloor', 'live'), live), 'Free'); // not on sale there yet
  assert.equal(priceLine(titleOf('noisefloor', 'test'), copyOf('test')), 'Free to start, $2.99 for all of it');
  assert.equal(priceLine(null, live), 'Free'); // a film without an account title
});

// The words of a card's facts, their markup aside.
const textOf = (html) => html.replace(/<[^>]*>/g, '').replaceAll('&nbsp;', ' ').trim();
const linesOf = (html) => [...html.matchAll(/<div>([\s\S]*?)<\/div>/g)].map((match) => textOf(match[1]));

test('the facts: when a project came out, how long a game takes, about, and how long a film runs', () => {
  const game = { kind: 'game', playtime: [15], released: '2026-12-16' };
  assert.deepEqual(linesOf(factLines(game)), ['Release date: Dec 16, 2026', 'Play time: ~15 min']);
  assert.deepEqual(linesOf(factLines({ playtime: [5, 10] })), ['Play time: ~5-10 min']);
  assert.deepEqual(linesOf(factLines({ kind: 'film', released: '2026-10-29', runtime: '0:56' })), ['Release date: Oct 29, 2026', 'Length: 0:56']);
  assert.equal(factLines({ kind: 'game' }), '');
  // The numbers are marked off from the words, for a translation.
  assert.equal(factLines(game), '<dl class="facts"><div><dt>Release date:</dt> <dd><time datetime="2026-12-16" translate="no">Dec 16, 2026</time></dd></div>'
    + '<div><dt>Play time:</dt> <dd>~<span translate="no">15</span> min</dd></div></dl>');
});

test('the date of the facts is written in the page\'s language', () => {
  const film = { kind: 'film', released: '2026-10-29' };
  const date = new Intl.DateTimeFormat('de', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date('2026-10-29'));
  assert.ok(factLines(film, 'de').includes(`>${date}</time>`), date);
  const projects = projectsOf('films');
  const html = frontPage({ projects, copy: copyOf('live'), theme: ':root { color-scheme: dark; } :root { color-scheme: only light; }', pictures: new Map(), scene: ['/s.js'], lang: 'de' });
  assert.ok(html.includes(factLines(projects[0], 'de')));
});

test('each card has its description, its tags and its facts, then a foot with its link and its price', () => {
  for (const which of Object.keys(SECTIONS)) {
    for (const project of projectsOf(which)) {
      assert.ok(project.released, `${project.slug} has a release date`);
      assert.equal(Boolean(project.playtime), which === 'games', project.slug);
      const card = cardOf(section(which), project.slug);
      // A game shows its genres, not what it is built with.
      const tags = which === 'games' ? project.genres : project.tags;
      const list = tags.map((tag) => `<li>${escapeHtml(tag)}</li>`).join('');
      const places = ['<div class="project-desc', `aria-labelledby="${project.slug}-tags">${list}</ul>`, factLines(project), '<div class="card-foot">', ...(project.status === 'coming-soon' ? [] : ['<div class="card-links">']), '<p class="price">']
        .map((part) => card.indexOf(part));
      assert.ok(places.every((place, i) => place > (places[i - 1] ?? 0)), `${project.slug}: ${places}`);
    }
  }
});

test('an account key that names no title stops the build and names the file', async () => {
  const docs = emptyDocs('docs');
  writeFileSync(path.join(docs, 'games/a-game.md'), '---\ndescription: A made-up game, with a description long enough to pass the seventy characters.\nstatus: playable\ntags: TypeScript\naccount: nosuchtitle\n---\n# A game\n\nText.\n');
  await assert.rejects(build('store', copyOf('live'), folder('bad'), pathToFileURL(`${docs}/`)),
    /^Error: docs\/games\/a-game\.md: account "nosuchtitle" names no title/);
  assert.ok(!existsSync(site('bad')), 'nothing is written');
});

// A docs folder of the test's own, with no project yet.
function emptyDocs(name) {
  const docs = path.join(out, name);
  for (const kind of Object.keys(SECTIONS)) mkdirSync(path.join(docs, kind), { recursive: true });
  return docs;
}

// Such a folder with one made-up project in it.
function madeDocs(name, kind, slug, more) {
  const docs = emptyDocs(name);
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
    await assert.rejects(build('store', copyOf('live'), folder(name), docs), message, name);
    assert.ok(!existsSync(site(name)), `${name}: nothing is written`);
  }
  // Only the paths are compared (a game may still name an old host), and a film needs no title.
  await build('store', copyOf('live'), folder('old-host'),
    madeDocs('old-host-docs', 'games', 'a-project', 'play: https://game.csarko.sh/dayhike/\naccount: dayhike\n'));
  // The poster's words are the real film's, or the picture check would stop this build.
  const real = readFileSync(path.join(ROOT, 'docs/films/the-last-trail.md'), 'utf8');
  const docs = emptyDocs('free-film-docs');
  writeFileSync(path.join(docs, 'films/the-last-trail.md'), real);
  await build('store', copyOf('live'), folder('free-film'), pathToFileURL(`${docs}/`));
  assert.ok(cardOf(page('free-film'), 'the-last-trail').includes('<p class="price">Free</p>'));
});

test('a card\'s picture says what its file says now, and a picture that was never made stops the build', async () => {
  const docs = madeDocs('new-alt', 'games', 'day-hike', 'account: dayhike\nalt: Other words & "quotes"\n');
  await build('store', copyOf('live'), folder('new-alt'), docs);
  assert.ok(cardOf(page('new-alt'), 'day-hike').includes(' alt="Other words &amp; &quot;quotes&quot;" '));
  const unmade = madeDocs('unmade', 'games', 'a-project', 'account: dayhike\nalt: A picture nobody made\n');
  await assert.rejects(build('store', copyOf('live'), folder('unmade'), unmade), /no finished picture of a-project .*generate-assets\.sh/);
  assert.ok(!existsSync(site('unmade')), 'nothing is written');
});

test('a title\'s price reaches its card where it is on sale', async () => {
  const docs = madeDocs('paid', 'games', 'a-project', 'play: https://games.csarko.sh/noisefloor/\naccount: noisefloor\n');
  for (const [copy, line] of [['local', 'Free to start, <span class="amount" translate="no">$2.99</span> for all of it'], ['live', 'Free']]) {
    await build('store', copyOf(copy), folder(`paid-${copy}`), docs);
    assert.ok(cardOf(page(`paid-${copy}`), 'a-project').includes(`<p class="price">${line}</p>`), copy);
  }
});

test('the dancer\'s files are in their folder, name no address outside it, and weigh little', () => {
  const dir = path.join(site(), 'dance');
  const files = readdirSync(dir).map((name) => readFileSync(path.join(dir, name), 'utf8'));
  assert.ok(files.length > 0 && files.every((code) => !/https?:|fetch\(|storage|cookie/i.test(code)));
  assert.match(file('front.js'), /import\('\.\/dance\/show\.js'\)/);
  // As they go over the wire.
  assert.ok(files.reduce((sum, code) => sum + gzipSync(code).length, 0) < 24_000);
  assert.ok(!page().includes('dance/'), 'the page itself does not fetch them');
});

test('the page links Terms, Privacy and Support, and nothing else, at the copy\'s accounts address', () => {
  for (const copy of ['live', 'test']) {
    const footer = /<footer>[\s\S]*<\/footer>/.exec(page(copy))[0];
    const links = [...footer.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((match) => [match[2], match[1]]);
    const { origin } = copyOf(copy);
    assert.deepEqual(links, [['Terms', `${origin}/terms`], ['Privacy', `${origin}/privacy`], ['Support', `${origin}/terms#support`]], copy);
  }
});

// The logo leads nowhere: it dances. It is the site's with its two colours in each other's place.
test('the logo of the bar is the site\'s, its two colours swapped', () => {
  const bar = /<header class="app-bar">[\s\S]*?<\/header>/.exec(page())[0];
  assert.ok(bar.includes('<span class="logo"><img src="/logo.svg" alt="" width="34" height="34" /></span></button>'));
  const [tile, letters] = [/<rect [^>]*fill="([^"]*)"/, /<text [^>]*fill="([^"]*)"/];
  const [favicon, own] = ['favicon.svg', 'logo.svg'].map((name) => file(name));
  assert.deepEqual([tile.exec(own)[1], letters.exec(own)[1]], ['#7dd3c0', '#0a0b0e']);
  assert.equal(own.replace(/#\w{6}/g, ''), favicon.replace(/#\w{6}/g, ''), 'nothing else differs');
});

test('the menu of the mark has the colours of the site, dark and light, with text at 4.5:1 at least', () => {
  const rgba = (colour) => (colour.startsWith('#')
    ? [...colour.slice(1).matchAll(/../g)].map(([pair]) => parseInt(pair, 16))
    : colour.match(/[\d.]+/g).map(Number));
  const over = ([r, g, b, a = 1], under) => [r, g, b].map((part, i) => part * a + under[i] * (1 - a));
  const light = (colour) => colour.map((part) => part / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
    .reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  const html = page();
  const mark = /\.mark\s*\{([^}]*)\}/.exec(html)[1];
  for (const [name, token] of [['ground', 'surface'], ['edge', 'border'], ['ink', 'text'], ['muted', 'muted'],
    ['lit', 'accent-soft'], ['shadow', 'menu-shadow']]) {
    assert.match(mark, new RegExp(`--acct-menu-${name}:\\s*var\\(--${token}\\)`), name);
  }
  const dark = /(?<![\w-]):root\s*\{([^}]*)\}/.exec(html)[1];
  const lightBlock = /prefers-color-scheme:\s*light\),\s*print\s*\{\s*:root\s*\{([^}]*)\}/.exec(html)[1];
  for (const [theme, block] of [['dark', dark], ['light', lightBlock]]) {
    const value = (token) => new RegExp(`--${token}:\\s*([^;]+);`).exec(block)?.[1].trim();
    assert.ok(value('menu-shadow'), theme);
    const surface = over(rgba(value('surface')), [0, 0, 0]);
    const lit = over(rgba(value('accent-soft')), surface);
    for (const [ink, ground] of [['text', surface], ['muted', surface], ['text', lit]]) {
      const found = contrast(rgba(value(ink)), ground);
      assert.ok(found >= 4.5, `${theme}: --${ink} on ${ground}: ${found}`);
    }
  }
});

test('each section has its landscape: the scene first in its hero, and its script beside the page', () => {
  const html = page();
  assert.match(html, /\.hero\s*\{[^}]*margin-top:\s*-68px/);
  // The colour of the sky behind the bar, in each theme.
  assert.deepEqual([...html.matchAll(/<meta name="theme-color" content="([^"]*)"/g)].map((match) => match[1]), ['#22343c', '#c0d4dc']);
  for (const [which, { place }] of Object.entries(SECTIONS)) {
    assert.match(section(which), /<header class="hero">\s*<div class="scene" data-scene /, which);
    const [name, hash] = new RegExp(`scene-${place}\\.([0-9a-f]{8})\\.js`).exec(html);
    const code = file(`assets/${name}`);
    assert.equal(code, sceneScript(place), which);
    assert.equal(hash, createHash('sha256').update(code).digest('hex').slice(0, 8), which);
  }
});

test('paper gets no landscape and no room for one', () => {
  assert.match(page(), /@media print\s*\{\s*\.scene\s*\{\s*display:\s*none/);
  assert.match(page(), /@media print\s*\{[^@]*\.hero\s*\{\s*min-height:\s*0;\s*margin-top:\s*0;\s*padding-bottom:\s*0/);
});

test('the dancer has a teal of his own in each theme, whatever the accent is', () => {
  const html = page();
  const dark = /(?<![\w-]):root\s*\{([^}]*)\}/.exec(html)[1];
  const lightBlock = /prefers-color-scheme:\s*light\),\s*print\s*\{\s*:root\s*\{([^}]*)\}/.exec(html)[1];
  assert.match(dark, /--dancer:\s*#7dd3c0;/);
  assert.match(lightBlock, /--dancer:\s*#0a735f;/);
  assert.match(html, /\.app-name:active img\s*\{[^}]*var\(--dancer\)/);
});

// ---- the other languages

test('a translated page writes its dates in its language and leaves titles as they are', () => {
  const html = file('l/de/index.html');
  for (const which of Object.keys(SECTIONS)) {
    for (const project of projectsOf(which)) {
      const card = cardOf(html, project.slug);
      const date = new Intl.DateTimeFormat('de', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(project.released));
      assert.ok(card.includes(`translate="no">${date}</time>`), project.slug);
      assert.ok(card.includes(`id="${project.slug}-title">${project.titleHtml}</h3>`), project.slug);
    }
  }
});

test('a card\'s facts and price need one entry each, whatever their numbers, and "Yours" is in the page', async () => {
  const docs = madeDocs('words', 'games', 'a-project', 'released: 2026-10-29\nplaytime: 7-12\nplay: https://games.csarko.sh/noisefloor/\naccount: noisefloor\n');
  await build('store', copyOf('local'), folder('words'), docs);
  const keys = segmentsOf(page('words'));
  assert.ok(keys.includes('Free to start, <1/> for all of it'), keys.join('\n'));
  for (const key of ['Release date:', 'Play time:', '~<1/> min']) assert.ok(keys.includes(key), keys.join('\n'));
  assert.ok(keys.includes('Yours'));
  assert.ok(page('words').includes('<template id="yours"><span class="yours">Yours</span></template>'));
});

test('a sentence without its translations stops the build, is named, and nothing is written', async () => {
  const docs = madeDocs('untranslated', 'games', 'a-project', 'account: dayhike\n');
  delete process.env.WORDS_MISSING;
  try {
    await assert.rejects(build('store', copyOf('live'), folder('untranslated-out'), docs), (error) => {
      assert.match(error.message, /words\/de\.json is missing[\s\S]*A made-up project/);
      assert.match(error.message, /words\/zh\.json is missing/);
      // A project's own title needs no entry.
      assert.ok(!error.message.includes('"A project"'), error.message);
      return true;
    });
    assert.ok(!existsSync(site('untranslated-out')), 'nothing is written');
  } finally {
    process.env.WORDS_MISSING = 'mark';
  }
});
