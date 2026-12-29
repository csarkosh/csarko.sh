// The question "Did you mean?" for a mail domain that looks mistyped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearMiss } from '../pages/client/near.js';

test('a slip in a much used domain gives the address with that domain', () => {
  assert.equal(nearMiss('sam@gmial.com'), 'sam@gmail.com');
  assert.equal(nearMiss('sam@gmail.co'), 'sam@gmail.com');
  assert.equal(nearMiss('sam@hotmial.com'), 'sam@hotmail.com');
});

test('a right domain is not asked about, also one close to a much used one', () => {
  for (const right of ['sam@gmail.com', 'sam@mail.com', 'sam@ymail.com', 'sam@example.com', 'sam@email.com', 'sam@gmx.com']) {
    assert.equal(nearMiss(right), null, right);
  }
});

test('the part before the @ stays as typed, and capitals in the domain change nothing', () => {
  assert.equal(nearMiss('Sam.Doe+x@GMIAL.com'), 'Sam.Doe+x@gmail.com');
  assert.equal(nearMiss('sam@Gmail.com'), null);
});

test('a letter too many, too few or other is one slip; two are none', () => {
  assert.equal(nearMiss('sam@gmaill.com'), 'sam@gmail.com');
  assert.equal(nearMiss('sam@outlok.com'), 'sam@outlook.com');
  assert.equal(nearMiss('sam@yaboo.com'), 'sam@yahoo.com');
  assert.equal(nearMiss('sam@gmal.co'), null);
});

test('a domain of one or two letters is never the guess', () => {
  assert.equal(nearMiss('sam@we.com'), null);
  assert.equal(nearMiss('sam@qa.com'), null);
});

test('a text that is no address gives nothing', () => {
  for (const text of ['', 'sam', 'gmial.com', '@gmial.com', 'sam@', 'sam@doe@gmial.com']) assert.equal(nearMiss(text), null, text);
});
