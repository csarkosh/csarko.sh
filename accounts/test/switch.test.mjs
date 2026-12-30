// The switches: one command changes one thing in switches/main, on the copy that is named, and anything
// it does not understand changes nothing. Also what every tool of the owner's gets from lib.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyOf } from '../copies.mjs';
import { LIMITS } from '../limits.mjs';
import { startLocal } from '../dev.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { createSwitches } from '../src/switches.mjs';
import { DATABASES, PROJECT, openStore, runTool } from '../tools/lib.mjs';
import * as switchTool from '../tools/switch.mjs';
import { freePort, send } from './helpers.mjs';

const SWITCH = fileURLToPath(new URL('../tools/switch.mjs', import.meta.url));
const NUMBER = '0123-abcd-efgh-jkmn';
const OTHER = 'pqrs-tvwx-yz01-2345';
const USAGE = /^usage: .*switch\.mjs/;

async function flip(store, copy, ...args) {
  const lines = [];
  const code = await switchTool.run({ store, copy: copyOf(copy), args, print: (line) => lines.push(line) });
  return { code, lines };
}
const kept = (store) => store.get('switches', 'main');
// A store that fails the test if anything at all is asked of it.
const untouchable = new Proxy({}, { get: (_, name) => () => assert.fail(`the store was asked: ${String(name)}`) });

test('eu off changes that one switch and keeps the rest', async () => {
  const store = createMemoryStore();
  await store.set('switches', 'main', { sales: false, eu: true, people: [NUMBER] });
  assert.deepEqual(await flip(store, 'live', 'eu', 'off'), {
    code: 0, lines: ['sales off, eu off, uk on, recording on, email on, codes on, 1 person'],
  });
  assert.deepEqual(await kept(store), { sales: false, eu: false, people: [NUMBER] });
  assert.equal((await flip(store, 'live', 'eu', 'on')).code, 0);
  assert.deepEqual(await kept(store), { sales: false, eu: true, people: [NUMBER] });
});

test('where nothing has been switched yet, only the named switch is written', async () => {
  const store = createMemoryStore();
  assert.deepEqual(await flip(store, 'local', 'recording', 'off'), {
    code: 0, lines: ['sales on, eu on, uk on, recording off, email on, codes on, 0 people'],
  });
  assert.deepEqual(await kept(store), { recording: false });
});

test('allow adds an account number once', async () => {
  const store = createMemoryStore();
  await store.set('switches', 'main', { uk: false });
  await flip(store, 'test', 'allow', NUMBER);
  await flip(store, 'test', 'allow', OTHER);
  assert.deepEqual(await flip(store, 'test', 'allow', NUMBER), {
    code: 0, lines: ['sales on, eu on, uk off, recording on, email on, codes on, 2 people'],
  });
  assert.deepEqual(await kept(store), { uk: false, people: [NUMBER, OTHER] });
});

test('two changes at once both stay', async () => {
  const store = createMemoryStore();
  await Promise.all([flip(store, 'test', 'eu', 'off'), flip(store, 'test', 'allow', NUMBER)]);
  assert.deepEqual(await kept(store), { eu: false, people: [NUMBER] });
});

test('an unknown name or value, a missing or an extra word changes nothing and exits 1', async () => {
  for (const [copy, ...args] of [
    ['test'], ['test', 'eu'], ['test', 'eu', 'off', 'now'], ['test', 'europe', 'off'], ['test', 'people', 'off'],
    ['test', 'toString', 'off'], ['test', 'eu', 'no'], ['test', 'eu', 'toString'], ['test', 'allow'],
    ['test', 'allow', NUMBER, OTHER], ['test', 'allow', NUMBER.toUpperCase()], ['test', 'allow', '0123-abcd-efgh'],
    ['test', 'allow', 'ilou-abcd-efgh-jkmn'], ['test', 'allow', `${NUMBER}x`],
    ['live', 'allow', NUMBER], ['local', 'allow', NUMBER],
  ]) {
    const { code, lines } = await flip(untouchable, copy, ...args);
    assert.equal(code, 1, `${copy} ${args.join(' ')}`);
    assert.equal(lines.length, 1);
    assert.match(lines[0], USAGE);
  }
});

