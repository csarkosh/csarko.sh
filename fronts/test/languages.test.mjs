// fronts/languages.mjs, which gives the live site of games. its i18n root. A made-up Hosting stands in, so
// nothing here reaches the network or runs gcloud.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, setLanguages } from '../languages.mjs';

const SITE = 'games';
const CONFIG = { cleanUrls: true, rewrites: [{ glob: '**', path: '/stray.html' }], headers: [{ glob: '/', headers: {} }] };

/** The calls of the site tool's api that languages.mjs uses, over versions held in memory. */
function fakeApi({ config = CONFIG, faults = {} } = {}) {
  const files = [{ path: '/index.html', hash: 'a' }, { path: '/dayhike/index.html', hash: 'b' }];
  const versions = new Map([['v1', { name: 'v1', config: structuredClone(config), files }]]);
  const api = { live: 'v1', versions, writes: [] };
  const step = (name, ...args) => {
    api.writes.push(name);
    faults[name]?.(api, ...args);
  };
  Object.assign(api, {
    getLive: async () => (api.live ? versions.get(api.live) : null),
    listFiles: async (version) => structuredClone(versions.get(version).files),
    clone: async (site, source, regexes) => {
      assert.deepEqual([site, source, regexes], [SITE, 'v1', []], 'the whole live version');
      step('clone');
      const copy = { ...structuredClone(versions.get(source)), name: 'v2' };
      versions.set('v2', copy);
      faults.cloned?.(api, copy);
      return { name: 'v2' };
    },
    patchConfig: async (version, patched) => {
      step('patch');
      versions.get(version).config = patched;
    },
    finalize: async () => step('finalize'),
    releaseLive: async (site, version) => {
      step('release', version);
      api.live = version;
    },
    deleteVersion: async (version) => {
      step('delete');
      versions.delete(version);
    },
  });
  return api;
}

const run = async (api, more = {}) => {
  const lines = [];
  const changed = await setLanguages({ api, site: SITE, log: (line) => lines.push(line), ...more });
  return { changed, lines: lines.join('\n') };
};

test('the live version is cloned whole, its config keeps every key and gains i18n, and it is released', async () => {
  const api = fakeApi();
  const { changed } = await run(api);
  assert.equal(changed, true);
  assert.deepEqual(api.writes, ['clone', 'patch', 'finalize', 'release']);
  assert.equal(api.live, 'v2');
  assert.deepEqual(api.versions.get('v2').config, { ...CONFIG, i18n: { root: ROOT } });
  assert.equal(ROOT, '/home/l');
});

test('a site that has the root already is left alone', async () => {
  const api = fakeApi({ config: { ...CONFIG, i18n: { root: '/home/l' } } });
  const { changed, lines } = await run(api);
  assert.equal(changed, false);
  assert.deepEqual(api.writes, []);
  assert.match(lines, /already/);
});

test('another root stops it, and nothing is written', async () => {
  const api = fakeApi({ config: { ...CONFIG, i18n: { root: '/l' } } });
  await assert.rejects(run(api), /\/l\b/);
  assert.deepEqual(api.writes, []);
});

test('a site with no live release stops it', async () => {
  const api = fakeApi();
  api.live = null;
  await assert.rejects(run(api), /no live release/);
  assert.deepEqual(api.writes, []);
});

test('a dry run says what would change and writes nothing', async () => {
  const api = fakeApi();
  const { changed, lines } = await run(api, { dryRun: true });
  assert.equal(changed, false);
  assert.deepEqual(api.writes, []);
  assert.match(lines, /dry run[\s\S]*\/home\/l/);
});

test('whatever fails before or at the release deletes the new version and releases nothing', async () => {
  const fail = () => {
    throw new Error('made to fail');
  };
  const cases = {
    patch: [{ patch: fail }, /made to fail/],
    finalize: [{ finalize: fail }, /made to fail/],
    release: [{ release: fail }, /made to fail/],
    'a file lost': [{ cloned: (api, copy) => copy.files.pop() }, /files/],
    'a file changed': [{ cloned: (api, copy) => { copy.files[0].hash = 'c'; } }, /files/],
    'a file added': [{ cloned: (api, copy) => copy.files.push({ path: '/x', hash: 'x' }) }, /files/],
    'another deploy': [{ finalize: (api) => { api.versions.set('v9', { name: 'v9', files: [] }); api.live = 'v9'; } }, /changed while/],
  };
  for (const [name, [faults, message]] of Object.entries(cases)) {
    const api = fakeApi({ faults });
    await assert.rejects(run(api), message, name);
    assert.equal(api.writes.at(-1), 'delete', name);
    assert.ok(!api.versions.has('v2'), name);
    assert.notEqual(api.live, 'v2', name);
  }
});

test('a release whose answer is lost is looked up, and a version that is live is never deleted', async () => {
  const lost = (api, version) => {
    api.live = version;
    throw new Error('the answer was lost');
  };
  const api = fakeApi({ faults: { release: lost } });
  const { changed, lines } = await run(api);
  assert.equal(changed, true);
  assert.match(lines, /released v2/);
  assert.equal(api.writes.at(-1), 'release');

  // Not even the look is answered: the version stays, and its name is said.
  const dark = fakeApi({ faults: { release: (of, version) => {
    of.getLive = async () => { throw new Error('no network'); };
    lost(of, version);
  } } });
  await assert.rejects(run(dark), /the answer was lost[\s\S]*v2[\s\S]*may be live/);
  assert.equal(dark.writes.at(-1), 'release');
  assert.ok(dark.versions.has('v2'));
});

// The real api of the site tool, over the tool's own made-up Hosting, where this computer has the engine.
const ENGINE = process.env.ENGINE ?? path.join(homedir(), 'Projects/engine');
const COMMIT = '715a979f3aa348abf669d387647b8713abdcb59f';
const has = existsSync(ENGINE) && spawnSync('git', ['-C', ENGINE, 'cat-file', '-e', `${COMMIT}^{commit}`]).status === 0;
const folder = mkdtempSync(path.join(tmpdir(), 'fronts-languages-'));
after(() => rmSync(folder, { recursive: true, force: true }));

test('with the site tool\'s own api and made-up Hosting', { skip: has ? false : 'no engine checkout with the commit' }, async () => {
  const archive = spawnSync('git', ['-C', ENGINE, 'archive', COMMIT, 'tools/site'], { maxBuffer: 1 << 26 });
  assert.equal(spawnSync('tar', ['-x', '-C', folder], { input: archive.stdout }).status, 0);
  const load = (file) => import(pathToFileURL(path.join(folder, 'tools/site', file)).href);
  const { createApi } = await load('lib/api.mjs');
  const { FakeHosting } = await load('test/fakeHosting.mjs');
  const hosting = new FakeHosting();
  hosting.seed({ '/index.html': 'front', '/dayhike/index.html': 'game' }, CONFIG);
  const files = hosting.liveFiles();
  const api = createApi({ fetch: hosting.fetch, token: hosting.token, project: hosting.project, sleep: async () => {} });
  assert.equal((await run(api)).changed, true);
  assert.deepEqual(hosting.liveFiles(), files);
  assert.deepEqual(hosting.liveVersion().config, { ...CONFIG, i18n: { root: '/home/l' } });
  assert.equal((await run(api)).changed, false);
});
