// fronts/deploy.sh, run with stand-ins for every tool that builds or publishes, so nothing leaves this computer.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayScripts } from '../../look/build.mjs';

const SCRIPT = fileURLToPath(new URL('../deploy.sh', import.meta.url));
// What single days bring to the landscapes, without their hash.
const DAYS = [...dayScripts().keys()].map((name) => name.replace(/\.[0-9a-f]{8}\.js$/, '.js'));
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

// A copy of fronts/ beside links to what it reads: a run builds into it and empties its .site-tool, and in the
// worktree itself that would pull both from under a real deploy.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FRONTS = path.join(folder, 'repo/fronts');
cpSync(path.join(ROOT, 'fronts'), FRONTS, { recursive: true, filter: (file) => !/fronts\/(public|\.site-tool)$/.test(file) });
for (const name of ['.agents', 'accounts', 'docs', 'look', 'public', 'words', 'firebase.json']) symlinkSync(path.join(ROOT, name), path.join(folder, 'repo', name));

const STORE_PAGE = '<link rel="canonical" href="https://store.csarko.sh/" />';

/**
 * Runs deploy.sh with stand-ins that let it through to the end. git hands over a made-up site tool, node is
 * the real one for build.mjs and only notes what the tool was given, and curl answers as Hosting would with
 * the files just built. `more` is added to the environment: STORE_BODY and STORE_CODE are what
 * https://store.csarko.sh/ answers, MOVED what an old address does.
 */
function deploy(name, args, more = {}) {
  const at = path.join(folder, name);
  const bin = path.join(at, 'bin');
  mkdirSync(path.join(at, 'engine/tools/site'), { recursive: true });
  mkdirSync(bin);
  writeFileSync(path.join(at, 'engine/tools/site/deploy.mjs'), '');
  assert.equal(spawnSync('tar', ['-cf', path.join(at, 'tool.tar'), '-C', path.join(at, 'engine'), 'tools']).status, 0);
  const stub = (tool, script) => {
    writeFileSync(path.join(bin, tool), `#!/bin/sh\n${script}\n`);
    chmodSync(path.join(bin, tool), 0o755);
  };
  stub('git', `case "$3" in cat-file) exit 0 ;; archive) cat "${at}/tool.tar" ;; *) exit 1 ;; esac`);
  stub('gcloud', 'exit 1');
  stub('sleep', 'exit 0');
  stub('npx', `echo "$*" >> "${at}/npx"`);
  stub('terraform', `case "$*" in
  *gcp_project_id) echo made-up-project ;;
  *films_hosting_site_id) echo csarko-sh-films ;;
  *store_hosting_site_id) echo csarko-sh-store ;;
  *films_hosting_default_url|*store_hosting_default_url) echo https://default.example.com ;;
  *films_site_url) echo https://films.example.com ;;
  *store_site_url) echo https://store.example.com ;;
esac`);
  stub('node', `[ "$1" = fronts/build.mjs ] && exec "${process.execPath}" "$@"
printf '%s\\n' "$@" > "${at}/tool-args"
while [ $# -gt 0 ]; do
  [ "$1" = --root-dir ] && ls -A "$2" > "${at}/root-files"
  shift
done`);
  // It answers as Hosting does: an old address by its redirect, a page in the language asked for first from
  // under l/, and an address nobody has with the 404 page (games.: with stray.html).
  stub('curl', `language=""
for url; do case "$url" in "Accept-Language: "*) language="\${url#Accept-Language: }" ;; esac; done
echo "$url\${language:+ $language}" >> "${at}/curl"
case "$*" in
  *'header{location}'*)
    printf '%s' "\${MOVED:-301 https://store.csarko.sh/#$WHICH}"; exit 0 ;;
  *'/dayhike/') printf 200; exit 0 ;;
esac
[ "$url" = https://store.csarko.sh/ ] && { printf '%s\\n%s' "$STORE_BODY" "$STORE_CODE"; exit 0; }
file="\${url#https://*/}"
code="$(printf %.2s "$language")"
missing=""
if [ "$file" = no-such-page ]; then
  if [ "$WHICH" = games ]; then file=stray.html; else file=404.html; missing=404; fi
fi
case "$file" in ""|*/) file="\${file}index.html" ;; esac
[ -n "$code" ] && file="l/$code/$file"
cat "${FRONTS}/public/$WHICH/$file" || exit 22
printf %s "$missing"`);
  const run = spawnSync('bash', [path.join(FRONTS, 'deploy.sh'), ...args], {
    encoding: 'utf8', env: { PATH: `${bin}:/usr/bin:/bin`, HOME: at, ENGINE: path.join(at, 'engine'), WHICH: args[0], STORE_BODY: STORE_PAGE, STORE_CODE: '200', ...more },
  });
  const lines = (file) => (existsSync(path.join(at, file)) ? readFileSync(path.join(at, file), 'utf8').trim().split('\n') : []);
  return { ...run, tool: lines('tool-args'), rootFiles: lines('root-files'), asked: lines('curl'), published: lines('npx') };
}

