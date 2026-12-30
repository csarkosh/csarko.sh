// The shell of the service, through a real server: who may call what, what comes back and what is logged.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { createApp } from '../src/app.mjs';
import { Refusal, callerOf, createServer, edgeOf, readBody } from '../src/http.mjs';
import { createLimits } from '../src/limits.mjs';
import { createLog, logged } from '../src/log.mjs';
import { copyOf } from '../copies.mjs';
import { firstLine } from './helpers.mjs';

const copy = copyOf('live');
const PAGE = 'https://accounts.csarko.sh';
const GAMES = 'https://games.csarko.sh';
const FILMS = 'https://films.csarko.sh';
const STORE = 'https://store.csarko.sh';

let lines, ran, reads, readPerson, allow, run;
const log = createLog((line) => lines.push(JSON.parse(line)));
const route = (method, path, who, rest = {}) => ({
  method, path, who, ...rest,
  run: (call) => { ran.push(call); return run(call); },
});
const routes = [
  route('POST', '/api/echo', 'page'),
  route('POST', '/api/mine', 'page', { signedIn: true }),
  route('POST', '/api/start', 'page', { limit: 'signin' }),
  route('POST', '/api/t', 'title'),
  route('POST', '/api/t/mine', 'title', { signedIn: true, limit: 'signin' }),
  route('GET', '/auth/x', 'provider'),
  route('POST', '/auth/x', 'provider'),
  route('POST', '/api/machine', 'machine'),
  route('POST', '/api/typo', 'pgae'),
];

let app, server;
before(async () => {
  app = createApp({
    copy, routes, log,
    limits: { allow: (...args) => allow(...args) },
    readPerson: (...args) => readPerson(...args),
  });
  server = http.createServer(app);
  await once(server.listen(0, '127.0.0.1'), 'listening');
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  lines = [];
  ran = [];
  reads = [];
  readPerson = async (req, path) => { reads.push(path); return null; };
  allow = () => true;
  run = () => ({ body: { ok: true } });
});

// `end: false` leaves the body unfinished, to see that an answer does not wait for the rest of it.
function call(method, path, { origin, headers = {}, body, end = true } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: server.address().port, method, path, agent: false,
      headers: { ...(origin !== undefined && { origin }), ...headers },
      signal: AbortSignal.timeout(5000),
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        if (!end) req.destroy();
        resolve({ status: res.statusCode, headers: res.headers, text, json: text ? JSON.parse(text) : null });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    if (end) req.end();
    else req.flushHeaders();
  });
}
const post = (path, origin, body = '{}', headers = {}) =>
  call('POST', path, { origin, body, headers: { 'content-type': 'text/plain', ...headers } });
const accessHeaders = (answer) => Object.keys(answer.headers).filter((name) => name.startsWith('access-control'));

test('health answers before everything else', async () => {
  allow = () => false;
  readPerson = async () => { throw new Error('not for health'); };
  const answer = await call('GET', '/health');
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.json, { ok: true });
  assert.equal(answer.headers['cache-control'], 'no-store');
});

test('a page call needs the account pages as its origin', async () => {
  for (const origin of [undefined, 'null', GAMES, FILMS, STORE, `${PAGE}.evil.example`, 'http://accounts.csarko.sh']) {
    const answer = await post('/api/echo', origin);
    assert.equal(answer.status, 403, String(origin));
    assert.deepEqual(answer.json, { error: 'forbidden' });
    assert.deepEqual(accessHeaders(answer), []);
  }
  assert.equal(ran.length, 0);
  assert.equal(reads.length, 0);
  assert.equal((await post('/api/echo', PAGE)).status, 200);
  assert.equal(ran.length, 1);
});

test('a route of an unknown kind is open to nobody', async () => {
  for (const origin of [undefined, PAGE, GAMES]) assert.equal((await post('/api/typo', origin)).status, 403);
  assert.equal(ran.length, 0);
});

