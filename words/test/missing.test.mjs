import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { missing, titlesToKeep, unused } from '../missing.mjs';

const command = fileURLToPath(new URL('../missing.mjs', import.meta.url));
const page = '<h1>Games</h1><p>Day Hike</p><p>Play now</p><script type="application/ld+json">{"name":"In data"}</script>';
const words = (code) => ({ de: { 'Play now': 'Los', Old: 'Alt', 'In data': 'x' }, fr: {} })[code];

test('the titles of games, apps and films are kept, the front pages are words', () => {
  const kept = titlesToKeep();
  for (const title of ['Day Hike', 'Noise Floor', 'The Last Trail']) assert.ok(kept.includes(title), title);
  assert.ok(!kept.includes('Games') && !kept.includes('Films'));
});

test('missing lists what at least one of the languages lacks', () => {
  assert.deepEqual(missing([page], ['de'], { keep: ['Day Hike'], words }), { Games: '' });
  assert.deepEqual(missing([page], ['de', 'fr'], { keep: ['Day Hike'], words }), { Games: '', 'Play now': '' });
});

test('unused lists the entries no page needs, JSON-LD counted', () => {
  assert.deepEqual(unused([page], ['de', 'fr'], { words }), ['Old']);
});

test('the command prints JSON, and says how it is used', () => {
  const dir = mkdtempSync(join(tmpdir(), 'words-'));
  try {
    const file = join(dir, 'a.html');
    writeFileSync(file, page.replace('</h1>', '</h1><p>A made-up line</p>'));
    const run = (...args) => JSON.parse(execFileSync(process.execPath, [command, ...args], { encoding: 'utf8' }));
    assert.deepEqual(run(file), { 'A made-up line': '', 'Play now': '' });
    assert.deepEqual(run('--lang', 'ja', file, file), { 'A made-up line': '', 'Play now': '' });
    assert.ok(!run('--unused', file).includes('Games'));
    for (const args of [[], ['--lang', 'en', file], ['--lang'], ['--what', file]]) {
      assert.equal(spawnSync(process.execPath, [command, ...args]).status, 2, args.join(' '));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