const said = (run) => `${run.stdout}${run.stderr}`;
// What a live page is asked for, in the order of the languages.
const SPOKEN = ['en-US,en;q=0.9,de;q=0.8', 'de', 'es', 'fr', 'ja', 'ko', 'ru', 'zh-CN,zh;q=0.9,en;q=0.8'];
const onBoth = (hosts, asks) => hosts.flatMap((host) => asks.map((ask) => `${host}${ask}`));

test('the site tool is told of a dry run and of a channel, and only a plain run asks the live sites', () => {
  const always = ['fronts/.site-tool/tools/site/deploy.mjs', '--project', 'fps-csarko', '--site', 'fps-csarko', '--path', '/home',
    '--dir', 'fronts/public/games/home', '--root-dir', 'fronts/.site-tool/root', '--rules', 'fronts/site.rules.json'];
  for (const [name, args, more] of [['dry', ['--dry-run'], ['--dry-run']], ['channel', ['--channel', 'x'], ['--channel', 'x']], ['plain', [], []]]) {
    const run = deploy(name, ['games', ...args], name === 'plain' ? {} : { STORE_CODE: '404' });
    assert.equal(run.status, 0, `${name}: ${said(run)}`);
    assert.deepEqual(run.tool, [...always, ...more], name);
    assert.deepEqual(run.rootFiles.sort(),
      ['apple-touch-icon.png', 'favicon-96x96.png', 'favicon.ico', 'favicon.svg', 'index.html', 'robots.txt', 'stray.html'], name);
    assert.equal(run.asked.length > 0, name === 'plain', `${name}: ${run.asked}`);
  }
});

test('a channel named live is refused: it would publish the live site and prove nothing', () => {
  const run = deploy('live', ['games', '--channel', 'live']);
  assert.notEqual(run.status, 0, run.stdout);
  assert.deepEqual(run.tool, [], 'the site tool was not run');
});

test('the store and films. take no options', () => {
  for (const which of ['store', 'films']) {
    const run = deploy(`options-${which}`, [which, '--dry-run']);
    assert.notEqual(run.status, 0, run.stdout);
    assert.match(run.stderr, /usage/);
    assert.deepEqual([run.published, run.asked], [[], []]);
  }
});

test('a deploy of the store proves its page, scripts, robots.txt, sitemap and every language on both addresses', () => {
  const run = deploy('store', ['store']);
  assert.equal(run.status, 0, said(run));
  assert.deepEqual(run.published, ['-y firebase-tools deploy --only hosting:csarko-sh-store --project made-up-project --non-interactive']);
  assert.deepEqual(run.asked.map((url) => url.replace(/\.[0-9a-f]{8}\.js$/, '.js')), onBoth(['https://default.example.com', 'https://store.example.com'],
    ['/', '/front.js', '/assets/scene-drivein.js', '/assets/scene-harbor.js', ...DAYS.map((name) => `/assets/${name}`), '/dance/body.js', '/dance/figure.js', '/dance/moves.js', '/dance/show.js',
      '/robots.txt', '/sitemap.xml', ...SPOKEN.map((language) => `/ ${language}`)]));
});

test('a deploy of films. asks for the store first, then proves the redirects, the 404 page and robots.txt', () => {
  const run = deploy('films', ['films']);
  assert.equal(run.status, 0, said(run));
  assert.deepEqual(run.published, ['-y firebase-tools deploy --only hosting:csarko-sh-films --project made-up-project --non-interactive']);
  assert.deepEqual(run.asked, ['https://store.csarko.sh/', ...onBoth(['https://default.example.com', 'https://films.example.com'],
    ['/', '/index.html', '/l/de/index.html', '/robots.txt', '/no-such-page', ...SPOKEN.map((language) => `/no-such-page ${language}`)])]);
});