test('a title call answers games., films. and store. by name', async () => {
  for (const origin of [GAMES, FILMS, STORE]) {
    const answer = await post('/api/t', origin);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers['access-control-allow-origin'], origin);
    assert.equal(answer.headers['access-control-allow-credentials'], 'true');
    assert.match(answer.headers.vary, /\bOrigin\b/);
  }
  ran = [];
  for (const origin of [undefined, 'null', PAGE, 'https://csarko.sh', `${GAMES}.evil.example`]) {
    const answer = await post('/api/t', origin);
    assert.equal(answer.status, 403, String(origin));
    assert.deepEqual(accessHeaders(answer), []);
  }
  assert.equal(ran.length, 0);
});

test('a title can read every refusal and crash', async () => {
  const check = (answer, status) => {
    assert.equal(answer.status, status);
    assert.equal(answer.headers['access-control-allow-origin'], GAMES, String(status));
    assert.equal(answer.headers['access-control-allow-credentials'], 'true', String(status));
    assert.match(answer.headers.vary, /\bOrigin\b/);
  };
  check(await post('/api/t', GAMES, '{'), 400);
  check(await post('/api/t/mine', GAMES), 401);
  check(await post('/api/t', GAMES, 'x'.repeat(10_241)), 413);
  check(await call('GET', '/api/t', { origin: GAMES }), 405);
  allow = () => false;
  check(await post('/api/t/mine', GAMES), 429);
  allow = () => true;
  readPerson = async () => { throw new Refusal(409, 'changed'); };
  check(await post('/api/t', GAMES), 409);
  readPerson = async () => null;
  run = () => { throw new Error('broken'); };
  check(await post('/api/t', GAMES), 500);
});

test('OPTIONS on a title route answers 204 to games., films. and store. only', async () => {
  for (const origin of [GAMES, FILMS, STORE]) {
    const answer = await call('OPTIONS', '/api/t', { origin });
    assert.equal(answer.status, 204);
    assert.equal(answer.text, '');
    assert.equal(answer.headers['access-control-allow-origin'], origin);
    assert.equal(answer.headers['access-control-allow-credentials'], 'true');
    assert.equal(answer.headers['access-control-allow-methods'], 'POST');
    assert.equal(answer.headers['access-control-allow-headers'], 'content-type');
    assert.match(answer.headers.vary, /\bOrigin\b/);
  }
  for (const origin of [undefined, 'null', PAGE, 'https://evil.example']) {
    const answer = await call('OPTIONS', '/api/t', { origin });
    assert.equal(answer.status, 403, String(origin));
    assert.deepEqual(accessHeaders(answer), []);
  }
  for (const path of ['/api/echo', '/auth/x', '/api/machine']) {
    for (const origin of [PAGE, GAMES]) {
      const answer = await call('OPTIONS', path, { origin });
      assert.equal(answer.status, 405, path);
      assert.deepEqual(accessHeaders(answer), []);
    }
  }
  assert.equal(ran.length, 0);
});

test('goTo answers 303', async () => {
  run = () => ({ goTo: 'https://provider.example/start?state=1', cookies: ['a=1; Path=/', 'b=2; Path=/'] });
  const answer = await call('GET', '/auth/x');
  assert.equal(answer.status, 303);
  assert.equal(answer.headers.location, 'https://provider.example/start?state=1');
  assert.equal(answer.text, '');
  assert.deepEqual(answer.headers['set-cookie'], ['a=1; Path=/', 'b=2; Path=/']);
});

test('status, body and cookies come from the route, and cookies also go with a refusal', async () => {
  run = () => ({ status: 201, body: { made: 1 }, cookies: ['s=1'] });
  let answer = await post('/api/echo', PAGE);
  assert.equal(answer.status, 201);
  assert.deepEqual(answer.json, { made: 1 });
  assert.match(answer.headers['content-type'], /^application\/json/);
  assert.deepEqual(answer.headers['set-cookie'], ['s=1']);

  run = () => { throw new Refusal(409, 'taken', { cookies: ['s=; Max-Age=0'], extra: { at: 'name' } }); };
  answer = await post('/api/echo', PAGE);
  assert.equal(answer.status, 409);
  assert.deepEqual(answer.json, { error: 'taken', at: 'name' });
  assert.deepEqual(answer.headers['set-cookie'], ['s=; Max-Age=0']);
  assert.deepEqual(lines, []);
});

