/**
 * store-contract.mjs: what every store must do, as one function that registers the same tests for
 * any of them. It writes only to collections of its own and empties them afterwards.
 */

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { REMOVED, removals } from './removals.mjs';

export function storeContract(label, makeStore, { skip } = {}) {
  describe(label, { skip, timeout: 120_000 }, () => {
    const prefix = `contract-${randomBytes(4).toString('hex')}`;
    const used = [];
    const collection = () => {
      used.push(`${prefix}-${used.length}`);
      return used.at(-1);
    };
    const all = async (store, name) => {
      const rows = [];
      await store.each(name, async (row) => { rows.push(row); });
      return rows;
    };

    let store;
    before(() => { store = makeStore(); });
    after(async () => {
      for (const name of used) {
        await store.each(name, (row) => store.remove(name, row.id));
      }
    });

    test('get, set, remove and list', async () => {
      const name = collection();
      assert.equal(await store.get(name, 'a'), null);
      await store.set(name, 'b', { colour: 'red' });
      await store.set(name, 'a', { colour: 'red', size: 1 });
      await store.set(name, 'c', { colour: 'blue' });
      await store.set(name, 'a', { colour: 'red' });
      assert.deepEqual(await store.get(name, 'a'), { colour: 'red' }, 'set replaces the whole document');
      const red = await store.list(name, 'colour', 'red');
      assert.deepEqual(red, [{ id: 'a', colour: 'red' }, { id: 'b', colour: 'red' }], 'in the order of the ids');
      assert.deepEqual(await store.list(name, 'colour', 'green'), []);
      await store.remove(name, 'a');
      await store.remove(name, 'never-there');
      assert.equal(await store.get(name, 'a'), null);
    });

    test('list finds a field that is false, and no row without that field', async () => {
      const name = collection();
      await store.set(name, 'over', { done: true });
      await store.set(name, 'open', { done: false });
      await store.set(name, 'other', { size: 0 });
      assert.deepEqual(await store.list(name, 'done', false), [{ id: 'open', done: false }]);
    });

    test('what a caller gives and gets is a copy', async () => {
      const name = collection();
      const given = { inner: { words: ['one'] }, at: new Date(1000) };
      await store.set(name, 'a', given);
      given.inner.words.push('two');
      given.at.setTime(2000);
      const got = await store.get(name, 'a');
      got.inner.words.push('three');
      got.at.setTime(3000);
      (await store.list(name, 'at', new Date(1000)))[0].inner.words.push('four');
      assert.deepEqual(await store.get(name, 'a'), { inner: { words: ['one'] }, at: new Date(1000) });
    });

    test('dates survive a round trip', async () => {
      const name = collection();
      const doc = {
        at: new Date(1_700_000_000_123),
        endsAt: new Date(1_800_000_000_456),
        goneAt: null,
        seen: [{ openedAt: new Date(5) }],
        deep: { firstAt: new Date(6) },
      };
      await store.set(name, 'a', doc);
      assert.deepEqual(await store.get(name, 'a'), doc);
      assert.deepEqual(await store.list(name, 'at', doc.at), [{ id: 'a', ...doc }]);
      assert.deepEqual(await all(store, name), [{ id: 'a', ...doc }]);
      assert.deepEqual(await store.run((t) => t.get(name, 'a')), doc);
      await store.run(async (t) => { t.set(name, 'b', doc); });
      assert.deepEqual(await store.get(name, 'b'), doc);
    });

    test('a date field holds a Date or null, and nothing is undefined', async () => {
      const name = collection();
      const wrong = [
        { at: 5 },
        { endsAt: '2026-01-01' },
        { inner: { seenAt: 5 } },
        { list: [{ at: {} }] },
        { at: new Date(NaN) },
        { colour: undefined },
        { inner: { colour: undefined } },
        { list: [undefined] },
      ];
      for (const doc of wrong) {
        await assert.rejects(async () => store.set(name, 'a', doc), TypeError);
        await assert.rejects(store.run(async (t) => { t.set(name, 'a', doc); }), TypeError);
      }
      await assert.rejects(async () => store.bump(name, 'a', { endsAt: 1 }), TypeError);
      await assert.rejects(async () => store.bump(name, 'a', { count: undefined }), TypeError);
      assert.equal(await store.get(name, 'a'), null);
      await store.set(name, 'a', { at: null, format: 1 });
      assert.deepEqual(await store.get(name, 'a'), { at: null, format: 1 });
    });

    test('an ID that Firestore would not take is refused, in every call that takes one', async () => {
      const name = collection();
      for (const id of [undefined, null, 5, ['a'], '', '.', '..', 'a/b', '/a', 'a/', '__', '__a__']) {
        const what = inspect(id);
        await assert.rejects(async () => store.get(name, id), TypeError, what);
        await assert.rejects(async () => store.set(name, id, { n: 1 }), TypeError, what);
        await assert.rejects(async () => store.remove(name, id), TypeError, what);
        await assert.rejects(async () => store.bump(name, id, { n: 1 }), TypeError, what);
        await assert.rejects(store.run((t) => t.get(name, id)), TypeError, what);
        await assert.rejects(store.run(async (t) => { t.set(name, id, { n: 1 }); }), TypeError, what);
        await assert.rejects(store.run(async (t) => { t.remove(name, id); }), TypeError, what);
      }
      assert.deepEqual(await all(store, name), []);
      // Close to those, and fine.
      for (const id of ['...', '.a', '_', '__a', 'a__', 'a.b']) {
        await store.set(name, id, { n: 1 });
        assert.deepEqual(await store.get(name, id), { n: 1 }, id);
      }
    });

    test('an array directly inside an array, and an object that is not plain, are refused', async () => {
      const name = collection();
      const wrong = [
        { list: [[1]] },
        { inner: { list: [1, []] } },
        { map: new Map() },
        { inner: { words: new Set() } },
        { bytes: Buffer.from('a') },
        { list: [/a/] },
        { link: new URL('https://example.com/') },
        { one: new (class One {})() },
        { run: () => {} },
        { when: new Date(NaN) },
        new Map(),
      ];
      for (const doc of wrong) {
        const what = inspect(doc);
        await assert.rejects(async () => store.set(name, 'a', doc), TypeError, what);
        await assert.rejects(store.run(async (t) => { t.set(name, 'a', doc); }), TypeError, what);
      }
      assert.equal(await store.get(name, 'a'), null);
      // Arrays with an object between them, and an object with no prototype, are fine.
      await store.set(name, 'a', { list: [{ list: [1] }], bare: Object.assign(Object.create(null), { n: 1 }) });
      assert.deepEqual(await store.get(name, 'a'), { list: [{ list: [1] }], bare: { n: 1 } });
    });

    test('a document that is itself no plain object is refused', async () => {
      const name = collection();
      for (const doc of ['text', '', 5, true, null, undefined, [], [{ n: 1 }], new Date(5)]) {
        const what = inspect(doc);
        await assert.rejects(async () => store.set(name, 'a', doc), TypeError, what);
        await assert.rejects(store.run(async (t) => { t.set(name, 'a', doc); }), TypeError, what);
      }
      assert.equal(await store.get(name, 'a'), null);
      await store.set(name, 'a', {});
      assert.deepEqual(await store.get(name, 'a'), {});
    });

    test('bump creates and adds', async () => {
      const name = collection();
      await store.bump(name, 'a', { opens: 1, seconds: 30 });
      assert.deepEqual(await store.get(name, 'a'), { opens: 1, seconds: 30 });
      await store.set(name, 'a', { opens: 1, seconds: 30, title: 'x' });
      await store.bump(name, 'a', { opens: 2, taps: 4 });
      assert.deepEqual(await store.get(name, 'a'), { opens: 3, seconds: 30, taps: 4, title: 'x' });
      await Promise.all([store.bump(name, 'a', { opens: 1 }), store.bump(name, 'a', { opens: 1 })]);
      assert.equal((await store.get(name, 'a')).opens, 5);
    });

    test('removeWhere with before keeps newer rows', async () => {
      const name = collection();
      const cutoff = new Date(10_000);
      await store.set(name, 'old', { person: 'a', at: new Date(9999) });
      await store.set(name, 'on-the-dot', { person: 'a', at: cutoff });
      await store.set(name, 'new', { person: 'a', at: new Date(10_001) });
      await store.set(name, 'other', { person: 'b', at: new Date(1) });
      assert.equal(await store.removeWhere(name, 'person', 'a', { before: cutoff }), 1);
      assert.deepEqual((await all(store, name)).map((row) => row.id), ['new', 'on-the-dot', 'other']);
      assert.equal(await store.removeWhere(name, 'person', 'a'), 2);
      assert.deepEqual((await all(store, name)).map((row) => row.id), ['other']);
      assert.equal(await store.removeWhere(name, 'person', 'nobody'), 0);
      await assert.rejects(async () => store.removeWhere(name, 'person', undefined));
      assert.deepEqual((await all(store, name)).map((row) => row.id), ['other']);
    });

    test('removeWhere with still asks after the rows are found, and removes nothing where it says no', async () => {
      const name = collection();
      const ids = async () => (await all(store, name)).map((row) => row.id);
      await store.set(name, 'a', { person: 'p' });
      await store.set(name, 'b', { person: 'p' });
      let asked = 0;
      // Waited for: a promise of a no is a no.
      const no = async () => {
        asked += 1;
        assert.deepEqual(await ids(), ['a', 'b'], 'nothing has gone yet');
        return null;
      };
      assert.equal(await store.removeWhere(name, 'person', 'p', { still: no }), 0);
      assert.equal(asked, 1);
      assert.deepEqual(await ids(), ['a', 'b']);
      // A row that comes while it is asked is not among those that were found.
      const yes = async () => {
        await store.set(name, 'c', { person: 'p' });
        return true;
      };
      assert.equal(await store.removeWhere(name, 'person', 'p', { still: yes }), 2);
      assert.deepEqual(await ids(), ['c']);
    });

    test('removeWhere goes a page at a time, and asks still before the rows of each page go', async () => {
      assert.deepEqual(await removals(store, collection), REMOVED);
    });

    test('each passes 650 documents once each', async () => {
      const name = collection();
      const ids = Array.from({ length: 650 }, (_, i) => `d${String(i).padStart(3, '0')}`);
      await Promise.all(ids.toReversed().map((id) => store.set(name, id, { group: 'all' })));
      const seen = [];
      let busy = false;
      await store.each(name, async (row) => {
        assert.equal(busy, false, 'the next one waits for the last one');
        busy = true;
        await null;
        busy = false;
        seen.push(row);
      });
      assert.deepEqual(seen, ids.map((id) => ({ id, group: 'all' })));
      assert.equal(await store.removeWhere(name, 'group', 'all'), 650);
      assert.deepEqual(await all(store, name), []);
    });

    test('run writes everything at the end or nothing', async () => {
      const name = collection();
      await store.set(name, 'a', { n: 1 });
      const answer = await store.run(async (t) => {
        const a = await t.get(name, 'a');
        assert.equal(await t.get(name, 'b'), null);
        t.set(name, 'b', { n: a.n + 1 });
        t.remove(name, 'a');
        assert.equal(await store.get(name, 'b'), null, 'not written before the end');
        return 'done';
      });
      assert.equal(answer, 'done');
      assert.equal(await store.get(name, 'a'), null);
      assert.deepEqual(await store.get(name, 'b'), { n: 2 });

      await assert.rejects(store.run(async (t) => {
        t.set(name, 'c', { n: 3 });
        t.remove(name, 'b');
        throw new Error('stop');
      }), /stop/);
      assert.equal(await store.get(name, 'c'), null);
      assert.deepEqual(await store.get(name, 'b'), { n: 2 });
    });

    test('run refuses a read after a write', async () => {
      const name = collection();
      await assert.rejects(store.run(async (t) => {
        t.set(name, 'a', { n: 1 });
        await t.get(name, 'b');
      }), /read/);
      assert.equal(await store.get(name, 'a'), null);
    });

    test('run retries when a document it read has changed', async () => {
      const name = collection();
      await store.set(name, 'there', { n: 0 });
      for (const id of ['there', 'missing']) {
        let runs = 0;
        let readers = 0;
        let release;
        const bothHaveRead = new Promise((resolve) => { release = resolve; });
        const addOne = () => store.run(async (t) => {
          runs += 1;
          const doc = await t.get(name, id);
          readers += 1;
          if (readers === 2) release();
          await bothHaveRead;
          t.set(name, id, { n: (doc?.n ?? 0) + 1 });
        });
        await Promise.all([addOne(), addOne()]);
        assert.deepEqual(await store.get(name, id), { n: 2 }, id);
        assert.ok(runs >= 3, `${id}: ran ${runs} times`);
      }
    });

    test('of two runs that each write a row unless the other has written its own, only one does', async () => {
      const name = collection();
      let readers = 0;
      let release;
      const bothHaveRead = new Promise((resolve) => { release = resolve; });
      // As a sign-in and a deletion do. Neither writes what the other writes: only the reads can keep them apart.
      const unless = (theirs, mine) => store.run(async (t) => {
        const found = await t.get(name, theirs);
        readers += 1;
        if (readers === 2) release();
        await bothHaveRead;
        if (found) return false;
        t.set(name, mine, { n: 1 });
        return true;
      });
      const wrote = await Promise.all([unless('deletion', 'person'), unless('person', 'deletion')]);
      assert.deepEqual(wrote.toSorted(), [false, true]);
      assert.deepEqual((await all(store, name)).map((row) => row.id), [wrote[0] ? 'person' : 'deletion']);
      assert.equal(readers, 3, 'the other one ran again');
    });
  });
}