test('a live deploy of games. proves the redirects on both addresses, the stray page, and that Day Hike answers', () => {
  const run = deploy('proof', ['games']);
  assert.equal(run.status, 0, said(run));
  assert.deepEqual(run.asked, ['https://store.csarko.sh/', ...onBoth(['https://fps-csarko.web.app', 'https://games.csarko.sh'],
    ['/', '/index.html', '/home', '/home/', '/home/l/de/index.html', '/robots.txt', '/no-such-page', '/dayhike/'])]);
});

test('films. and games. are not published while the store does not answer with its page', () => {
  for (const which of ['films', 'games']) {
    for (const [name, more] of [['gone', { STORE_CODE: '404' }], ['other', { STORE_BODY: '<title>Site Not Found</title>' }], ['moved', { STORE_CODE: '301' }]]) {
      const run = deploy(`${name}-${which}`, [which], more);
      assert.notEqual(run.status, 0, `${name} ${which}: ${run.stdout}`);
      assert.match(run.stderr, /store\.csarko\.sh/);
      assert.deepEqual([run.published, run.tool, run.asked], [[], [], ['https://store.csarko.sh/']], `${name} ${which}`);
    }
  }
});

test('a redirect with another status or another location fails the deploy', () => {
  for (const which of ['films', 'games']) {
    for (const [name, moved] of [['302', `302 https://store.csarko.sh/#${which}`], ['short', '301 https://store.csarko.sh/'], ['none', '200 ']]) {
      const run = deploy(`${name}-${which}`, [which], { MOVED: moved });
      assert.notEqual(run.status, 0, `${name} ${which}: ${run.stdout}`);
      assert.match(said(run), new RegExp(`not 301 to https://store\\.csarko\\.sh/#${which}`));
    }
  }
});

test('a deploy with WORDS_MISSING set is refused before anything is built', () => {
  for (const which of ['store', 'films', 'games']) {
    const run = deploy(`marked-${which}`, [which], { WORDS_MISSING: 'mark' });
    assert.notEqual(run.status, 0, run.stdout);
    assert.match(run.stderr, /WORDS_MISSING/);
    assert.deepEqual([run.tool, run.asked], [[], []]);
  }
});

/**
 * Runs csarko.sh's own deploy.sh (the deploy skill's) in a tree of its own, with stand-ins for the site
 * checks and every tool. What STORE_BODY and STORE_CODE say is what https://store.csarko.sh/ answers.
 */
function deploySite(name, args, more = {}) {
  const at = path.join(folder, name);
  const put = (file, text, mode = 0o644) => {
    mkdirSync(path.dirname(path.join(at, file)), { recursive: true });
    writeFileSync(path.join(at, file), text, { mode });
  };
  const script = '.agents/skills/deploy/scripts/deploy.sh';
  put(script, readFileSync(path.join(ROOT, script)), 0o755);
  put('.agents/skills/site-quality/scripts/check.py', '#!/bin/sh\nexit 0\n', 0o755);
  put('public/index.html', 'home');
  put('firebase.json', '{"hosting": [{"site": "csarko-sh"}]}');
  put('.firebaserc', '{"projects": {"default": "made-up-project"}}');
  put('_infra/.terraform/made-up', '');
  const stub = (tool, text) => put(`bin/${tool}`, `#!/bin/sh\n${text}\n`, 0o755);
  stub('npx', `echo "$*" >> "${at}/npx"`);
  stub('sleep', 'exit 0');
  stub('terraform', `case "$*" in
  *gcp_project_id) echo made-up-project ;;
  *hosting_site_id) echo csarko-sh ;;
  *hosting_default_url) echo https://default.example.com ;;
  *site_url) echo https://site.example.com ;;
esac`);
  stub('curl', `for url; do :; done
echo "$url" >> "${at}/curl"
[ "$url" = https://store.csarko.sh/ ] && { printf '%s\\n%s' "$STORE_BODY" "$STORE_CODE"; exit 0; }
cat "${at}/public/index.html"`);
  const run = spawnSync('bash', [path.join(at, script), ...args], {
    encoding: 'utf8', env: { PATH: `${at}/bin:/usr/bin:/bin`, HOME: at, STORE_BODY: STORE_PAGE, STORE_CODE: '200', ...more },
  });
  const lines = (file) => (existsSync(path.join(at, file)) ? readFileSync(path.join(at, file), 'utf8').trim().split('\n') : []);
  return { ...run, asked: lines('curl'), published: lines('npx') };
}