test('every answer is no-store and nosniff', async () => {
  const answers = [
    await call('GET', '/health'),
    await post('/api/echo', PAGE),
    await post('/api/echo', undefined),
    await call('OPTIONS', '/api/t', { origin: GAMES }),
    await call('GET', '/nowhere'),
    await call('GET', '/api/echo'),
    await post('/api/echo', PAGE, '{'),
    await post('/api/echo', PAGE, 'x'.repeat(10_241)),
  ];
  run = () => ({ goTo: '/x' });
  answers.push(await call('GET', '/auth/x'));
  run = () => { throw new Error('broken'); };
  answers.push(await post('/api/echo', PAGE));
  assert.deepEqual(answers.map((a) => a.status), [200, 200, 403, 204, 404, 405, 400, 413, 303, 500]);
  for (const answer of answers) {
    assert.equal(answer.headers['cache-control'], 'no-store', String(answer.status));
    assert.equal(answer.headers['x-content-type-options'], 'nosniff', String(answer.status));
  }
});

test('unknown path 404, wrong method 405', async () => {
  for (const path of ['/', '/api', '/api/echo/', '/API/echo', '//api/echo', '/api/../api/echo', '/%61pi/echo']) {
    const answer = await post(path, PAGE);
    assert.equal(answer.status, 404, path);
    assert.deepEqual(answer.json, { error: 'not-found' });
  }
  for (const [method, path] of [['GET', '/api/echo'], ['PUT', '/api/t'], ['DELETE', '/auth/x'], ['GET', '/api/machine']]) {
    const answer = await call(method, path, { origin: PAGE });
    assert.equal(answer.status, 405, `${method} ${path}`);
    assert.deepEqual(answer.json, { error: 'wrong-method' });
  }
  assert.equal(ran.length, 0);
});

test('a request target that is no valid URL is 404', async () => {
  for (const path of ['//', '//[', 'http://[', '*']) assert.equal((await call('GET', path)).status, 404, path);
  assert.deepEqual(lines, []);
});

test('a page or title body is a JSON object whatever the content type says', async () => {
  await post('/api/echo', PAGE, '{"a":[1]}', { 'content-type': 'application/x-www-form-urlencoded' });
  assert.deepEqual(ran.at(-1).body, { a: [1] });
  await post('/api/t', GAMES, '');
  assert.deepEqual(ran.at(-1).body, {});
  ran = [];
  for (const body of ['{', '[]', '[1]', 'null', '1', '"a"', 'true', ' ', 'a=1']) {
    const answer = await post('/api/echo', PAGE, body);
    assert.equal(answer.status, 400, body);
    assert.deepEqual(answer.json, { error: 'bad-request' });
  }
  assert.equal(ran.length, 0);
});

test('a body over 10,240 bytes is 413', async () => {
  const fits = JSON.stringify({ a: 'x'.repeat(10_240 - 8) });
  assert.equal(Buffer.byteLength(fits), 10_240);
  assert.equal((await post('/api/echo', PAGE, fits)).status, 200);
  ran = [];
  for (const path of ['/api/echo', '/auth/x', '/api/machine']) {
    const answer = await post(path, PAGE, 'x'.repeat(10_241));
    assert.equal(answer.status, 413, path);
    assert.deepEqual(answer.json, { error: 'too-large' });
  }
  assert.equal(ran.length, 0);
});

test('an oversized body is answered without waiting for the rest of it', async () => {
  const said = await call('POST', '/api/echo', { origin: PAGE, headers: { 'content-length': '10241' }, end: false });
  assert.equal(said.status, 413);
  const sent = await call('POST', '/api/echo', { origin: PAGE, body: 'x'.repeat(10_241), end: false });
  assert.equal(sent.status, 413);
  assert.equal(ran.length, 0);
});

