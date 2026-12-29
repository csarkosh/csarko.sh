// The tool for paid files. A folder stands in for the bucket, and stand-ins for the aws and terraform commands.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { once } from 'node:events';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { CHECK_TEXT, createAwsStorage, runFiles } from '../tools/files.mjs';
import { createFakeStripe } from './fakes/stripe.mjs';

const TOOL = fileURLToPath(new URL('../tools/files.mjs', import.meta.url));
const INFRA = fileURLToPath(new URL('../_infra', import.meta.url));
const USAGE = /^usage: .*files\.mjs upload/;
const FOREVER = 'public, max-age=31536000, immutable';

const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
function scratch() {
  const dir = mkdtempSync(path.join(tmpdir(), 'files-test-'));
  made.push(dir);
  return dir;
}

function write(root, files) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), content);
  }
  return root;
}
// A folder with that name, holding those files.
function folder(name, files = {}) {
  const dir = path.join(scratch(), name);
  mkdirSync(dir);
  return write(dir, files);
}

// What the bucket is to the tool, kept in a folder. Like the real one it never writes over a file.
function folderStorage({ before = () => {} } = {}) {
  const root = scratch();
  const held = new Map();
  const puts = [];
  return {
    held,
    puts,
    async list(prefix) {
      return [...held].filter(([key]) => key.startsWith(prefix)).map(([key, { size }]) => ({ key, size }));
    },
    async get(key) {
      return readFileSync(path.join(root, key));
    },
    async put(key, body, headers) {
      await before(key);
      assert.ok(!held.has(key), `written over: ${key}`);
      write(root, { [key]: body });
      puts.push(key);
      held.set(key, { ...headers, size: body.length });
    },
    bytes: (key) => readFileSync(path.join(root, key)),
    drop: (key) => held.delete(key),
  };
}
// Fails the test if anything at all is asked of it.
const untouchable = new Proxy({}, { get: (_, name) => () => assert.fail(`the storage was asked: ${String(name)}`) });

async function tool(storage, ...argv) {
  const lines = [];
  const code = await runFiles(argv, { storage, print: (line) => lines.push(line) });
  return { code, lines, said: lines.join('\n') };
}
const upload = (storage, dir, { title = 'noisefloor', copy = 'live' } = {}) => tool(storage, 'upload', title, dir, '--copy', copy);
const listFile = (storage, key) => JSON.parse(storage.bytes(key).toString());
const hash = (content) => createHash('sha256').update(content).digest('hex');

test('upload of a folder named r2 makes noisefloor/r2 and prints it', async () => {
  const storage = folderStorage();
  const { code, lines } = await upload(storage, `${folder('r2', { 'two.txt': 'paid' })}/`);
  assert.equal(code, 0);
  assert.equal(lines.at(-1), 'noisefloor/r2');
  assert.deepEqual([...storage.held.keys()].sort(), ['noisefloor/check.txt', 'noisefloor/r2.list.json', 'noisefloor/r2/two.txt']);
});

test('the test copy has a folder of its own, and r0 is a release', async () => {
  const storage = folderStorage();
  const { code, lines } = await upload(storage, folder('r0', { 'two.txt': 'paid' }), { title: 'sample', copy: 'test' });
  assert.equal(code, 0);
  assert.equal(lines.at(-1), 'sample/r0');
  assert.deepEqual([...storage.held.keys()].sort(), ['test/sample/check.txt', 'test/sample/r0.list.json', 'test/sample/r0/two.txt']);
});

test('a folder not named r and a number changes nothing and names the next free one', async () => {
  for (const name of ['v2', 'r', 'r02', 'r00', 'R2', 'r-1', 'r2.1', 'paid']) {
    const storage = folderStorage();
    await storage.put('noisefloor/r4/a.txt', Buffer.from('a'), {});
    const { code, said } = await upload(storage, folder(name, { 'two.txt': 'paid' }));
    assert.equal(code, 1, name);
    assert.match(said, /r and a number/, name);
    assert.match(said, /\br5\b/, name);
    assert.equal(storage.puts.length, 1, name);
  }
  assert.match((await upload(folderStorage(), folder('new', { 'a.txt': 'a' }))).said, /\br1\b/);
});

