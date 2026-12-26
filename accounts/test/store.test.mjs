// The stores: the contract on memory always, and on Firestore when a project and a database are named;
// and what a call to Firestore does when nothing comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { storeContract } from './store-contract.mjs';
import { createFirestoreStore, createMemoryStore } from '../src/store.mjs';

const { ACCOUNTS_FIRESTORE_PROJECT: projectId, ACCOUNTS_FIRESTORE_DATABASE: databaseId } = process.env;

storeContract('memory store', createMemoryStore);
storeContract('Firestore store', () => createFirestoreStore({ projectId, databaseId }), {
  skip: !(projectId && databaseId) && 'ACCOUNTS_FIRESTORE_PROJECT and ACCOUNTS_FIRESTORE_DATABASE are not set',
});

const TIMED_OUT = 'StoreTimeout: the database did not answer within 2 seconds';

for (const [mode, what, answered] of [
  ['silent', 'never answers', []],
  ['unavailable', 'answers 503', []],
  ['reads', 'answers a query and then no more', ['list', 'each', 'removeNothing']],
]) {
  test(`every call to a Firestore that ${what} ends in time`, async () => {
    const program = fileURLToPath(new URL('./fakes/firestore.mjs', import.meta.url));
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [program, mode], { timeout: 30_000 });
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