test('limit pages-hour 20 holds within 30 seconds; a name not on the list, or anything but a whole number from 0 up, changes nothing and exits 1; without a number it prints what holds', async () => {
  const store = createMemoryStore();
  let time = 0;
  const switches = createSwitches({ store, now: () => time });
  assert.equal((await switches.read()).limits['pages-hour'], 10);
  assert.deepEqual(await flip(store, 'live', 'limit', 'pages-hour', '20'), { code: 0, lines: ['pages-hour 20'] });
  time = 30_000;
  assert.equal((await switches.read()).limits['pages-hour'], 20);
  assert.deepEqual(await flip(store, 'live', 'limit', 'refunds-day', '0'), { code: 0, lines: ['refunds-day 0'] });

  for (const args of [
    ['limit', 'pages', '1'], ['limit', 'toString', '1'], ['limit', 'pages-hour', '-1'], ['limit', 'pages-hour', '1.5'],
    ['limit', 'pages-hour', 'many'], ['limit', 'pages-hour', ''], ['limit', 'pages-hour', '1e3'], ['limit', 'pages-hour', '1', '2'],
    ['limit', 'nothing'],
  ]) {
    const { code, lines } = await flip(untouchable, 'live', ...args);
    assert.equal(code, 1, args.join(' '));
    assert.match(lines[0], USAGE);
  }
  assert.deepEqual(await kept(store), { limits: { 'pages-hour': 20, 'refunds-day': 0 } });

  assert.deepEqual(await flip(store, 'live', 'limit', 'pages-hour'), { code: 0, lines: ['pages-hour 20'] });
  const all = await flip(store, 'live', 'limit');
  assert.equal(all.code, 0);
  assert.equal(all.lines.length, Object.keys(LIMITS).length);
  assert.ok(all.lines.includes('pages-day 30'));

  await store.set('switches', 'main', { loweredAt: new Date('2027-01-05T10:00:00Z') });
  assert.deepEqual((await flip(store, 'live', 'limit', 'all-sales-day')).lines, ['all-sales-day 50 (lowered to 10 since 2027-01-05)']);
  await flip(store, 'live', 'limit', 'pages-hour', '5');
  assert.ok((await kept(store)).loweredAt);
  assert.deepEqual((await flip(store, 'live', 'limit', 'all-sales-day', '100')).lines, ['all-sales-day 100']);
  assert.equal((await kept(store)).loweredAt, undefined);
});

test('email and codes are switches like the others', async () => {
  const store = createMemoryStore();
  await flip(store, 'live', 'email', 'off');
  await flip(store, 'live', 'codes', 'off');
  assert.deepEqual(await kept(store), { email: false, codes: false });
});

test('the command opens nothing for a copy or words it does not know', async () => {
  const open = () => assert.fail('a store was opened');
  for (const argv of [[], ['prod', 'eu', 'off'], ['toString', 'eu', 'off'], ['live'], ['test', 'eu', 'maybe'], ['live', 'allow', NUMBER]]) {
    const lines = [];
    const code = await runTool(switchTool, argv, { print: (line) => lines.push(line), open, origin: 'http://127.0.0.1:1' });
    assert.equal(code, 1, argv.join(' '));
    assert.equal(lines.length, 1);
    assert.match(lines[0], USAGE);
  }
});

test('the command opens the named copy of the cloud', async () => {
  for (const copy of ['test', 'live']) {
    const store = createMemoryStore();
    const opened = [];
    const lines = [];
    const code = await runTool(switchTool, [copy, 'sales', 'off'], {
      print: (line) => lines.push(line), open: (name) => { opened.push(name); return store; },
    });
    assert.deepEqual([code, opened], [0, [copy]]);
    assert.deepEqual(await kept(store), { sales: false });
    assert.equal(lines.length, 1);
  }
});

test('the client is made with the quota project set, on the names Terraform gives', (t) => {
  const before = process.env.GOOGLE_CLOUD_QUOTA_PROJECT;
  t.after(() => {
    if (before === undefined) delete process.env.GOOGLE_CLOUD_QUOTA_PROJECT;
    else process.env.GOOGLE_CLOUD_QUOTA_PROJECT = before;
  });
  const made = [];
  for (const copy of ['test', 'live']) {
    delete process.env.GOOGLE_CLOUD_QUOTA_PROJECT;
    openStore(copy, { create: (where) => made.push([where, process.env.GOOGLE_CLOUD_QUOTA_PROJECT]) });
  }
  assert.deepEqual(made, [
    [{ projectId: PROJECT, databaseId: DATABASES.test, timeout: 30_000 }, PROJECT],
    [{ projectId: PROJECT, databaseId: DATABASES.live, timeout: 30_000 }, PROJECT],
  ]);

  const terraform = (name) => readFileSync(new URL(`../_infra/${name}`, import.meta.url), 'utf8');
  assert.equal(PROJECT, terraform('variables.tf').match(/variable "project_id" \{[^}]*?default\s+= "([^"]+)"/)[1]);
  for (const copy of ['test', 'live']) {
    assert.equal(DATABASES[copy], terraform('main.tf').match(new RegExp(`${copy} = \\{[\\s\\S]*?database\\s+= "([^"]+)"`))[1]);
  }
});

// The command itself, as the owner types it. Never spawnSync: the local copy may be in this process.
function command(args, env) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SWITCH, ...args], { env, timeout: 20_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}