test('a release that holds anything already changes nothing and names the next free one', async () => {
  for (const stored of ['noisefloor/r2/other.txt', 'noisefloor/r2.list.json']) {
    const storage = folderStorage();
    await storage.put(stored, Buffer.from('x'), {});
    await storage.put('noisefloor/r10/a.txt', Buffer.from('x'), {});
    await storage.put('test/noisefloor/r30/a.txt', Buffer.from('x'), {});
    const { code, said } = await upload(storage, folder('r2', { 'two.txt': 'paid' }));
    assert.equal(code, 1, stored);
    assert.match(said, /r2 is stored already/, stored);
    assert.match(said, /\br11\b/, stored);
    assert.equal(storage.puts.length, 3, stored);
  }
});

test('a title or a copy that has no paid files, or words that are not understood, ask the storage nothing', async () => {
  const dir = folder('r1', { 'a.txt': 'a' });
  for (const [title, copy, why] of [
    ['sample', 'live', /no title sample on the live copy/],
    ['nothing', 'test', /no title nothing on the test copy/],
    ['constructor', 'live', /no title constructor/],
    ['dayhike', 'live', /dayhike has no folder/],
  ]) {
    const { code, said } = await upload(untouchable, dir, { title, copy });
    assert.equal(code, 1, title);
    assert.match(said, why);
  }
  for (const argv of [
    [], ['upload'], ['upload', 'noisefloor', dir], ['upload', 'noisefloor', dir, '--copy', 'local'],
    ['upload', 'noisefloor', dir, '--copy', 'prod'], ['upload', 'noisefloor', '--copy', 'live'],
    ['upload', 'noisefloor', dir, 'more', '--copy', 'live'], ['upload', 'noisefloor', dir, '--copy', 'live', '--force'],
    ['upload', 'noisefloor', dir, '--copy', 'live', '--public', dir], ['check', 'noisefloor/r1', dir, '--copy', 'live'],
    ['check', 'noisefloor', dir, '--copy', 'live', '--public', dir], ['check', 'noisefloor/1', dir, '--copy', 'live', '--public', dir],
    ['check', 'noisefloor/r1/x', dir, '--copy', 'live', '--public', dir], ['remove', 'noisefloor', dir, '--copy', 'live'],
  ]) {
    const { code, lines } = await tool(untouchable, ...argv);
    assert.equal(code, 1, argv.join(' '));
    assert.match(lines[0], USAGE, argv.join(' '));
  }
});

test('every name arrives letter for letter', async () => {
  const names = ['mat/Oak_a@512.webp', 'a b+c (1).txt', 'deep/Er/STILL/$(x);y.json', 'Überfall.ogg', 'check.txt'];
  const storage = folderStorage();
  assert.equal((await upload(storage, folder('r2', Object.fromEntries(names.map((name) => [name, name]))))).code, 0);
  for (const name of names) assert.equal(storage.held.has(`noisefloor/r2/${name}`), true, name);
  assert.deepEqual(listFile(storage, 'noisefloor/r2.list.json').map((file) => file.name), [...names].sort());
});