test('csarko.sh, whose /games and /film lead to the store for good, is not published live before the store answers', () => {
  for (const [name, more] of [['gone', { STORE_CODE: '404' }], ['other', { STORE_BODY: '<title>Site Not Found</title>' }], ['moved', { STORE_CODE: '301' }]]) {
    const run = deploySite(`site-${name}`, [], more);
    assert.notEqual(run.status, 0, `${name}: ${run.stdout}`);
    assert.match(run.stderr, /store\.csarko\.sh/);
    assert.deepEqual([run.published, run.asked], [[], ['https://store.csarko.sh/']], name);
  }
  const live = deploySite('site-live', []);
  assert.equal(live.status, 0, said(live));
  assert.equal(live.asked[0], 'https://store.csarko.sh/');
  assert.equal(live.published.length, 1);
});

test('a preview channel of csarko.sh does not ask the store', () => {
  const run = deploySite('site-preview', ['--preview'], { STORE_CODE: '404' });
  assert.equal(run.status, 0, said(run));
  assert.equal(run.published.length, 1);
  assert.deepEqual(run.asked, []);
});

/**
 * Runs apps/deploy.sh in a tree of its own, with stand-ins for the build and every tool. The apps site's "/"
 * answers as APPS_ROOT says.
 */
function deployApps(name, more = {}) {
  const at = path.join(folder, name);
  const put = (file, text, mode = 0o644) => {
    mkdirSync(path.dirname(path.join(at, file)), { recursive: true });
    writeFileSync(path.join(at, file), text, { mode });
  };
  put('apps/deploy.sh', readFileSync(path.join(ROOT, 'apps/deploy.sh')), 0o755);
  put('apps/public/made-up/index.html', 'an app');
  put('apps/public/404.html', 'gone');
  put('firebase.json', '{"hosting": [{"site": "csarko-sh-apps"}]}');
  put('_infra/.terraform/made-up', '');
  const stub = (tool, text) => put(`bin/${tool}`, `#!/bin/sh\n${text}\n`, 0o755);
  stub('node', 'exit 0');
  stub('npx', `echo "$*" >> "${at}/npx"`);
  stub('sleep', 'exit 0');
  stub('terraform', `case "$*" in
  *gcp_project_id) echo made-up-project ;;
  *apps_hosting_site_id) echo csarko-sh-apps ;;
  *apps_hosting_default_url) echo https://default.example.com ;;
  *apps_site_url) echo https://apps.example.com ;;
esac`);
  stub('curl', `for url; do :; done
echo "$url" >> "${at}/curl"
[ "$url" = https://store.csarko.sh/ ] && { printf '%s\\n%s' "$STORE_BODY" "$STORE_CODE"; exit 0; }
case "$url" in
  */made-up) cat "${at}/apps/public/made-up/index.html" ;;
  *) printf '%s' "$APPS_ROOT" ;;
esac`);
  const run = spawnSync('bash', [path.join(at, 'apps/deploy.sh')], {
    encoding: 'utf8', env: { PATH: `${at}/bin:/usr/bin:/bin`, HOME: at, STORE_BODY: STORE_PAGE, STORE_CODE: '200', APPS_ROOT: '301 https://store.csarko.sh/', ...more },
  });
  const lines = (file) => (existsSync(path.join(at, file)) ? readFileSync(path.join(at, file), 'utf8').trim().split('\n') : []);
  return { ...run, asked: lines('curl'), published: lines('npx') };
}

test('apps., whose root leads to the store for good, is not published before the store answers, and proves the root', () => {
  const gone = deployApps('apps-gone', { STORE_CODE: '404' });
  assert.notEqual(gone.status, 0, gone.stdout);
  assert.match(gone.stderr, /store\.csarko\.sh/);
  assert.deepEqual([gone.published, gone.asked], [[], ['https://store.csarko.sh/']]);
  const live = deployApps('apps-live');
  assert.equal(live.status, 0, said(live));
  assert.equal(live.asked[0], 'https://store.csarko.sh/');
  assert.equal(live.published.length, 1);
  const old = deployApps('apps-old', { APPS_ROOT: '301 https://csarko.sh/projects' });
  assert.notEqual(old.status, 0, said(old));
});
