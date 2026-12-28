// keys.sh, run in a real terminal with a stand-in gcloud: what is typed, and the files' private key, is
// never on the screen, in an argument or in a program's settings, only the fields asked for change, and
// no older version goes before the service has been told of the new one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createShell } from './shell.mjs';

const KEYS = fileURLToPath(new URL('../tools/keys.sh', import.meta.url));
const TERMINAL = fileURLToPath(new URL('./fakes/terminal.py', import.meta.url));
const run = promisify(execFile);

const TYPED = {
  id: '123-made-up.apps.googleusercontent.com',
  secret: 'GOCSPX-made-up-for-the-test',
};
// Put together from parts, so that nothing here is taken for a real key.
const made = (...parts) => parts.join('_');
const STRIPE = { key: made('rk', 'test', 'made-up-for-the-test'), hook: made('whsec', 'made-up-for-the-test') };
const LIVE_KEY = made('rk', 'live', 'made-up-for-the-test');
const STORED = {
  google: { id: '456-kept.apps.googleusercontent.com', secret: 'GOCSPX-kept-from-before' },
  apple: { id: 'sh.csarko.accounts.test' },
  stripe: { key: made('rk', 'test', 'kept-from-before'), hook: made('whsec', 'kept-from-before') },
  files: { key: 'another-one', id: 'k1' },
};
const QUESTIONS = ['Google client ID (', 'Google client secret (', 'Stripe restricted key (', 'Stripe message secret ('];
const EVERY = [TYPED.id, TYPED.secret, STRIPE.key, STRIPE.hook];
const KEPT = [STORED.google.id, STORED.google.secret, STORED.stripe.key, STORED.stripe.hook, STORED.files.key];

// Each answer is typed once its question is on the screen. A line is ended with Enter, and a question
// with no answer here gets Enter alone.
const answering = (...typed) => QUESTIONS.map((question, i) => [question, `${typed[i] ?? ''}\r`]);

async function keys(shell, steps, { argv = [KEYS, 'test'], env } = {}) {
  const spec = { argv: ['/bin/bash', ...argv], env: { ...shell.env, ...env }, steps };
  const { stdout } = await run('python3', [TERMINAL, JSON.stringify(spec)], { timeout: 130_000 });
  return JSON.parse(stdout);
}

function shellFor(t, answers) {
  const shell = createShell(answers);
  t.after(() => shell.remove());
  return shell;
}

const gclouds = (shell) => shell.calls().filter((call) => call.name === 'gcloud');
const steps = (shell) => gclouds(shell).map(({ args }) => args.slice(0, 3).join(' '));
const added = (shell) => gclouds(shell).find((call) => call.args[2] === 'add');
const CHANGES = /secrets versions (add|destroy)|run services update/;
// Which version is newest is asked before the read, and again before anything is added.
const READS = ['secrets versions describe', 'secrets versions access'];
const STORES = ['secrets versions describe', 'secrets versions add', 'run services update',
  'secrets versions list', 'secrets versions destroy'];
const changed = (shell) => steps(shell).filter((step) => CHANGES.test(step));

function assertNowhere(shell, screen, values) {
  const calls = shell.calls();
  for (const value of values) {
    assert.ok(!screen.includes(value), `on the screen: ${value}`);
    for (const { name, args, env } of calls) {
      assert.ok(!args.join(' ').includes(value), `in an argument of ${name}: ${value}`);
      assert.ok(!JSON.stringify(env).includes(value), `in the settings of ${name}: ${value}`);
    }
  }
}

test('the first keys: stored from a pipe, then the service is told, then the older version goes', async (t) => {
  const shell = shellFor(t);
  const { screen, code } = await keys(shell, answering(...EVERY));
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, EVERY);

  assert.deepEqual(JSON.parse(added(shell).input), { google: { id: TYPED.id, secret: TYPED.secret }, stripe: STRIPE });
  assert.deepEqual(added(shell).args.slice(0, 4), ['secrets', 'versions', 'add', 'stand-in-keys-test']);
  assert.ok(added(shell).args.includes('--data-file=-'));
  assert.ok(added(shell).args.includes('--project=stand-in-project'));
  assert.deepEqual(steps(shell), [...READS, ...STORES]);
  // The document is read by the number that was asked for, so that the two agree.
  assert.deepEqual(gclouds(shell)[1].args.slice(0, 4), ['secrets', 'versions', 'access', '1']);
  const [update] = gclouds(shell).filter((call) => call.args[0] === 'run');
  assert.deepEqual(update.args, ['run', 'services', 'update', 'stand-in-service-test', '--region=stand-in-region',
    '--project=stand-in-project', '--update-labels=keys=v2', '--quiet']);
  assert.deepEqual(gclouds(shell).at(-1).args, ['secrets', 'versions', 'destroy', '1',
    '--secret=stand-in-keys-test', '--project=stand-in-project', '--quiet']);
  assert.equal(screen.match(/none stored yet/g).length, 4);
  assert.match(screen, /Google: ready\.\s+Stripe: ready\./);
});