test('files that brotli makes at least 5% smaller are stored compressed', async () => {
  const text = 'a line that repeats itself\n'.repeat(400);
  // Random bytes do not shrink, so the share of zeros is about what is saved.
  const mostly = (zeros) => Buffer.concat([randomBytes(100_000 - zeros), Buffer.alloc(zeros)]);
  const files = {
    'a.txt': text, 'a.svg': text, 'a.js': text, 'a.wasm': text, 'a.glb': text, 'a.ktx2': text, 'a.bin': text,
    'ten.bin': mostly(10_000), 'three.bin': mostly(3_000), 'random.bin': randomBytes(5_000), 'empty.txt': '',
  };
  const storage = folderStorage();
  assert.equal((await upload(storage, folder('r1', files))).code, 0);
  for (const name of ['a.txt', 'a.svg', 'a.js', 'a.wasm', 'a.glb', 'a.ktx2', 'a.bin', 'ten.bin']) {
    const key = `noisefloor/r1/${name}`;
    assert.equal(storage.held.get(key).encoding, 'br', name);
    assert.ok(storage.bytes(key).length <= Buffer.byteLength(files[name]) * 0.95, name);
    assert.deepEqual(brotliDecompressSync(storage.bytes(key)), Buffer.from(files[name]), name);
  }
  for (const name of ['three.bin', 'random.bin', 'empty.txt']) {
    assert.equal(storage.held.get(`noisefloor/r1/${name}`).encoding, null, name);
    assert.deepEqual(storage.bytes(`noisefloor/r1/${name}`), Buffer.from(files[name]), name);
  }
});

test('video, pictures, sound, woff2 fonts are stored as they are, however well they would shrink', async () => {
  const names = ['mp4', 'webm', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'mp3', 'ogg', 'opus', 'wav', 'm4a', 'flac', 'woff2']
    .map((ending) => `a.${ending}`);
  const zeros = Buffer.alloc(20_000);
  const storage = folderStorage();
  assert.equal((await upload(storage, folder('r1', Object.fromEntries(names.map((name) => [name, zeros]))))).code, 0);
  for (const name of names) {
    assert.equal(storage.held.get(`noisefloor/r1/${name}`).encoding, null, name);
    assert.deepEqual(storage.bytes(`noisefloor/r1/${name}`), zeros, name);
  }
});

test('every file gets the year of Cache-Control and the right type', async () => {
  const types = {
    js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
    html: 'text/html; charset=utf-8', json: 'application/json', txt: 'text/plain; charset=utf-8',
    svg: 'image/svg+xml', webp: 'image/webp', avif: 'image/avif', png: 'image/png', jpg: 'image/jpeg',
    jpeg: 'image/jpeg', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg',
    opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', woff2: 'font/woff2',
    wasm: 'application/wasm', glb: 'model/gltf-binary', ktx2: 'image/ktx2', bin: 'application/octet-stream',
    nfw: 'application/octet-stream', nfm: 'application/octet-stream', nfs: 'application/octet-stream', nfa: 'application/octet-stream',
    vtt: 'text/vtt; charset=utf-8',
  };
  const storage = folderStorage();
  const files = Object.fromEntries(Object.keys(types).map((ending) => [`a.${ending}`, ending]));
  assert.equal((await upload(storage, folder('r1', files))).code, 0);
  for (const [ending, type] of Object.entries(types)) assert.equal(storage.held.get(`noisefloor/r1/a.${ending}`).type, type, ending);
  for (const [key, headers] of storage.held) assert.equal(headers.cacheControl, FOREVER, key);
  assert.equal(storage.held.get('noisefloor/r1.list.json').type, 'application/json');
  assert.equal(storage.held.get('noisefloor/check.txt').type, types.txt);
});

test('an ending the tool does not know is refused by name, and nothing goes up', async () => {
  for (const name of ['a.zip', 'LICENSE', 'mat/a.PNG', 'a.map', 'a.constructor']) {
    const storage = folderStorage();
    const { code, said } = await upload(storage, folder('r1', { 'fine.txt': 'a', [name]: 'b' }));
    assert.equal(code, 1, name);
    assert.ok(said.includes(name), said);
    assert.deepEqual(storage.puts, [], name);
  }
});