test('a body cut off half way runs nothing and is no crash', async () => {
  const arrived = once(server, 'request');
  const req = http.request({
    host: '127.0.0.1', port: server.address().port, method: 'POST', path: '/api/echo', agent: false,
    headers: { origin: PAGE, 'content-length': '100' },
  });
  req.on('error', () => {});
  req.write('{}');
  const [incoming] = await arrived;
  const gone = new Promise((resolve) => incoming.on('close', resolve));
  req.destroy();
  await gone;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ran.length, 0);
  assert.deepEqual(lines, []);
});

test('half a body gets 408 in time, and a whole request beside it is answered', { timeout: 10_000 }, async (t) => {
  const usual = createServer(app);
  assert.deepEqual([usual.requestTimeout, usual.headersTimeout], [10_000, 10_000]);

  const quick = createServer(app, { requestTimeout: 1_000, connectionsCheckingInterval: 50 });
  t.after(() => { quick.closeAllConnections(); quick.close(); });
  await once(quick.listen(0, '127.0.0.1'), 'listening');
  const { port } = quick.address();
  const start = performance.now();
  const socket = net.connect(port, '127.0.0.1');
  socket.write(`POST /api/echo HTTP/1.1\r\nhost: a\r\norigin: ${PAGE}\r\ncontent-length: 20\r\n\r\n{"half":`);
  // Read from the start: what arrives while nobody reads is lost when the server cuts the connection.
  let answer = '';
  socket.setEncoding('utf8').on('data', (chunk) => { answer += chunk; });
  const cut = once(socket, 'close');
  const whole = await fetch(`http://127.0.0.1:${port}/api/echo`, { method: 'POST', headers: { origin: PAGE }, body: '{"n":1}' });
  assert.deepEqual([whole.status, await whole.json()], [200, { ok: true }]);
  await cut;
  assert.match(answer, /^HTTP\/1\.1 408 /);
  assert.ok(performance.now() - start < 4_000);
  assert.deepEqual(ran.map((each) => each.body), [{ n: 1 }]);
  assert.deepEqual(lines, []);
});

test('reading a body ends, refused, when the sender goes away', { timeout: 5_000 }, async () => {
  const req = Object.assign(new Readable({ read() {} }), { headers: {} });
  const reading = readBody(req, 100);
  req.push('{"a":');
  req.destroy(new Error('aborted'));
  await assert.rejects(reading, (error) => error instanceof Refusal && error.status === 400);
});

test('a crash answers 500 and logs no more than the kind of error', async () => {
  run = () => { null.x; };
  const answer = await post('/api/echo', PAGE);
  assert.equal(answer.status, 500);
  assert.deepEqual(answer.json, { error: 'trouble' });
  assert.deepEqual(lines, [{ severity: 'ERROR', event: 'crash', route: '/api/echo', name: 'TypeError' }]);

  // The database's refusals all have the name "Error": their code, a number, tells them apart. A code that
  // is text is left out.
  lines.length = 0;
  for (const code of [7, 'who@example.com']) {
    run = () => { throw Object.assign(new Error('who'), { code }); };
    await post('/api/echo', PAGE);
  }
  const crash = { severity: 'ERROR', event: 'crash', route: '/api/echo', name: 'Error' };
  assert.deepEqual(lines, [{ ...crash, code: 7 }, crash]);
});

test('a logged route writes one line a call, with its result and what it noted', async () => {
  const thing = logged(log, 'thing', async (call, about) => {
    about.goal = call.goal;
    if (call.fails) throw call.fails;
    return { body: call.body };
  });
  const answer = { body: { done: true } };
  assert.deepEqual(await thing({ goal: 'a', ...answer }), answer);
  await thing({ goal: 'b', body: { new: true } });
  await thing({ goal: 'c', body: {} });
  await assert.rejects(thing({ goal: 'd', fails: new Refusal(403, 'closed') }), Refusal);
  // A crash is the shell's to log.
  await assert.rejects(thing({ goal: 'e', fails: new TypeError('who@example.com') }), TypeError);
  const line = (goal, result) => ({ severity: 'INFO', event: 'thing', goal, result });
  assert.deepEqual(lines, [line('a', 'done'), line('b', 'new'), line('c', 'ok'), line('d', 'closed')]);
});

