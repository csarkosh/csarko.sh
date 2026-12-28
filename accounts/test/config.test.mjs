// What the service reads from its environment, and what goes into its image.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../src/config.mjs';
import { copyOf } from '../copies.mjs';

const cloud = { GOOGLE_CLOUD_PROJECT: 'a-project', FIRESTORE_DATABASE: 'a-database' };

test('the settings, and what is taken when they are absent', () => {
  assert.deepEqual(readConfig({ COPY: 'local' }), {
    copy: copyOf('local'), port: 8080, project: null, database: null, keys: {},
    files: { origin: null, keyId: null }, mail: null, snapshotCaller: null, selfUrl: null,
  });
  assert.deepEqual(readConfig({
    COPY: 'live', PORT: '9000', ...cloud, KEYS: '{"a":"b"}', FILES_ORIGIN: 'https://files.example',
    FILES_KEY_ID: 'k1', SNAPSHOT_CALLER: 'caller', SELF_URL: 'https://self.example', K_SERVICE: 'accounts',
  }), {
    copy: copyOf('live'), port: 9000, project: 'a-project', database: 'a-database', keys: { a: 'b' },
    files: { origin: 'https://files.example', keyId: 'k1' }, mail: null, snapshotCaller: 'caller',
    selfUrl: 'https://self.example',
  });
});

test('mail is all six of its settings, or none, and then the copy has no codes', () => {
  const env = {
    MAIL_ROLE: 'a-role', MAIL_AUDIENCE: 'https://accounts.example/mail', MAIL_FROM: 'csarko.sh <codes@code.example>',
    MAIL_SET: 'a-set', MAIL_KNOWN: 'known', MAIL_OTHER: 'other',
  };
  assert.deepEqual(readConfig({ COPY: 'live', ...cloud, ...env }).mail, {
    role: 'a-role', audience: 'https://accounts.example/mail', from: 'csarko.sh <codes@code.example>',
    set: 'a-set', known: 'known', other: 'other',
  });
  for (const name of Object.keys(env)) {
    for (const value of [undefined, '']) {
      assert.equal(readConfig({ COPY: 'live', ...cloud, ...env, [name]: value }).mail, null, name);
    }
  }
});

test('COPY missing or unknown throws', () => {
  assert.throws(() => readConfig({}), /COPY/);
  assert.throws(() => readConfig({ COPY: '' }), /COPY/);
  assert.throws(() => readConfig({ COPY: 'prod', ...cloud }), RangeError);
});

test('the local copy, with its stand-in sign-in, does not start on Cloud Run', () => {
  assert.throws(() => readConfig({ COPY: 'local', K_SERVICE: 'accounts' }), /local/);
});

test('live and test name the setting that is missing', () => {
  for (const COPY of ['live', 'test']) {
    for (const name of ['GOOGLE_CLOUD_PROJECT', 'FIRESTORE_DATABASE']) {
      for (const value of [undefined, '']) {
        assert.throws(() => readConfig({ COPY, ...cloud, [name]: value }), new RegExp(name));
      }
    }
  }
});

test('KEYS may be empty, and is never quoted when it is wrong', () => {
  for (const KEYS of [undefined, '', 'unset', 'unset\n']) assert.deepEqual(readConfig({ COPY: 'local', KEYS }).keys, {});
  for (const KEYS of ['hush{', '{"a":"hush"', '"hush"', '["hush"]', 'null', '7']) {
    assert.throws(() => readConfig({ COPY: 'local', KEYS }), (error) => {
      assert.match(error.message, /KEYS/);
      assert.doesNotMatch(`${error.stack} ${error.cause}`, /hush/);
      return true;
    }, KEYS);
  }
});

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (name) => readFileSync(path.join(root, name), 'utf8');

// Every file the service's code asks for by a relative path, followed from file to file.
function imported() {
  const found = new Set(readdirSync(path.join(root, 'src'), { recursive: true })
    .filter((name) => name.endsWith('.mjs')).map((name) => path.join('src', name)));
  for (const file of found) {
    for (const [, specifier] of read(file).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      found.add(path.join(path.dirname(file), specifier));
    }
  }
  return [...found];
}

test('the image gets every file the code imports', () => {
  const copies = read('Dockerfile').split('\n').filter((line) => line.startsWith('COPY '))
    .map((line) => line.split(/\s+/).slice(1))
    .map((words) => ({ sources: words.slice(0, -1), dest: words.at(-1) }));
  const lands = (file) => copies.some(({ sources, dest }) => sources.some((source) => {
    if (file === source) return path.join(dest, dest.endsWith('/') ? path.basename(source) : '') === file;
    return file.startsWith(`${source}/`) && path.join(dest, file.slice(source.length + 1)) === file;
  }));
  const files = imported();
  assert.ok(files.includes('copies.mjs'), 'the scan finds the imports');
  for (const file of [...files, 'package.json', 'package-lock.json']) assert.ok(lands(file), `${file} is not copied`);
});

test('the image runs as a user that is not root', () => {
  const lines = read('Dockerfile').split('\n');
  const last = lines.findLastIndex((line) => /^\s*USER\s/i.test(line));
  assert.equal(lines[last], 'USER node');
  assert.ok(last < lines.findIndex((line) => line.startsWith('CMD ')), 'before CMD');
});

// git reads .gcloudignore's rules the way gcloud does, so it is asked in a folder of its own.
const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-upload-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

test('the upload has what the image is built from, and nothing else', () => {
  const wanted = [...imported(), 'Dockerfile', 'package.json', 'package-lock.json'];
  const others = ['CONTRACT.md', 'test/a.test.mjs', 'script/standin.js', 'public/index.html', 'node_modules/jose/index.js',
    '_infra/main.tf', '.env', 'keys.json', 'public/src/a.mjs', 'test/package.json'];
  for (const file of [...wanted, ...others]) {
    mkdirSync(path.join(scratch, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(scratch, file), '');
  }
  writeFileSync(path.join(scratch, '.gitignore'), read('.gcloudignore'));
  const git = (...args) => execFileSync('git', ['-C', scratch, '-c', 'core.excludesFile=/dev/null', ...args], { encoding: 'utf8' });
  git('init', '--quiet');
  const uploaded = git('ls-files', '--others', '--exclude-standard').split('\n').filter((file) => file && file !== '.gitignore');
  assert.deepEqual(uploaded.sort(), wanted.sort());
});
