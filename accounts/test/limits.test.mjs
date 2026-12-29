// How often a sign-in may start: per caller, and in total for a sender who goes around Hosting. And how often an
// account may tell the activity record something, or download.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimits } from '../src/limits.mjs';

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;

let at, alerts, limits;
beforeEach(() => {
  at = 1_700_000_000_000;
  alerts = [];
  limits = createLimits({ now: () => at, log: { alert: (kind, fields) => alerts.push([kind, fields]) } });
});

// No edge is a call that came through Hosting, as edgeOf gives it.
const start = (caller, edge = null) => limits.allow('signin', { caller, edge });
const starts = (count, caller, edge) => Array.from({ length: count }, () => start(caller, edge)).filter(Boolean).length;
const many = (count, edge) => Array.from({ length: count }, (_, i) => start(`made-up-${i}`, edge)).filter(Boolean).length;

test('one caller may start 10 times in any 60 seconds', () => {
  const first = at;
  assert.equal(start('a'), true);
  at = first + 30 * SECOND;
  assert.equal(starts(9, 'a'), 9);
  assert.equal(start('a'), false);
  assert.equal(start('b'), true);
  at = first + MINUTE - 1;
  assert.equal(start('a'), false);
  at = first + MINUTE;
  assert.equal(starts(2, 'a'), 1);
  at = first + 90 * SECOND;
  assert.equal(starts(10, 'a'), 9);
});

test('one caller may start 60 times in any hour', () => {
  const first = at;
  for (let minute = 0; minute < 6; minute++) {
    at = first + minute * MINUTE;
    assert.equal(starts(10, 'a'), 10);
  }
  at = first + 10 * MINUTE;
  assert.equal(start('a'), false);
  at = first + HOUR - 1;
  assert.equal(start('a'), false);
  at = first + HOUR;
  assert.equal(starts(11, 'a'), 10);
  assert.deepEqual(alerts, []);
});

test('a refused start counts nowhere', () => {
  assert.equal(starts(1000, 'a', 'x'), 10);
  assert.equal(many(590, 'x'), 590);
  assert.equal(start('b', 'x'), false);
  at += MINUTE;
  assert.equal(start('a', 'x'), false);
  at += HOUR;
  assert.equal(starts(11, 'a', 'x'), 10);
});

test('through Hosting there is no total that somebody could use up for everybody', () => {
  assert.equal(many(10_000), 10_000);
  assert.equal(start('one-more'), true);
  assert.deepEqual(alerts, []);
});

test('around Hosting, 600 an hour in total behind one right-most address, with one alert an hour', () => {
  const first = at;
  assert.equal(many(600, 'x'), 600);
  assert.equal(start('one-more', 'x'), false);
  assert.deepEqual(alerts, [['limit', { which: 'signin' }]]);
  at = first + HOUR - 1;
  assert.equal(start('still', 'x'), false);
  assert.equal(alerts.length, 1);
  at = first + HOUR;
  assert.equal(many(601, 'x'), 600);
  assert.equal(alerts.length, 2);
});

test('the alert goes out at most once an hour across right-most addresses', () => {
  assert.equal(many(601, 'x'), 600);
  at += 30 * MINUTE;
  assert.equal(many(601, 'y'), 600);
  assert.equal(alerts.length, 1);
  at += 30 * MINUTE;
  assert.equal(start('again', 'y'), false);
  assert.equal(alerts.length, 2);
});

test('made-up callers behind one right-most address stop no start behind another, and none through Hosting', () => {
  assert.equal(many(600, '203.0.113.9'), 600);
  assert.equal(start('1.2.3.4', '203.0.113.9'), false);
  assert.equal(start('1.2.3.4', '10.0.0.1'), true);
  assert.equal(start('1.2.3.4'), true);
});