test('a crash before the route, or in writing its answer, is answered the same way', async () => {
  readPerson = async () => { throw new RangeError('who@example.com'); };
  assert.equal((await post('/api/echo', PAGE)).status, 500);
  readPerson = async () => null;
  run = () => ({ goTo: 'https://a.example/\nx' });
  assert.equal((await call('GET', '/auth/x?who=me')).status, 500);
  run = () => Promise.reject(undefined);
  assert.equal((await post('/api/t', GAMES)).status, 500);
  assert.deepEqual(lines.map((l) => [l.event, l.route, l.name]), [
    ['crash', '/api/echo', 'RangeError'],
    ['crash', '/auth/x', 'TypeError'],
    ['crash', '/api/t', undefined],
  ]);
  assert.doesNotMatch(JSON.stringify(lines), /example|who/);
});

test('a route is told what was sent, by whom and from where', async () => {
  readPerson = async (req, path) => { reads.push(path); return { person: { id: 'p' }, session: { id: 's' } }; };
  await post('/api/echo?a=1&a=2', PAGE, '{"b":3}', { 'x-forwarded-for': '1.2.3.4, 10.0.0.1' });
  const page = ran.at(-1);
  assert.deepEqual(page.body, { b: 3 });
  assert.deepEqual(page.query.getAll('a'), ['1', '2']);
  assert.equal('form' in page, false);
  assert.deepEqual(page.person, { id: 'p' });
  assert.deepEqual(page.session, { id: 's' });
  assert.equal(page.caller, '1.2.3.4');
  assert.equal(page.headers.origin, PAGE);
  assert.equal(page.path, '/api/echo');
  assert.deepEqual(reads, ['/api/echo']);
});

test('a provider route gets a query and no body, and no origin or person check', async () => {
  readPerson = async () => { throw new Refusal(409, 'planted'); };
  await post('/auth/x', 'https://provider.example', 'code=a%20b&state=s', { 'content-type': 'application/x-www-form-urlencoded' });
  let got = ran.at(-1);
  assert.deepEqual(got.body, {});
  assert.equal('form' in got, false);
  assert.equal(got.person, null);
  assert.equal(got.session, null);
  assert.equal(got.caller, '127.0.0.1');

  await call('GET', '/auth/x?code=a%20b');
  got = ran.at(-1);
  assert.equal(got.query.get('code'), 'a b');

  assert.equal((await post('/api/machine', undefined, '{"day":1}')).status, 200);
  assert.deepEqual(ran.at(-1).body, { day: 1 });
});

test('the person is read with "again" only where the body says exactly true', async () => {
  const asked = [];
  readPerson = async (req, path, options) => { asked.push(options); return null; };
  for (const body of ['', '{}', '{"again":false}', '{"again":"true"}', '{"again":1}', '{"again":true}']) {
    await post('/api/echo', PAGE, body);
    await post('/api/t', GAMES, body);
  }
  assert.deepEqual(asked.map((options) => options.again), [...Array(10).fill(false), true, true]);
});

test('a signed-in route answers 401 to nobody', async () => {
  const answer = await post('/api/mine', PAGE);
  assert.equal(answer.status, 401);
  assert.deepEqual(answer.json, { error: 'signed-out' });
  assert.equal(ran.length, 0);
});

test('an ended session stops a signed-in route, with whatever cookies its refusal has, and no other', async () => {
  readPerson = async () => { throw new Refusal(401, 'signed-out', { cookies: ['s=; Max-Age=0'] }); };
  const stopped = await post('/api/mine', PAGE);
  assert.equal(stopped.status, 401);
  assert.deepEqual(stopped.headers['set-cookie'], ['s=; Max-Age=0']);
  assert.equal(ran.length, 0);

  assert.equal((await post('/api/echo', PAGE)).status, 200);
  assert.equal(ran.at(-1).person, null);
  assert.equal(ran.at(-1).session, null);
});

test('any other refusal of the person is passed on from every page and title route', async () => {
  for (const status of [409, 403]) {
    readPerson = async () => { throw new Refusal(status, 'no', { cookies: ['s=2'] }); };
    for (const [path, origin] of [['/api/echo', PAGE], ['/api/mine', PAGE], ['/api/t', GAMES]]) {
      const answer = await post(path, origin);
      assert.equal(answer.status, status, path);
      assert.deepEqual(answer.headers['set-cookie'], ['s=2']);
    }
  }
  assert.equal(ran.length, 0);
});

