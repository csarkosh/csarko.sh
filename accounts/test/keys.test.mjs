// keys.sh, run in a real terminal with a stand-in gcloud: what is typed is never on the screen, in an
// argument or in a program's settings, only the typed fields change, and no older version goes before
// the service has been told of the new one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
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
const STORED = {
  google: { id: '456-kept.apps.googleusercontent.com', secret: 'GOCSPX-kept-from-before' },
  apple: { id: 'sh.csarko.accounts.test' },
  stripe: { key: 'a-field-of-a-later-part' },
  files: { key: 'another-one', id: 'k1' },
};
const QUESTIONS = ['Google client ID (', 'Google client secret ('];

// Each answer is typed once its question is on the screen. A line is ended with Enter.
const answering = (...typed) => typed.map((each, i) => [QUESTIONS[i], `${each}\r`]);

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
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret));
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, Object.values(TYPED));

  assert.deepEqual(JSON.parse(added(shell).input), { google: { id: TYPED.id, secret: TYPED.secret } });
  assert.deepEqual(added(shell).args.slice(0, 4), ['secrets', 'versions', 'add', 'stand-in-keys-test']);
  assert.ok(added(shell).args.includes('--data-file=-'));
  assert.ok(added(shell).args.includes('--project=stand-in-project'));
  assert.deepEqual(steps(shell), [
    'secrets versions access', 'secrets versions add', 'run services update',
    'secrets versions list', 'secrets versions destroy',
  ]);
  const [update] = gclouds(shell).filter((call) => call.args[0] === 'run');
  assert.deepEqual(update.args, ['run', 'services', 'update', 'stand-in-service-test', '--region=stand-in-region',
    '--project=stand-in-project', '--update-labels=keys=v2', '--quiet']);
  assert.deepEqual(gclouds(shell).at(-1).args, ['secrets', 'versions', 'destroy', '1',
    '--secret=stand-in-keys-test', '--project=stand-in-project', '--quiet']);
  assert.equal(screen.match(/none stored yet/g).length, 2);
  assert.match(screen, /Google: ready\./);
});

test('Google\'s two questions are asked, and no other', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED) });
  const { screen, code } = await keys(shell, answering('', ''));
  assert.equal(code, 0, screen);
  assert.deepEqual([...screen.matchAll(/([A-Za-z][A-Za-z ]*) \((?:one is|none) stored/g)].map(([, name]) => name),
    ['Google client ID', 'Google client secret']);
  assert.doesNotMatch(screen, /apple/i);
  // What is stored counts when nothing is typed.
  assert.deepEqual(changed(shell), []);
  assert.match(screen, /Google: ready\./);
});

test('every version but the new one goes, except those already destroyed', async (t) => {
  const shell = shellFor(t, { added: '4', versions: '4\tENABLED\n3\tDISABLED\n2\tDESTROYED\n1\tENABLED\n' });
  const { code, screen } = await keys(shell, answering(TYPED.id, TYPED.secret));
  assert.equal(code, 0, screen);
  assert.deepEqual(gclouds(shell).filter((call) => call.args[2] === 'destroy').map((call) => call.args[3]), ['3', '1']);
  assert.match(screen, /Stored as version 4,/);
});

test('only what was typed changes, and a field of a later part stays', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED) });
  const { screen, code } = await keys(shell, answering('', TYPED.secret));
  assert.equal(code, 0, screen);
  assert.deepEqual(JSON.parse(added(shell).input), { ...STORED, google: { id: STORED.google.id, secret: TYPED.secret } });
  assertNowhere(shell, screen, [TYPED.secret, STORED.google.id, STORED.google.secret, STORED.stripe.key, STORED.files.key]);
  assert.equal(screen.match(/one is stored/g).length, 2);
});

// A stored entry that nothing asks for, whatever it holds, is left as it is.
test('an entry for Apple that is stored is not looked at', async (t) => {
  const shell = shellFor(t, { stored: '{"apple":7}' });
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret));
  assert.equal(code, 0, screen);
  assert.deepEqual(JSON.parse(added(shell).input), { apple: 7, google: { id: TYPED.id, secret: TYPED.secret } });
});