// A call sent straight to the service can write any address second from the right.
test('a caller named behind one right-most address uses up nothing of the same name elsewhere', () => {
  assert.equal(starts(10, '198.51.100.9', '203.0.113.7'), 10);
  assert.equal(starts(11, '198.51.100.9', '10.0.0.1'), 10);
  assert.equal(starts(11, '198.51.100.9'), 10);
});

test('a flood leaves nothing behind once it is an hour old', () => {
  many(700, 'x');
  assert.equal(limits.tracked, 601, '600 callers and their right-most address; the refused ones are not held');
  at += HOUR - 1;
  start('a');
  assert.equal(limits.tracked, 602);
  at += 1;
  at += MINUTE;
  start('a');
  assert.equal(limits.tracked, 1);
});

test('a flood from countless networks: 100,000 are held, the longest quiet one is forgotten, nobody is refused', () => {
  assert.equal(start('second'), true);
  assert.equal(starts(11, 'first'), 10);
  assert.equal(starts(10, 'second'), 9, 'its last start is the later one');
  assert.equal(many(99_998), 99_998);
  assert.equal(start('first'), false, 'still held');
  assert.equal(start('one-more'), true);
  assert.equal(limits.tracked, 100_000);
  assert.equal(start('first'), true, 'forgotten');
  for (let i = 0; i < 100_001; i++) assert.equal(start('a', `edge-${i}`), true);
  assert.equal(limits.tracked, 200_000);
});

const TOTAL = ['limit', { which: 'signin-total' }];

test('more than 20,000 starts an hour in all give an alert, and none of them is refused', () => {
  assert.equal(many(19_400) + many(600, 'x'), 20_000);
  at += MINUTE;
  assert.equal(start('one-more'), true);
  assert.deepEqual(alerts, [], '20,000 when it looked');
  at += MINUTE;
  assert.equal(start('and-one'), true);
  assert.deepEqual(alerts, [TOTAL]);
});

test('that alert counts every start of the last hour, and none from before it', () => {
  const each = (count) => { for (let i = 0; i < 2_100; i++) assert.equal(starts(count, `caller-${i}`), count); };
  each(6);
  at += 30 * MINUTE;
  each(4);
  at += 31 * MINUTE;
  assert.equal(start('a'), true);
  assert.deepEqual(alerts, [], '8,400 of the 21,000 are within the hour');
  each(6);
  at += MINUTE;
  assert.equal(start('a'), true);
  assert.deepEqual(alerts, [TOTAL], '21,001 are');
});

test('the alert for all of them goes out at most once an hour, and the one for an address beside it', () => {
  const first = at;
  many(20_001);
  at = first + MINUTE;
  start('a');
  assert.deepEqual(alerts, [TOTAL]);
  assert.equal(many(601, 'z'), 600);
  assert.deepEqual(alerts, [TOTAL, ['limit', { which: 'signin' }]]);
  at = first + 30 * MINUTE;
  assert.equal(many(20_001), 20_001);
  at = first + HOUR;
  start('b');
  assert.equal(alerts.length, 2, 'within the hour');
  at = first + HOUR + MINUTE;
  start('c');
  assert.deepEqual(alerts.slice(2), [TOTAL]);
  at = first + 2 * HOUR + 2 * MINUTE;
  start('d');
  assert.equal(alerts.length, 3, 'the starts are over an hour old');
});

const note = (number) => limits.allow('note', number);
const notes = (count, number) => Array.from({ length: count }, () => note(number)).filter(Boolean).length;

test('one account may tell the record something 120 times in any hour', () => {
  const first = at;
  assert.equal(notes(60, 'ada'), 60);
  at = first + 30 * MINUTE;
  assert.equal(notes(60, 'ada'), 60);
  assert.equal(note('ada'), false, 'the 121st');
  assert.equal(note('cleo'), true, 'another account has its own');
  at = first + HOUR - 1;
  assert.equal(note('ada'), false);
  // The first 60 are an hour old, and the refused ones were not counted.
  at = first + HOUR;
  assert.equal(notes(61, 'ada'), 60);
  assert.deepEqual(alerts, []);
});

