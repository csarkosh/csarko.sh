// What is left of films.csarko.sh: the 404 page, whose button leads on to the store, in every language, and a
// robots.txt that lets search engines see the redirects (firebase.json).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { copyOf } from '../../accounts/copies.mjs';
import { LANGUAGES } from '../../words/languages.mjs';
import { build } from '../build.mjs';

const out = mkdtempSync(path.join(tmpdir(), 'fronts-films-'));
const films = path.join(out, 'public/films');
const read = (name) => readFileSync(path.join(films, name), 'utf8');
const files = () => readdirSync(films, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => path.relative(films, path.join(entry.parentPath, entry.name))).sort();

before(() => build('films', copyOf('live'), pathToFileURL(`${out}/`)));
after(() => rmSync(out, { recursive: true, force: true }));

test('the build writes the 404 pages, robots.txt, the icons and the fonts, and no page of films or sitemap', () => {
  const kept = files().filter((name) => !name.endsWith('.woff2'));
  assert.deepEqual(kept, ['404.html', 'apple-touch-icon.png', 'favicon-96x96.png', 'favicon.ico', 'favicon.svg',
    ...LANGUAGES.map(({ code }) => `l/${code}/404.html`), 'robots.txt'].sort());
  assert.equal(read('robots.txt'), 'User-agent: *\nAllow: /\n');
});

test('every file the 404 page asks for on its own host is there', () => {
  const asked = [...read('404.html').matchAll(/(?:href="|src="|url\("?)\/(assets\/[\w.-]+|[\w-]+\.(?:ico|svg|png))/g)].map((match) => match[1]);
  assert.ok(asked.some((name) => name.endsWith('.woff2')), String(asked));
  for (const name of asked) assert.ok(existsSync(path.join(films, name)), name);
});

test('the 404 page leads on by films.\'s own address, which redirects to the store, with no script and no word of csarko.sh\'s home page', () => {
  const html = read('404.html');
  assert.ok(html.includes('<a class="home" href="/">Films</a>'));
  const { redirects } = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8')).hosting
    .find((entry) => entry.site === 'csarko-sh-films');
  assert.equal(redirects.find((rule) => rule.source === '/').destination, `${copyOf('live').store}/#films`);
  assert.ok(html.includes('<p>The link may be old.</p>'));
  assert.ok(!/<script\b(?![^>]*application\/ld\+json)/.test(html));
  // The one link to a page of this host is the button's.
  assert.deepEqual([...html.matchAll(/href="(\/(?!assets\/|favicon|apple-touch)[^"]*)"/g)].map((m) => m[1]), ['/']);
});

test('a browser that asks for another language gets the page in it, with the same way on', () => {
  for (const { code, html: lang } of LANGUAGES) {
    const page = read(`l/${code}/404.html`);
    assert.ok(page.includes(`<html lang="${lang}"`), code);
    assert.ok(page.includes('<a class="home" href="/">'), code);
    if (code !== 'en') assert.ok(!page.includes('<p>The link may be old.</p>'), code);
  }
});