test('Enter twice writes nothing, and says what is missing', async (t) => {
  const shell = shellFor(t);
  const { screen, code } = await keys(shell, answering('', ''));
  assert.equal(code, 0, screen);
  assert.deepEqual(changed(shell), []);
  assert.match(screen, /Google: the client ID and the client secret are missing, so the button stays off\./);
});

test('a Google half that is missing is named', async (t) => {
  const shell = shellFor(t);
  const { screen, code } = await keys(shell, answering(TYPED.id, ''));
  assert.equal(code, 0, screen);
  assert.match(screen, /Google: the client secret is missing, so the button stays off\./);
  assert.deepEqual(JSON.parse(added(shell).input), { google: { id: TYPED.id } });
});

test('a value that does not fit is refused without being repeated, and nothing is stored', async (t) => {
  const cases = [
    ['test', ['not-an-id.example.com'], /Google client ID.*ends in \.apps\.googleusercontent\.com/],
    ['test', ['', 'pasted-wrong-thing'], /Google client secret.*starts with GOCSPX-/],
    ['live', ['', 'GOCSPX-two GOCSPX-pasted'], /Google client secret.*starts with GOCSPX-/],
    // Nothing shows while a value is pasted, so it is easily pasted twice.
    ['live', ['123-made-up.apps.googleusercontent.com'.repeat(2)], /Google client ID.*is there only once/],
    ['live', ['', 'GOCSPX-made-up'.repeat(2)], /Google client secret.*is there only once/],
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
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret), { argv: [KEYS, 'live'] });
  assert.equal(code, 0, screen);
  assert.equal(added(shell).args[3], 'stand-in-keys-live');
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
  assert.match(screen, /not stored/);
});

test('a stored value that is neither the document nor unset stops it before it asks', async (t) => {
  for (const stored of ['hush{', '"hush"', '["hush"]', '{"google":"hush"}', '{"google":7}']) {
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
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret), { argv: ['-x', KEYS, 'test'] });
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, [TYPED.id, TYPED.secret, STORED.google.id, STORED.google.secret, STORED.files.key]);
});

test('names that are already in the environment do not carry a value out', async (t) => {
  const shell = shellFor(t, { stored: JSON.stringify(STORED) });
  const env = { google_id: '1', google_secret: '1', stored: '1', document: '1' };
  const { screen, code } = await keys(shell, answering(TYPED.id, TYPED.secret), { argv: ['-a', KEYS, 'test'], env });
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, [TYPED.id, TYPED.secret, STORED.google.secret, STORED.stripe.key]);
});

test('what is typed before its question is asked is not shown either', async (t) => {
  const shell = shellFor(t, { slow: 700 });
  const early = [['Reading', `${TYPED.id}\r${TYPED.secret}\r`]];
  const { screen, code } = await keys(shell, early);
  assert.equal(code, 0, screen);
  assertNowhere(shell, screen, [TYPED.id, TYPED.secret]);
  assert.equal(JSON.parse(added(shell).input).google.secret, TYPED.secret);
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
const THEN_READ = ['-c', '/bin/bash "$1" test; echo "ended with $?"; printf "next> "; IFS= read -r -t 5 rest; echo "left: [$rest]"; stty -a', 'bash', KEYS];

function assertGivenBack(screen) {
  assert.match(screen, /\secho\s/);
  assert.doesNotMatch(screen, /\s-echo\s/);
  assert.match(screen, /\sicanon\s/);
  assert.doesNotMatch(screen, /-icanon/);
}

test('what was typed ahead never reaches the shell after it, whatever ends the script', async (t) => {
  const ahead = 'GOCSPX-made-up-typed-ahead';
  const all = answering(TYPED.id, `${TYPED.secret}\r${ahead}`);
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
    const { screen } = await keys(shell, [...typed, ['next> ', '\r']], { argv: THEN_READ });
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
