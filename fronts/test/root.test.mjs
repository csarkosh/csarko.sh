// What is left of games.csarko.sh's own pages: the files the build puts at its root and under /home/, and the
// rules the engine's site tool ships with them. The site is shared with the games, so a rule for every address
// must change nothing of theirs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { themeBlocks } from '../../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { build } from '../build.mjs';
import { leadPage, strayPage } from '../stray.mjs';

const json = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const out = mkdtempSync(path.join(tmpdir(), 'fronts-root-'));
const games = path.join(out, 'public/games');
const read = (name) => readFileSync(path.join(games, name), 'utf8');
const STORE = 'https://store.csarko.sh/#games';

before(() => build('games', copyOf('live'), pathToFileURL(`${out}/`)));
after(() => rmSync(out, { recursive: true, force: true }));

test('the build writes the two pages that lead on, the page for unknown addresses, robots.txt and the icons', () => {
  const files = readdirSync(games, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(games, path.join(entry.parentPath, entry.name))).sort();
  assert.deepEqual(files, ['apple-touch-icon.png', 'favicon-96x96.png', 'favicon.ico', 'favicon.svg', 'home/index.html', 'index.html', 'robots.txt', 'stray.html']);
});

test('the root\'s page and that of /home/ lead on to the store\'s games, by a refresh and by a plain link', () => {
  const theme = themeBlocks(readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8'));
  for (const name of ['index.html', 'home/index.html']) {
    const html = read(name);
    assert.equal(html, leadPage(theme, STORE), name);
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0;url=${STORE}" />`), name);
    assert.ok(html.includes(`<a href="${STORE}">`), name);
    assert.ok(!html.includes('<script'), name);
  }
});

test('robots.txt leads to Day Hike\'s sitemap', () => {
  assert.equal(read('robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://games.csarko.sh/dayhike/sitemap.xml\n');
});

test('stray.html is the forwarding page in the site\'s colours, and asks for no file of the old page', () => {
  const theme = themeBlocks(readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8'));
  assert.equal(read('stray.html'), strayPage(theme));
  assert.ok(!/url\("|\/home\//.test(read('stray.html')), 'everything under /home/ is redirected away');
  assert.ok(!/font-family:[^;]*mono/.test(read('stray.html')), 'only code is monospaced');
});

const rules = () => json('../site.rules.json');
const headersOf = (source) => rules().headers.find((rule) => rule.source === source)?.headers;
// The page's second address. The site tool reads a glob that starts with a name as that path's own and
// refuses it, so it is a regex.
const INDEX = '^/index\\.html$';

test('the old page\'s addresses lead to the store\'s games for good, and every unknown address gets the stray page', () => {
  assert.deepEqual(rules().redirects.map(({ source, regex, destination, type }) => [source ?? regex, destination, type]),
    ['/', INDEX, '/home', '/home/', '/home/**'].map((address) => [address, STORE, 301]));
  assert.deepEqual(rules().rewrites, [{ source: '**', destination: '/stray.html' }]);
});

test('no redirect takes an address of a game', () => {
  const [index] = rules().redirects.filter((rule) => rule.regex);
  const taken = ['/index.html', '/', '/stray.html', '/indexXhtml', '/dayhike/index.html'].filter((address) => new RegExp(index.regex).test(address));
  assert.deepEqual(taken, ['/index.html']);
  for (const { source } of rules().redirects) assert.ok(!source || source === '/' || /^\/home(\/|\/\*\*)?$/.test(source), source);
});

test('a rule for every address only keeps it from being cached, and the rest name the old page\'s own', () => {
  assert.deepEqual(rules().headers.map((rule) => rule.source ?? rule.regex), ['**', '/', INDEX, '/home/**']);
  assert.deepEqual(headersOf('**'), [{ key: 'Cache-Control', value: 'no-cache' }]);
});

test('the pages that lead on may load nothing but their icon, and may run no script', () => {
  const rule = rules().headers.find(({ regex }) => regex === INDEX);
  assert.deepEqual(rule.headers, headersOf('/'));
  assert.deepEqual(headersOf('/home/**'), headersOf('/'));
  const header = (key) => headersOf('/').find((one) => one.key === key)?.value;
  assert.equal(header('Content-Security-Policy'),
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests");
  assert.equal(header('X-Content-Type-Options'), 'nosniff');
  assert.equal(header('X-Frame-Options'), 'DENY');
});
