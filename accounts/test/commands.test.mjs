// The command that lists the accounts, and how every command of the owner's ends: by itself, with all
// that it said, also when the database never answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyOf } from '../copies.mjs';
import { startLocal } from '../dev.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { runTool } from '../tools/lib.mjs';
import * as peopleTool from '../tools/people.mjs';
import * as switchTool from '../tools/switch.mjs';
import { createBrowser, freePort, signIn } from './helpers.mjs';

const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const USAGE = /^usage: .*people\.mjs/;
// The numbers of four made-up accounts.
const ADA = 'aaaa-aaaa-aaaa-aaaa';
const BEN = 'bbbb-bbbb-bbbb-bbbb';
const CLEO = 'cccc-cccc-cccc-cccc';
const DORA = 'dddd-dddd-dddd-dddd';

const on = (day, time = '12:00') => new Date(`2027-${day}T${time}:00Z`);

/** Four accounts: two with a record, two without. Ada's has a row of the account before hers. */
async function filled() {
  const store = createMemoryStore();
  const person = (number, email, country, since) => store.set('people', number, {
    email, country, createdAt: since, record: true,
  });
  await person(ADA, 'ada@example.com', 'US', on('01-05'));
  await person(BEN, 'ben@example.org', 'DE', on('02-01'));
  await person(CLEO, 'cleo@gmail.com', 'GB', on('01-01'));
  await person(DORA, 'dora@example.com', 'CA', on('03-01'));
  let n = 0;
  const way = (number, kind) => store.set('identities', `way-${n += 1}`, { person: number, kind, at: on('01-05') });
  for (const number of [ADA, BEN, CLEO, DORA]) await way(number, 'google');
  await way(CLEO, 'google');
  await way(CLEO, 'address');
  const row = (number, at, fields) => store.set('activity', `row-${n += 1}`, {
    person: number, title: null, kind: 'open', chapter: null, minutes: 0,
    device: 'phone', system: 'iOS', browser: 'Safari', at, ...fields,
  });
  await row(ADA, on('01-04'), { title: 'dayhike', minutes: 500 }); // of the account before this one
  await row(ADA, on('04-02', '09:05'), { title: 'noisefloor', minutes: 12 });
  await row(ADA, on('01-05', '12:01'), { kind: 'signin', device: 'computer', system: 'macOS' });
  await row(ADA, on('04-02', '09:30'), { title: 'noisefloor', kind: 'chapter', chapter: 'ear' });
  await row(ADA, on('04-03', '23:59'), { title: 'dayhike', minutes: 30 });
  await row(BEN, on('05-01'), { kind: 'signin' });
  return store;
}

async function list(store, ...args) {
  const lines = [];
  const code = await peopleTool.run({ store, copy: copyOf('live'), args, print: (line) => lines.push(line) });
  return { code, lines };
}

test('a line for each account, newest seen first and those without a record after them, newest first', async () => {
  assert.deepEqual(await list(await filled()), {
    code: 0,
    lines: [
      'number               ways in  country  since       last seen   titles  minutes',
      `${BEN}  google   DE       2027-02-01  2027-05-01  0       0`,
      `${ADA}  google   US       2027-01-05  2027-04-03  2       42`,
      `${DORA}  google   CA       2027-03-01  -           -       -`,
      `${CLEO}  google   GB       2027-01-01  -           -       -`,
      '4 accounts',
    ],
  });
});

test('one account: its line, then its rows in order, to the minute and in UTC', async () => {
  assert.deepEqual(await list(await filled(), ADA), {
    code: 0,
    lines: [
      'number               ways in  country  since       last seen   titles  minutes',
      `${ADA}  google   US       2027-01-05  2027-04-03  2       42`,
      'time (UTC)        kind     title       chapter  minutes  device    system  browser',
      '2027-01-05 12:01  signin   -           -        0        computer  macOS   Safari',
      '2027-04-02 09:05  open     noisefloor  -        12       phone     iOS     Safari',
      '2027-04-02 09:30  chapter  noisefloor  ear      0        phone     iOS     Safari',
      '2027-04-03 23:59  open     dayhike     -        30       phone     iOS     Safari',
    ],
  });
  assert.deepEqual(await list(await filled(), DORA), {
    code: 0,
    lines: [
      'number               ways in  country  since       last seen  titles  minutes',
      `${DORA}  google   CA       2027-03-01  -          -       -`,
    ],
  });
});