test('hidden files, links and an empty folder are refused by name, and nothing goes up', async () => {
  const refused = async (dir, name) => {
    const { code, said } = await upload(untouchable, dir);
    assert.equal(code, 1, name);
    assert.ok(said.includes(name), said);
  };
  for (const name of ['.DS_Store', '._two.txt', 'mat/.hidden.png', '.git/config']) {
    await refused(folder('r1', { 'two.txt': 'a', [name]: 'b' }), name.startsWith('.git') ? '.git' : name);
  }
  const elsewhere = write(scratch(), { 'x.txt': 'x' });
  for (const [link, target] of [['link.txt', path.join(elsewhere, 'x.txt')], ['dir', elsewhere], ['gone.txt', 'nowhere']]) {
    const dir = folder('r1', { 'two.txt': 'a' });
    symlinkSync(target, path.join(dir, link));
    await refused(dir, link);
  }
  await refused(folder('r1'), 'r1');
  const hollow = folder('r1');
  mkdirSync(path.join(hollow, 'mat'));
  await refused(hollow, 'r1');
  await refused(path.join(scratch(), 'r1'), 'r1');
});

test('the list file is stored last and tells of each file', async () => {
  const text = 'again and again\n'.repeat(100);
  const storage = folderStorage();
  assert.equal((await upload(storage, folder('r2', { 'b.txt': text, 'a/pic.png': 'png' }))).code, 0);
  assert.equal(storage.puts.at(-1), 'noisefloor/r2.list.json');
  assert.deepEqual(listFile(storage, 'noisefloor/r2.list.json'), [
    { name: 'a/pic.png', size: 3, sha256: hash('png'), stored: 3, encoding: null },
    { name: 'b.txt', size: text.length, sha256: hash(text), stored: storage.held.get('noisefloor/r2/b.txt').size, encoding: 'br' },
  ]);
});

test('check.txt lies in the title\'s folder, beside the releases, and is stored once', async () => {
  const storage = folderStorage();
  assert.equal((await upload(storage, folder('r1', { 'a.txt': 'a' }))).code, 0);
  assert.equal(storage.bytes('noisefloor/check.txt').toString(), CHECK_TEXT);
  assert.equal((await upload(storage, folder('r2', { 'a.txt': 'a' }))).code, 0);
  assert.equal(storage.puts.filter((key) => key === 'noisefloor/check.txt').length, 1);
});

test('eight files go up at a time', async () => {
  let now = 0;
  let most = 0;
  const storage = folderStorage({
    before: async () => {
      most = Math.max(most, now += 1);
      await sleep(20);
      now -= 1;
    },
  });
  const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${i}.png`, 'x']));
  assert.equal((await upload(storage, folder('r1', files))).code, 0);
  assert.equal(most, 8);
});

test('when a file fails the release is unfinished, and the free one is named', async () => {
  let going = 0;
  const storage = folderStorage({
    before: async (key) => {
      if (key.endsWith('/03.png')) throw new Error('the line went dead');
      going += 1;
      await sleep(20);
      going -= 1;
    },
  });
  const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${String(i).padStart(2, '0')}.png`, 'x']));
  const { code, said } = await upload(storage, folder('r2', files));
  assert.equal(code, 1);
  assert.equal(going, 0, 'it ended while files were still on their way');
  assert.match(said, /03\.png.*the line went dead/);
  assert.match(said, /noisefloor\/r2 is unfinished/);
  assert.match(said, /\br3\b/);
  assert.ok(storage.puts.length < 8, 'files were still started after one had failed');
  assert.equal(storage.held.has('noisefloor/r2.list.json'), false);
});

test('when check.txt or the list file fails, the release is unfinished too', async () => {
  for (const last of ['noisefloor/check.txt', 'noisefloor/r2.list.json']) {
    const storage = folderStorage({ before: (key) => { if (key === last) throw new Error('no'); } });
    const { code, said } = await upload(storage, folder('r2', { 'a.txt': 'a' }));
    assert.equal(code, 1, last);
    assert.match(said, /noisefloor\/r2 is unfinished/);
    assert.equal(storage.held.has('noisefloor/r2.list.json'), false);
  }
});

