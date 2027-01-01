// The calendar, every day of ten years, against the dates written out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RELEASES, momentOf } from '../seasons.js';

const YEARS = [2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035];
const noon = (y, m, d) => new Date(y, m - 1, d, 12);
const everyDay = YEARS.flatMap((y) => Array.from({ length: y % 4 ? 365 : 366 }, (_, i) => noon(y, 1, 1 + i)));
const key = (date) => (date.getMonth() + 1) * 100 + date.getDate();
const written = (date) => `${date.getFullYear()}-${String(key(date)).padStart(4, '0')}`;
const of = (id) => everyDay.filter((date) => momentOf(date).id === id);
// The first day of each run of days.
const starts = (days) => days.filter((date, i) => !i || date - days[i - 1] > 2 * 864e5).map(written);

// The first and last day of each season, in the order of the year. Thanksgiving moves and is laid over them.
const SPANS = [
  ['newyear', 101, 102], ['winter', 103, 209], ['valentine', 210, 214], ['winter', 215, 314], ['stpat', 315, 317],
  ['winter', 318, 319], ['spring', 320, 527], ['henge', 528, 530], ['spring', 531, 531], ['summer', 601, 630],
  ['july', 701, 705], ['summer', 706, 710], ['henge', 711, 713], ['summer', 714, 810], ['meteors', 811, 813],
  ['summer', 814, 921], ['fall', 922, 1016], ['halloween', 1017, 1031], ['fall', 1101, 1130],
  ['december', 1201, 1230], ['newyear', 1231, 1231],
];
const THANKSGIVING = { 2026: 26, 2027: 25, 2028: 23, 2029: 22, 2030: 28, 2031: 27, 2032: 25, 2033: 24, 2034: 23, 2035: 22 };

function expected(date) {
  if (date.getDate() === 13 && date.getDay() === 5) return 'friday';
  const off = date.getDate() - THANKSGIVING[date.getFullYear()] + (date.getMonth() === 11 ? 30 : 0);
  if ((date.getMonth() === 10 || (date.getMonth() === 11 && date.getDate() < 3)) && off >= -1 && off <= 3) return 'thanks';
  return SPANS.find(([, from, to]) => key(date) >= from && key(date) <= to)[0];
}

test('every day lies in its season, and has the season’s name or one of its own', () => {
  for (const date of everyDay) {
    const { id, under, file } = momentOf(date);
    assert.equal(under, expected(date), written(date));
    if (id !== under) assert.equal(file, id, written(date));
  }
});

test('the days that stand still in the calendar', () => {
  const fixed = { groundhog: 202, earth: 422, halfway: 430, cinco: 505, drivein: 606, shark: 714, apollo: 720, lighthouse: 807, pirate: 919, krampus: 1205 };
  for (const [id, day] of Object.entries(fixed)) {
    const days = of(id);
    assert.ok(days.length > 4 && days.every((date) => key(date) === day), id);
    assert.equal(momentOf(noon(2027, Math.floor(day / 100), day % 100)).id, id);
  }
  assert.deepEqual(of('pride').slice(0, 7).map(written), ['24', '25', '26', '27', '28', '29', '30'].map((day) => `2026-06${day}`));
  assert.equal(momentOf(noon(2027, 4, 1)).id, 'fools');
});

// The published dates of the feasts that follow the moon or a weekday.
test('the days that move', () => {
  for (const [y, m, d, id] of [
    [2027, 2, 6, 'lunar'], [2028, 1, 26, 'lunar'], [2030, 2, 3, 'lunar'], [2031, 1, 23, 'lunar'], [2033, 1, 31, 'lunar'], [2035, 2, 8, 'lunar'],
    [2027, 2, 9, 'mardigras'], [2028, 2, 29, 'mardigras'], [2029, 2, 13, 'mardigras'], [2030, 3, 5, 'mardigras'],
    [2027, 3, 28, 'easter'], [2028, 4, 16, 'easter'], [2029, 4, 1, 'easter'], [2030, 4, 21, 'easter'], [2031, 4, 13, 'easter'],
    [2027, 5, 9, 'mother'], [2028, 5, 14, 'mother'], [2029, 5, 13, 'mother'],
    [2027, 9, 6, 'labor'], [2028, 9, 4, 'labor'], [2029, 9, 3, 'labor'],
    [2027, 9, 15, 'harvest'], [2028, 10, 3, 'harvest'], [2029, 9, 22, 'harvest'], [2031, 9, 30, 'harvest'],
    [2027, 10, 29, 'diwali'], [2028, 10, 17, 'diwali'], [2029, 11, 5, 'diwali'], [2030, 10, 26, 'diwali'], [2031, 11, 14, 'diwali'],
    [2027, 11, 7, 'marathon'], [2028, 11, 5, 'marathon'], [2029, 11, 4, 'marathon'],
    [2027, 11, 1, 'dead'], [2027, 11, 2, 'dead'], [2032, 11, 1, 'dead'], [2032, 11, 2, 'diwali'],
  ]) assert.equal(momentOf(noon(y, m, d)).id, id, `${y}-${m}-${d}`);
});