test('Google\'s two questions are asked and then Stripe\'s two, and no other', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED) });
  const { screen, code } = await keys(shell, answering());
  assert.equal(code, 0, screen);
  assert.deepEqual([...screen.matchAll(/([A-Za-z][A-Za-z ]*) \((?:one is|none) stored/g)].map(([, name]) => name),
    ['Google client ID', 'Google client secret', 'Stripe restricted key', 'Stripe message secret']);
  assert.doesNotMatch(screen, /apple/i);
  // What is stored counts when nothing is typed.
  assert.deepEqual(changed(shell), []);
  assert.match(screen, /Google: ready\.\s+Stripe: ready\./);
});

test('every version but the new one goes, except those already destroyed', async (t) => {
  const shell = shellFor(t, { latest: '3', added: '4', versions: '4\tENABLED\n3\tDISABLED\n2\tDESTROYED\n1\tENABLED\n' });
  const { code, screen } = await keys(shell, answering(TYPED.id, TYPED.secret));
  assert.equal(code, 0, screen);
  assert.deepEqual(gclouds(shell).filter((call) => call.args[2] === 'destroy').map((call) => call.args[3]), ['3', '1']);
  assert.match(screen, /Stored as version 4,/);
});

test('only what was typed changes, and every field that was not asked for stays', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED) });
  const { screen, code } = await keys(shell, answering('', TYPED.secret, '', STRIPE.hook));
  assert.equal(code, 0, screen);
  assert.deepEqual(JSON.parse(added(shell).input), {
    ...STORED,
    google: { id: STORED.google.id, secret: TYPED.secret },
    stripe: { key: STORED.stripe.key, hook: STRIPE.hook },
  });
  assertNowhere(shell, screen, [TYPED.secret, STRIPE.hook, ...KEPT]);
  assert.equal(screen.match(/one is stored/g).length, 4);
});

// A stored entry that nothing asks for, whatever it holds, is left as it is.
test('an entry for Apple that is stored is not looked at', async (t) => {
  const shell = shellFor(t, { stored: '{"apple":7}' });
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret));
  assert.equal(code, 0, screen);
  assert.deepEqual(JSON.parse(added(shell).input), { apple: 7, google: { id: TYPED.id, secret: TYPED.secret } });
});

test('Enter at every question writes nothing, and says what is missing', async (t) => {
  const shell = shellFor(t);
  const { screen, code } = await keys(shell, answering());
  assert.equal(code, 0, screen);
  assert.deepEqual(changed(shell), []);
  assert.match(screen, /Google: the client ID and the client secret are missing, so the button stays off\./);
  assert.match(screen, /Stripe: the restricted key and the message secret are missing, so nothing can be sold\./);
});

test('a Google half that is missing is named', async (t) => {
  const shell = shellFor(t);
  const { screen, code } = await keys(shell, answering(TYPED.id, ''));
  assert.equal(code, 0, screen);
  assert.match(screen, /Google: the client secret is missing, so the button stays off\./);
  assert.deepEqual(JSON.parse(added(shell).input), { google: { id: TYPED.id } });
});

test('a Stripe half that is missing is named', async (t) => {
  for (const [typed, stored, message] of [
    [['', '', STRIPE.key], { key: STRIPE.key }, /Stripe: the message secret is missing, so nothing can be sold\./],
    [['', '', '', STRIPE.hook], { hook: STRIPE.hook }, /Stripe: the restricted key is missing, so nothing can be sold\./],
  ]) {
    const shell = shellFor(t);
    const { screen, code } = await keys(shell, answering(...typed));
    assert.equal(code, 0, screen);
    assert.match(screen, message);
    assert.deepEqual(JSON.parse(added(shell).input), { stripe: stored });
  }
});

test('a value that does not fit is refused without being repeated, and nothing is stored', async (t) => {
  const cases = [
    ['test', ['not-an-id.example.com'], /Google client ID.*ends in \.apps\.googleusercontent\.com/],
    ['test', ['', 'pasted-wrong-thing'], /Google client secret.*starts with GOCSPX-/],
    ['live', ['', 'GOCSPX-two GOCSPX-pasted'], /Google client secret.*starts with GOCSPX-/],
    // Nothing shows while a value is pasted, so it is easily pasted twice.
    ['live', ['123-made-up.apps.googleusercontent.com'.repeat(2)], /Google client ID.*is there only once/],
    ['live', ['', 'GOCSPX-made-up'.repeat(2)], /Google client secret.*is there only once/],
    ['test', ['', '', LIVE_KEY], /Stripe restricted key.*starts with rk_test_/],
    ['live', ['', '', STRIPE.key], /Stripe restricted key.*starts with rk_live_/],
    ['test', ['', '', made('sk', 'test', 'made-up')], /Stripe restricted key.*starts with rk_test_/],
    ['test', ['', '', STRIPE.key.repeat(2)], /Stripe restricted key.*is there only once/],
    ['live', ['', '', `${LIVE_KEY} and-more`], /Stripe restricted key.*has no spaces/],
    ['test', ['', '', '', 'pasted-wrong-thing'], /Stripe message secret.*starts with whsec_/],
    ['test', ['', '', '', STRIPE.hook.repeat(2)], /Stripe message secret.*is there only once/],
    ['live', ['', '', '', `${STRIPE.hook} and-more`], /Stripe message secret.*has no spaces/],
  ];
  for (const [copy, typed, message] of cases) {
    const shell = shellFor(t);
    const { screen, code } = await keys(shell, answering(...typed), { argv: [KEYS, copy] });
    assert.equal(code, 1, screen);
    assert.match(screen, message);
    assert.deepEqual(changed(shell), []);
    assert.ok(!screen.includes(typed.at(-1)), typed.at(-1));
  }
});

