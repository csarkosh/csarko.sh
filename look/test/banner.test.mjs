// The banner: every special day has its words in every language, they can be read, and it keeps clear of the header's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { RELEASES, momentOf } from '../seasons.js';
import { GREETINGS } from '../greetings.js';
import hang from '../banner.js';
import { recording } from './fake.mjs';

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

test('the cloth stays in the picture and off the words, at every size', () => {
  globalThis.document = { createElement: () => ({ getContext: () => recording().ctx }) };
  // Width, height, the words' box, whether they are centred, and whether the page may go without a banner.
  const sizes = [[320, 523, [10, 74, 310, 220]], [390, 888, [6, 176, 384, 582]], [390, 498, [10, 74, 380, 182]], [759, 523, [10, 74, 700, 200]], [760, 702, [10, 90, 750, 240]], [1024, 702, [10, 90, 700, 240]], [1440, 800, [170, 96, 1270, 446]], [2560, 702, [730, 90, 1830, 240]], [1280, 720, null],
    ...[768, 820, 900, 1024, 1180, 1440, 2560].map((w) => [w, 740, [w / 2 - 294, 194, w / 2 + 294, 364], true]),
    [1280, 654, [86, 70, 514, 660]], [1440, 717, [166, 70, 594, 660]], [700, 654, [136, 70, 564, 660], false, true]];
  for (const day of Object.keys(GREETINGS)) {
    for (const lang of LANGS) {
      for (const [w, h, box, centred, none] of sizes) {
        const { ctx, log } = recording();
        hang(day)(box, w, h, 2, 'sans-serif', lang, centred).draw(ctx, 12, true);
        const parts = log.filter(([what]) => what === 'drawImage').map(([, , , , , , x, y, width, height]) => [x, y, x + width, y + height]);
        const at = `${day} ${lang} ${w}`;
        assert.ok(none || parts.length > 10, at);
        // The letters can be read: the cloth is 1.95 times as high as they are, with half of one below.
        if (parts.length) assert.ok((parts[0][3] - parts[0][1]) / 2.45 > (w < 760 ? 9.9 : 15.9), at);
        for (const [left, top, right, bottom] of parts) {
          assert.ok(left >= 0 && right <= w + 1 && bottom < h, at);
          const beside = box && (right < box[0] + 14 || left > box[2] - 14);
          assert.ok(!box || beside || top > box[3] - 14 || bottom < box[1] + 14, at);
        }
      }
    }
  }
});
