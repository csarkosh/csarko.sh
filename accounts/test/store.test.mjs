// The stores: the contract on memory always, and on Firestore when a project and a database are named;
// what a call to Firestore does when nothing comes back; and the pages in which it removes many rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { REMOVED } from './removals.mjs';
import { storeContract } from './store-contract.mjs';
import { createFirestoreStore, createMemoryStore } from '../src/store.mjs';

const { ACCOUNTS_FIRESTORE_PROJECT: projectId, ACCOUNTS_FIRESTORE_DATABASE: databaseId } = process.env;

storeContract('memory store', createMemoryStore);
storeContract('Firestore store', () => createFirestoreStore({ projectId, databaseId }), {
  skip: !(projectId && databaseId) && 'ACCOUNTS_FIRESTORE_PROJECT and ACCOUNTS_FIRESTORE_DATABASE are not set',
});

const program = fileURLToPath(new URL('./fakes/firestore.mjs', import.meta.url));
const runFake = (mode) => promisify(execFile)(process.execPath, [program, mode], { timeout: 60_000 });

test('removeWhere reads 300 rows of Firestore at a time and deletes them before it reads on', async () => {
  const { removed, read, deleted } = JSON.parse((await runFake('pages')).stdout);
  assert.deepEqual(removed, REMOVED);
  assert.deepEqual(read, [[0], [300, 0], [300, 1], [300, 300, 50], [300, 300, 50], [300, 300], [300, 300, 50]]);
  assert.deepEqual(deleted, [[], [300], [300, 1], [300, 300, 50], [200, 200, 33], [300], [300, 50]]);
});

const TIMED_OUT = 'StoreTimeout: the database did not answer within 2 seconds';

for (const [mode, what, answered] of [
  ['silent', 'never answers', []],
  ['unavailable', 'answers 503', []],
  ['reads', 'answers a query and then no more', ['list', 'each', 'removeNothing']],
]) {
  test(`every call to a Firestore that ${what} ends in time`, async () => {
    const { stdout, stderr } = await runFake(mode);
    const { ends, strays } = JSON.parse(stdout);
    for (const [name, { end, after }] of Object.entries(ends)) {
      assert.equal(end, answered.includes(name) ? 'done' : TIMED_OUT, name);
      assert.ok(after < 6000, `${name} took ${after} ms`);
    }
    assert.equal(Object.keys(ends).length, 9);
    assert.deepEqual(strays, []);
    assert.equal(stderr, '');
  });
}