test('the live copy takes its own names', async (t) => {
  const shell = shellFor(t);
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret, LIVE_KEY), { argv: [KEYS, 'live'] });
  assert.equal(code, 0, screen);
  assert.equal(added(shell).args[3], 'stand-in-keys-live');
  assert.equal(JSON.parse(added(shell).input).stripe.key, LIVE_KEY);
  assert.ok(gclouds(shell).some((call) => call.args[3] === 'stand-in-service-live'));
});

test('when the service cannot be told, the older version is kept', async (t) => {
  const shell = shellFor(t, { fail: ['gcloud run services update'] });
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret));
  assert.equal(code, 1, screen);
  assert.deepEqual(changed(shell), ['secrets versions add', 'run services update']);
  assert.match(screen, /new keys are stored/);
  assert.match(screen, /older version was kept/);
  assert.match(screen, /gcloud run services update stand-in-service-test .*--update-labels=keys=v2/);
  assertNowhere(shell, screen, [TYPED.id, TYPED.secret]);
});

test('when the new version cannot be added, the service is left alone', async (t) => {
  const shell = shellFor(t, { fail: ['gcloud secrets versions add'] });
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret));
  assert.equal(code, 1, screen);
  assert.deepEqual(changed(shell), ['secrets versions add']);
  // gcloud can fail after the version was made.
  assert.match(screen, /the new keys may be stored or not/);
  assert.match(screen, /gcloud secrets versions list stand-in-keys-test /);
  assert.match(screen, /run accounts\/tools\/keys\.sh test and type the keys again/);
});

test('when what is stored cannot be read, it says how to enable a version that is disabled', async (t) => {
  const shell = shellFor(t, { fail: ['gcloud secrets versions access'] });
  const { screen, code } = await keys(shell, []);
  assert.equal(code, 1, screen);
  assert.match(screen, /gcloud secrets versions enable 1 --secret=stand-in-keys-test --project=stand-in-project/);
  assert.deepEqual(changed(shell), []);
});

test('a stored value that is neither the document nor unset stops it before it asks', async (t) => {
  const wrong = ['hush{', '"hush"', '["hush"]', '{"google":"hush"}', '{"google":7}', '{"stripe":"hush"}', '{"files":7}'];
  for (const stored of wrong) {
    const shell = shellFor(t, { stored });
    const { screen, code } = await keys(shell, []);
    assert.equal(code, 1, stored);
    assert.ok(!screen.includes('hush'), screen);
    assert.ok(!screen.includes(QUESTIONS[0]), screen);
    assert.match(screen, /Nothing was changed/);
    // The warning comes before the command that empties it.
    assert.match(screen, /drops every key it holds[\s\S]*printf unset \| gcloud secrets versions add stand-in-keys-test /);
    assert.deepEqual(changed(shell), []);
  }
});

test('when node fails for another reason, it says to run it again and nothing of emptying', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED), fail: ['node'] });
  const { screen, code } = await keys(shell, []);
  assert.equal(code, 1, screen);
  assert.match(screen, /run this again.*Nothing was changed/);
  assert.doesNotMatch(screen, /unset|versions add|drops every key/);
  assert.ok(!screen.includes(QUESTIONS[0]), screen);
  assert.deepEqual(changed(shell), []);
});

test('bash -x shows no value', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED) });
  const { screen, code } = await keys(shell, answering(...EVERY), { argv: ['-x', KEYS, 'test'] });
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, [...EVERY, ...KEPT]);
});

test('names that are already in the environment do not carry a value out', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED) });
  const env = { google_id: '1', google_secret: '1', stripe_key: '1', stripe_hook: '1', stored: '1', document: '1' };
  const { screen, code } = await keys(shell, answering(...EVERY), { argv: ['-a', KEYS, 'test'], env });
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, [...EVERY, ...KEPT]);
});

test('what is typed before its question is asked is not shown either', async (t) => {
  const shell = shellFor(t, { slow: 700 });
  const early = [['Reading', EVERY.map((each) => `${each}\r`).join('')]];
  const { screen, code } = await keys(shell, early);
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, EVERY);
  assert.equal(JSON.parse(added(shell).input).google.secret, TYPED.secret);
  assert.equal(JSON.parse(added(shell).input).stripe.hook, STRIPE.hook);
});

test('the terminal echoes again afterwards, also after a refusal', async (t) => {
  for (const typed of [['', ''], ['wrong']]) {
    const shell = shellFor(t);
    // stty is run again after the script, in the same terminal.
    const argv = ['-c', '/bin/bash "$1" test; stty -a', 'bash', KEYS];
    const { screen } = await keys(shell, answering(...typed), { argv });
    assert.match(screen, typed.length === 1 ? /type the Google client ID again/ : /Nothing was typed/);
    assert.match(screen, /\secho\s/);
    assert.doesNotMatch(screen, /\s-echo\s/);
  }
});

// keys.sh, then what the owner's shell would do after it: read what is waiting in the same terminal.
const thenRead = (...words) => ['-c', '/bin/bash "$@"; echo "ended with $?"; printf "next> "; IFS= read -r -t 5 rest; echo "left: [$rest]"; stty -a', 'bash', ...words];

