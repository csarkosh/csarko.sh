// fronts/deploy.sh, run with stand-ins for every tool that builds or publishes, so nothing leaves this computer.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../deploy.sh', import.meta.url));
const COMMIT = '715a979f3aa348abf669d387647b8713abdcb59f';

const folder = mkdtempSync(path.join(tmpdir(), 'fronts-deploy-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const stubs = path.join(folder, 'bin');
const calls = path.join(folder, 'calls');
mkdirSync(stubs);
for (const tool of ['node', 'gcloud', 'npx', 'terraform']) {
  writeFileSync(path.join(stubs, tool), `#!/bin/sh\necho "${tool} $*" >> "${calls}"\nexit 1\n`);
  chmodSync(path.join(stubs, tool), 0o755);
}

test(`an engine checkout without commit ${COMMIT} is refused before anything is built`, () => {
  const engine = path.join(folder, 'engine');
  assert.equal(spawnSync('git', ['init', '-q', engine]).status, 0);
  const run = spawnSync('bash', [SCRIPT, 'games', '--dry-run'], {
    encoding: 'utf8', env: { PATH: `${stubs}:/usr/bin:/bin`, HOME: folder, ENGINE: engine },
  });
  assert.notEqual(run.status, 0);
  assert.ok(run.stderr.includes(COMMIT), run.stderr);
  assert.ok(!existsSync(calls), 'no tool that builds or publishes ran');
});