const PAID = { 'two.txt': 'the paid words\n'.repeat(100), 'mat/oak.png': 'oak', 'nothing.txt': '' };
const BUILD = { 'index.html': 'free', 'free.txt': 'also free', 'empty.js': '' };

async function uploaded(copy = 'live') {
  const storage = folderStorage();
  const paid = folder('r2', PAID);
  assert.equal((await upload(storage, paid, { copy })).code, 0);
  const built = write(scratch(), BUILD);
  const check = () => tool(storage, 'check', 'noisefloor/r2', paid, '--copy', copy, '--public', built);
  return { storage, paid, built, check };
}

test('check passes what was uploaded, and changes nothing', async () => {
  for (const copy of ['live', 'test']) {
    const { storage, check } = await uploaded(copy);
    const before = storage.puts.length;
    const { code, lines } = await check();
    assert.equal(code, 0, lines.join('\n'));
    assert.equal(lines.length, 1);
    assert.equal(storage.puts.length, before);
  }
});

test('check fails when a paid file is in the public build, found by its bytes and not its name', async () => {
  const { built, check } = await uploaded();
  write(built, { 'assets/x.1234.js': PAID['two.txt'], '.hidden': PAID['mat/oak.png'] });
  const elsewhere = write(scratch(), { 'o.bin': PAID['mat/oak.png'] });
  symlinkSync(elsewhere, path.join(built, 'linked'));
  symlinkSync(built, path.join(built, 'round'));
  const { code, said } = await check();
  assert.equal(code, 1);
  assert.match(said, /assets\/x\.1234\.js.*two\.txt/);
  assert.match(said, /\.hidden.*mat\/oak\.png/);
  assert.match(said, /linked\/o\.bin.*mat\/oak\.png/);
  assert.doesNotMatch(said, /nothing\.txt|empty\.js|index\.html/);
});

test('check fails when a paid file of another release, of either copy, is in the public build, and names that release', async () => {
  for (const [copy, other] of [['live', 'test'], ['test', 'live']]) {
    const storage = folderStorage();
    for (const [release, at, words] of [['r1', copy, 'of the release before'], ['r3', other, 'of the other copy']]) {
      assert.equal((await upload(storage, folder(release, { 'old.txt': words }), { copy: at })).code, 0);
    }
    const paid = folder('r2', PAID);
    assert.equal((await upload(storage, paid, { copy })).code, 0);
    const built = write(scratch(), { ...BUILD, 'left.txt': 'of the release before', 'also.txt': 'of the other copy' });
    const { code, said } = await tool(storage, 'check', 'noisefloor/r2', paid, '--copy', copy, '--public', built);
    assert.equal(code, 1, said);
    const under = (at) => (at === 'test' ? 'test/noisefloor' : 'noisefloor');
    assert.ok(said.includes(`left.txt in the public build is the paid file old.txt of ${under(copy)}/r1.`), said);
    assert.ok(said.includes(`also.txt in the public build is the paid file old.txt of ${under(other)}/r3.`), said);
  }
});

test('check fails when the folder differs from the list file, and names each difference', async () => {
  const { paid, check } = await uploaded();
  write(paid, { 'two.txt': PAID['two.txt'].toUpperCase(), 'mat/oak.png': 'oaks', 'more.txt': 'new' });
  rmSync(path.join(paid, 'nothing.txt'));
  const { code, said } = await check();
  assert.equal(code, 1);
  assert.match(said, /two\.txt has other bytes/);
  assert.match(said, /mat\/oak\.png is 4 bytes.*3/);
  assert.match(said, /more\.txt is in the folder.*not in the list file/);
  assert.match(said, /nothing\.txt is in the list file.*not in the folder/);
});

test('check fails when what is stored differs from the list file', async () => {
  const { storage, check } = await uploaded();
  storage.drop('noisefloor/r2/nothing.txt');
  storage.held.get('noisefloor/r2/mat/oak.png').size = 7;
  await storage.put('noisefloor/r2/extra.txt', Buffer.from('x'), {});
  const { code, said } = await check();
  assert.equal(code, 1);
  assert.match(said, /nothing\.txt is in the list file.*not stored/);
  assert.match(said, /mat\/oak\.png is stored with 7 bytes.*3/);
  assert.match(said, /extra\.txt is stored.*not in the list file/);
  assert.doesNotMatch(said, /two\.txt/);
});