function assertGivenBack(screen) {
  assert.match(screen, /\secho\s/);
  assert.doesNotMatch(screen, /\s-echo\s/);
  assert.match(screen, /\sicanon\s/);
  assert.doesNotMatch(screen, /-icanon/);
}

test('what was typed ahead never reaches the shell after it, whatever ends the script', async (t) => {
  const ahead = 'GOCSPX-made-up-typed-ahead';
  const all = answering(TYPED.id, TYPED.secret, STRIPE.key, `${STRIPE.hook}\r${ahead}`);
  for (const [what, answers, typed, status] of [
    ['a refusal, a whole line behind it', {}, [[QUESTIONS[0], `wrong\r${ahead}\r`]], 1],
    ['a refusal, half a line behind it', {}, [[QUESTIONS[0], `wrong\r${ahead}`]], 1],
    ['a failure before any question', { fail: ['gcloud secrets versions access'] }, [['Reading', `${ahead}\r`]], 1],
    ['Ctrl+C', {}, [[QUESTIONS[0], `\x03${ahead}\r`]], 130],
    ['a run that went well', {}, all, 0],
    // That loop reads the list of versions, not the terminal.
    ['a failure inside the loop over the older versions', { fail: ['gcloud secrets versions destroy'] }, all, 1],
  ]) {
    const shell = shellFor(t, answers);
    const { screen } = await keys(shell, [...typed, ['next> ', '\r']], { argv: thenRead(KEYS, 'test') });
    assert.match(screen, new RegExp(`ended with ${status}\\b`), `${what}\n${screen}`);
    assert.match(screen, /left: \[\]/, `${what}\n${screen}`);
    assert.ok(!screen.includes(ahead), `${what}\n${screen}`);
    assertGivenBack(screen);
  }
});

test('when what was typed ahead cannot be dropped, the script still ends as it did', async (t) => {
  for (const [typed, status] of [[['', ''], 0], [['wrong'], 1]]) {
    const shell = shellFor(t);
    // Not written through the link, which leads to the system's own cat.
    rmSync(path.join(shell.env.PATH, 'cat'));
    writeFileSync(path.join(shell.env.PATH, 'cat'), '#!/bin/sh\nexit 7\n', { mode: 0o755 });
    const argv = ['-c', '/bin/bash "$1" test; echo "ended with $?"; stty -a', 'bash', KEYS];
    const { screen } = await keys(shell, answering(...typed), { argv });
    assert.match(screen, new RegExp(`ended with ${status}\\b`), screen);
    assertGivenBack(screen);
  }
});

test('Ctrl+C at a question changes nothing and gives the echo back', async (t) => {
  const shell = shellFor(t);
  const argv = ['-c', '/bin/bash "$1" test; echo "ended with $?"; stty -a', 'bash', KEYS];
  const { screen } = await keys(shell, [[QUESTIONS[0], '\x03']], { argv });
  assert.match(screen, /ended with 130/);
  assert.match(screen, /\secho\s/);
  assert.doesNotMatch(screen, /\s-echo\s/);
  assert.deepEqual(changed(shell), []);
});

test('a pipe as input is refused before anything is called', (t) => {
  const shell = shellFor(t);
  const { status, stderr } = spawnSync('/bin/bash', [KEYS, 'test'], {
    env: shell.env, input: `${TYPED.id}\n${TYPED.secret}\n`, encoding: 'utf8',
  });
  assert.equal(status, 1);
  assert.match(stderr, /terminal/);
  assert.ok(!stderr.includes(TYPED.secret));
  assert.deepEqual(shell.calls(), []);
});

test('no copy, a wrong one and an extra word are refused before anything is called', async (t) => {
  for (const args of [[], ['local'], ['prod'], ['test', 'live']]) {
    const shell = shellFor(t);
    const { screen, code } = await keys(shell, [], { argv: [KEYS, ...args] });
    assert.equal(code, 1, args.join(' '));
    assert.match(screen, /keys\.sh test/);
    assert.deepEqual(shell.calls(), []);
  }
});

// The `files` forms write a public key beside the Terraform, so they run on a copy of the script in a
// tree of its own.
function tree(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'accounts-keys-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'accounts', 'tools'), { recursive: true });
  mkdirSync(path.join(root, 'accounts', '_infra'));
  const script = path.join(root, 'accounts', 'tools', 'keys.sh');
  copyFileSync(KEYS, script);
  return { root, script, pub: (copy) => path.join(root, 'accounts', '_infra', `files-${copy}.pub.pem`) };
}

const pair = () => generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const publicOf = (key) => createPublicKey(createPrivateKey(key)).export({ type: 'spki', format: 'pem' });
// The lines of a private key that say what it is.
const inside = (pem) => pem.split('\n').filter((line) => line && !line.startsWith('-----'));
const storedKey = (shell) => JSON.parse(added(shell).input).files.key;
const lastLine = (screen) => screen.trimEnd().split(/\r?\n/).at(-1);
const APPLY = /Paid files open again only once accounts\/_infra is applied with the new public half\./;

