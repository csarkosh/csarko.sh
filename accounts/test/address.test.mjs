// Reading an email address: the form that mail goes to, and the form that accounts are compared in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { readAddress } from '../src/address.mjs';

test('the address is kept as typed, with the domain in small ASCII letters', () => {
  assert.deepEqual(readAddress('S.A.M+x@GoogleMail.com'), { address: 'S.A.M+x@googlemail.com', key: 'sam@gmail.com' });
  assert.deepEqual(readAddress('Sam.Smith@Example.com'), { address: 'Sam.Smith@example.com', key: 'sam.smith@example.com' });
  assert.equal(readAddress('sam@BÜCHER.example').address, 'sam@xn--bcher-kva.example');
  assert.equal(readAddress('sam@BÜCHER.example').key, 'sam@xn--bcher-kva.example');
});

test('a dot at the start or the end of the part before the @, or two in a row, is no address, at Gmail too', () => {
  for (const bad of ['.sam@example.com', 'sam.@example.com', 'sam..smith@example.com', '.sam@gmail.com', 'sam.@gmail.com',
    's..am@gmail.com', 's.a..m+x@googlemail.com']) {
    assert.equal(readAddress(bad), null, bad);
  }
  assert.equal(readAddress('s.a.m@gmail.com').key, 'sam@gmail.com');
});

test('dots and a "+" are dropped at Gmail, and nowhere else', () => {
  for (const address of ['sam@gmail.com', 's.a.m@gmail.com', 'Sam+shop@gmail.com', 'sam+a+b@GMAIL.com', 's.am+x.y@googlemail.com']) {
    assert.equal(readAddress(address).key, 'sam@gmail.com', address);
  }
  assert.equal(readAddress('sam+x@example.com').key, 'sam+x@example.com');
  assert.equal(readAddress('s.am@gmail.com.example').key, 's.am@gmail.com.example');
});

test('the longest address that is taken', () => {
  const local = 'a'.repeat(64);
  const domain = `${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`;
  assert.equal(`${local}@${domain}`.length, 254);
  assert.equal(readAddress(`${local}@${domain}`).address, `${local}@${domain}`);
  assert.equal(readAddress(`${local}@d${domain}`), null);
  // A domain can also get shorter on its way into ASCII: soft hyphens are dropped. The length as typed counts too.
  const hyphens = (count) => `sam@${'\u00AD'.repeat(count)}example.com`;
  assert.equal(hyphens(239).length, 254);
  assert.equal(readAddress(hyphens(239)).address, 'sam@example.com');
  assert.equal(readAddress(hyphens(240)), null);
});

test('a part of the domain is at most 63 long, also when it grew on its way into ASCII', () => {
  for (const [longest, tooLong] of [
    [`${'a'.repeat(63)}.com`, `${'a'.repeat(64)}.com`],
    [`${'ü'.repeat(57)}.example`, `${'ü'.repeat(58)}.example`],
  ]) {
    assert.ok(readAddress(`sam@${longest}`), longest);
    assert.equal(readAddress(`sam@${tooLong}`), null, tooLong);
  }
});

test('the address that comes out is at most 254 long, also when the one typed is shorter', () => {
  const local = 'a'.repeat(20);
  const part = `ü${'b'.repeat(55)}`; // 63 long in ASCII
  const typed = (last) => `${local}@${part}.${part}.${part}.${'c'.repeat(last)}.com`;
  assert.equal(readAddress(typed(37)).address.length, 254);
  assert.equal(typed(38).length, 234);
  assert.equal(readAddress(typed(38)), null);
});

test('what is no address, or could be read as something else, is refused', () => {
  for (const bad of ['\u212Aim@example.com', 'sam@example', 'sam@@example.com', 'sam@example.com,kim', 'sam@example.com;kim',
    'sam@gmail.com(x)', 'sam@example..com', '+x@gmail.com', '...@gmail.com', 'sam@1.2.3.4', 'sam@[1.2.3.4]',
    'sam@example.com.', ' sam@example.com', 'sam@example.com\n', 'sam@example.com/x', 'sam@example.com?x',
    'sam@ex%61mple.com', 'sam@example.com:80', '"sam"@example.com', `${'a'.repeat(65)}@example.com`,
    `sam@${'a.'.repeat(124)}com`, '', undefined,
    // Each of these would be read as another host, or lose a character, on the way through.
    'sam@example.com#x', 'sam@example.com\\x', 'sam@exam\tple.com', 'sam@exam\nple.com', 'sam@example.com\u0000',
    'sam@example.com<x>', 'sam@example.com |x', '@example.com', 'sam@', 'sam', null, 7, ['sam@example.com'],
    // What stands behind a second @ must not simply be left off.
    'sam@example.com@example.org', 'sam@gmail.com@example.org',
  ]) {
    assert.equal(readAddress(bad), null, inspect(bad));
  }
});