test('check fails for a release without a list file, and for folders that are not there', async () => {
  const { storage, paid, built } = await uploaded();
  storage.drop('noisefloor/r2.list.json');
  const unlisted = await tool(storage, 'check', 'noisefloor/r2', paid, '--copy', 'live', '--public', built);
  assert.equal(unlisted.code, 1);
  assert.match(unlisted.said, /no list file/);
  for (const public_ of [path.join(built, 'gone'), folder('public')]) {
    const whole = await uploaded();
    const { code, said } = await tool(whole.storage, 'check', 'noisefloor/r2', whole.paid, '--copy', 'live', '--public', public_);
    assert.equal(code, 1, said);
    assert.ok(said.includes(public_), said);
  }
});

// The stand-in for Stripe on a port, and a check that is handed a key.
async function atStripe(t) {
  const key = ['rk', 'test', randomBytes(12).toString('hex')].join('_');
  let handle;
  const server = http.createServer((req, res) => handle(req, res));
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const stripe = createFakeStripe({ origin: base, key });
  handle = stripe.handle;
  const { storage, paid, built } = await uploaded('test');
  const check = async (handed = key) => {
    const lines = [];
    const code = await runFiles(['check', 'noisefloor/r2', paid, '--copy', 'test', '--public', built],
      { storage, print: (line) => lines.push(line), key: handed, base });
    return { code, lines, said: lines.join('\n') };
  };
  return { stripe, check };
}

test('check compares the price at Stripe with the list, when a key is handed to it', async (t) => {
  const { stripe, check } = await atStripe(t);
  const same = await check();
  assert.equal(same.code, 0, same.said);
  assert.equal(same.lines.length, 1);
  assert.match(same.said, /price at Stripe is as the list says/);
  assert.equal(stripe.calls.length, 1);
});

test('check fails when Stripe\'s price differs from the list, or cannot be asked', async (t) => {
  const { stripe, check } = await atStripe(t);
  const price = stripe.prices.find((each) => each.lookup_key === 'title-noisefloor');
  price.unit_amount = 399;
  price.tax_behavior = 'exclusive';
  const other = await check();
  assert.equal(other.code, 1);
  assert.match(other.said, /price at Stripe.*amount, tax setting/);
  const refused = await check(['rk', 'test', 'wrong'].join('_'));
  assert.equal(refused.code, 1);
  assert.match(refused.said, /could not be asked.*refused/);
});

test('without a key, check asks Stripe nothing and says so', async (t) => {
  const { stripe, check } = await atStripe(t);
  const { code, said } = await check(null);
  assert.equal(code, 0, said);
  assert.match(said, /price at Stripe was not compared/);
  assert.deepEqual(stripe.calls, []);
});

// Answers as the two commands would, and keeps what was asked.
function commands(answer = () => '') {
  const calls = [];
  const exec = async (program, args) => {
    const call = { program, args };
    calls.push(call);
    if (program === 'terraform') return { stdout: 'made-up-bucket' };
    const body = args.indexOf('--body');
    if (body !== -1) call.body = readFileSync(args[body + 1], 'utf8');
    return { stdout: answer(args) };
  };
  return { calls, exec };
}

