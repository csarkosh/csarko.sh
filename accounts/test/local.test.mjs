// The local copy: which names it answers and which files it sends, and server.mjs run as one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { createStripe } from '../src/stripe.mjs';
import { titleOf } from '../titles.mjs';
import { createBrowser, firstLine, freePort, leave, newKept, send } from './helpers.mjs';

test('the local copy answers six names and no other', async (t) => {
  const port = await freePort();
  const local = await startLocal({ port });
  t.after(() => local.close());
  const at = (host, pathname = '/health', address = '127.0.0.1') => send(`http://127.0.0.1:${port}${pathname}`,
    { hostname: address, headers: { host } });
  for (const address of ['127.0.0.1', '::1']) {
    assert.equal((await at(`accounts.csarko.localhost:${port}`, '/health', address)).status, 200, address);
  }
  for (const host of [`localhost:${port}`, `csarko.localhost:${port}`, 'accounts.csarko.localhost', 'accounts.csarko.sh',
    `evil.accounts.csarko.localhost:${port}`, `127.0.0.1:${port}`, `apple.csarko.localhost:${port}`]) {
    assert.equal((await at(host)).status, 404, host);
  }
  assert.equal((await at(`games.csarko.localhost:${port}`)).status, 404);
  // The paid files open with a ticket only.
  assert.equal((await at(`files.csarko.localhost:${port}`, '/sample/r1/two.txt')).status, 403);
  assert.equal((await at(`accounts.csarko.localhost:${port}`, '/hooks/nothing')).headers['content-type'],
    'application/json; charset=utf-8');
});

test('the local copy stands in for Google with four people, and for nobody at Apple', async (t) => {
  const local = await startLocal({ port: await freePort() });
  t.after(() => local.close());
  assert.deepEqual(Object.keys(local.fakes), ['google', 'stripe', 'mail', 'files']);
  const { page } = await leave(createBrowser(local.origin));
  assert.deepEqual([...page.text.matchAll(/<button>([^<]*)<\/button>/g)].map(([, name]) => name),
    ['Ada', 'Ben', 'Cleo', 'Dora', 'Cancel']);
});

test('the local copy stands in for Stripe, with keys made as it starts', async (t) => {
  const port = await freePort();
  const local = await startLocal({ port });
  t.after(() => local.close());
  const { origin, client } = local.fakes.stripe;
  assert.equal(origin, `http://checkout.csarko.localhost:${port}`);
  assert.match(client.key, /^rk_test_./);
  assert.match(client.hook, /^whsec_./);
  const stripe = createStripe({ key: client.key, base: origin });
  assert.equal(await stripe.price(titleOf('noisefloor', 'local')), 'price_noisefloor');
});

test('the local copy\'s stand-in for Stripe sends its messages to the local service', async (t) => {
  const local = await startLocal({ port: await freePort() });
  t.after(() => local.close());
  const { origin, client } = local.fakes.stripe;
  const stripe = createStripe({ key: client.key, base: origin });
  const title = titleOf('noisefloor', 'local');
  const price = await stripe.price(title);
  const { id } = await stripe.createCheckout({ title, price, account: null, chapter: null, copy: { origin: local.origin } });
  local.fakes.stripe.pay(id);
  assert.deepEqual(await local.fakes.stripe.send('checkout.session.completed', id), [200]);
  assert.equal((await local.store.get('orders', id)).state, 'owned');
});

