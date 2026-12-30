// fronts/deploy.sh, run with stand-ins for every tool that builds or publishes, so nothing leaves this computer.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

// A copy of fronts/ beside links to what it reads: a run builds into it and empties its .site-tool, and in the
// worktree itself that would pull both from under a real deploy.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FRONTS = path.join(folder, 'repo/fronts');
cpSync(path.join(ROOT, 'fronts'), FRONTS, { recursive: true, filter: (file) => !/fronts\/(public|\.site-tool)$/.test(file) });
for (const name of ['.agents', 'accounts', 'docs', 'look', 'public', 'words', 'firebase.json']) symlinkSync(path.join(ROOT, name), path.join(folder, 'repo', name));

/**
 * Runs deploy.sh with stand-ins that let it through to the end. git hands over a made-up site tool, node is
 * the real one for build.mjs and only notes what the tool was given, and curl serves the files just built.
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
  stub('npx', `echo "$*" >> "${at}/npx"`);
  stub('terraform', `case "$*" in
  *gcp_project_id) echo made-up-project ;;
  *films_hosting_site_id) echo csarko-sh-films ;;
  *films_hosting_default_url) echo https://default.example.com ;;
  *films_site_url) echo https://films.example.com ;;
esac`);
  // The build marks what has no translation yet; deploy.sh itself must never be given that.
  stub('node', `[ "$1" = fronts/build.mjs ] && WORDS_MISSING=mark exec "${process.execPath}" "$@"
[ "$1" = fronts/languages.mjs ] && { echo "$*" >> "${at}/languages"; exit 0; }
printf '%s\\n' "$@" > "${at}/tool-args"
while [ $# -gt 0 ]; do
  [ "$1" = --root-dir ] && ls -A "$2" > "${at}/root-files"
  shift
done`);
  // It answers as Hosting does: in German or English from under l/ where the browser asks for one.
  stub('curl', `language=""
for url; do case "$url" in "Accept-Language: "*) language="\${url#Accept-Language: }" ;; esac; done
case "$*" in *http_code*) echo "$url" >> "${at}/status"; printf 200; exit 0 ;; esac
echo "$url\${language:+ $language}" >> "${at}/curl"
file="\${url#https://*/}"
case "$file" in ""|*/) file="\${file}index.html" ;; esac
case "$language" in de*) code=de ;; en*) code=en ;; *) code="" ;; esac
if [ -n "$code" ]; then
  if [ "$WHICH" = games ]; then file="home/l/$code/$file"; else file="l/$code/$file"; fi
fi
cat "${FRONTS}/public/$WHICH/$file"`);
  const run = spawnSync('bash', [path.join(FRONTS, 'deploy.sh'), ...args], {
    encoding: 'utf8', env: { PATH: `${bin}:/usr/bin:/bin`, HOME: at, ENGINE: path.join(at, 'engine'), WHICH: args[0], ...more },
  });
  const lines = (file) => (existsSync(path.join(at, file)) ? readFileSync(path.join(at, file), 'utf8').trim().split('\n') : []);
  return { ...run, tool: lines('tool-args'), rootFiles: lines('root-files'), asked: lines('curl'), statusAsked: lines('status'), languages: lines('languages') };
}

test('the site tool is told of a dry run and of a channel, and only a plain run goes on to prove the live site', () => {
  const always = ['fronts/.site-tool/tools/site/deploy.mjs', '--project', 'fps-csarko', '--site', 'fps-csarko', '--path', '/home',
    '--dir', 'fronts/public/games/home', '--root-dir', 'fronts/.site-tool/root', '--rules', 'fronts/site.rules.json'];
  for (const [name, args, more] of [['dry', ['--dry-run'], ['--dry-run']], ['channel', ['--channel', 'x'], ['--channel', 'x']], ['plain', [], []]]) {
    const run = deploy(name, ['games', ...args]);
    assert.equal(run.status, 0, `${name}: ${run.stdout}${run.stderr}`);
    assert.deepEqual(run.tool, [...always, ...more], name);
    assert.deepEqual(run.rootFiles.sort(),
      ['apple-touch-icon.png', 'favicon-96x96.png', 'favicon.ico', 'favicon.svg', 'index.html', 'robots.txt', 'stray.html'], name);
    assert.equal(run.asked.length > 0, name === 'plain', `${name}: ${run.asked}`);
    // The languages are set on the live site only; a dry run and a channel are told what would change.
    const call = 'fronts/languages.mjs --project fps-csarko --site fps-csarko';
    assert.deepEqual(run.languages, [name === 'plain' ? call : `${call} --dry-run`], name);
  }
});

test('a channel named live is refused: it would publish the live site and prove nothing', () => {
  const run = deploy('live', ['games', '--channel', 'live']);
  assert.notEqual(run.status, 0, run.stdout);
  assert.deepEqual(run.tool, [], 'the site tool was not run');
});

test('a deploy of films. proves its page, scripts, robots.txt and sitemap on both addresses', () => {
  const run = deploy('films', ['films']);
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  assert.deepEqual(run.asked.map((url) => url.replace(/\.[0-9a-f]{8}\.js$/, '.js')), ['default', 'films'].flatMap((host) =>
    [...['/', '/front.js', '/assets/scene-drivein.js', '/dance/body.js', '/dance/figure.js', '/dance/moves.js', '/dance/show.js', '/robots.txt', '/sitemap.xml'],
      '/ de', `/ ${ENGLISH_FIRST}`].map((file) => `https://${host}.example.com${file}`)));
  assert.deepEqual(run.languages, [], 'films. has its languages in firebase.json');
});

const ENGLISH_FIRST = 'en-US,en;q=0.9,de;q=0.8';

test('a live deploy of games. proves both addresses in German and English, and that Day Hike still answers', () => {
  const run = deploy('proof', ['games']);
  assert.equal(run.statusAsked.length, 2, `${run.stdout}${run.stderr}`);
  assert.deepEqual(run.statusAsked, ['https://fps-csarko.web.app/dayhike/', 'https://games.csarko.sh/dayhike/']);
  for (const host of ['https://fps-csarko.web.app', 'https://games.csarko.sh']) {
    for (const page of ['/', '/home/']) {
      for (const ask of [`${host}${page}`, `${host}${page} de`, `${host}${page} ${ENGLISH_FIRST}`]) {
        assert.ok(run.asked.includes(ask), `${ask} was not asked`);
      }
    }
  }
});

test('a deploy with WORDS_MISSING set is refused before anything is built', () => {
  for (const which of ['films', 'games']) {
    const run = deploy(`marked-${which}`, [which], { WORDS_MISSING: 'mark' });
    assert.notEqual(run.status, 0, run.stdout);
    assert.match(run.stderr, /WORDS_MISSING/);
    assert.deepEqual([run.tool, run.asked], [[], []]);
  }
});
