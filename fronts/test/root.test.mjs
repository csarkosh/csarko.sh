// The root of games.csarko.sh: the files the build puts there, and the rules the engine's site tool ships
// with them. The site is shared with the games, so a rule for every address must change nothing of theirs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { themeBlocks } from '../../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { copyOf } from '../../accounts/copies.mjs';
import { build } from '../build.mjs';
import { strayPage } from '../stray.mjs';

// The translations are written apart from the pages; a page is built here whatever they lack.
process.env.WORDS_MISSING = 'mark';

const json = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const out = mkdtempSync(path.join(tmpdir(), 'fronts-root-'));
const games = path.join(out, 'public/games');
const read = (name) => readFileSync(path.join(games, name), 'utf8');

before(() => build('games', copyOf('live'), pathToFileURL(`${out}/`)));
after(() => rmSync(out, { recursive: true, force: true }));

test('the root holds the page, the page for unknown addresses, robots.txt and the icons, and no sitemap', () => {
  const rootFiles = readdirSync(games, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
  assert.deepEqual(rootFiles, ['apple-touch-icon.png', 'favicon-96x96.png', 'favicon.ico', 'favicon.svg', 'index.html', 'robots.txt', 'stray.html']);
  assert.equal(read('index.html'), read('home/index.html'));
});

test('robots.txt leads to Day Hike\'s sitemap', () => {
  assert.equal(read('robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://games.csarko.sh/dayhike/sitemap.xml\n');
});

test('stray.html is the forwarding page in the site\'s colours', () => {
  const theme = themeBlocks(readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8'));
  // And in the page's own faces, whose files stand under /home/.
  const [fonts] = /\/\* generated:fonts \*\/[\s\S]*?\/\* \/generated:fonts \*\//.exec(read('index.html'));
  assert.equal(read('stray.html'), strayPage(theme, fonts));
  const files = [...fonts.matchAll(/url\("\/([^"]+)"\)/g)].map((match) => match[1]);
  assert.ok(files.length > 0 && files.every((file) => file.startsWith('home/assets/') && existsSync(path.join(games, file))), String(files));
  assert.ok(!/font-family:[^;]*mono/.test(read('stray.html')), 'only code is monospaced');
});

const rules = () => json('../site.rules.json');
const headersOf = (source) => rules().headers.find((rule) => rule.source === source)?.headers;
// The page's second address. The site tool reads a glob that starts with a name as that path's own and
// refuses it, so it is a regex.
const INDEX = '^/index\\.html$';

test('the rules redirect nothing, and give every unknown address the stray page', () => {
  assert.equal(rules().redirects, undefined);
  assert.deepEqual(rules().rewrites, [{ source: '**', destination: '/stray.html' }]);
});

test('a rule for every address only keeps it from being cached, and the rest name the page\'s own', () => {
  assert.deepEqual(rules().headers.map((rule) => rule.source ?? rule.regex), ['**', '/', INDEX, '/home/**', '/home/assets/**']);
  assert.deepEqual(headersOf('**'), [{ key: 'Cache-Control', value: 'no-cache' }]);
});

test('the page has the headers of films., and may also send its visits to csarko.sh', () => {
  const films = json('../../firebase.json').hosting.find((entry) => entry.site === 'csarko-sh-films');
  const reach = "connect-src 'self' https://accounts.csarko.sh";
  const expected = films.headers.find((rule) => rule.source === '**').headers.map(({ key, value }) =>
    ({ key, value: key === 'Content-Security-Policy' ? value.replace(`${reach};`, `${reach} https://csarko.sh;`) : value }));
  assert.ok(expected.some(({ value }) => value.includes(`${reach} https://csarko.sh;`)));
  assert.deepEqual(headersOf('/'), expected);
  assert.deepEqual(headersOf('/home/**'), expected);
});

test('/index.html answers with the headers of /, and no other address takes that rule', () => {
  const rule = rules().headers.find(({ regex }) => regex === INDEX);
  assert.deepEqual(rule?.headers, headersOf('/'));
  const answers = ['/index.html', '/', '/stray.html', '/indexXhtml', '/home/index.html', '/dayhike/index.html']
    .filter((address) => new RegExp(rule.regex).test(address));
  assert.deepEqual(answers, ['/index.html']);
});

test('the files with a hash in their name are kept for a year', () => {
  assert.deepEqual(headersOf('/home/assets/**'), [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);
});