test('a limited route answers 429 before the body and the person', async () => {
  const asked = [];
  allow = (kind, key) => { asked.push([kind, key]); return false; };
  const answer = await post('/api/start', PAGE, '{', { 'x-forwarded-for': '9.9.9.9, 1.2.3.4, 10.0.0.1' });
  assert.equal(answer.status, 429);
  assert.deepEqual(answer.json, { error: 'slow-down' });
  assert.deepEqual(asked, [['signin', { caller: '1.2.3.4', edge: '10.0.0.1' }]]);
  assert.equal(reads.length, 0);

  await post('/api/start', PAGE);
  assert.deepEqual(asked.at(-1), ['signin', { caller: '127.0.0.1', edge: '127.0.0.1' }]);
  assert.equal((await post('/api/start', GAMES)).status, 403);
  assert.equal((await post('/api/echo', PAGE)).status, 200);
  assert.equal(asked.length, 2);
  assert.equal(ran.length, 1);
});

test('the real limits plug in', async () => {
  const limits = createLimits({ now: () => 0, log });
  allow = (...args) => limits.allow(...args);
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/start', PAGE)).status, 200);
  assert.equal((await post('/api/start', PAGE)).status, 429);
});

// As the first deploy showed: Hosting calls from another of its addresses nearly every time.
const HOSTING = ['64.233.172.5', '66.102.8.97', '66.249.84.1', '74.125.209.33', '142.250.32.34', '192.178.11.2'];

test('the real limits count a caller through Hosting, whichever address Hosting calls from', async () => {
  const limits = createLimits({ now: () => 0, log });
  allow = (...args) => limits.allow(...args);
  const start = async (caller, i) =>
    (await post('/api/start', PAGE, '', { 'x-forwarded-for': `${caller}, ${HOSTING[i % HOSTING.length]}` })).status;
  for (let i = 0; i < 10; i++) assert.equal(await start('198.51.100.7', i), 200);
  for (let i = 0; i < 6; i++) assert.equal(await start('198.51.100.7', i), 429);
  assert.equal(await start('203.0.113.5, 198.51.100.7', 0), 429, 'whoever the sender claims to be');
  assert.equal(await start('198.51.100.8', 0), 200);
});

test('edgeOf gives nothing for a call through Hosting, and for no other', () => {
  const edge = (address) => edgeOf({ headers: { 'x-forwarded-for': `1.2.3.4, ${address}` }, socket: {} });
  // The first and the last address of each block.
  for (const address of [
    '64.233.172.0', '64.233.173.255', '66.102.6.0', '66.102.7.255', '66.102.8.0', '66.102.9.255',
    '66.249.80.0', '66.249.83.255', '66.249.84.0', '66.249.85.255', '66.249.88.0', '66.249.88.255',
    '66.249.93.0', '66.249.93.255', '74.125.208.0', '74.125.215.255', '142.250.32.0', '142.250.33.255',
    '172.253.180.0', '172.253.183.255', '192.178.8.0', '192.178.15.255',
    '2001:4860:4801:4000::', '2001:4860:4801:41ff:ffff:ffff:ffff:ffff', '::ffff:66.249.84.1',
  ]) assert.equal(edge(address), null, address);
  for (const address of [
    '64.233.171.255', '64.233.174.0', '66.102.5.255', '66.102.10.0', '66.249.79.255', '66.249.86.0',
    '66.249.87.255', '66.249.89.0', '66.249.92.255', '66.249.94.0', '74.125.207.255', '74.125.216.0',
    '142.250.31.255', '142.250.34.0', '172.253.179.255', '172.253.184.0', '192.178.7.255', '192.178.16.0',
    '2001:4860:4801:3fff::1', '2001:4860:4801:4200::',
    // Google's crawler, a program somebody runs at Google, and what Google rents out.
    '66.249.64.1', '107.178.200.1', '34.82.0.1', '35.200.0.1', '2600:1900::1',
  ]) assert.ok(edge(address), address);
});

