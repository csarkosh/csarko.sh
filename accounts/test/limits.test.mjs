// How often a sign-in may start: per caller, and in total behind one right-most address.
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

const start = (caller, edge = '10.0.0.1') => limits.allow('signin', { caller, edge });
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
  assert.equal(starts(1000, 'a'), 10);
  assert.equal(many(5990), 5990);
  assert.equal(start('b'), false);
  at += MINUTE;
  assert.equal(start('a'), false);
  at += HOUR;
  assert.equal(starts(11, 'a'), 10);
});

test('6,000 an hour in total behind one right-most address, with one alert an hour', () => {
  const first = at;
  assert.equal(many(6000), 6000);
  assert.equal(start('one-more'), false);
  assert.deepEqual(alerts, [['limit', { which: 'signin' }]]);
  at = first + HOUR - 1;
  assert.equal(start('still'), false);
  assert.equal(alerts.length, 1);
  at = first + HOUR;
  assert.equal(many(6001), 6000);
  assert.equal(alerts.length, 2);
});

test('the alert goes out at most once an hour across right-most addresses', () => {
  assert.equal(many(6001, 'x'), 6000);
  at += 30 * MINUTE;
  assert.equal(many(6001, 'y'), 6000);
  assert.equal(alerts.length, 1);
  at += 30 * MINUTE;
  assert.equal(start('again', 'y'), false);
  assert.equal(alerts.length, 2);
});

test('made-up callers behind one right-most address do not stop a start behind another', () => {
  assert.equal(many(6000, '203.0.113.9'), 6000);
  assert.equal(start('1.2.3.4', '203.0.113.9'), false);
  assert.equal(start('1.2.3.4', '10.0.0.1'), true);
});

// A call sent straight to the service can write any address second from the right.
test('a caller named behind one right-most address uses up nothing of the same name behind another', () => {
  assert.equal(starts(10, '198.51.100.9', '203.0.113.7'), 10);
  assert.equal(starts(11, '198.51.100.9', '10.0.0.1'), 10);
});

test('a flood leaves nothing behind once it is an hour old', () => {
  many(7000, 'x');
  assert.equal(limits.tracked, 6001, '6,000 callers and their right-most address; the refused ones are not held');
  at += HOUR - 1;
  start('a');
  assert.equal(limits.tracked, 6003);
  at += 1;
  at += MINUTE;
  start('a');
  assert.equal(limits.tracked, 2);
});

// 20,000 starts behind five right-most addresses, each of them below its own total.
const spread = (name) => [1, 2, 3, 4, 5].reduce((sum, i) => sum + many(4000, `${name}-${i}`), 0);
const TOTAL = ['limit', { which: 'signin-total' }];

test('more than 20,000 starts an hour in all give an alert, and none of them is refused', () => {
  assert.equal(spread('x'), 20_000);
  at += MINUTE;
  assert.equal(start('one-more', 'y'), true);
  assert.deepEqual(alerts, [], '20,000 when it looked');
  at += MINUTE;
  assert.equal(start('and-one', 'y'), true);
  assert.deepEqual(alerts, [TOTAL]);
});

test('the alert for all of them goes out at most once an hour, and the one for an address beside it', () => {
  const first = at;
  spread('x');
  start('one-more', 'y');
  at = first + MINUTE;
  start('a', 'y');
  assert.deepEqual(alerts, [TOTAL]);
  assert.equal(many(6001, 'z'), 6000);
  assert.deepEqual(alerts, [TOTAL, ['limit', { which: 'signin' }]]);
  at = first + 30 * MINUTE;
  assert.equal(spread('later'), 20_000);
  at = first + HOUR;
  start('b', 'y');
  assert.equal(alerts.length, 2, 'within the hour');
  at = first + HOUR + MINUTE;
  start('c', 'y');
  assert.deepEqual(alerts.slice(2), [TOTAL]);
  at = first + 2 * HOUR + 2 * MINUTE;
  start('d', 'y');
  assert.equal(alerts.length, 3, 'the starts are over an hour old');
});

test('any other kind of limit is a mistake', () => {
  for (const kind of ['checkout', 'signIn', '', undefined]) {
    assert.throws(() => limits.allow(kind, { caller: 'a', edge: 'b' }), RangeError);
  }
});