test('each feast comes once a year', () => {
  for (const id of ['lunar', 'mardigras', 'easter', 'mother', 'labor', 'harvest', 'dead', 'diwali', 'marathon', 'hanukkah']) {
    assert.equal(new Set(of(id).map((date) => date.getFullYear())).size, YEARS.length, id);
    assert.equal(starts(of(id)).length, YEARS.length, id);
  }
});

test('the candles of Hanukkah go up by one a night', () => {
  const nights = (y) => everyDay.map((date) => [date, momentOf(date)]).filter(([date, { id }]) => date.getFullYear() === y && id === 'hanukkah')
    .map(([date, { more }]) => [key(date), more]);
  assert.deepEqual(nights(2028), [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [1211 + n, n]));
  // The eighth is New Year's Eve, which keeps its fireworks.
  assert.deepEqual(nights(2027), [1, 2, 3, 4, 5, 6, 7].map((n) => [1223 + n, n]));
  assert.equal(momentOf(noon(2027, 12, 25)).hat, 'santa');
  assert.equal(momentOf(noon(2027, 12, 26)).hat, '');
});

// In UTC, as the almanacs have them; a visitor's own clock may have the day beside it.
test('full moons and the turns of the sun fall on their days', () => {
  const near = (id, y, m, d) => [-1, 0, 1].some((off) => momentOf(noon(y, m, d + off)).id === id);
  for (const [y, m, d] of [[2027, 1, 22], [2027, 2, 20], [2027, 3, 22], [2027, 10, 15], [2027, 11, 14], [2028, 1, 12], [2028, 12, 2]]) {
    assert.ok(near('fullmoon', y, m, d), `${y}-${m}-${d}`);
  }
  for (const y of YEARS.slice(1, 5)) {
    assert.ok(near('solstice', y, 6, 21), String(y));
    // In 2030 the candles burn that night.
    assert.ok(near(y === 2030 ? 'hanukkah' : 'longnight', y, 12, 21), String(y));
  }
});

test('the great days stay themselves, whatever moves onto them', () => {
  for (const y of YEARS) {
    for (const [m, d, id] of [[1, 1, 'newyear'], [2, 14, 'valentine'], [3, 17, 'stpat'], [7, 4, 'july'], [10, 31, 'halloween'], [12, 31, 'newyear']]) {
      assert.equal(momentOf(noon(y, m, d)).id, id, `${y}-${m}-${d}`);
    }
  }
});

test('a release is celebrated for three days, by name', () => {
  RELEASES.push(['2029-05-08', 'A Film'], ['2029-05-08', 'A Game']);
  const ids = [7, 8, 9, 10, 11].map((d) => momentOf(noon(2029, 5, d)).id);
  assert.deepEqual(ids, ['spring', 'premiere', 'premiere', 'premiere', 'spring']);
  assert.deepEqual(momentOf(noon(2029, 5, 10)).more, ['A Film', 'A Game']);
  RELEASES.length = 0;
});

test('Friday the 13th wins over everything', () => {
  for (const date of everyDay) if (date.getDate() === 13 && date.getDay() === 5) assert.equal(momentOf(date).id, 'friday', written(date));
  assert.equal(momentOf(noon(2027, 8, 13)).file, 'dread');
});

test('the five days of remembrance rest, with their season alone, and no other day', () => {
  const moving = { 2026: ['0119', '0525'], 2027: ['0118', '0531'], 2028: ['0117', '0529'], 2029: ['0115', '0528'], 2030: ['0121', '0527'] };
  const wanted = Object.entries(moving).flatMap(([y, days]) => [...days, '0619', '0911', '1111'].map((day) => `${y}-${day}`)).sort();
  const resting = everyDay.filter((date) => momentOf(date).rest);
  assert.deepEqual(resting.map(written).filter((day) => day < '2031'), wanted);
  assert.equal(resting.length, 50);
  for (const date of resting) {
    const { id, under, file } = momentOf(date);
    assert.deepEqual([id, file], [under, ''], written(date));
  }
});

test('a moment says what the scene needs and nothing else', () => {
  assert.deepEqual(momentOf(noon(2026, 12, 25)), { id: 'december', under: 'december', file: '', say: 'christmas', base: 'winter', snow: 1, lights: 1, hat: 'santa', more: 0, rest: 0 });
  assert.deepEqual(momentOf(noon(2027, 7, 20)), { id: 'apollo', under: 'summer', file: 'apollo', say: 'apollo', base: 'night', snow: 0, lights: 0, hat: '', more: 0, rest: 0 });
});