test('the local copy sends the files of its folders, and nothing outside them', async (t) => {
  // A folder of its own in place of accounts/, with the fronts' folder beside it.
  const root = mkdtempSync(path.join(tmpdir(), 'accounts-local-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const name = 'probe';
  function put(file, text) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  put(`accounts/public/local/${name}.html`, 'the accounts page');
  put(`accounts/public/local/${name}/inside/index.html`, 'a folder');
  put(`accounts/test/site/${name}.mjs`, 'export default 1;');
  put('accounts/sample/index.html', 'the sample');
  put('fronts/public/games/index.html', 'the games page');
  put('fronts/public/films/index.html', 'the films page');
  put('fronts/public/store/index.html', 'the store page');
  // In no folder that is served: what the ways out below would reach.
  put('accounts/package.json', '{}');
  put('accounts/copies.mjs', 'export {};');

  const port = await freePort();
  const local = await startLocal({ port, folder: path.join(root, 'accounts') });
  t.after(() => local.close());
  const get = (host, pathname, method = 'GET') => send(`http://127.0.0.1:${port}/`, {
    method, path: pathname, headers: { host: `${host}.csarko.localhost:${port}` },
  });
  const page = await get('accounts', `/${name}`);
  assert.deepEqual([page.status, page.text, page.headers['content-type'], page.headers['cache-control']],
    [200, 'the accounts page', 'text/html; charset=utf-8', 'no-cache']);
  assert.equal((await get('accounts', `/${name}.html?why=late`)).text, 'the accounts page');
  assert.equal((await get('accounts', `/${name}/inside`)).text, 'a folder');
  assert.equal((await get('accounts', `/${name}/inside/`)).text, 'a folder');
  for (const host of ['games', 'films', 'store']) {
    const script = await get(host, `/test/${name}.mjs`);
    assert.deepEqual([script.status, script.headers['content-type']], [200, 'text/javascript; charset=utf-8'], host);
    assert.equal((await get(host, '/')).text, `the ${host} page`);
    assert.equal((await get(host, '/account-sample/')).text, 'the sample');
  }
  assert.deepEqual([(await get('games', `/test/${name}.mjs`, 'HEAD')).text, (await get('games', '/', 'POST')).status], ['', 404]);

  for (const [host, pathname] of [
    ['accounts', '/nothing'], ['accounts', `/${name}/`], ['accounts', '/%'], ['accounts', '/%00'],
    ['accounts', '*'], ['games', 'http://games.csarko.localhost/'],
    ['accounts', '/../../package.json'], ['accounts', '/..%2f..%2fpackage.json'], ['games', '/test/../../package.json'],
    ['games', '/test/..%2f..%2fpackage.json'], ['games', '/test/%2e%2e/%2e%2e/copies.mjs'], ['games', `/${name}`],
  ]) {
    assert.equal((await get(host, pathname)).status, 404, `${host} ${pathname}`);
  }
});

test('a missing address of the account site is answered with its 404 page, as Hosting answers it', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'accounts-missing-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const own = 'nothing is here: café';
  put('accounts/public/local/404.html', own);
  // The other sites are not the account site: a 404 page of theirs is not used.
  put('fronts/public/games/404.html', 'of the games');
  const port = await freePort();
  const local = await startLocal({ port, folder: path.join(root, 'accounts') });
  t.after(() => local.close());
  const get = (host, pathname, method = 'GET') => send(`http://127.0.0.1:${port}/`, {
    method, path: pathname, headers: { host: `${host}.csarko.localhost:${port}` },
  });
  const { hosting } = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
  const everyPage = hosting.find((each) => each.public === 'public/live').headers.find((rule) => rule.source === '**');

  // The last one is under a path with headers of its own: they are for files that are there.
  for (const pathname of ['/nothing', '/a/deeper/one?why=late', '/%', '/assets/nothing.png']) {
    const { status, headers, text } = await get('accounts', pathname);
    assert.deepEqual([status, text, headers['content-type'], headers['content-length']],
      [404, own, 'text/html; charset=utf-8', String(Buffer.byteLength(own))], pathname);
    for (const { key, value } of everyPage.headers) {
      const sent = key === 'Content-Security-Policy' ? value.replace('; upgrade-insecure-requests', '') : value;
      assert.equal(headers[key.toLowerCase()], sent, `${pathname} ${key}`);
    }
  }
  const head = await get('accounts', '/nothing', 'HEAD');
  assert.deepEqual([head.status, head.text, head.headers['content-length']], [404, '', String(Buffer.byteLength(own))]);

  const plain = async (host, method) => {
    const { status, text } = await get(host, '/nothing', method);
    assert.deepEqual([status, text], [404, 'Not found\n'], `${method} ${host}`);
  };
  await plain('accounts', 'POST');
  await plain('games', 'GET');
  await plain('films', 'GET');
  rmSync(path.join(root, 'accounts', 'public', 'local', '404.html'));
  await plain('accounts', 'GET');
});

test('each site answers in the language the browser asks for, as Hosting does, and in English where it has none', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'accounts-languages-served-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const own = 'accounts/public/local';
  for (const name of ['signin/index.html', 'v1/account.js', '404.html', 'terms/index.html']) put(`${own}/${name}`, `plain ${name}`);
  for (const name of ['signin/index.html', 'v1/account.js', '404.html']) put(`${own}/l/de/${name}`, `de ${name}`);
  put('fronts/public/films/index.html', 'films');
  put('fronts/public/films/l/de/index.html', 'de films');
  // games. serves its languages from under /home/.
  put('fronts/public/games/index.html', 'games');
  put('fronts/public/games/home/index.html', 'games home');
  put('fronts/public/games/home/l/de/index.html', 'de games');
  put('fronts/public/games/home/l/de/home/index.html', 'de games home');
  put('fronts/public/store/index.html', 'store');
  put('fronts/public/store/l/de/index.html', 'de store');
  const port = await freePort();
  const local = await startLocal({ port, folder: path.join(root, 'accounts') });
  t.after(() => local.close());
  const get = (host, pathname, language) => send(`http://127.0.0.1:${port}${pathname}`, {
    headers: { host: `${host}.csarko.localhost:${port}`, ...(language && { 'accept-language': language }) },
  });
  const said = async (host, pathname, language) => (await get(host, pathname, language)).text;

  assert.equal(await said('accounts', '/signin', 'de'), 'de signin/index.html');
  assert.equal(await said('accounts', '/signin?title=sample', 'de-AT,en;q=0.5'), 'de signin/index.html');
  assert.equal(await said('accounts', '/signin', 'en-US,en;q=0.9,de;q=0.8'), 'plain signin/index.html');
  assert.equal(await said('accounts', '/signin'), 'plain signin/index.html');
  assert.equal(await said('accounts', '/terms', 'de'), 'plain terms/index.html');
  const script = await get('accounts', '/v1/account.js', 'de');
  // The headers go by the address asked for.
  assert.deepEqual([script.text, script.headers['access-control-allow-origin']], ['de v1/account.js', '*']);
  const gone = await get('accounts', '/nothing', 'de');
  assert.deepEqual([gone.status, gone.text], [404, 'de 404.html']);
  assert.equal((await get('accounts', '/nothing', 'fr')).text, 'plain 404.html');
  assert.equal(await said('films', '/', 'de'), 'de films');
  assert.equal(await said('games', '/', 'de'), 'de games');
  assert.equal(await said('games', '/home/', 'de'), 'de games home');
  assert.equal(await said('games', '/home/', 'fr'), 'games home');
  assert.equal(await said('store', '/', 'de'), 'de store');
  assert.equal(await said('store', '/', 'fr'), 'store');
});

