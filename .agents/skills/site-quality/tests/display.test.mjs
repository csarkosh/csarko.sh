import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../assets/display.js', import.meta.url), 'utf8');

/** What the script sends on a page where the browser, an extension or the system does this to the colours. */
function sent({ shade = 'rgb(255, 255, 255)', reader = false, contrast = false, parts = [], seconds = 0 }) {
  const events = [];
  let load;
  let tick = () => {};
  const root = { matches: () => reader, append() {} };
  const window = { visits: { send: (name, data) => events.push([name, { ...data }]) } };
  vm.runInNewContext(SOURCE, {
    window, innerHeight: 800, matchMedia: () => ({ matches: contrast }), getComputedStyle: () => ({ backgroundColor: shade }),
    addEventListener: (type, run) => { load = run; }, setInterval: (run) => { tick = run; },
    document: { documentElement: root, hidden: false, querySelectorAll: () => parts, createElement: () => ({ style: {}, remove() {} }) },
  });
  load();
  for (let n = 0; n < seconds; n += 1) tick();
  return events;
}

test('every page tells who recolours it', () => {
  assert.deepEqual(sent({}), [['display', { dark: 'no' }]]);
  assert.deepEqual(sent({ shade: 'rgb(18, 18, 18)' }), [['display', { dark: 'browser' }]]);
  assert.deepEqual(sent({ reader: true }), [['display', { dark: 'extension' }]]);
  assert.deepEqual(sent({ contrast: true, reader: true }), [['display', { dark: 'contrast' }]]);
});

test('a section of the home page counts once, after 5 seconds across the middle of the screen', () => {
  const part = (id, top, bottom) => ({ id, getBoundingClientRect: () => ({ top, bottom }) });
  const parts = [part('work', -900, 100), part('education', 100, 700)];
  assert.equal(sent({ parts, seconds: 4 }).length, 1);
  assert.deepEqual(sent({ parts, seconds: 20 }).slice(1), [['seen', { at: 'education' }]]);
  assert.equal(sent({ parts: [part('work', 500, 900)], seconds: 20 }).length, 1);
});