// The private half stays in pipes: not on the screen, not in an argument or a setting, not in a file.
// The stand-in's own two files are where it keeps what gcloud holds and was given.
function assertPrivate(shell, screen, root, ...pems) {
  const lines = pems.flatMap(inside);
  assert.ok(lines.length > 20);
  assertNowhere(shell, screen, [...lines, 'PRIVATE KEY']);
  for (const folder of [root, shell.env.HOME]) {
    for (const each of readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!each.isFile() || ['calls.jsonl', 'answers.json'].includes(each.name)) continue;
      const text = readFileSync(path.join(each.parentPath, each.name), 'latin1');
      for (const line of lines) assert.ok(!text.includes(line), `in the file ${each.name}`);
    }
  }
}

test('files asks nothing: it makes an RSA 2048 pair, stores the private half and writes the public half', async (t) => {
  const shell = shellFor(t);
  const { root, script, pub } = tree(t);
  const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test'] });
  assert.equal(code, 0, screen);
  for (const question of QUESTIONS) assert.ok(!screen.includes(question), screen);

  const key = storedKey(shell);
  assert.deepEqual(JSON.parse(added(shell).input), { files: { key } });
  assert.match(key, /^-----BEGIN PRIVATE KEY-----\n/);
  assert.equal(createPrivateKey(key).asymmetricKeyType, 'rsa');
  assert.equal(createPrivateKey(key).asymmetricKeyDetails.modulusLength, 2048);
  assert.equal(readFileSync(pub('test'), 'utf8'), publicOf(key));
  assertPrivate(shell, screen, root, key);

  assert.ok(added(shell).args.includes('--data-file=-'));
  assert.deepEqual(steps(shell), [...READS, ...STORES]);
  assert.match(screen, /Stored as version 2, and stand-in-service-test now reads it\./);
  assert.equal(lastLine(screen), 'Commit accounts/_infra/files-test.pub.pem.');
  assert.doesNotMatch(screen, /Google:|Stripe:|open again/);
});

test('files keeps every field it does not ask for', async (t) => {
  const stored = { ...STORED, files: { id: 'k1' } };
  const shell = shellFor(t, { stored: JSON.stringify(stored) });
  const { root, script } = tree(t);
  const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test'] });
  assert.equal(code, 0, screen);
  assert.deepEqual(JSON.parse(added(shell).input), { ...stored, files: { id: 'k1', key: storedKey(shell) } });
  assertNowhere(shell, screen, KEPT.slice(0, -1));
  assertPrivate(shell, screen, root, storedKey(shell));
});

test('a files key that is stored is kept: nothing is stored, and its public half is written', async (t) => {
  const { privateKey, publicKey } = pair();
  const shell = shellFor(t, { stored: JSON.stringify({ ...STORED, files: { key: privateKey } }) });
  const { root, script, pub } = tree(t);
  writeFileSync(pub('test'), 'from before\n');
  const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test'] });
  assert.equal(code, 0, screen);
  assert.deepEqual(changed(shell), []);
  assert.equal(readFileSync(pub('test'), 'utf8'), publicKey);
  assert.match(screen, /stored already.*kept.*nothing was stored/);
  assert.equal(lastLine(screen), 'Commit accounts/_infra/files-test.pub.pem.');
  assert.doesNotMatch(screen, /open again/);
  assertPrivate(shell, screen, root, privateKey);
});

test('files with new makes another pair, and says when paid files open again', async (t) => {
  const { privateKey } = pair();
  const stored = { ...STORED, files: { key: privateKey, id: 'k1' } };
  const shell = shellFor(t, { stored: JSON.stringify(stored) });
  const { root, script, pub } = tree(t);
  const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test', 'new'] });
  assert.equal(code, 0, screen);
  const key = storedKey(shell);
  assert.notEqual(key, privateKey);
  assert.deepEqual(JSON.parse(added(shell).input), { ...stored, files: { key, id: 'k1' } });
  assert.equal(readFileSync(pub('test'), 'utf8'), publicOf(key));
  assert.match(screen, APPLY);
  assert.equal(lastLine(screen), 'Commit accounts/_infra/files-test.pub.pem.');
  assertPrivate(shell, screen, root, privateKey, key);
});

test('files live takes its own names', async (t) => {
  const shell = shellFor(t);
  const { script, pub } = tree(t);
  const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'live'] });
  assert.equal(code, 0, screen);
  assert.equal(added(shell).args[3], 'stand-in-keys-live');
  assert.ok(gclouds(shell).some((call) => call.args[3] === 'stand-in-service-live'));
  assert.equal(readFileSync(pub('live'), 'utf8'), publicOf(storedKey(shell)));
  assert.ok(!existsSync(pub('test')));
  assert.equal(lastLine(screen), 'Commit accounts/_infra/files-live.pub.pem.');
});

test('the public half is not written when the new version cannot be added', async (t) => {
  for (const words of [['files', 'test'], ['files', 'test', 'new']]) {
    const shell = shellFor(t, { fail: ['gcloud secrets versions add'] });
    const { script, pub } = tree(t);
    const { screen, code } = await keys(shell, [], { argv: [script, ...words] });
    assert.equal(code, 1, screen);
    assert.match(screen, /may be stored or not/);
    // With `new` in both forms: without it a key that did get stored is kept, and the service not told.
    assert.ok(screen.includes('run accounts/tools/keys.sh files test new.'), screen);
    assert.ok(!existsSync(pub('test')), screen);
    assert.deepEqual(changed(shell), ['secrets versions add']);
  }
});

