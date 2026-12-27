/**
 * firestore.mjs: the real Firestore client against a server on this computer that does not do its
 * work, as a program of its own: the client goes on trying for up to a minute after a call was given
 * up on, and a test file would wait for that.
 *
 *   node firestore.mjs <silent|unavailable|reads|pages>
 *
 * 'silent' never answers a call, 'unavailable' answers 503, and 'reads' answers a query with one row
 * and nothing else. It prints one JSON object: how each call ended and after how many milliseconds,
 * and the failures that nobody waited for.
 *
 * 'pages' does a part of the work: it holds rows, answers a query for those with one value of a field, in
 * the order of their names, and takes what is written and deleted. The program then runs the removals of
 * removals.mjs and prints what they gave, with the sizes of the pages that were read and deleted for each.
 */

import { once } from 'node:events';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { removals } from '../removals.mjs';
import './login.mjs';

// 'reads' has to be answered within it, also on a busy computer.
const TIMEOUT = 2000;
const [mode] = process.argv.slice(2);

const strays = [];
process.on('unhandledRejection', (error) => strays.push(String(error)));

const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
const at = '2027-01-01T00:00:00Z';
const row = { name: 'projects/p/databases/d/documents/people/a', fields: { n: { integerValue: '1' } }, createTime: at, updateTime: at };

// What 'pages' holds: each document's fields by its full name, and by collection the sizes of the queries that
// had a limit and of the commits that deleted.
const held = new Map();
const read = new Map();
const deleted = new Map();
const note = (sizes, name, size) => sizes.set(name, [...(sizes.get(name) ?? []), size]);
const collectionOf = (name) => name.split('/').at(-2);

function query({ from: [{ collectionId }], where: { fieldFilter }, startAt, limit }) {
  const { field: { fieldPath }, op, value } = fieldFilter;
  // The number that stands for "equal".
  if (op !== 5) throw new Error(`no way to answer the operator ${op}`);
  const after = startAt?.values[0].referenceValue ?? '';
  const found = [...held]
    .filter(([name, fields]) => collectionOf(name) === collectionId && name > after
      && fields[fieldPath]?.stringValue === value.stringValue)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(0, limit)
    .map(([name, fields]) => ({ document: { name, fields, createTime: at, updateTime: at }, readTime: at }));
  if (limit) note(read, collectionId, found.length);
  return found.length ? found : [{ readTime: at }];
}

function commit({ writes }) {
  const gone = writes.filter((write) => write.delete).map((write) => write.delete);
  if (gone.length) note(deleted, collectionOf(gone[0]), gone.length);
  for (const write of writes) {
    if (write.delete) held.delete(write.delete);
    else held.set(write.update.name, write.update.fields);
  }
  return { writeResults: writes.map(() => ({ updateTime: at })), commitTime: at };
}

async function work(req, res) {
  let text = '';
  for await (const chunk of req.setEncoding('utf8')) text += chunk;
  const body = JSON.parse(text);
  json(res, 200, req.url.includes(':runQuery') ? query(body.structuredQuery) : commit(body));
}

const waiting = [];
let over = false;
const refuse = (res) => json(res, 403, { error: { code: 403, message: 'no', status: 'PERMISSION_DENIED' } });
const server = http.createServer((req, res) => {
  if (mode === 'pages') {
    work(req, res).catch((error) => json(res, 400, { error: { code: 400, message: error.message } }));
    return;
  }
  req.resume();
  if (over) refuse(res);
  else if (mode === 'unavailable') json(res, 503, { error: { code: 503, message: 'no', status: 'UNAVAILABLE' } });
  else if (mode === 'reads' && req.url.includes(':runQuery')) json(res, 200, [{ document: row, readTime: at }]);
  else waiting.push(res);
});
await once(server.listen(0, '127.0.0.1'), 'listening');
process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${server.address().port}`;

const { createFirestoreStore } = await import('../../src/store.mjs');
if (mode === 'pages') {
  const names = [];
  const collection = () => {
    names.push(`rows-${names.length}`);
    return names.at(-1);
  };
  const removed = await removals(createFirestoreStore({ projectId: 'p', databaseId: 'd' }), collection);
  const sizes = (map) => names.map((name) => map.get(name) ?? []);
  console.log(JSON.stringify({ removed, read: sizes(read), deleted: sizes(deleted) }));
  process.exit(0);
}
const store = createFirestoreStore({ projectId: 'p', databaseId: 'd', timeout: TIMEOUT });
const calls = {
  get: () => store.get('people', 'a'),
  set: () => store.set('people', 'a', { n: 1 }),
  remove: () => store.remove('people', 'a'),
  bump: () => store.bump('people', 'a', { n: 1 }),
  list: () => store.list('people', 'n', 1),
  // Its own time is no part of the limit.
  each: () => store.each('people', () => sleep(TIMEOUT + 500)),
  removeWhere: () => store.removeWhere('people', 'n', 1),
  // It asks `still` after the rows are found, and removes none of them on a no.
  removeNothing: () => store.removeWhere('people', 'n', 1, { still: async () => null }),
  run: () => store.run(async (t) => {
    await t.get('people', 'a');
    t.set('people', 'a', { n: 2 });
  }),
};
const ends = Object.fromEntries(await Promise.all(Object.entries(calls).map(async ([name, call]) => {
  const start = performance.now();
  const end = await Promise.race([
    call().then(() => 'done', (error) => `${error.name}: ${error.message}`),
    sleep(10_000, 'still waiting'),
  ]);
  return [name, { end, after: Math.round(performance.now() - start) }];
})));

// What was given up on fails now.
over = true;
for (const res of waiting) refuse(res);
await sleep(500);
console.log(JSON.stringify({ ends, strays }));
process.exit(0);
