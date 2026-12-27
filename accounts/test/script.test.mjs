// The script that titles load, as the build writes it for each copy, and how the cookie of the mark is read.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { accountScript, build } from '../build.mjs';
import { COPIES, copyOf } from '../copies.mjs';
import { isSomebody, markIn } from '../pages/client/mark.js';

const NAMES = Object.keys(COPIES);
const source = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-script-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const built = (copy) => readFileSync(path.join(scratch, 'public', copy, 'v1', 'account.js'), 'utf8');

before(async () => {
  for (const name of NAMES) await build(copyOf(name), pathToFileURL(`${scratch}/`));
});

// Of the 16,000 bytes that the script may have, a later part needs the last 4,000.
test('the script is one file under 12,000 bytes, without an import, that exports mark, note and nothing else', () => {
  for (const copy of NAMES) {
    const script = built(copy);
    assert.ok(Buffer.byteLength(script) < 12_000, `${copy}: ${Buffer.byteLength(script)} bytes`);
    assert.doesNotMatch(script, /^\s*import\b/m, copy);
    assert.deepEqual(script.match(/^export\b.*$/gm),
      ['export function mark(title, slot) {', 'export function note(title, chapter) {'], copy);
    assert.doesNotMatch(script, /^\s*(\/\/|\/\*|\*)/m, copy);
  }
});

test('the script sends only what the record is told and a sign-out, stores nothing and writes no HTML', () => {
  for (const copy of NAMES) {
    assert.equal(built(copy).match(/\bsendBeacon\b/g).length, 1, copy);
    assert.equal(built(copy).match(/\bfetch\b/g).length, 1, copy);
    assert.deepEqual(built(copy).match(/\/api\/[\w-]*/g).sort(), ['/api/note', '/api/out'], copy);
    assert.doesNotMatch(built(copy), /XMLHttpRequest|WebSocket|localStorage|sessionStorage/, copy);
    assert.doesNotMatch(built(copy), /indexedDB|\.cookie\s*=(?!=)|innerHTML|insertAdjacentHTML|\bconsole\b/, copy);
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
  for (const kept of ["'a ,  b = c'", '"; }  { + - "', '`x  =  ${y}  ;`', '/ +, = /']) {
    assert.ok(make(`const a = ${kept};`).includes(kept), kept);
    assert.ok(make(`const b = (c) => ${kept};`).includes(kept), `after an arrow: ${kept}`);
    assert.ok(make(`function d() { return ${kept}; }`).includes(kept), `after return: ${kept}`);
  }
  assert.match(make('const e = f - -g;\nconst h = i + +j;'), /f ?- -g;[^]*i ?\+ \+j;/);
  // A lone parameter loses its brackets, but not where `async` would then run into it.
  assert.match(make('const k = (l) => l;\nconst m = async (n) => n;'), /k=l=>l;[^]*m=async\(n\)=>n;/);
  for (const comment of ['// why', "// the title's", '/* why */']) {
    assert.throws(() => make(`const k = 1; ${comment}`), /comment after code/, comment);
  }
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
