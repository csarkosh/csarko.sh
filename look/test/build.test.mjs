// The scripts as the pages get them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { PLACES, SCENE_CSS, sceneScript } from '../build.mjs';
import { paint } from '../draw.js';
import { live } from '../life.js';
import { momentOf } from '../seasons.js';
import { recording } from './fake.mjs';

test('each script parses, stands alone and is under 9,000 B with gzip', () => {
  for (const place of PLACES) {
    const script = sceneScript(place);
    assert.doesNotThrow(() => new Function(`'use strict';${script}`), place);
    assert.doesNotMatch(script, /^(import|export)\b/m, place);
    assert.doesNotMatch(script, /^\s|^\/\//m, place);
    const size = gzipSync(script, { level: 9 }).length;
    assert.ok(size < 9000, `${place}: ${size} B`);
  }
});

test('the made small script draws what the modules draw', async () => {
  for (const place of PLACES) {
    const { PLACE } = await import(`../places/${place}.js`);
    const built = new Function(`${sceneScript(place).replace(/mount\(PLACE,'\w+'\);\n$/, '')}return { PLACE, paint, live, momentOf };`)();
    for (let i = 0; i < 365; i += 3) {
      const [a, b] = [{ paint, live, momentOf, PLACE }, built].map((side) => {
        const { ctx, log } = recording();
        const m = side.momentOf(new Date(2026, 0, 1 + i, 12));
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