test('when a step after the new version fails, it says which command writes the public half', async (t) => {
  for (const [step, message] of [
    ['gcloud run services update', /gcloud run services update stand-in-service-test /],
    ['gcloud secrets versions list', /could not be listed/],
    ['gcloud secrets versions destroy', /gcloud secrets versions destroy 1 /],
  ]) {
    for (const extra of [[], ['new']]) {
      const shell = shellFor(t, { fail: [step] });
      const { root, script, pub } = tree(t);
      const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test', ...extra] });
      assert.equal(code, 1, screen);
      assert.match(screen, message);
      assert.match(screen, /run accounts\/tools\/keys\.sh files test, which writes the public half/);
      if (extra.length) assert.match(screen, APPLY);
      else assert.doesNotMatch(screen, /open again/);
      assert.ok(!existsSync(pub('test')), screen);
      assertPrivate(shell, screen, root, storedKey(shell));
    }
  }
});

test('when the public half cannot be written, it says that running files again writes it', async (t) => {
  const { privateKey } = pair();
  for (const [answers, extra] of [[{}, []], [{}, ['new']], [{ stored: JSON.stringify({ files: { key: privateKey } }) }, []]]) {
    const shell = shellFor(t, answers);
    const { script, pub } = tree(t);
    mkdirSync(pub('test'));
    const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test', ...extra] });
    assert.equal(code, 1, screen);
    assert.match(screen, /files-test\.pub\.pem could not be written/);
    assert.match(screen, /run accounts\/tools\/keys\.sh files test again/);
    assert.doesNotMatch(screen, /Commit /);
  }
});

test('a stored files key that cannot be read is not shown, and new takes its place', async (t) => {
  const stored = JSON.stringify({ files: { key: 'hush-not-a-key' } });
  const shell = shellFor(t, { stored });
  const { script, pub } = tree(t);
  const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test'] });
  assert.equal(code, 1, screen);
  assert.ok(!screen.includes('hush'), screen);
  assert.match(screen, /keys\.sh files test new.*Nothing was changed/);
  assert.deepEqual(changed(shell), []);
  assert.ok(!existsSync(pub('test')));

  const again = shellFor(t, { stored });
  const made = await keys(again, [], { argv: [script, 'files', 'test', 'new'] });
  assert.equal(made.code, 0, made.screen);
  assert.equal(readFileSync(pub('test'), 'utf8'), publicOf(storedKey(again)));
});

test('files stops at a stored value that is neither the document nor unset', async (t) => {
  for (const stored of ['hush{', '{"files":"hush"}', '{"google":7}']) {
    const shell = shellFor(t, { stored });
    const { script, pub } = tree(t);
    const { screen, code } = await keys(shell, [], { argv: [script, 'files', 'test', 'new'] });
    assert.equal(code, 1, stored);
    assert.ok(!screen.includes('hush'), screen);
    assert.match(screen, /Nothing was changed/);
    assert.deepEqual(changed(shell), []);
    assert.ok(!existsSync(pub('test')));
  }
});

test('bash -x and bash -a carry no files key out', async (t) => {
  for (const flag of ['-x', '-a']) {
    for (const extra of [[], ['new']]) {
      const { privateKey } = pair();
      const shell = shellFor(t, { stored: JSON.stringify({ ...STORED, files: { key: privateKey } }) });
      const { root, script } = tree(t);
      const env = { stored: '1', document: '1' };
      const { screen, code } = await keys(shell, [], { argv: [flag, script, 'files', 'test', ...extra], env });
      assert.equal(code, 0, screen);
      assertPrivate(shell, screen, root, privateKey, ...(extra.length ? [storedKey(shell)] : []));
      assertNowhere(shell, screen, KEPT.slice(0, -1));
    }
  }
});

test('files gives the terminal back and leaves nothing typed for the shell, also after Ctrl+C', async (t) => {
  const ahead = 'made-up-typed-ahead';
  for (const [what, answers, typed, status] of [
    ['a run that went well', { slow: 700 }, `${ahead}\r`, 0],
    ['a failure', { slow: 700, fail: ['gcloud secrets versions add'] }, `${ahead}\r`, 1],
    ['Ctrl+C', { slow: 3000 }, `\x03${ahead}\r`, 130],
  ]) {
    const shell = shellFor(t, answers);
    const { script, pub } = tree(t);
    const { screen } = await keys(shell, [['Reading', typed], ['next> ', '\r']], { argv: thenRead(script, 'files', 'test') });
    assert.match(screen, new RegExp(`ended with ${status}\\b`), `${what}\n${screen}`);
    assert.match(screen, /left: \[\]/, `${what}\n${screen}`);
    assert.ok(!screen.includes(ahead), `${what}\n${screen}`);
    assertGivenBack(screen);
    if (status === 130) {
      assert.deepEqual(changed(shell), []);
      assert.ok(!existsSync(pub('test')));
    }
  }
});