test('server.mjs runs the same service, and a local one listens on 127.0.0.1 only', async () => {
  // A local copy answers to this origin whatever port it listens on.
  const { origin } = copyOf('local');
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.mjs', import.meta.url))], {
    // What is stored for a provider that is no longer one is left alone.
    env: { COPY: 'local', PORT: '0', KEYS: '{"google":{"id":"an-id","secret":"made-up"},"apple":{"id":"an-id"}}' },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 10_000,
  });
  try {
    const first = await firstLine(child);
    const { port, store, address } = JSON.parse(first);
    assert.deepEqual([store, address], ['memory', '127.0.0.1']);
    const start = (provider) => send(`http://127.0.0.1:${port}/api/start`, {
      method: 'POST',
      headers: { origin },
      body: JSON.stringify({ provider, keptHash: newKept().keptHash, goal: 'profile' }),
    });
    assert.deepEqual(JSON.parse((await start('apple')).text), { error: 'bad-request' });
    const { url } = JSON.parse((await start('google')).text);
    assert.match(url, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    assert.equal(new URL(url).searchParams.get('redirect_uri'), `${origin}/auth/google`);
    assert.equal((await send(`http://127.0.0.1:${port}/auth/apple`, { method: 'POST' })).status, 404);
    await assert.rejects(send(`http://[::1]:${port}/health`), /ECONNREFUSED/);
    const closed = once(child, 'exit');
    child.kill('SIGTERM');
    await closed;
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

test('server.mjs as a copy in the cloud keeps its data in Firestore, and asks it for the open deletions', async (t) => {
  // A stand-in for the database, which has no rows.
  let asked;
  const query = new Promise((resolve) => { asked = resolve; });
  const database = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8').on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      asked({ url: req.url, body });
      const nothing = [{ readTime: '2027-01-01T00:00:00Z' }];
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(nothing));
    });
  });
  await once(database.listen(0, '127.0.0.1'), 'listening');
  t.after(() => {
    database.closeAllConnections();
    database.close();
  });
  const login = new URL('./fakes/login.mjs', import.meta.url).href;
  const server = fileURLToPath(new URL('../src/server.mjs', import.meta.url));
  const child = spawn(process.execPath, ['--import', login, server], {
    env: {
      COPY: 'test', PORT: '0', GOOGLE_CLOUD_PROJECT: 'a-project', FIRESTORE_DATABASE: 'a-database',
      FIRESTORE_EMULATOR_HOST: `127.0.0.1:${database.address().port}`,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 10_000,
  });
  try {
    const first = await firstLine(child);
    const { event, copy, store } = JSON.parse(first);
    assert.deepEqual([event, copy, store], ['listening', 'test', 'firestore']);
    const closed = once(child, 'exit');
    const { url, body } = await Promise.race([query, closed.then(() => assert.fail('it ended without asking'))]);
    assert.equal(url.split('?')[0], '/v1/projects/a-project/databases/a-database/documents:runQuery');
    const { from, where } = JSON.parse(body).structuredQuery;
    assert.deepEqual(from.map((each) => each.collectionId), ['deletions']);
    // The client writes the comparison as its number: 5 is "equal".
    assert.deepEqual(where.fieldFilter, { field: { fieldPath: 'done' }, op: 5, value: { booleanValue: false } });
    child.kill('SIGTERM');
    assert.deepEqual(await closed, [0, null]);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});
