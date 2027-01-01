// The banner: every special day has its words in every language, they can be read, and it keeps clear of the header's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { RELEASES, momentOf } from '../seasons.js';
import { GREETINGS } from '../greetings.js';
import hang from '../banner.js';
import { paint } from '../draw.js';
import { recording } from './fake.mjs';

const PLACES = Object.fromEntries(await Promise.all(['city', 'harbor', 'drivein', 'cabin'].map(async (name) => [name, (await import(`../places/${name}.js`)).PLACE])));

RELEASES.push(['2027-01-08', 'Just Us']);
const LANGS = ['en', ...readdirSync(new URL('../../words/', import.meta.url)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5))];

test('every special day of ten years has a banner, and an ordinary one has none', () => {
  const said = new Set();
  for (const date = new Date(2026, 0, 1, 12); date.getFullYear() < 2036; date.setDate(date.getDate() + 1)) {
    const { say, file, rest, id } = momentOf(date);
    if (say) said.add(say);
    assert.ok(!say || GREETINGS[say], say);
    assert.equal(Boolean(say), Boolean(file || rest || id === 'december'), `${date}`);
  }
  assert.deepEqual([...said].sort(), Object.keys(GREETINGS).sort());
});

test('a banner speaks the languages of the store, or has the English name', () => {
  for (const [day, [, , , , words]] of Object.entries(GREETINGS)) {
    assert.ok(words.en, day);
    for (const lang of Object.keys(words)) assert.ok(LANGS.includes(lang), `${day} ${lang}`);
    for (const lang of ['ja', 'ko', 'ru', 'zh']) assert.ok(words[lang], `${day} ${lang}`);
  }
});

test('the letters stand out from their cloth', () => {
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const [day, [cloth, letters]] of Object.entries(GREETINGS)) {
    const [dark, pale] = [light(cloth), light(letters)].sort((a, b) => a - b);
    assert.ok((pale + 0.05) / (dark + 0.05) >= 4.5, day);
  }
});

const page = (lang, centred) => {
  globalThis.document = { documentElement: { lang } };
  globalThis.getComputedStyle = () => ({ fontFamily: 'sans-serif', textAlign: centred ? 'center' : 'start' });
};

test('the cloth hangs in its landscape, off the words and large enough to read', () => {
  // A place at a size, with the words' box, whether the words are centred, and whether it may go without a banner.
  const wide = [86, 70, 620, 330];
  const sizes = [
    ['city', 320, 960, [2, 176, 318, 640]], ['city', 390, 888, [6, 176, 384, 582]], ['city', 1024, 720, [30, 60, 560, 420], false, true], ['city', 1280, 720, [90, 60, 620, 440]], ['city', 1440, 800, [170, 96, 745, 446]], ['city', 2560, 800, [730, 90, 1300, 446]],
    ['city', 390, 498, [10, 74, 380, 182], true], ['city', 768, 740, [90, 194, 678, 364], true, true], ['city', 390, 662, [4, 140, 386, 324], true], ['city', 1440, 740, [426, 194, 1014, 364], true], ['city', 1280, 720, null],
    ...['harbor', 'drivein'].flatMap((name) => [[name, 320, 523, [10, 74, 310, 220]], [name, 390, 498, [10, 74, 380, 182]], [name, 768, 702, [10, 90, 700, 240]], [name, 1024, 702, [10, 90, 700, 240]], [name, 1440, 702, [170, 90, 745, 240]], [name, 2560, 702, [730, 90, 1300, 240]]]),
    ['cabin', 390, 900, [10, 64, 380, 560]], ['cabin', 390, 700, [10, 64, 380, 690], false, true], ['cabin', 1280, 654, wide], ['cabin', 1440, 800, [166, 70, 600, 560]], ['cabin', 900, 654, [136, 70, 564, 660], false, true],
  ];
  const bare = [];
  for (const [name, w, h, box, centred, none] of sizes) {
    for (const day of Object.keys(GREETINGS)) {
      const still = recording();
      const m = momentOf(new Date(2027, 2, 2, 12));
      const { still: s } = paint(PLACES[name], still.ctx, w, h, m, true, '#16231f', box);
      for (const lang of LANGS) {
        page(lang, centred);
        still.log.length = 0;
        hang(day)(s);
        const at = `${day} ${lang} ${name} ${w}`;
        const moved = still.log.find(([what]) => what === 'translate');
        // A long name may find no room on the smallest phone.
        if (!moved) {
          if (!none && w >= 390) bare.push(at);
          continue;
        }
        const [, x, y] = moved;
        const points = still.log.slice(still.log.indexOf(moved)).filter(([what]) => what === 'lineTo');
        const edge = Math.max(...points.map(([, q]) => q));
        const low = Math.max(...points.map(([, , q]) => q));
        assert.ok(x >= 0 && x + Math.floor(edge) - 4 <= w && y > 0 && y + low < h, `${at}: ${[x, y, edge, low, h]}`);
        assert.ok(!box || x >= box[2] || x + edge - 4 <= box[0] || y >= box[3] || y + low <= box[1] + 14, `${at} on the words: ${[x, y, edge, low, box]}`);
        const size = Number(/800 ([\d.]+)px/.exec(still.log.filter(([what]) => what === 'font').at(-1)[1])[1]);
        assert.ok(size >= (w < 760 ? 9.5 : 12) && size <= 24, `${at} ${size}`);
      }
    }
  }
  assert.deepEqual(bare, [], 'without a banner');
});

test('the other rooms are of places that there are', () => {
  for (const [day, [, , , , , others]] of Object.entries(GREETINGS)) {
    for (const each of others?.split(' ') ?? []) assert.ok(PLACES[each.replace(/-(phone|wide)$/, '')], `${day} ${each}`);
  }
});

test('the billboard’s building is dark on Friday the 13th, as all are', () => {
  const windows = (date, day) => {
    const { ctx, log } = recording();
    const { still } = paint(PLACES.city, ctx, 1440, 800, momentOf(date), true, '#16231f', null);
    log.length = 0;
    page('en');
    hang(day)(still);
    return log.filter(([what, , , wide, high]) => what === 'fillRect' && wide === 2 && high === 3).length;
  };
  assert.equal(windows(new Date(2027, 7, 13, 12), 'friday'), 0);
  assert.ok(windows(new Date(2027, 1, 14, 12), 'valentine') > 20);
});
