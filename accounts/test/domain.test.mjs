// Whether the domain of a typed address takes mail. The resolver is made up: nothing is looked up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takesMail } from '../src/mail/domain.mjs';

const failing = (code) => async () => { throw Object.assign(new Error('lookup'), { code }); };
const giving = (records) => async () => records;
const never = () => new Promise(() => {});
const resolver = ({ mx = failing('ENODATA'), a = failing('ENODATA'), aaaa = failing('ENODATA') } = {}) =>
  ({ resolveMx: mx, resolve4: a, resolve6: aaaa });
const asked = (records, within) => takesMail('example.com', { resolver: resolver(records), within });

test('an MX record takes mail', async () => {
  assert.equal(await asked({ mx: giving([{ exchange: 'mx.example.com', priority: 10 }]) }), true);
});

test('a null MX takes no mail, although the domain has an address', async () => {
  for (const exchange of ['', '.']) {
    assert.equal(await asked({ mx: giving([{ exchange, priority: 0 }]), a: giving(['192.0.2.1']) }), false);
  }
});

test('without an MX, an address of either kind takes mail', async () => {
  assert.equal(await asked({ a: giving(['192.0.2.1']) }), true);
  assert.equal(await asked({ aaaa: giving(['2001:db8::1']) }), true);
  assert.equal(await asked({ mx: giving([]), a: giving(['192.0.2.1']), aaaa: failing('ESERVFAIL') }), true);
});

test('neither an MX nor an address, or no such domain: no mail', async () => {
  assert.equal(await asked({}), false);
  assert.equal(await asked({ mx: failing('ENOTFOUND'), a: failing('ENOTFOUND'), aaaa: failing('ENOTFOUND') }), false);
});

test('a lookup that fails says nothing', async () => {
  assert.equal(await asked({ mx: failing('ESERVFAIL') }), null);
  assert.equal(await asked({ a: failing('ETIMEOUT') }), null);
  assert.equal(await asked({ aaaa: failing('ECONNREFUSED') }), null);
});

test('when nothing answers, the answer is null', async () => {
  assert.equal(await asked({ mx: never }, 20), null);
  assert.equal(await asked({ a: never, aaaa: never }, 20), null);
});

test('it waits 2 seconds for an answer, not less', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer = 'waiting';
  const done = takesMail('example.com', { resolver: resolver({ mx: never }) }).then((value) => { answer = value; });
  t.mock.timers.tick(1999);
  await new Promise(setImmediate);
  assert.equal(answer, 'waiting');
  t.mock.timers.tick(1);
  await done;
  assert.equal(answer, null);
});