test('what accounts tell counts nowhere among the starts, and a start nowhere among them', () => {
  assert.equal(notes(120, 'a'), 120);
  assert.equal(limits.tracked, 0);
  assert.equal(starts(11, 'a'), 10);
  assert.equal(limits.tracked, 1);
  assert.equal(note('a'), false);
});

const download = (number) => limits.allow('download', number);
const downloads = (count, number) => Array.from({ length: count }, () => download(number)).filter(Boolean).length;

test('one account may download 10 times in any hour, counted apart from what it tells the record', () => {
  const first = at;
  assert.equal(notes(120, 'ada'), 120);
  assert.equal(downloads(5, 'ada'), 5);
  at = first + 30 * MINUTE;
  assert.equal(downloads(5, 'ada'), 5);
  assert.equal(download('ada'), false, 'the 11th');
  assert.equal(download('cleo'), true, 'another account has its own');
  at = first + HOUR - 1;
  assert.equal(download('ada'), false);
  // The first 5 are an hour old, and the refused ones were not counted.
  at = first + HOUR;
  assert.equal(downloads(6, 'ada'), 5);
  assert.equal(notes(120, 'cleo'), 120);
  assert.equal(limits.tracked, 0);
  assert.deepEqual(alerts, []);
});

test('100,000 accounts are held, and the longest quiet one is forgotten', () => {
  assert.equal(notes(120, 'first'), 120);
  for (let i = 0; i < 99_999; i++) assert.equal(note(`account-${i}`), true);
  assert.equal(note('first'), false, 'still held');
  assert.equal(note('one-more'), true);
  assert.equal(note('first'), true, 'forgotten');
});

test('an account that has told nothing for an hour is no longer held', (t) => {
  note('ada');
  at += HOUR;
  const dropped = t.mock.method(Map.prototype, 'delete');
  start('a');
  assert.deepEqual(dropped.mock.calls.map((call) => call.arguments[0]).filter((key) => key === 'ada'), ['ada']);
});

test('any other kind of limit is a mistake', () => {
  for (const kind of ['pay', 'signIn', '', undefined]) {
    assert.throws(() => limits.allow(kind, { caller: 'a', edge: 'b' }), RangeError);
  }
});

// The calls of the buy page and of "It's yours": [kind, a minute, an hour] for one caller.
const PAGE_CALLS = [['offer', 60, 600], ['checkout', 30, 200], ['address', 20, 100], ['bought', 90, 1200]];

test('each call of the buy page and of "It\'s yours" has a limit of its own for one caller', () => {
  for (const [kind, minute, hour] of PAGE_CALLS) {
    const allow = () => limits.allow(kind, { caller: `c-${kind}`, edge: null });
    let first = 0;
    for (let i = 0; i < minute + 5; i++) first += allow();
    assert.equal(first, minute, kind);
    let all = first;
    for (let turn = 0; turn < 40; turn++) {
      at += MINUTE;
      for (let i = 0; i < minute; i++) all += allow();
    }
    assert.equal(all, hour, `${kind} in an hour`);
    assert.equal(start(`c-${kind}`), true, 'signing in is counted apart');
    at += HOUR;
  }
});

test('six buy pages of a household that wait for a payment at once, ten minutes long, never meet the limit', () => {
  const PAUSES = [1, 2, 4, 8, 15];
  const times = [];
  for (let page = 0; page < 6; page++) {
    for (let waited = 0, turn = 0; waited <= 600; turn++) {
      times.push(waited);
      waited += PAUSES[Math.min(turn, PAUSES.length - 1)];
    }
  }
  const began = at;
  for (const second of times.sort((a, b) => a - b)) {
    at = began + second * 1000;
    assert.equal(limits.allow('bought', { caller: 'home', edge: null }), true, `after ${second} seconds`);
  }
});