test('files refuses a pipe as input, and a wrong word, before anything is called', async (t) => {
  const { script, pub } = tree(t);
  for (const words of [['files', 'test'], ['files', 'live', 'new']]) {
    const shell = shellFor(t);
    const { status, stderr } = spawnSync('/bin/bash', [script, ...words], { env: shell.env, input: '\n', encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stderr, /terminal/);
    assert.deepEqual(shell.calls(), []);
  }
  for (const words of [['files'], ['files', 'local'], ['files', 'new'], ['files', 'new', 'test'], ['files', 'test', 'old'],
    ['files', 'test', 'new', 'new'], ['test', 'new'], ['test', 'files']]) {
    const shell = shellFor(t);
    const { screen, code } = await keys(shell, [], { argv: [script, ...words] });
    assert.equal(code, 1, words.join(' '));
    assert.match(screen, /keys\.sh files test/);
    assert.deepEqual(shell.calls(), []);
  }
  assert.ok(!existsSync(pub('test')) && !existsSync(pub('live')));
});

// Ctrl+C or a closed window once the new version is stored. The shell around the script outlives the
// signal, to say how the script ended and how the terminal was left.
const around = (...words) => ['-c', 'trap : HUP INT TERM; /bin/bash "$@"; echo "ended with $?"; stty -a', 'bash', ...words];
const TELL = /run this to have the service read them: gcloud run services update stand-in-service-test --region=stand-in-region --project=stand-in-project --update-labels=keys=v2 --quiet\s/;
const DESTROY = /destroy the older versions of stand-in-keys-test by hand.*The new keys are in use\./;
const PUBLIC_HALF = /run accounts\/tools\/keys\.sh files test, which writes the public half/;
const INTERRUPTIONS = [
  [{ at: 'gcloud run services update', signal: 'SIGINT' }, TELL],
  [{ at: 'gcloud run services update', signal: 'SIGHUP' }, TELL],
  [{ at: 'gcloud run services update', signal: 'SIGTERM' }, TELL],
  [{ at: 'gcloud run services update', signal: 'SIGINT', caught: true }, TELL],
  [{ at: 'gcloud secrets versions list', signal: 'SIGINT' }, DESTROY],
  [{ at: 'gcloud secrets versions destroy', signal: 'SIGINT' }, DESTROY],
];

function assertInterrupted(screen, message) {
  assert.match(screen, /ended with 130\b/, screen);
  assert.match(screen, message);
  // Said once: the command that was cut off does not say it a second time.
  assert.equal(screen.match(/The new keys are/g).length, 1, screen);
  assert.doesNotMatch(screen, /Stored as version/);
  assertGivenBack(screen);
}

test('a run that is interrupted after the new version says what is left to do', async (t) => {
  for (const [interrupt, message] of INTERRUPTIONS) {
    const shell = shellFor(t, { stored: JSON.stringify(STORED), interrupt });
    const { screen } = await keys(shell, answering(...EVERY), { argv: around(KEYS, 'test') });
    assertInterrupted(screen, message);
    if (message === TELL) assert.match(screen, /older version was kept/);
    else assert.doesNotMatch(screen, /run services update/);
    assert.doesNotMatch(screen, /public half/);
    assertNowhere(shell, screen, [...EVERY, ...KEPT]);
  }
});

test('interrupted there, files also says which command writes the public half', async (t) => {
  for (const [interrupt, message] of INTERRUPTIONS) {
    for (const extra of [[], ['new']]) {
      const shell = shellFor(t, { interrupt });
      const { root, script, pub } = tree(t);
      const { screen } = await keys(shell, [], { argv: around(script, 'files', 'test', ...extra) });
      assertInterrupted(screen, message);
      assert.match(screen, PUBLIC_HALF);
      if (extra.length) assert.match(screen, APPLY);
      else assert.doesNotMatch(screen, /open again/);
      assert.ok(!existsSync(pub('test')), screen);
      assertPrivate(shell, screen, root, storedKey(shell));
    }
  }
});

test('a run that is interrupted before anything is added has nothing to say', async (t) => {
  const shell = shellFor(t, { interrupt: { at: 'gcloud secrets versions access', signal: 'SIGINT' } });
  const { screen } = await keys(shell, [], { argv: around(KEYS, 'test') });
  assert.match(screen, /ended with 130\b/, screen);
  assert.doesNotMatch(screen, /new keys|services update|by hand/);
  assert.deepEqual(changed(shell), []);
  assertGivenBack(screen);
});

// A window that is closed takes no more text.
test('where the advice cannot be written, an interrupted run still ends with 130', async (t) => {
  const shell = shellFor(t, { interrupt: { at: 'gcloud run services update', signal: 'SIGHUP' } });
  const argv = ['-c', 'exec /bin/bash "$1" test 2>&-', 'bash', KEYS];
  const { screen, code } = await keys(shell, answering(...EVERY), { argv });
  assert.equal(code, 130, screen);
});

// Two runs on one copy: a second window stores keys while the first waits at a question or works.
const WAS = JSON.stringify({ google: STORED.google });
const BY_FILES = JSON.stringify({ google: STORED.google, files: { key: 'stored-meanwhile' } });
const BY_TYPING = JSON.stringify({ google: STORED.google, stripe: STRIPE });
const states = (shell) => shell.versions().map(({ state }) => state);

test('when another run stored keys since they were read, nothing is changed and no version goes', async (t) => {
  const { script, pub } = tree(t);
  for (const [words, typed, other] of [
    [['test'], answering('', '', STRIPE.key, STRIPE.hook), BY_FILES],
    [['files', 'test'], [], BY_TYPING],
    [['files', 'test', 'new'], [], BY_TYPING],
  ]) {
    const shell = shellFor(t, { kept: [WAS], meanwhile: { at: 'read', data: other } });
    const { screen, code } = await keys(shell, typed, { argv: [script, ...words] });
    assert.equal(code, 1, screen);
    assert.match(screen, /keys were stored for the test copy while this was running, so nothing was changed/);
    assert.match(screen, /run this again/);
    assert.deepEqual(changed(shell), []);
    assert.deepEqual(shell.versions(), [{ data: WAS, state: 'ENABLED' }, { data: other, state: 'ENABLED' }]);
    assert.ok(!existsSync(pub('test')), screen);
  }
});

test('run again after that, what the other run stored is still there beside what is typed', async (t) => {
  const shell = shellFor(t, { kept: [WAS], meanwhile: { at: 'read', data: BY_FILES } });
  const typed = answering('', '', STRIPE.key, STRIPE.hook);
  assert.equal((await keys(shell, typed)).code, 1);
  const { screen, code } = await keys(shell, typed);
  assert.equal(code, 0, screen);
  assert.deepEqual(states(shell), ['DESTROYED', 'DESTROYED', 'ENABLED']);
  assert.deepEqual(JSON.parse(shell.versions()[2].data),
    { google: STORED.google, files: { key: 'stored-meanwhile' }, stripe: STRIPE });
});

// The last moment: after the newest version was asked for, and before this run's own is added.
test('a version that another run adds at the same moment is kept, and the run says so', async (t) => {
  const { script, pub } = tree(t);
  for (const [words, typed, other] of [
    [['test'], answering('', '', STRIPE.key, STRIPE.hook), BY_FILES],
    [['files', 'test'], [], BY_TYPING],
  ]) {
    const shell = shellFor(t, { kept: [WAS], meanwhile: { at: 'add', data: other } });
    const { screen, code } = await keys(shell, typed, { argv: [script, ...words] });
    assert.equal(code, 1, screen);
    assert.match(screen, /version 2 of stand-in-keys-test, which this run did not read, was not destroyed/);
    assert.match(screen, /accounts\/tools\/keys\.sh test and accounts\/tools\/keys\.sh files test again/);
    assert.match(screen, /with `new` at its end if the other window was making another pair/);
    assert.deepEqual(states(shell), ['DESTROYED', 'ENABLED', 'ENABLED']);
    assert.equal(shell.versions()[1].data, other);
    assert.ok(!existsSync(pub('test')), screen);
  }
});

test('a version that the list does not show yet is named all the same', async (t) => {
  const shell = shellFor(t, { latest: '1', added: '3', versions: '3\tenabled\n1\tenabled\n' });
  const { screen, code } = await keys(shell, answering(...EVERY));
  assert.equal(code, 1, screen);
  assert.match(screen, /version 2 of stand-in-keys-test, which this run did not read, was not destroyed/);
  assert.deepEqual(gclouds(shell).filter((call) => call.args[2] === 'destroy').map((call) => call.args[3]), ['1']);
});

test('a version that is destroyed is left alone, also where gcloud says so in small letters', async (t) => {
  const shell = shellFor(t, { latest: '2', added: '3', versions: '3\tenabled\n2\tenabled\n1\tdestroyed\n' });
  const { screen, code } = await keys(shell, answering(...EVERY));
  assert.equal(code, 0, screen);
  assert.deepEqual(gclouds(shell).filter((call) => call.args[2] === 'destroy').map((call) => call.args[3]), ['2']);
});

test('a run that is interrupted while it stores says that the keys may be stored or not', async (t) => {
  for (const caught of [false, true]) {
    for (const [words, typed, again] of [
      [['test'], answering(...EVERY), 'test and type the keys again'],
      [['files', 'test'], [], 'files test new'],
      [['files', 'test', 'new'], [], 'files test new'],
    ]) {
      const shell = shellFor(t, { interrupt: { at: 'gcloud secrets versions add', signal: 'SIGINT', caught } });
      const { script, pub } = tree(t);
      const { screen } = await keys(shell, typed, { argv: around(script, ...words) });
      assert.match(screen, /ended with 130\b/, screen);
      assert.equal(screen.match(/may be stored or not/g)?.length, 1, screen);
      assert.ok(screen.includes(`run accounts/tools/keys.sh ${again}.`), screen);
      assert.ok(!existsSync(pub('test')), screen);
      assert.deepEqual(changed(shell), ['secrets versions add']);
      assertGivenBack(screen);
    }
  }
});

test('another run\'s version is named also where a later step fails or is interrupted', async (t) => {
  const named = /version 2 of stand-in-keys-test, which this run did not read, was not destroyed/;
  for (const step of ['gcloud run services update', 'gcloud secrets versions list', 'gcloud secrets versions destroy']) {
    for (const answers of [{ fail: [step] }, { interrupt: { at: step, signal: 'SIGINT' } }]) {
      const shell = shellFor(t, { kept: [WAS], meanwhile: { at: 'add', data: BY_FILES }, ...answers });
      const { screen } = await keys(shell, answering('', '', STRIPE.key, STRIPE.hook), { argv: around(KEYS, 'test') });
      assert.match(screen, answers.fail ? /ended with 1\b/ : /ended with 130\b/, screen);
      assert.match(screen, named);
      assert.doesNotMatch(screen, /by hand(?!, up to version 1)/);
      assert.equal(states(shell)[1], 'ENABLED');
    }
  }
});
