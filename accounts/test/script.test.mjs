// The script that titles load, as the build writes it for each copy, and how the cookie of the mark is read.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { accountScript, shortNames, build } from '../build.mjs';
import { COPIES, copyOf } from '../copies.mjs';
import { US_ZONES } from '../countries.mjs';
import { isSomebody, markIn } from '../pages/client/mark.js';
import { TITLES } from '../titles.mjs';

const NAMES = Object.keys(COPIES);
const source = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-script-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const built = (copy) => readFileSync(path.join(scratch, 'public', copy, 'v1', 'account.js'), 'utf8');

before(async () => {
  for (const name of NAMES) await build(copyOf(name), pathToFileURL(`${scratch}/`));
});

test('the script is one file under 16,000 bytes, without an import, that exports the calls of the agreement and owned', () => {
  for (const copy of NAMES) {
    const script = built(copy);
    assert.ok(Buffer.byteLength(script) < 16_000, `${copy}: ${Buffer.byteLength(script)} bytes`);
    assert.doesNotMatch(script, /^\s*import\b/m, copy);
    assert.deepEqual(script.match(/^export\b[^(]*/gm).map((line) => line.split(' ').at(-1)).sort(),
      ['buy', 'mark', 'note', 'open', 'owned', 'price', 'signIn'], copy);
    assert.doesNotMatch(script, /^\s*(\/\/|\/\*|\*)/m, copy);
  }
});

test('the window is one file under 12,000 bytes, with the words and the theme of the site in it', () => {
  for (const copy of NAMES) {
    const script = readFileSync(path.join(scratch, 'public', copy, 'v1', 'window.js'), 'utf8');
    assert.ok(Buffer.byteLength(script) < 12_000, `${copy}: ${Buffer.byteLength(script)} bytes`);
    assert.deepEqual(script.match(/^export\b[^(]*/gm).map((line) => line.trim().split(' ').at(-1)).sort(),
      ['closed', 'fits', 'show', 'shut'], copy);
    assert.doesNotMatch(script, /__[A-Z_]+__/, copy);
    assert.match(script, /--scrim:color-mix/, copy);
    assert.ok(script.includes(copyOf(copy).origin), copy);
  }
});

test('the script for a controller is one file of at most 10,000 bytes, which account.js fetches by name', () => {
  for (const copy of NAMES) {
    const script = readFileSync(path.join(scratch, 'public', copy, 'v1', 'pad.js'), 'utf8');
    assert.ok(Buffer.byteLength(script) <= 10_000, `${copy}: ${Buffer.byteLength(script)} bytes`);
    assert.doesNotMatch(script, /^\s*(import|export)\b|__[A-Z_]+__/m, copy);
    assert.ok(script.includes(copyOf(copy).origin), copy);
    assert.ok(built(copy).includes("import('./pad.js')"), copy);
  }
});

test('the script calls only its four calls of the service, keeps no cookie and writes no HTML', () => {
  for (const copy of NAMES) {
    assert.equal(built(copy).match(/\bsendBeacon\b/g).length, 1, copy);
    assert.deepEqual([...new Set(built(copy).match(/\/api\/[\w-]*/g))].sort(),
      ['/api/note', '/api/open', '/api/out', '/api/owned'], copy);
    assert.doesNotMatch(built(copy), /XMLHttpRequest|WebSocket|sessionStorage/, copy);
    assert.doesNotMatch(built(copy), /indexedDB|\.cookie\s*=(?!=)|innerHTML|insertAdjacentHTML|\bconsole\b/, copy);
  }
});

test('the script has the prices of its copy, and the zones of the US, and not the two lists', () => {
  for (const copy of NAMES) {
    const script = built(copy);
    const sold = TITLES.filter((title) => title.copies.includes(copy) && title.cents !== null);
    for (const { id, cents } of sold) assert.ok(script.includes(`"${id}":${cents}`), `${copy}: ${id}`);
    assert.equal(script.includes('"sample"'), copy !== 'live', copy);
    for (const zone of US_ZONES) assert.ok(script.includes(zone.replace('America/', '').replace(/(?<=Indiana|Kentucky|North_Dakota)\/.*/, '')), zone);
    assert.doesNotMatch(script, /txcd_|The rest of Noise Floor|Europe\/|START_ENDS_REFUND/, copy);
  }
});

test("each copy's script holds its own origin and cookie name, and those of no other", () => {
  for (const copy of NAMES) {
    const { origin, hintCookie } = copyOf(copy);
    const script = built(copy);
    // Whole names, as "cs_account" is the beginning of "cs_account_test".
    assert.deepEqual([...new Set(script.match(/\bcs_account\w*/g))], [hintCookie], copy);
    assert.deepEqual([...new Set(script.match(/https?:\/\/[\w.-]*csarko[\w.-]*(:\d+)?/g))], [origin], copy);
  }
});

test('the script is of the copy that the build is given', async () => {
  const origin = 'http://accounts.csarko.localhost:1234';
  const own = mkdtempSync(path.join(scratch, 'own-'));
  await build({ ...copyOf('local'), origin }, pathToFileURL(`${own}/`));
  assert.ok(readFileSync(path.join(own, 'public', 'local', 'v1', 'account.js'), 'utf8').includes(`"${origin}"`));
});

test('the build stops at a script without its marked place or with two, or with an import of another file', () => {
  const script = source('script/account.js');
  const make = (changed) => () => accountScript(changed, source('pages/client/mark.js'), copyOf('live'));
  assert.doesNotThrow(make(script));
  assert.throws(make(script.replace('__COPY__', 'null')), /marked place/);
  assert.throws(make(`${script}\nconst again = __COPY__;\n`), /marked place/);
  assert.throws(make(`import { x } from './x.js';\n${script}`), /an import/);
});

test('the build keeps strings and patterns as written while it shortens, and stops at a comment after code', () => {
  const [script, marks] = [source('script/account.js'), source('pages/client/mark.js')];
  const make = (more) => accountScript(`${script}\n${more}\n`, marks, copyOf('live'));
  for (const kept of ["'a ,  b = c'", '"; }  { + - "', '`x  =  ${zz}  ;`', '/ +, = /']) {
    assert.ok(make(`const a = ${kept};`).includes(kept), kept);
    assert.ok(make(`const b = (c) => ${kept};`).includes(kept), `after an arrow: ${kept}`);
    assert.ok(make(`function d() { return ${kept}; }`).includes(kept), `after return: ${kept}`);
  }
  assert.match(make('const e = f - -g;\nconst h = i + +j;'), /f ?- -g[;,][^]*i ?\+ \+j;/);
  // A lone parameter loses its brackets, but not where `async` would then run into it.
  assert.match(make('const k = (l) => l;\nconst m = async (n) => n;'), /\w+=(\w+)=>\1[;,][^]*\w+=async\((\w+)\)=>\2;/);
  for (const comment of ['// why', "// the title's", '/* why */']) {
    assert.throws(() => make(`const k = 1; ${comment}`), /comment after code/, comment);
  }
});

test('the build shortens the script\'s own names and no others', () => {
  const code = [
    'const first = 2;',
    'const second = { first, other: first, run(value) { return value + first; } };',
    'function third({ first, other }, ...rest) { const [fourth = 0] = rest; return `${first}/${other}/${fourth}`; }',
    'const fifth = second.first + second.run(1) + Math.max(second.other, 0);',
    'const[sixth, seventh] = [fifth, first];',
    'return [third(second, 7), sixth, seventh, Object.keys(second), third({ first: first ? first : 0, other: 1 })];',
  ].join('\n');
  const short = shortNames(code);
  assert.deepEqual(new Function(short)(), new Function(code)());
  assert.ok(short.length < code.length);
  assert.doesNotMatch(short, /\b(third|fourth|fifth|sixth|seventh|rest|value)\b/);
});

test('the build stops at each shape whose names it cannot read, and does not give other code for it', () => {
  for (const code of [
    // A default in the pattern of an object, and a name in a default value.
    'const a = { first: 1 }; return (({ first = 2 }) => first)(a);',
    'const later = (at = performance.now()) => at; return later() > 0;',
    'class Thing { run(value) { return value; } } return new Thing().run(1);',
    'const value = 1; return { get twice() { return value + value; } }.twice;',
    'const a = { kept: 0, set name(value) { this.kept = value; } }; a.name = 2; return a.kept;',
  ]) assert.throws(() => shortNames(code), /cannot read/, code);
  // An object that is thrown is read, and so is a default that names nothing.
  const code = 'function fail(code) { throw { code }; } try { fail(7); } catch (error) { '
    + "return [error.code, ((a = 0, b = null, c = 'd') => [a, b, c])()]; }";
  assert.deepEqual(new Function(shortNames(code))(), new Function(code)());
});

test('the mark is read from the cookie of its name, where that has the shape', () => {
  const read = (cookies) => markIn(cookies, 'cs_account');
  for (const [cookies, letter, record, n] of [
    ['cs_account=C.0.5', 'C', false, 5],
    ['cs_account=c.1.0', 'c', true, 0],
    ['cs_account=7.1.1798300000', '7', true, 1798300000],
    ['cs_account=-.0.5', '-', false, 5],
    ['cs_account=_.0.5', '_', false, 5],
    ['a=1; cs_account=C.0.5; b=2', 'C', false, 5],
    // Of several with the name, the first that has the shape.
    ['cs_account=bad; cs_account=D.1.2', 'D', true, 2],
    ['cs_account=A.0.1; cs_account=B.0.2', 'A', false, 1],
    ['cs_account_test=T.0.1; cs_account=C.0.5', 'C', false, 5],
  ]) assert.deepEqual(read(cookies), { letter, record, n }, cookies);
  for (const value of ['', 'C', 'C.0', '.0.5', 'C.2.5', 'CC.0.5', 'C.0.x', 'C.0.', 'C.0.5.1', 'C.0.5x', 'C,0,5',
    '%C5%81.0.1', 'C.0.-1']) {
    assert.equal(read(`cs_account=${value}`), null, value);
  }
  for (const cookies of ['', 'cs_account_test=C.0.5', 'xcs_account=C.0.5', 'other=cs_account=C.0.5']) {
    assert.equal(read(cookies), null, cookies);
  }
});

test('a mark stands for somebody unless there is none, or its letter is _', () => {
  for (const [value, somebody] of [['C.0.5', true], ['-.0.5', true], ['_.0.5', false], ['C', false]]) {
    assert.equal(isSomebody(markIn(`cs_account=${value}`, 'cs_account')), somebody, value);
  }
});