test('no such account is said, with 1; no accounts at all are none', async () => {
  const number = 'eeee-eeee-eeee-eeee';
  assert.deepEqual(await list(await filled(), number), { code: 1, lines: [`no account has the number ${number}`] });
  assert.deepEqual(await list(createMemoryStore()), {
    code: 0,
    lines: ['number  ways in  country  since  last seen  titles  minutes', '0 accounts'],
  });
});

test('no email address is ever printed', async () => {
  const store = await filled();
  for (const args of [[], [ADA], [BEN], [CLEO], [DORA]]) {
    assert.doesNotMatch((await list(store, ...args)).lines.join('\n'), /@|example|gmail/, args.join());
  }
});

test('the list reads each collection once, and writes nothing', async () => {
  const store = await filled();
  const asked = [];
  const reading = { each: (name, fn) => { asked.push(name); return store.each(name, fn); } };
  assert.equal((await list(reading)).code, 0);
  assert.deepEqual(asked.sort(), ['activity', 'identities', 'orders', 'people', 'typed']);
});

test('the command takes no word or one account number', async () => {
  const open = () => assert.fail('a store was opened');
  for (const argv of [
    [], ['prod'], ['test', 'ada@example.com'], ['live', ADA, BEN], ['test', `${ADA}x`], ['test', ''],
  ]) {
    const lines = [];
    const code = await runTool(peopleTool, argv, { print: (line) => lines.push(line), open });
    assert.deepEqual([code, lines.length], [1, 1], argv.join(' '));
    assert.match(lines[0], USAGE);
  }
});

test('local: the command reads the running local copy', async (t) => {
  const port = await freePort();
  const local = await startLocal({ port });
  t.after(() => local.close());
  await signIn(createBrowser(local.origin), { form: { record: true } });
  const lines = [];
  const how = { print: (line) => lines.push(line), origin: local.origin };
  assert.equal(await runTool(peopleTool, ['local'], how), 0);
  assert.match(lines[1], /^[0-9a-z-]{19}  google   US /);
  assert.equal(lines.at(-1), '1 account');
});

test('where the database gave no answer in time, a tool that changes something says that the change may '
  + 'still arrive, and one that only reads does not', async () => {
  const late = () => { throw Object.assign(new Error('the database did not answer'), { name: 'StoreTimeout' }); };
  const broken = () => { throw new TypeError('the database did not answer'); };
  const say = async (tool, args, fail) => {
    const lines = [];
    const store = { run: fail, each: fail };
    const code = await runTool(tool, args, { print: (line) => lines.push(line), open: () => store });
    assert.equal(code, 1);
    return lines;
  };
  const failed = 'That did not work: the database did not answer';
  assert.deepEqual(await say(switchTool, ['live', 'eu', 'off'], late), [
    failed, 'The change may still arrive: run the same again to be sure.',
  ]);
  assert.deepEqual(await say(switchTool, ['live', 'eu', 'off'], broken), [failed]);
  assert.deepEqual(await say(peopleTool, ['live'], late), [failed]);
});

test('a command ends with its code, and nothing that went into a pipe is cut', async () => {
  const child = spawn(process.execPath, [file('./fakes/long.mjs'), 'test'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = once(child, 'close');
  // Read late, so that the pipe fills up first.
  await sleep(1000);
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  const [code] = await closed;
  const lines = stdout.split('\n');
  assert.deepEqual([code, lines.length, lines.at(-2)?.split(' ')[1], stderr], [3, 5001, '4999', '']);
});

test('a command whose database never answers ends by itself with 1', async (t) => {
  // It takes every request and answers none.
  const server = http.createServer((req) => req.resume());
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const home = mkdtempSync(path.join(tmpdir(), 'accounts-silent-'));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const env = {
    PATH: home, HOME: home, METADATA_SERVER_DETECTION: 'none',
    FIRESTORE_EMULATOR_HOST: `127.0.0.1:${server.address().port}`,
  };
  // Never spawnSync: the server is in this process.
  const command = (tool, ...args) => new Promise((resolve) => {
    const words = ['--import', pathToFileURL(file('./fakes/login.mjs')).href, file(`../tools/${tool}.mjs`), ...args];
    execFile(process.execPath, words, { env, timeout: 45_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
  const failed = 'That did not work: the database did not answer within 30 seconds\n';
  assert.deepEqual(await Promise.all([command('switch', 'test', 'eu', 'off'), command('people', 'test')]), [
    { code: 1, stdout: `${failed}The change may still arrive: run the same again to be sure.\n`, stderr: '' },
    { code: 1, stdout: failed, stderr: '' },
  ]);
});
