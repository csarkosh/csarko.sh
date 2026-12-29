// The calendar, every day of five years, against the dates written out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { momentOf } from '../seasons.js';

const YEARS = [2026, 2027, 2028, 2029, 2030];
const noon = (y, m, d) => new Date(y, m - 1, d, 12);
const everyDay = YEARS.flatMap((y) => Array.from({ length: y % 4 ? 365 : 366 }, (_, i) => noon(y, 1, 1 + i)));
const key = (date) => (date.getMonth() + 1) * 100 + date.getDate();
const written = (date) => `${date.getFullYear()}-${String(key(date)).padStart(4, '0')}`;

// The first and last day of each, in the order of the year. Thanksgiving moves and is laid over them.
const SPANS = [
  ['newyear', 101, 102], ['winter', 103, 209], ['valentine', 210, 214], ['winter', 215, 314], ['stpat', 315, 317],
  ['winter', 318, 319], ['spring', 320, 527], ['henge', 528, 530], ['spring', 531, 531], ['summer', 601, 630],
  ['july', 701, 705], ['summer', 706, 710], ['henge', 711, 713], ['summer', 714, 810], ['meteors', 811, 813],
  ['summer', 814, 921], ['fall', 922, 1016], ['halloween', 1017, 1031], ['fall', 1101, 1130],
  ['december', 1201, 1230], ['newyear', 1231, 1231],
];
const THANKSGIVING = { 2026: 26, 2027: 25, 2028: 23, 2029: 22, 2030: 28 };

function expected(date) {
  if (date.getDate() === 13 && date.getDay() === 5) return 'friday';
  const off = date.getDate() - THANKSGIVING[date.getFullYear()] + (date.getMonth() === 11 ? 30 : 0);
  if ((date.getMonth() === 10 || (date.getMonth() === 11 && date.getDate() < 3)) && off >= -1 && off <= 3) return 'thanks';
  return SPANS.find(([, from, to]) => key(date) >= from && key(date) <= to)[0];
}

test('every day is its moment, so each begins and ends on its day', () => {
  for (const date of everyDay) assert.equal(momentOf(date).id, expected(date), written(date));
});

test('Thanksgiving is from the day before to the third day after', () => {
  for (const y of YEARS) {
    const t = THANKSGIVING[y];
    const ids = [-2, -1, 3, 4].map((off) => momentOf(noon(y, 11, t + off)).id);
    // In 2030 the fourth day after is already December.
    assert.deepEqual(ids, ['fall', 'thanks', 'thanks', y === 2030 ? 'december' : 'fall'], String(y));
  }
});

test('Friday the 13th wins over the season it falls in', () => {
  for (const [date, id] of [[noon(2026, 2, 13), 'friday'], [noon(2026, 3, 13), 'friday'], [noon(2027, 8, 13), 'friday']]) {
    assert.equal(momentOf(date).id, id, written(date));
  }
});

test('the five days of remembrance rest, and no other day', () => {
  const moving = {
    2026: ['0119', '0525'], 2027: ['0118', '0531'], 2028: ['0117', '0529'], 2029: ['0115', '0528'], 2030: ['0121', '0527'],
  };
  const wanted = YEARS.flatMap((y) => [...moving[y], '0619', '0911', '1111'].map((day) => `${y}-${day}`)).sort();
  assert.deepEqual(everyDay.filter((date) => momentOf(date).rest).map(written), wanted);
});

test('Manhattanhenge comes twice a year', () => {
  for (const y of YEARS) {
    const henge = everyDay.filter((date) => date.getFullYear() === y && momentOf(date).id === 'henge');
    const starts = henge.filter((date, i) => !i || date - henge[i - 1] > 2 * 864e5);
    assert.deepEqual(starts.map(key), [528, 711], String(y));
  }
});

test('a moment says what the scene needs and nothing else', () => {
  assert.deepEqual(momentOf(noon(2026, 12, 24)), { id: 'december', base: 'winter', snow: 1, lights: 1, hat: 'santa', rest: 0 });
  assert.deepEqual(momentOf(noon(2026, 9, 11)), { id: 'summer', base: 'summer', snow: 0, lights: 0, hat: '', rest: 1 });
});