test('callerOf', () => {
  const of = (forwarded, remoteAddress = '127.0.0.1') =>
    callerOf({ headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded }, socket: { remoteAddress } });
  assert.equal(of('9.9.9.9, 1.2.3.4, 10.0.0.1'), '1.2.3.4');
  assert.equal(of('1.2.3.4, 10.0.0.1'), '1.2.3.4');
  assert.equal(of('1.2.3.4'), '1.2.3.4');
  assert.equal(of(undefined), '127.0.0.1');
  assert.equal(of(''), '127.0.0.1');
  assert.equal(of(' , ,'), '127.0.0.1');
});

test('callerOf and edgeOf give the network to count, not the text that came', () => {
  const sent = (forwarded, remoteAddress) =>
    ({ headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded }, socket: { remoteAddress } });
  for (const [address, network] of [
    ['1.2.3.4', '1.2.3.4'],
    ['::ffff:1.2.3.4', '1.2.3.4'],
    ['0:0:0:0:0:FFFF:102:304', '1.2.3.4'],
    ['2001:db8:1:200::1', '2001:db8:1:200::/56'],
    ['2001:DB8:1:2ff::9', '2001:db8:1:200::/56'],
    ['2001:0db8:0001:02ab:0000:0000:0000:0001', '2001:db8:1:200::/56'],
    ['2001:db8:1:300::1', '2001:db8:1:300::/56'],
    ['64:ff9b::1.2.3.4', '64:ff9b:0:0::/56'],
    ['fe80::1%en0', 'fe80:0:0:0::/56'],
    ['::1', '0:0:0:0::/56'],
    ['somebody', 'unknown'],
    ['1.2.3.4:5678', 'unknown'],
    ['[2001:db8::1]', 'unknown'],
    ['2001:db8::1::2', 'unknown'],
    ['x'.repeat(16_000), 'unknown'],
  ]) {
    const what = address.slice(0, 50);
    assert.equal(callerOf(sent(`${address}, 10.0.0.1`, '127.0.0.1')), network, what);
    assert.equal(edgeOf(sent(`10.0.0.1, ${address}`, '127.0.0.1')), network, what);
    assert.equal(callerOf(sent(undefined, address)), network, what);
    assert.equal(edgeOf(sent(undefined, address)), network, what);
  }
  assert.equal(callerOf(sent(undefined, undefined)), 'unknown');
  assert.equal(edgeOf(sent(undefined, undefined)), 'unknown');
});

// V8 can cut a string of 13 characters or more as a view into the one it came from, and the limits
// hold what they count for an hour.
test('what callerOf and edgeOf give back does not hold on to the header', () => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc');
  const heapUsed = () => { gc(); return process.memoryUsage().heapUsed; };
  const padding = 'x'.repeat(15_000);
  const kept = [];
  const start = heapUsed();
  for (let i = 0; i < 2000; i++) {
    // One flat string of its own, as the HTTP parser hands a header over.
    const sent = `${padding}, 198.51.${100 + (i % 100)}.${100 + Math.floor(i / 100)}, 203.0.113.200`;
    const req = { headers: { 'x-forwarded-for': Buffer.from(sent).toString('latin1') }, socket: {} };
    kept.push(`${edgeOf(req)} ${callerOf(req)}`);
  }
  const held = heapUsed() - start;
  assert.equal(kept.at(-1), '203.0.113.200 198.51.199.119');
  assert.ok(held < 5_000_000, `${held} bytes held`);
});

test('the server starts, answers, logs JSON lines and closes on SIGTERM', async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.mjs', import.meta.url))], {
    env: { COPY: 'local', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 10_000,
  });
  try {
    const first = await firstLine(child);
    const { severity, event, port, copy: name } = JSON.parse(first);
    assert.deepEqual([severity, event, name], ['INFO', 'listening', 'local']);
    assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status, 200);
    const closed = once(child, 'exit');
    child.kill('SIGTERM');
    assert.deepEqual(await closed, [0, null]);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});