test('the real storage asks Terraform for the bucket once, and gives aws each value as a word of its own', async () => {
  const { calls, exec } = commands();
  const storage = createAwsStorage({ exec });
  const headers = { type: 'text/plain; charset=utf-8', cacheControl: FOREVER, encoding: null };
  await storage.put('noisefloor/r1/a b;$(x).txt', Buffer.from('one'), headers);
  await storage.put('noisefloor/r1/b.txt', Buffer.from('two'), { ...headers, encoding: 'br' });
  assert.deepEqual(calls.map((call) => call.program), ['terraform', 'aws', 'aws']);
  assert.deepEqual(calls[0].args, [`-chdir=${INFRA}`, 'output', '-raw', 'files_bucket']);
  const [, plain, packed] = calls;
  const file = plain.args[plain.args.indexOf('--body') + 1];
  assert.deepEqual(plain.args, [
    's3api', 'put-object', '--region', 'us-west-1', '--bucket', 'made-up-bucket', '--key', 'noisefloor/r1/a b;$(x).txt',
    '--body', file, '--if-none-match', '*', '--content-type', 'text/plain; charset=utf-8', '--cache-control', FOREVER,
  ]);
  assert.equal(plain.body, 'one');
  assert.deepEqual(packed.args.slice(-2), ['--content-encoding', 'br']);
  assert.throws(() => readFileSync(file), { code: 'ENOENT' });
});

test('the real storage lists and reads', async () => {
  let stdout = JSON.stringify({ Contents: [{ Key: 'noisefloor/r1/a.txt', Size: 3, ETag: 'x' }] });
  const { calls, exec } = commands((args) => {
    if (args[1] === 'get-object') writeFileSync(args.at(-1), 'the list');
    return args[1] === 'list-objects-v2' ? stdout : '{}';
  });
  const storage = createAwsStorage({ exec });
  assert.deepEqual(await storage.list('noisefloor/'), [{ key: 'noisefloor/r1/a.txt', size: 3 }]);
  assert.deepEqual(calls[1].args, [
    's3api', 'list-objects-v2', '--region', 'us-west-1', '--bucket', 'made-up-bucket', '--prefix', 'noisefloor/', '--output', 'json',
  ]);
  for (const empty of ['', '{"RequestCharged": null}']) {
    stdout = empty;
    assert.deepEqual(await storage.list('noisefloor/'), []);
  }
  assert.equal((await storage.get('noisefloor/r1.list.json')).toString(), 'the list');
  assert.deepEqual(calls.at(-1).args.slice(0, -1), [
    's3api', 'get-object', '--region', 'us-west-1', '--bucket', 'made-up-bucket', '--key', 'noisefloor/r1.list.json',
  ]);
});

test('a command that fails is said in its own first line', async () => {
  const exec = async () => {
    throw Object.assign(new Error('Command failed: aws s3api'), { stderr: '\nAn error occurred: access denied\nmore\n' });
  };
  await assert.rejects(createAwsStorage({ exec }).list('x/'), /^Error: terraform .*An error occurred: access denied$/);
  const { code, said } = await upload(createAwsStorage({ exec }), folder('r1', { 'a.txt': 'a' }));
  assert.equal(code, 1);
  assert.match(said, /access denied/);
  const odd = createAwsStorage({ exec: async () => ({ stdout: 'Warning: No outputs found' }) });
  await assert.rejects(odd.list('x/'), /apply accounts\/_infra/);
});

// The two commands where a put is refused although something lies under the name, as when aws sent it a
// second time after a lost answer. `head` answers head-object from the bytes that were sent.
const md5 = (content) => createHash('md5').update(content).digest('hex');
const headOf = (body) => JSON.stringify({ ContentLength: body.length, ETag: `"${md5(body)}"` });
function refusing(head = headOf, code = 'PreconditionFailed') {
  const calls = [];
  const sent = new Map();
  const exec = async (program, args) => {
    calls.push(args);
    if (program === 'terraform') return { stdout: 'made-up-bucket' };
    const key = args[args.indexOf('--key') + 1];
    if (args[1] === 'put-object') {
      sent.set(key, readFileSync(args[args.indexOf('--body') + 1]));
      const stderr = `\nAn error occurred (${code}) when calling the PutObject operation: refused\n`;
      throw Object.assign(new Error('Command failed: aws s3api'), { stderr });
    }
    return { stdout: args[1] === 'head-object' ? head(sent.get(key)) : '' };
  };
  return { calls, exec };
}
const HEADERS = { type: 'text/plain; charset=utf-8', cacheControl: FOREVER, encoding: null };

