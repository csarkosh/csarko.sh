/**
 * firestore.mjs: the real Firestore client against a server on this computer that does not do its
 * work, as a program of its own: the client goes on trying for up to a minute after a call was given
 * up on, and a test file would wait for that.
 *
 *   node firestore.mjs <silent|unavailable|reads>
 *
 * 'silent' never answers a call, 'unavailable' answers 503, and 'reads' answers a query with one row
 * and nothing else. It prints one JSON object: how each call ended and after how many milliseconds,
 * and the failures that nobody waited for.
 */

import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

// 'reads' has to be answered within it, also on a busy computer.
const TIMEOUT = 2000;
const [mode] = process.argv.slice(2);

const strays = [];
process.on('unhandledRejection', (error) => strays.push(String(error)));

// The login, which the client asks for even here.
const { GoogleAuth, PassThroughClient } = createRequire(import.meta.url)('google-auth-library');
const login = new PassThroughClient();
GoogleAuth.prototype.getClient = async () => login;
GoogleAuth.prototype.getRequestHeaders = async () => login.getRequestHeaders();
GoogleAuth.prototype.getUniverseDomain = async () => 'googleapis.com';

const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
const at = '2027-01-01T00:00:00Z';
const row = { name: 'projects/p/databases/d/documents/people/a', fields: { n: { integerValue: '1' } }, createTime: at, updateTime: at };

const waiting = [];
let over = false;
const refuse = (res) => json(res, 403, { error: { code: 403, message: 'no', status: 'PERMISSION_DENIED' } });
const server = http.createServer((req, res) => {
  req.resume();
  if (over) refuse(res);
  else if (mode === 'unavailable') json(res, 503, { error: { code: 503, message: 'no', status: 'UNAVAILABLE' } });
  else if (mode === 'reads' && req.url.includes(':runQuery')) json(res, 200, [{ document: row, readTime: at }]);
  else waiting.push(res);
});
await once(server.listen(0, '127.0.0.1'), 'listening');
process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${server.address().port}`;

const { createFirestoreStore } = await import('../../src/store.mjs');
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
