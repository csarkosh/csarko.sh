/**
 * shell.mjs: where the tests run the owner's shell scripts. The PATH holds stand-ins for gcloud,
 * terraform, npx, curl, git and node, and a few small tools of the system, and nothing else: a script
 * that reached for a real one would find nothing and fail.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STAND_IN = fileURLToPath(new URL('./fakes/command.cjs', import.meta.url));
const SYSTEM = ['cat', 'cut', 'dirname', 'find', 'grep', 'shasum', 'sleep', 'sort', 'stty'];
const FAKED = ['curl', 'gcloud', 'git', 'node', 'npx', 'terraform'];

// The names a script may ask Terraform for, with values that are only the stand-in's.
const OUTPUTS = {
  project_id: 'stand-in-project',
  region: 'stand-in-region',
  service_test: 'stand-in-service-test',
  service_live: 'stand-in-service-live',
  keys_test: 'stand-in-keys-test',
  keys_live: 'stand-in-keys-live',
  site_test: 'csarko-accounts-test',
  site_live: 'csarko-accounts',
  build_account: 'build@stand-in-project.example.com',
  service_url_test: 'https://service-test.example.com',
  service_url_live: 'https://service-live.example.com',
  default_url_test: 'https://site-test.example.com',
  default_url_live: 'https://site-live.example.com',
  url_test: 'https://own-test.example.com',
  url_live: 'https://own-live.example.com',
};

const HEAD = '1111111111111111111111111111111111111111';

export function createShell(changes = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'accounts-shell-'));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  for (const tool of SYSTEM) {
    symlinkSync(['/bin', '/usr/bin'].map((folder) => `${folder}/${tool}`).find(existsSync), path.join(bin, tool));
  }
  for (const name of FAKED) {
    writeFileSync(path.join(bin, name), `#!/bin/sh\nexec '${process.execPath}' '${STAND_IN}' '${dir}' ${name} "$@"\n`, { mode: 0o755 });
  }
  const answers = {
    outputs: OUTPUTS,
    git: { status: '', head: HEAD, master: HEAD },
    stored: 'unset', added: '2', versions: '2\tENABLED\n1\tENABLED\n', slow: 0,
    store: '<link rel="canonical" href="https://store.csarko.sh/" />\n200',
    unhealthy: 0, startCode: '403', starts: [...Array(10).fill('400'), '429'], wayBack: '303 no-store', stale: [], site: null, fail: [],
    ...changes,
  };
  writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(answers));
  const log = path.join(dir, 'calls.jsonl');
  return {
    env: { PATH: bin, HOME: dir, TERM: 'dumb' },
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []),
    // What the stand-in's secret holds, where the test made it keep its versions.
    versions: () => JSON.parse(readFileSync(path.join(dir, 'secret.json'), 'utf8')).versions,
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