test('a put that is refused counts as stored when what lies there is what was sent', async () => {
  const { calls, exec } = refusing();
  const { code, lines } = await upload(createAwsStorage({ exec }), folder('r1', { 'a b;$(x).txt': 'paid\n'.repeat(100) }));
  assert.equal(code, 0, lines.join('\n'));
  assert.equal(lines.at(-1), 'noisefloor/r1');
  const asked = calls.filter((args) => args[1] === 'head-object');
  assert.equal(asked.length, 3);
  assert.deepEqual(asked[0], [
    's3api', 'head-object', '--region', 'us-west-1', '--bucket', 'made-up-bucket',
    '--key', 'noisefloor/r1/a b;$(x).txt', '--output', 'json',
  ]);
});

test('a refused put stays a failure when what lies there is not what was sent, or cannot be asked', async () => {
  const other = (body) => Buffer.alloc(body.length, 'x');
  const heads = {
    'other bytes of the same size': (body) => headOf(other(body)),
    'another size': (body) => JSON.stringify({ ContentLength: body.length + 1, ETag: `"${md5(body)}"` }),
    'no answer': () => { throw Object.assign(new Error('Command failed'), { stderr: 'An error occurred (403)' }); },
    'an answer that says nothing': () => '',
  };
  for (const [what, head] of Object.entries(heads)) {
    const storage = createAwsStorage({ exec: refusing(head).exec });
    await assert.rejects(storage.put('noisefloor/r1/a.txt', Buffer.from('one'), HEADERS), /\(PreconditionFailed\)/, what);
  }
});

test('a put that fails for another reason asks nothing more', async () => {
  const { calls, exec } = refusing(headOf, 'AccessDenied');
  const storage = createAwsStorage({ exec });
  await assert.rejects(storage.put('noisefloor/r1/a.txt', Buffer.from('one'), HEADERS), /\(AccessDenied\)/);
  assert.deepEqual(calls.map((args) => args[1]), ['output', 'put-object']);
});

// The command itself, with nothing on its PATH but stand-ins for aws and terraform.
function runCommand(...args) {
  const bin = scratch();
  const log = path.join(bin, 'calls');
  for (const [name, says] of [['aws', ''], ['terraform', 'made-up-bucket']]) {
    writeFileSync(path.join(bin, name), `#!${process.execPath}
require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(['${name}', ...process.argv.slice(2)]) + '\\n');
process.stdout.write('${says}');
`);
    chmodSync(path.join(bin, name), 0o755);
  }
  return new Promise((resolve) => {
    execFile(process.execPath, [TOOL, ...args], { env: { PATH: bin, TMPDIR: tmpdir() } }, (error, stdout) => {
      let calls = [];
      try {
        calls = readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      } catch {
        // Nothing was asked.
      }
      resolve({ code: error?.code ?? 0, lines: stdout.trim().split('\n'), calls });
    });
  });
}

test('the command uploads through the installed aws, and says how it is used', async () => {
  const bare = await runCommand();
  assert.equal(bare.code, 1);
  assert.match(bare.lines[0], USAGE);
  assert.deepEqual(bare.calls, []);
  const { code, lines, calls } = await runCommand('upload', 'sample', folder('r0', { 'a@2.txt': 'a' }), '--copy', 'test');
  assert.equal(code, 0, lines.join('\n'));
  assert.equal(lines.at(-1), 'sample/r0');
  assert.deepEqual(calls.map((call) => call.slice(0, 3)), [
    ['terraform', `-chdir=${INFRA}`, 'output'], ['aws', 's3api', 'list-objects-v2'],
    ['aws', 's3api', 'put-object'], ['aws', 's3api', 'put-object'], ['aws', 's3api', 'put-object'],
  ]);
});