test('local: the command changes the running local copy', async (t) => {
  // As typed, the command looks for the local copy on port 4180 and nowhere else.
  const local = await startLocal().catch((error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    return null;
  });
  if (!local) return t.skip('something listens on port 4180: stop the local copy, then run this again');
  t.after(() => local.close());
  assert.deepEqual(await command(['local', 'eu', 'off']), {
    code: 0, stdout: 'sales on, eu off, uk on, recording on, email on, codes on, 0 people\n', stderr: '',
  });
  assert.deepEqual(await local.store.get('switches', 'main'), { eu: false });
  const refused = await command(['local', 'eu', 'maybe']);
  assert.equal(refused.code, 1);
  assert.match(refused.stdout, USAGE);
});

test('the local copy runs a tool only for a request that says it is one', async (t) => {
  const port = await freePort();
  const local = await startLocal({ port });
  t.after(() => local.close());
  const post = (body, headers = { 'x-local-tool': '1' }, method = 'POST') => send(`http://127.0.0.1:${port}/local/tool`, {
    method, headers: { host: `accounts.csarko.localhost:${port}`, ...headers }, body,
  });
  const body = JSON.stringify({ tool: 'switch', args: ['uk', 'off'] });

  for (const [headers, method] of [[{}, 'POST'], [{ 'x-local-tool': '0' }, 'POST'], [{}, 'OPTIONS'], [{ 'x-local-tool': '1' }, 'GET']]) {
    const answer = await post(method === 'POST' ? body : undefined, headers, method);
    assert.equal(answer.status, 404, `${method} ${JSON.stringify(headers)}`);
    assert.equal(answer.headers['access-control-allow-origin'], undefined);
  }
  for (const wrong of ['', 'no json', 'null', '{"tool":"toString","args":[]}', '{"tool":"keys","args":[]}',
    '{"tool":"switch"}', '{"tool":"switch","args":"uk off"}', '{"tool":"switch","args":[["uk"],"off"]}']) {
    const answer = await post(wrong);
    assert.equal(answer.status, 400, wrong);
    assert.equal(JSON.parse(answer.text).code, 1);
  }
  assert.equal(await local.store.get('switches', 'main'), null);

  const done = await post(body);
  assert.deepEqual([done.status, JSON.parse(done.text)], [200, { lines: ['sales on, eu on, uk off, recording on, email on, codes on, 0 people'], code: 0 }]);
  assert.deepEqual(await local.store.get('switches', 'main'), { uk: false });
});

test('local: when nobody answers, it says to start the local copy', async () => {
  const port = await freePort();
  const lines = [];
  const code = await runTool(switchTool, ['local', 'eu', 'off'], {
    print: (line) => lines.push(line), origin: `http://127.0.0.1:${port}`,
  });
  assert.equal(code, 1);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /node accounts\/dev\.mjs/);
});

// A machine of Google's always has a login of its own, whatever it is told.
const google = process.env.CLOUD_RUN_JOB ? 'this machine is Google\'s' : false;
test('without a Google login it says how to make one', { skip: google }, async (t) => {
  // No home folder with a login in it, no metadata server, and nothing gets out if anything tried.
  const home = mkdtempSync(path.join(tmpdir(), 'accounts-nobody-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = {
    PATH: home, HOME: home, METADATA_SERVER_DETECTION: 'none',
    HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9',
  };
  const { code, stdout, stderr } = await command(['test', 'eu', 'off'], env);
  assert.equal(code, 1);
  assert.match(stdout, /^[^\n]*gcloud auth application-default login[^\n]*\n$/);
  assert.equal(stderr, '');
});

test('down 2027-01-10 2027-01-12 adds three days, a second time none; without a day it prints them; a last day before '
  + 'the first, or a word that is no day, changes nothing and exits 1', async () => {
  const store = createMemoryStore();
  await store.set('switches', 'main', { sales: false });
  assert.deepEqual(await flip(store, 'live', 'down'), { code: 0, lines: ['no days'] });
  const three = 'down on 2027-01-10, 2027-01-11, 2027-01-12';
  for (let i = 0; i < 2; i += 1) {
    assert.deepEqual(await flip(store, 'live', 'down', '2027-01-10', '2027-01-12'), { code: 0, lines: [three] });
  }
  assert.deepEqual(await flip(store, 'live', 'down'), { code: 0, lines: [three] });
  assert.equal((await flip(store, 'live', 'down', '2027-01-09')).lines[0].startsWith('down on 2027-01-09'), true);
  const held = await kept(store);
  assert.equal(held.sales, false);
  for (const words of [
    ['2027-01-12', '2027-01-10'], ['tomorrow'], ['2027-02-30'], ['2027-01-10', 'later'], ['2027-1-1'],
    ['2027-01-10', '2027-01-11', '2027-01-12'], ['2027-01-01', '2028-01-01'],
  ]) {
    assert.equal(switchTool.fits(copyOf('live'), ['down', ...words]), false, words.join(' '));
    assert.equal((await flip(store, 'live', 'down', ...words)).code, 1, words.join(' '));
  }
  assert.deepEqual(await kept(store), held);
});
