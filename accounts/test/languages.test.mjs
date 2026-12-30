// The account pages in the other languages, as the build writes them under l/<code>/, and no client script that
// still writes English.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LANGUAGES } from '../../words/languages.mjs';
import { missing } from '../../words/missing.mjs';
import { accountScript, build } from '../build.mjs';
import { COPIES, copyOf } from '../copies.mjs';
import { allCountries } from '../countries.mjs';
import { PAD_WORDS, SCRIPT_WORDS, WINDOW_WORDS } from '../script/words.mjs';

const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-languages-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const folder = (copy) => path.join(scratch, 'public', copy);
const read = (copy, name) => readFileSync(path.join(folder(copy), name), 'utf8');
const files = (copy, under) => readdirSync(path.join(folder(copy), under), { recursive: true })
  .filter((name) => /\.(html|js)$/.test(name)).sort();
const source = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

before(async () => {
  writeFileSync(path.join(scratch, 'package.json'), '{ "type": "module" }');
  for (const copy of Object.keys(COPIES)) await build(copyOf(copy), pathToFileURL(`${scratch}/`));
});

const TRANSLATED = [
  '404.html', 'bought/index.html', 'finish/index.html', 'index.html', 'signin/index.html', 'v1/account.js',
  'v1/pad.js', 'v1/window.js', 'w/finish/index.html', 'w/index.html', 'w/signin/index.html',
];
const BUY = ['buy/noisefloor/index.html', 'buy/sample/index.html'];

test('every language has the translated pages and the script for titles, and no legal page', () => {
  for (const copy of Object.keys(COPIES)) {
    assert.deepEqual(readdirSync(path.join(folder(copy), 'l')).sort(), LANGUAGES.map(({ code }) => code).sort(), copy);
    for (const { code, html } of LANGUAGES) {
      assert.deepEqual(files(copy, `l/${code}`), [...TRANSLATED, ...(copy === 'live' ? [] : BUY)].sort(), `${copy} ${code}`);
      for (const name of files(copy, `l/${code}`).filter((each) => each.endsWith('.html'))) {
        assert.ok(read(copy, `l/${code}/${name}`).includes(`<html lang="${html}"`), `${copy} ${code} ${name}`);
      }
    }
  }
});

test('the English copies are the ordinary files, byte for byte', () => {
  for (const copy of Object.keys(COPIES)) {
    for (const name of files(copy, 'l/en')) assert.equal(read(copy, `l/en/${name}`), read(copy, name), `${copy} ${name}`);
  }
});

test('the list of countries is in the language of its page, in its order', () => {
  const options = (page) => [...page.matchAll(/<option value="([A-Z]{2})">([^<]*)<\/option>/g)]
    .map(([, code, name]) => [code, name.replaceAll('&amp;', '&')]);
  for (const { code, html } of LANGUAGES) {
    const names = new Intl.DisplayNames(html, { type: 'region' });
    const expected = allCountries().map((each) => [each, names.of(each).replaceAll('\u2014', '\u2013')]).sort(([, a], [, b]) => a.localeCompare(b, html));
    for (const name of ['index.html', 'finish/index.html', 'buy/sample/index.html']) {
      assert.deepEqual(options(read('test', `l/${code}/${name}`)), expected, `${code} ${name}`);
    }
  }
});

test('the script for titles speaks the language, says which, and stays within its budget in every one', () => {
  for (const copy of Object.keys(COPIES)) {
    for (const { code, html } of LANGUAGES) {
      const script = read(copy, `l/${code}/v1/account.js`);
      assert.ok(Buffer.byteLength(script) < 16_000, `${copy} ${code}: ${Buffer.byteLength(script)} bytes`);
      assert.ok(script.includes(`lang:"${html}"`), `${copy} ${code}`);
      for (const english of Object.values(SCRIPT_WORDS)) {
        // The English sentence of two halves holds them with a no-break space.
        const quoted = JSON.stringify(english.replace('Try ', 'Try\u00a0'));
        assert.equal(script.includes(quoted), code === 'en', `${copy} ${code}: ${quoted}`);
      }
    }
  }
});

test('the window speaks the language too, and says which', () => {
  for (const copy of Object.keys(COPIES)) {
    for (const { code, html } of LANGUAGES) {
      const script = read(copy, `l/${code}/v1/window.js`);
      assert.ok(script.includes(`lang:"${html}"`), `${copy} ${code}`);
      for (const english of Object.values(WINDOW_WORDS)) {
        assert.equal(script.includes(JSON.stringify(english)), code === 'en', `${copy} ${code}: ${english}`);
      }
    }
  }
});

test('the script for a controller speaks the language and stays within its budget in every one', () => {
  for (const copy of Object.keys(COPIES)) {
    for (const { code } of LANGUAGES) {
      const script = read(copy, `l/${code}/v1/pad.js`);
      assert.ok(Buffer.byteLength(script) <= 10_000, `${copy} ${code}: ${Buffer.byteLength(script)} bytes`);
      assert.equal(script.includes(JSON.stringify(PAD_WORDS.NEEDS)), code === 'en', `${copy} ${code}`);
    }
  }
});

// Russian takes two bytes a letter and runs long: the language that the budget is nearest to.
const LONG = {
  FAILED: 'Не получилось. Повторите попытку чуть позже.',
  ASK: 'Выйдите из аккаунта в своём профиле.',
  SIGN_IN: 'Войти',
  YOUR_ACCOUNT: 'Ваш аккаунт',
  ACCOUNT: 'Аккаунт',
  SIGN_OUT: 'Выйти',
  VIEW_PROFILE: 'Открыть профиль',
  SIGNED_IN: 'Вы вошли в аккаунт.',
  SIGNED_OUT: 'Вы не вошли в аккаунт.',
  AWAY: '%, откроется в новой вкладке',
};

test('the script holds under its budget in long words of two bytes a letter', () => {
  assert.deepEqual(Object.keys(LONG), Object.keys(SCRIPT_WORDS));
  const script = accountScript(source('script/account.js'), source('pages/client/mark.js'), copyOf('local'),
    { html: 'ru', words: LONG });
  assert.ok(Buffer.byteLength(script) < 16_000, `${Buffer.byteLength(script)} bytes`);
});

test('every segment of the translated pages is asked for, and nothing of a script is left out', () => {
  const pages = files('test', 'l/en').filter((name) => name.endsWith('.html')).map((name) => read('test', name));
  const keys = Object.keys(missing(pages, ['de'], { words: () => ({}) }));
  for (const sentence of ['Use <1/>', 'Keep <1/>', 'It\'s right, sign out', 'It\'s right, sign out everywhere',
    'It\'s right, delete my account', '<1/>, paid on <2/>', 'account <1/>']) {
    assert.ok(keys.includes(sentence), sentence);
  }
});

test('no client script writes a sentence or a date in English by itself', () => {
  for (const name of readdirSync(new URL('../pages/client/', import.meta.url))) {
    const code = source(`pages/client/${name}`).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /Use \$\{|Keep \$\{|'Use '|It's right|' and '|paid on|account \$\{/, name);
    assert.doesNotMatch(code, /DateTimeFormat\('en/, name);
  }
});

test('Hosting is told where the languages are, on both sites', () => {
  const { hosting } = JSON.parse(source('firebase.json'));
  assert.deepEqual(hosting.map((entry) => entry.i18n), [{ root: '/l' }, { root: '/l' }]);
});
