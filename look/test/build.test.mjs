// The scripts as the pages get them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { PLACES, SCENE_CSS, dayScripts, releases, sceneScript } from '../build.mjs';
import { GREETINGS } from '../greetings.js';
import * as kit from '../kit.js';
import { paint } from '../draw.js';
import { live } from '../life.js';
import { RELEASES, momentOf } from '../seasons.js';
import { recording } from './fake.mjs';

// As the build puts them in.
RELEASES.push(...releases());
const made = [...dayScripts()];
const banners = made.filter(([name]) => name.startsWith('day-hi-'));
const days = new Map(await Promise.all(made.filter((one) => !banners.includes(one)).map(async ([name]) => {
  const file = name.slice(4, -12);
  return [file, (await import(`../days/${file}.js`)).default];
})));
// The same, as a place's script gets them.
const small = new Map(made.filter((one) => !banners.includes(one)).map(([name, code]) => [name.slice(4, -12), new Function(code.replace('export default', 'return '))()(kit)]));

test('each day’s script stands alone, is under 3,000 B with gzip, and is fetched by the name it is served under', () => {
  for (const [name, code] of dayScripts()) {
    assert.match(name, /^day-[a-z0-9-]+\.[0-9a-f]{8}\.js$/);
    if (!name.startsWith('day-hi-')) assert.match(code, /^export default\(\{calm,/, name);
    assert.doesNotMatch(code, /^import\b|\bimport ?\(|^\s*\/\//m, name);
    const size = gzipSync(code, { level: 9 }).length;
    assert.ok(size < 3000, `${name}: ${size} B`);
  }
  const [hash] = [...dayScripts().keys()].map((name) => name.split('.')[1]);
  for (const place of PLACES) assert.ok(sceneScript(place).includes(`import(\`./day-\${file}.${hash}.js\${again}\`)`), place);
  for (const place of PLACES) assert.ok(sceneScript(place).includes(`import(\`./day-hi-\${say}.${hash}.js\${again}\`)`), place);
});

test('a banner’s script hangs what its source hangs', async () => {
  globalThis.document = { documentElement: { lang: 'fr' } };
  globalThis.getComputedStyle = () => ({ fontFamily: 'sans-serif', textAlign: 'start' });
  const { PLACE } = await import('../places/harbor.js');
  const source = (await import('../banner.js')).default;
  assert.equal(banners.length, Object.keys(GREETINGS).length);
  for (const [name, code] of banners) {
    const built = new Function(code.replace('export default', 'return '))();
    const drawn = [built, source(name.slice(7, -12))].map((hang) => {
      const { ctx, log } = recording();
      const { still } = paint(PLACE, ctx, 1280, 720, momentOf(new Date(2027, 2, 2, 12)), true, '#16231f', [170, 90, 760, 380]);
      log.length = 0;
      hang(still);
      assert.ok(log.some(([what]) => what === 'fillText'), name);
      return log.map((entry) => entry.filter((value) => typeof value !== 'object'));
    });
    assert.deepEqual(drawn[0], drawn[1], name);
  }
  delete globalThis.document;
  delete globalThis.getComputedStyle;
});

test('the script knows when the games and films of docs/ come out', () => {
  assert.ok(releases().some(([date, name]) => date === '2027-01-08' && name === 'Just Us'));
  for (const place of PLACES) assert.ok(sceneScript(place).includes("RELEASES=[['2027-01-08','Just Us']"), place);
});

test('each script parses, stands alone and is under 10,000 B with gzip', () => {
  for (const place of PLACES) {
    const script = sceneScript(place);
    assert.doesNotThrow(() => new Function(`'use strict';${script}`), place);
    assert.doesNotMatch(script, /^(import|export)\b/m, place);
    assert.doesNotMatch(script, /^\s|^\/\//m, place);
    const size = gzipSync(script, { level: 9 }).length;
    assert.ok(size < 10000, `${place}: ${size} B`);
  }
});

test('the made small script draws what the modules draw', async () => {
  for (const place of PLACES) {
    const { PLACE } = await import(`../places/${place}.js`);
    const built = new Function(`${sceneScript(place).replace(/mount\(PLACE,'\w+'\);\n$/, '').replaceAll('import(', 'void (')}return { PLACE, paint, live, momentOf };`)();
    for (let i = 0; i < 365; i += 3) {
      const { file } = momentOf(new Date(2027, 0, 1 + i, 12));
      const [a, b] = [{ paint, live, momentOf, PLACE }, built].map((side) => {
        const { ctx, log } = recording();
        const m = side.momentOf(new Date(2027, 0, 1 + i, 12));
        m.state = {};
        m.day = file && (side === built ? small : days).get(file);
        const marks = side.paint(side.PLACE, ctx, 1280, 720, m, true, '#16231f', null);
        side.live(side.PLACE, ctx, 1280, 720, 10.7, m, true, marks, null, null);
        return log;
      });
      assert.deepEqual(b, a, `${place}, day ${i}`);
    }
  }
});

test('a script draws under its own place’s name', () => {
  for (const place of PLACES) assert.ok(sceneScript(place).endsWith(`mount(PLACE,'${place}');\n`), place);
});

test('a script carries its own place only', () => {
  const only = { city: 'CROWN', harbor: 'function pier', drivein: 'function picture', cabin: 'doorway:' };
  for (const place of PLACES) {
    for (const [other, mark] of Object.entries(only)) {
      assert.equal(sceneScript(place).includes(mark), place === other, `${place} and ${other}`);
    }
  }
});

test('the command line prints the script, and no unknown place', () => {
  const build = fileURLToPath(new URL('../build.mjs', import.meta.url));
  assert.equal(execFileSync(process.execPath, [build, 'cabin'], { encoding: 'utf8' }), sceneScript('cabin'));
  assert.throws(() => sceneScript('garden'), /no such place/);
});

test('the styles move by the tokens and leave print alone', () => {
  assert.match(SCENE_CSS, /transition: opacity var\(--md-duration-medium2\) var\(--md-easing-standard\)/);
  assert.match(SCENE_CSS, /@media print \{ \.scene \{ display: none; \} \}/);
});
