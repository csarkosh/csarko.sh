// What is deployed and how: firebase.json, the pages, dev.mjs sending the same headers, and deploy.sh
// run in a copy of the tree with stand-ins for every program that would reach the cloud.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STORE_POLICY, startLocal } from '../dev.mjs';
import { dayScripts } from '../../look/build.mjs';
import { createShell } from './shell.mjs';
import { freePort, send } from './helpers.mjs';

const accounts = fileURLToPath(new URL('..', import.meta.url));
const read = (name) => readFileSync(path.join(accounts, name), 'utf8');
const { hosting } = JSON.parse(read('firebase.json'));
const entry = (copy) => hosting.find((each) => each.public === `public/${copy}`);
const headersOf = (copy, source) => Object.fromEntries(
  entry(copy).headers.find((rule) => rule.source === source).headers.map(({ key, value }) => [key, value]),
);

const POLICY = "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; "
  + "style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests";

// The pages of the window, which a front page or a title may hold in a frame, and no other address may be.
const SLIM_POLICY = POLICY.replace("frame-ancestors 'none'", 'frame-ancestors https://games.csarko.sh https://films.csarko.sh https://store.csarko.sh');

test('the pages under /w, and no other address, may stand in a frame, on games., films. and store. alone', () => {
  for (const copy of ['test', 'live']) {
    for (const source of ['/w', '/w/**']) {
      assert.deepEqual(headersOf(copy, source), { 'Content-Security-Policy': SLIM_POLICY }, `${copy} ${source}`);
    }
    const framed = entry(copy).headers.filter((rule) => rule.headers.some(({ value }) => /frame-ancestors (?!'none')/.test(value)));
    assert.deepEqual(framed.map((rule) => rule.source), ['/w', '/w/**'], copy);
  }
});

test('firebase.json has the test and the live site, each with its folder and its service', () => {
  assert.deepEqual(hosting.map((each) => [each.site, each.public]), [
    ['csarko-accounts-test', 'public/test'],
    ['csarko-accounts', 'public/live'],
  ]);
  for (const [copy, serviceId] of [['test', 'accounts-test'], ['live', 'accounts']]) {
    const each = entry(copy);
    assert.deepEqual(each.rewrites, ['/api/**', '/auth/**', '/hooks/**']
      .map((source) => ({ source, run: { serviceId, region: 'us-west1' } })));
    assert.deepEqual([each.ignore, each.cleanUrls, each.trailingSlash], [['**/.*'], true, false]);
  }
});

test('the headers: the policy, and the CORS of /v1/ alone', () => {
  for (const copy of ['test', 'live']) {
    const all = headersOf(copy, '**');
    assert.equal(all['Content-Security-Policy'], POLICY);
    assert.equal(all['Cross-Origin-Opener-Policy'], 'same-origin');
    assert.equal(all['Cache-Control'], 'no-cache');
    assert.equal(all['X-Content-Type-Options'], 'nosniff');
    assert.equal(all['X-Frame-Options'], 'DENY');
    assert.equal(all['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.match(all['Permissions-Policy'], /camera=\(\)/);
    assert.equal(all['Accept-CH'], undefined);
    assert.equal(all['X-Robots-Tag'], copy === 'test' ? 'noindex' : undefined);
    assert.deepEqual(headersOf(copy, '/assets/**'), { 'Cache-Control': 'public, max-age=31536000, immutable' });
    assert.deepEqual(headersOf(copy, '/v1/**'), {
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    const cors = entry(copy).headers.filter((rule) => rule.headers.some(({ key }) => /^(Access-Control|Cross-Origin-Resource)/.test(key)));
    assert.deepEqual(cors.map((rule) => rule.source), ['/v1/**']);
  }
});

// Hosting puts these headers over the service's own on every answer that is no error, and the later rule wins.
test('no cache may keep what the service answers', () => {
  for (const copy of ['test', 'live']) {
    for (const { source } of entry(copy).rewrites) {
      const caching = entry(copy).headers.filter((rule) => ['**', source].includes(rule.source))
        .flatMap(({ headers }) => headers).filter(({ key }) => key === 'Cache-Control');
      assert.equal(caching.at(-1).value, 'no-store', `${copy} ${source}`);
    }
  }
});

test('the two entries differ in the site, the folder, the service and the test site not being indexed', () => {
  const plain = JSON.parse(JSON.stringify(entry('test'))
    .replaceAll('csarko-accounts-test', 'csarko-accounts')
    .replaceAll('public/test', 'public/live')
    .replaceAll('"accounts-test"', '"accounts"'));
  plain.headers[0].headers = plain.headers[0].headers.filter(({ key }) => key !== 'X-Robots-Tag');
  assert.deepEqual(plain, entry('live'));
});

test('the local copy sends the live headers with its files, without upgrading to https', async (t) => {
  // Files in a folder of its own; the headers still come from the real firebase.json.
  const folder = mkdtempSync(path.join(tmpdir(), 'accounts-headers-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const name = 'probe';
  for (const file of [`${name}.html`, `assets/${name}.js`, `v1/${name}.js`, 'w/index.html', 'w/signin.html']) {
    mkdirSync(path.dirname(path.join(folder, 'public', 'local', file)), { recursive: true });
    writeFileSync(path.join(folder, 'public', 'local', file), 'probe');
  }
  const port = await freePort();
  const local = await startLocal({ port, folder });
  t.after(() => local.close());
  const get = async (pathname) => {
    const host = `accounts.csarko.localhost:${port}`;
    const { status, headers } = await send(`http://127.0.0.1:${port}${pathname}`, { headers: { host } });
    assert.equal(status, 200, pathname);
    return headers;
  };

  const policy = POLICY.replace('; upgrade-insecure-requests', '');
  const page = await get(`/${name}?from=test`);
  for (const [key, value] of Object.entries(headersOf('live', '**'))) {
    assert.equal(page[key.toLowerCase()], key === 'Content-Security-Policy' ? policy : value, key);
  }
  assert.equal(page['access-control-allow-origin'], undefined);
  assert.equal(page['x-robots-tag'], undefined);

  // The frame's pages name the local copy's own three sites.
  const own = policy.replace("frame-ancestors 'none'", `frame-ancestors ${['games', 'films', 'store']
    .map((name) => `http://${name}.csarko.localhost:${port}`).join(' ')}`);
  for (const framed of ['/w', '/w/?at=games', '/w/signin?at=films']) {
    const headers = await get(framed);
    assert.equal(headers['content-security-policy'], own, framed);
    assert.equal(headers['x-frame-options'], 'DENY', framed);
  }

  const asset = await get(`/assets/${name}.js`);
  assert.equal(asset['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(asset['content-security-policy'], policy);

  const script = await get(`/v1/${name}.js`);
  assert.deepEqual([script['cache-control'], script['access-control-allow-origin'], script['cross-origin-resource-policy']],
    ['public, max-age=300', '*', 'cross-origin']);
  assert.equal(script['content-security-policy'], policy);
});

test('Hosting sends the store page with the policy that the local copy sends it with', (t) => {
  const root = JSON.parse(readFileSync(path.join(accounts, '..', 'firebase.json'), 'utf8'));
  const site = [root.hosting].flat().find((each) => each.site === 'csarko-sh-store');
  if (!site) return t.skip('firebase.json has no site for the store');
  const sent = site.headers.find((rule) => rule.source === '**').headers
    .find(({ key }) => key === 'Content-Security-Policy').value;
  assert.equal(sent.replace('; upgrade-insecure-requests', ''), STORE_POLICY);
});

// A tree of its own, so that building and deploying here never writes into the real one.
const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-deploy-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let trees = 0;

// What the build reads of the repository, outside accounts/.
const READ_ONLY = ['.agents', 'docs', 'donate', 'look', 'public', 'words'];

// The small pictures of the titles in a list of purchases.
const COVERS = ['deadstorage', 'noisefloor', 'tsikna'].map((id) => `assets/cover-${id}.#.webp`);
// What single days bring to the cabin.
const DAYS = [...dayScripts().keys()].map((name) => `assets/${name.replace(/[0-9a-f]{8}/, '#')}`);

// What a built copy holds. A name with a hash of the file's bytes in it is written with # for the hash.
const BUILT = [
  '404.html', 'apple-touch-icon.png', 'assets/alegreya-sans-latin-500.#.woff2', 'assets/alegreya-sans-latin-700.#.woff2',
  'assets/alegreya-sans-latin-900.#.woff2', ...COVERS, ...DAYS, 'assets/google-dark.#.png', 'assets/google-light.#.png',
  'assets/jetbrains-mono-latin-var.#.woff2', 'assets/scene-cabin.#.js', 'bought/index.html', 'client/back.js', 'client/bar.js', 'client/bought.js',
  'client/buy.js', 'client/call.js',
  'client/code.js', 'client/copies.js', 'client/countries.js', 'client/finish.js', 'client/form.js', 'client/home.js', 'client/mark.js', 'client/near.js', 'client/page.js', 'client/place.js', 'client/purchases.js',
  'client/signin.js', 'client/start.js',
  'client/titles.js', 'favicon-96x96.png', 'favicon.ico', 'favicon.svg', 'finish/index.html', 'index.html', 'logo.svg',
  'privacy/index.html',
  'refunds/index.html', 'signin/index.html', 'terms/index.html', 'v1/account.js', 'v1/pad.js', 'v1/window.js',
  'w/finish/index.html', 'w/index.html',
  'w/signin/index.html',
];
// The page for the first tries on phones, which live does not have.
const TRY = ['try/index.html', 'try/try.js'];
// The buy pages, one for each title that a copy sells. Live sells nothing.
const SOLD = ['buy/noisefloor/index.html', 'buy/sample/index.html'];
// The address Hosting serves each of them on, in the order deploy.sh asks for them.
const ADDRESSES = [
  '404', 'apple-touch-icon.png', 'assets/alegreya-sans-latin-500.#.woff2', 'assets/alegreya-sans-latin-700.#.woff2',
  'assets/alegreya-sans-latin-900.#.woff2', ...COVERS, ...DAYS, 'assets/google-dark.#.png', 'assets/google-light.#.png',
  'assets/jetbrains-mono-latin-var.#.woff2', 'assets/scene-cabin.#.js', 'bought', 'buy/noisefloor',
  'buy/sample', 'client/back.js', 'client/bar.js', 'client/bought.js',
  'client/buy.js', 'client/call.js',
  'client/code.js', 'client/copies.js', 'client/countries.js', 'client/finish.js', 'client/form.js', 'client/home.js', 'client/mark.js', 'client/near.js', 'client/page.js', 'client/place.js', 'client/purchases.js',
  'client/signin.js', 'client/start.js',
  'client/titles.js', 'favicon-96x96.png', 'favicon.ico', 'favicon.svg', 'finish', '', 'logo.svg', 'privacy', 'refunds',
  'signin', 'terms',
  'try', 'try/try.js', 'v1/account.js', 'v1/pad.js', 'v1/window.js', 'w/finish', 'w', 'w/signin',
];
// What is written again for each language, at the addresses of the ordinary files, to a browser that asks for it.
const CODES = ['de', 'en', 'es', 'fr', 'ja', 'ko', 'ru', 'zh'];
const inLanguages = (sold) => CODES.flatMap((code) => (
  ['404', 'bought', ...sold, 'finish', '', 'signin', 'v1/account.js', 'v1/pad.js', 'v1/window.js', 'w/finish', 'w',
    'w/signin']
    .map((page) => `${page} [${code}]`)
));
// Then the proof that a language is picked as it should be.
const PROOF = ['signin', 'v1/account.js'].flatMap((page) => (
  [`${page} [de]`, `${page} [en-US,en;q=0.9,de;q=0.8]`, page]
));
const unhashed = (name) => name.replace(/\.[0-9a-f]{8}\./, '.#.');

/** Gives every legal text a date, as the approval does, because live takes no draft. */
function approve(root) {
  const change = (file, from, to) => {
    const name = path.join(root, 'accounts', file);
    writeFileSync(name, readFileSync(name, 'utf8').replace(from, to));
  };
  for (const name of ['terms', 'privacy', 'refunds']) change(`legal/${name}.md`, /^\{date: .*\}$/m, '{date: 2027-01-04}');
  change('copies.mjs', /TERMS_VERSION = '.*'/, "TERMS_VERSION = '2027-01-04'");
}

// `pages` replaces the build with one that writes these files. Each page costs several programs, so a test that is
// not about them gives `{}`: then there are only the few whose languages the deploy proves. `approved` dates the legal
// texts.
function tree(t, answers = {}, { pages, approved = answers.copy === 'live' } = {}) {
  const root = path.join(scratch, `${trees += 1}`);
  mkdirSync(path.join(root, 'accounts'), { recursive: true });
  mkdirSync(path.join(root, 'accounts', 'try'));
  for (const name of [
    'deploy.sh', 'build.mjs', 'copies.mjs', 'countries.mjs', 'place.js', 'titles.mjs', 'firebase.json', 'try/index.html',
    'try/try.js',
  ]) {
    copyFileSync(path.join(accounts, name), path.join(root, 'accounts', name));
  }
  for (const name of ['pages', 'legal', 'script']) {
    cpSync(path.join(accounts, name), path.join(root, 'accounts', name), { recursive: true });
  }
  if (approved) approve(root);
  for (const name of READ_ONLY) symlinkSync(path.join(accounts, '..', name), path.join(root, name));
  if (pages !== undefined) {
    // The files whose languages the deploy proves.
    const proved = Object.fromEntries(['signin/index.html', 'v1/account.js'].flatMap((name) => (
      [[name, `the file ${name}\n`], [`l/de/${name}`, `die Datei ${name}\n`]]
    )));
    pages = { ...proved, ...pages };
    writeFileSync(path.join(root, 'accounts', 'build.mjs'), [
      "import { mkdirSync, writeFileSync } from 'node:fs';",
      "const folder = new URL(`./public/${process.argv[2]}/`, import.meta.url);",
      `for (const [name, content] of Object.entries(${JSON.stringify(pages)})) {`,
      '  mkdirSync(new URL(\'./\', new URL(name, folder)), { recursive: true });',
      '  writeFileSync(new URL(name, folder), content);',
      '}',
    ].join('\n'));
  }
  const copy = answers.copy ?? 'test';
  const shell = createShell({ site: path.join(root, 'accounts', 'public', copy), ...answers });
  t.after(() => shell.remove());
  const run = (env, args) => spawnSync('/bin/bash', [path.join(root, 'accounts', 'deploy.sh'), ...args], {
    env: { ...shell.env, ACCOUNTS_DEPLOY_PAUSE: '0', ...env }, encoding: 'utf8', timeout: 120_000,
  });
  const deploy = (...args) => run({}, args);
  return { root, shell, deploy, run };
}

// Each call that reaches out, as one short line. Asking Terraform for a name and building do not.
const reached = (shell) => shell.calls().filter(({ name }) => ['gcloud', 'npx', 'curl'].includes(name))
  .map(({ name, args }) => {
    if (name === 'curl') {
      const asked = args.find((arg) => arg.startsWith('Accept-Language: '))?.slice('Accept-Language: '.length);
      return `curl ${args.find((arg) => arg.startsWith('https://'))}${asked ? ` [${asked}]` : ''}`;
    }
    return `${name} ${args.slice(0, 3).join(' ')}`;
  });

test('test deploys the service, waits for it, then the site, and compares what is served', (t) => {
  const { shell, deploy } = tree(t, { unhealthy: 2, git: { status: ' M accounts/dev.mjs\n', head: 'a'.repeat(40), master: 'b'.repeat(40) } });
  const { status, stdout, stderr } = deploy('test');
  assert.equal(status, 0, stderr);
  assert.deepEqual(reached(shell).map(unhashed), [
    'gcloud run deploy stand-in-service-test',
    'curl https://service-test.example.com/health',
    'curl https://service-test.example.com/health',
    'curl https://service-test.example.com/health',
    'npx -y firebase-tools deploy',
    ...['site-test', 'own-test'].flatMap((site) => [
      ...ADDRESSES.slice(0, ADDRESSES.indexOf('logo.svg')), ...inLanguages(['buy/noisefloor', 'buy/sample']),
      ...ADDRESSES.slice(ADDRESSES.indexOf('logo.svg')),
    ].map((page) => `curl https://${site}.example.com/${page}`)),
    ...PROOF.map((page) => `curl https://site-test.example.com/${page}`),
    'curl https://site-test.example.com/api/start',
    'curl https://site-test.example.com/auth/google',
    ...Array(30).fill('curl https://site-test.example.com/api/start'),
  ]);
  const calls = shell.calls();
  assert.deepEqual(calls.find(({ name }) => name === 'gcloud').args, [
    'run', 'deploy', 'stand-in-service-test', '--source', 'accounts', '--region', 'stand-in-region',
    '--project', 'stand-in-project', '--build-service-account',
    'projects/stand-in-project/serviceAccounts/build@stand-in-project.example.com', '--quiet',
  ]);
  assert.deepEqual(calls.find(({ name }) => name === 'npx').args, [
    '-y', 'firebase-tools', 'deploy', '--config', 'accounts/firebase.json', '--only', 'hosting:csarko-accounts-test',
    '--project', 'stand-in-project', '--non-interactive',
  ]);
  const start = calls.find(({ name, args }) => name === 'curl' && args.some((arg) => arg.endsWith('/api/start'))).args;
  assert.ok(start.includes('-d'), 'it posts');
  assert.ok(!start.some((arg) => /^origin:/i.test(arg)), 'without an origin');
  const wayBack = calls.find(({ args }) => args.at(-1) === 'https://site-test.example.com/auth/google').args;
  assert.equal(wayBack[wayBack.indexOf('-w') + 1], '%{http_code} %header{cache-control}');
  assert.ok(!wayBack.some((arg) => /^(-[a-zA-Z]*L|--location)/.test(arg)), 'the answer itself, not where it leads');
  const last = calls.at(-1).args;
  assert.ok(last.includes('Origin: https://own-test.example.com') && last.includes('{}'), 'as a page would, but empty');
  assert.ok(last.includes('-s4'), 'over IPv4 only, or one caller could count as two');
  assert.match(stdout, /commit aaaaaaa/);
  assert.match(stdout, /not committed/);
  assert.ok(!calls.some(({ name, args }) => name === 'git' && args[0] === 'fetch'));
});

test('live deploys from a clean tree at origin/master, to its own service and site', (t) => {
  const { shell, deploy } = tree(t, { copy: 'live' });
  const { status, stdout, stderr } = deploy('live');
  assert.equal(status, 0, stderr);
  assert.deepEqual(reached(shell).slice(0, 2), ['curl https://store.csarko.sh/', 'gcloud run deploy stand-in-service-live']);
  const asked = shell.calls().find(({ name }) => name === 'curl').args;
  assert.ok(!asked.some((arg) => /^(-[a-zA-Z]*L|--location)/.test(arg)), 'the page has to be there itself');
  assert.ok(shell.calls().some(({ name, args }) => name === 'npx' && args.includes('hosting:csarko-accounts')));
  const git = shell.calls().filter(({ name }) => name === 'git').map(({ args }) => args.join(' '));
  assert.ok(git.indexOf('fetch --quiet origin master') < git.indexOf('rev-parse origin/master'));
  assert.match(stdout, /commit 1111111, with nothing uncommitted/);
});

test('live is refused from another commit, from a changed tree and without a fresh master', (t) => {
  const head = 'a'.repeat(40);
  const cases = [
    [{ git: { status: '', head, master: 'b'.repeat(40) } }, /origin\/master/],
    [{ git: { status: '?? accounts/src/new.mjs\n', head, master: head } }, /commit or remove/],
    [{ fail: ['git fetch'] }, /could not be fetched/],
    [{ fail: ['git status'] }, /git could not say/],
  ];
  for (const [answers, message] of cases) {
    const { shell, deploy } = tree(t, { copy: 'live', ...answers });
    const { status, stderr } = deploy('live');
    assert.equal(status, 1, stderr);
    assert.match(stderr, message);
    assert.deepEqual(reached(shell), []);
  }
});

test('live is published only once the store page answers: its first page and sign-in lead there', (t) => {
  const cases = [
    [null, /publish the store first/],
    ['<title>Site Not Found</title>\n404', /200 with the store's page/],
    ['<title>Another page</title>\n200', /200 with the store's page/],
  ];
  for (const [store, message] of cases) {
    const { shell, deploy } = tree(t, { copy: 'live', store }, { pages: {} });
    const { status, stderr } = deploy('live');
    assert.equal(status, 1, stderr);
    assert.match(stderr, message);
    assert.deepEqual(reached(shell), ['curl https://store.csarko.sh/']);
  }
});

test('a legal text that is still a draft keeps live back, and test takes it', (t) => {
  const page = { 'terms/index.html': '<!doctype html>\n<p class="fine" data-draft>Draft, not in force yet.</p>\n' };
  const live = tree(t, { copy: 'live' }, { pages: page, approved: false });
  const refused = live.deploy('live');
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /terms\/index\.html/);
  assert.match(refused.stderr, /live shows no draft/);
  assert.deepEqual(reached(live.shell), []);
  const taken = tree(t, {}, { pages: page }).deploy('test');
  assert.equal(taken.status, 0, taken.stderr);
});

test('no argument, a wrong one and an extra word are refused before anything is called', (t) => {
  for (const args of [[], ['local'], ['prod'], ['test', 'live']]) {
    const { shell, deploy } = tree(t);
    const { status, stderr } = deploy(...args);
    assert.equal(status, 1, args.join(' '));
    assert.match(stderr, /deploy\.sh test/);
    assert.deepEqual(shell.calls(), []);
  }
});

const html = (body) => `<!doctype html>\n<title>a page</title>\n${body}\n`;
// Made of parts, so that this file holds no phone number.
const PHONE = ['555', '010', '0100'].join('-');

test('a page that breaks a rule stops the deploy before anything is called', (t) => {
  const cases = [
    ['<p>someone@example.com</p>', /email address/],
    ['<a href="mailto:someone%40example.com">write</a>', /email address/],
    ['<p>support@csarko.sh or support@csarko.sh.example.com</p>', /email address/],
    [`<p>Call ${PHONE}</p>`, /phone number/],
    ['<p>one \u2014 two</p>', /em-dash/],
    ['<script>go()</script>', /script/],
    ['<script src="/app.js"></script>', /script/],
    ['<script type="module">go()</script>', /script/],
    ['<script type="module" src="https://example.com/a.js"></script>', /script/],
    ['<script type="module" src="//example.com/a.js"></script>', /script/],
    ['<SCRIPT SRC="/a.js"></SCRIPT>', /script/],
  ];
  for (const [body, message] of cases) {
    const { shell, deploy } = tree(t, {}, { pages: { 'index.html': html(body) } });
    const { status, stderr } = deploy('test');
    assert.equal(status, 1, body);
    assert.match(stderr, message, body);
    assert.deepEqual(reached(shell), [], body);
  }
});

test('the support address, JSON data and modules of this site pass', (t) => {
  const page = html([
    '<p><a href="mailto:support@csarko.sh">support@csarko.sh</a>. Write to support@csarko.sh.</p>',
    '<script type="application/json" id="data">{}</script>',
    '<script type="application/ld+json">{}</script>',
    '<script type="module" src="/assets/signin.js"></script>',
  ].join('\n'));
  const { deploy } = tree(t, {}, { pages: { 'index.html': page } });
  const { status, stderr, stdout } = deploy('test');
  assert.equal(status, 0, `${stdout}${stderr}`);
});

test('a deploy with WORDS_MISSING set is refused before anything is built or called', (t) => {
  const { root, shell, run } = tree(t);
  const { status, stderr } = run({ WORDS_MISSING: 'mark' }, ['test']);
  assert.equal(status, 1);
  assert.match(stderr, /unset WORDS_MISSING/);
  assert.deepEqual(shell.calls(), []);
  assert.ok(!existsSync(path.join(root, 'accounts', 'public')));
});

test('the guards cover the pages of the languages', (t) => {
  const { shell, deploy } = tree(t, {}, { pages: { 'l/fr/signin/index.html': html('<p>one \u2014 two</p>') } });
  const { status, stdout, stderr } = deploy('test');
  assert.equal(status, 1);
  assert.match(stdout, /l\/fr\/signin/);
  assert.match(stderr, /em-dash/);
  assert.deepEqual(reached(shell), []);
});

test('a site that does not answer in the language asked for fails the deploy', (t) => {
  // German that is the English: the fake serves a file, and the proof compares it with the German one.
  const { deploy } = tree(t, { deaf: true }, { pages: {} });
  const { status, stderr } = deploy('test');
  assert.equal(status, 1);
  assert.match(stderr, /did not land|language/);
});

test('every built file is compared at the address Hosting serves it on', (t) => {
  const pages = Object.fromEntries(['index.html', 'about.html', 'terms/index.html', '.hidden']
    .map((name) => [name, `the file ${name}\n`]));
  const { shell, deploy } = tree(t, {}, { pages });
  const { status, stderr } = deploy('test');
  assert.equal(status, 0, stderr);
  const asked = reached(shell).filter((each) => each.startsWith('curl https://site-test.'))
    .map((each) => new URL(each.split(' ')[1]).pathname);
  assert.deepEqual([...new Set(asked)].sort(), ['/', '/about', '/api/start', '/auth/google', '/signin', '/terms', '/v1/account.js']);
});

test('the site is not deployed when the service never answers /health', (t) => {
  const { shell, deploy } = tree(t, { unhealthy: 100 });
  const { status, stderr } = deploy('test');
  assert.equal(status, 1);
  assert.match(stderr, /\/health/);
  assert.equal(reached(shell).filter((each) => each.endsWith('/health')).length, 12);
  assert.ok(!reached(shell).some((each) => each.startsWith('npx')));
});

test('a failed deploy of the service stops before the site', (t) => {
  const { shell, deploy } = tree(t, { fail: ['gcloud run deploy'] });
  const { status, stderr } = deploy('test');
  assert.equal(status, 1);
  assert.match(stderr, /service was not deployed/);
  assert.deepEqual(reached(shell), ['gcloud run deploy stand-in-service-test']);
});

test('a name Terraform does not have stops it, saying what to do', (t) => {
  const { shell, deploy } = tree(t, { outputs: {} });
  const { status, stderr } = deploy('test');
  assert.equal(status, 1);
  assert.match(stderr, /^error: apply accounts\/_infra/m);
  assert.deepEqual(reached(shell), []);
});

test('other bytes on the default address fail it, and on the custom domain are only said', (t) => {
  const wrong = tree(t, { stale: ['site-test.example.com'] }, { pages: {} });
  const failed = wrong.deploy('test');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /did not land/);

  const slow = tree(t, { stale: ['own-test.example.com'] }, { pages: {} });
  const passed = slow.deploy('test');
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /does not serve/);
  assert.match(passed.stdout, /certificate/);
});

test('a start without an origin that is not refused fails the deploy', (t) => {
  for (const startCode of ['200', '000']) {
    const { deploy } = tree(t, { startCode }, { pages: {} });
    const { status, stderr } = deploy('test');
    assert.equal(status, 1, startCode);
    assert.match(stderr, new RegExp(`answered ${startCode}, not 403`));
  }
});

test('an answer of the service that a cache may keep fails the deploy, and so does no answer of it', (t) => {
  for (const wayBack of ['303 no-cache', '404 no-store']) {
    const { shell, deploy } = tree(t, { wayBack }, { pages: {} });
    const { status, stderr } = deploy('test');
    assert.equal(status, 1, wayBack);
    assert.match(stderr, new RegExp(`"${wayBack}", not "303 no-store"`));
    assert.equal(reached(shell).filter((each) => each.endsWith('/auth/google')).length, 6);
  }
});

const letThrough = (count) => Array(count).fill('400');

test('of 30 starts in a row each running service lets ten through: one runs for test, up to two for live', (t) => {
  for (const [copy, starts, passes, words] of [
    ['test', [...letThrough(10), '429'], true, /let 10 of 30 calls through in \d+ s, .* in a minute$/m],
    // One of the 30 came from an address of Hosting's that the service does not know.
    ['test', [...letThrough(10), '429', '429', '400', '429'], false, /HOSTING in accounts\/src\/http\.mjs.* let 11 of 30 /],
    ['test', ['429'], false, /refused all 30 calls/],
    ['live', [...letThrough(20), '429'], true, /let 20 of 30 calls through/],
    ['live', [...letThrough(21), '429'], false, /HOSTING in accounts\/src\/http\.mjs.* let 21 of 30 /],
  ]) {
    const { deploy } = tree(t, { copy, starts }, { pages: {} });
    const { status, stdout, stderr } = deploy(copy);
    assert.match(passes ? stdout : stderr, words);
    assert.equal(status, passes ? 0 : 1, `${words}`);
  }
});

test('an answer that is neither a refusal nor the limit is told as what it is', (t) => {
  for (const [starts, call, code] of [[[...letThrough(4), '500'], 5, '500'], [['000'], 1, '000']]) {
    const { deploy } = tree(t, { starts }, { pages: {} });
    const { status, stderr } = deploy('test');
    assert.equal(status, 1, code);
    assert.match(stderr, new RegExp(`call ${call} to \\S+ answered ${code}, not 400 or 429`));
    assert.doesNotMatch(stderr, /HOSTING/);
  }
});

test('the pages: one folder a copy, emptied and written, the try page on all but live', (t) => {
  const { root } = tree(t);
  const build = (...args) => execFileSync(process.execPath, [path.join(root, 'accounts', 'build.mjs'), ...args], { encoding: 'utf8' });
  const folder = (copy) => path.join(root, 'accounts', 'public', copy);
  const built = (copy) => readdirSync(folder(copy), { recursive: true, withFileTypes: true })
    .filter((each) => each.isFile())
    .map((each) => unhashed(path.relative(folder(copy), path.join(each.parentPath, each.name))))
    // Those of the languages, under l/, are languages.test.mjs's.
    .filter((name) => !name.startsWith('l/'))
    .sort();
  const text = (copy, name) => readFileSync(path.join(folder(copy), name), 'utf8');
  const checkTry = (copy) => {
    assert.deepEqual(built(copy), [...BUILT, ...TRY, ...SOLD].sort(), copy);
    for (const file of TRY) assert.equal(text(copy, file), read(file), file);
  };
  mkdirSync(folder('test'), { recursive: true });
  writeFileSync(path.join(folder('test'), 'old.html'), 'from before');
  build('test');
  assert.deepEqual(readdirSync(path.join(root, 'accounts', 'public')), ['test']);
  checkTry('test');

  build();
  assert.deepEqual(readdirSync(path.join(root, 'accounts', 'public')).sort(), ['live', 'local', 'test']);
  checkTry('local');
  assert.deepEqual(built('live'), BUILT);
  assert.throws(() => execFileSync(process.execPath, [path.join(root, 'accounts', 'build.mjs'), '../elsewhere'], { stdio: 'pipe' }));
});

test('the shell scripts are executable', () => {
  for (const name of ['deploy.sh', 'tools/keys.sh']) {
    assert.equal(spawnSync('/bin/test', ['-x', path.join(accounts, name)]).status, 0, name);
  }
});

// What Amazon makes up (ids, ARNs, the distribution's name) is unknown while Terraform plans, so
// accounts/_infra/tests cannot say whose is whose. These read the text for it.
const infra = (name) => read(path.join('_infra', name));
/** The inside of one top-level block, as `terraform fmt` lays it out. */
const block = (file, header) => {
  const found = infra(file).match(new RegExp(`^${header.replaceAll('.', '\\.')} \\{\\n([\\s\\S]*?)^\\}`, 'm'));
  assert.ok(found, `${file} has no ${header}`);
  return found[1];
};
/** A setting's expression in a block, whatever `fmt` puts around the equals sign. */
const setting = (text, name) => text.match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)$`, 'm'))?.[1];

test('each service is told the files\' address, its own copy\'s key and its own mail role', () => {
  const service = block('main.tf', 'resource "google_cloud_run_v2_service" "accounts"');
  assert.equal(setting(service, 'FILES_ORIGIN'), '"https://${aws_cloudfront_distribution.files.domain_name}"');
  assert.equal(setting(service, 'FILES_KEY_ID'), 'aws_cloudfront_public_key.files[each.key].id');
  assert.equal(setting(service, 'MAIL_ROLE'), 'aws_iam_role.mail[each.key].arn');
});

test('the live files open with the live key and test/* with the test key, and each key is its own file', () => {
  const key = block('files.tf', 'resource "aws_cloudfront_public_key" "files"');
  assert.equal(setting(key, 'encoded_key'), 'file("${path.module}/files-${each.key}.pub.pem")');
  const group = block('files.tf', 'resource "aws_cloudfront_key_group" "files"');
  assert.equal(setting(group, 'items'), '[aws_cloudfront_public_key.files[each.key].id]');

  const distribution = block('files.tf', 'resource "aws_cloudfront_distribution" "files"');
  const [others, forTest] = distribution.split('ordered_cache_behavior {');
  assert.equal(setting(others, 'trusted_key_groups'), '[aws_cloudfront_key_group.files["live"].id]');
  assert.equal(setting(forTest, 'path_pattern'), '"test/*"');
  assert.equal(setting(forTest, 'trusted_key_groups'), '[aws_cloudfront_key_group.files["test"].id]');
});

// Amazon's own ready-made rule leaves the header off as soon as a request carries a header that a page
// could not have set by itself, and browsers send `Priority` with every fetch.
test('a title on any address may read the files it has a ticket for, whatever else its browser sends', () => {
  const handler = new Function(`${infra('files-readable.js')}\nreturn handler;`)();
  const response = { statusCode: 206, headers: { 'content-type': { value: 'video/mp4' }, 'content-range': { value: 'bytes 0-9/10' } } };
  const request = { method: 'GET', uri: '/test/sample/r1/two.mp4', headers: { origin: { value: 'https://games.csarko.sh' }, priority: { value: 'u=1, i' } } };
  const answer = handler({ request, response });
  assert.equal(answer.statusCode, 206);
  assert.deepEqual(answer.headers, {
    'content-type': { value: 'video/mp4' },
    'content-range': { value: 'bytes 0-9/10' },
    'access-control-allow-origin': { value: '*' },
  });

  const made = block('files.tf', 'resource "aws_cloudfront_function" "files"');
  assert.equal(setting(made, 'code'), 'file("${path.module}/files-readable.js")');
  assert.equal(setting(made, 'publish'), 'true');
  const paths = block('files.tf', 'resource "aws_cloudfront_distribution" "files"').split('ordered_cache_behavior {');
  assert.equal(paths.length, 2);
  for (const each of paths) {
    assert.equal(setting(each, 'event_type'), '"viewer-response"');
    assert.equal(setting(each, 'function_arn'), 'aws_cloudfront_function.files.arn');
    assert.equal(setting(each, 'response_headers_policy_id'), undefined);
  }
});

test('only this distribution reads the bucket, and the free plan covers it and its firewall list', () => {
  const distribution = block('files.tf', 'resource "aws_cloudfront_distribution" "files"');
  assert.equal(setting(distribution, 'domain_name'), 'aws_s3_bucket.files.bucket_regional_domain_name');
  assert.equal(setting(distribution, 'origin_access_control_id'), 'aws_cloudfront_origin_access_control.files.id');
  assert.equal(setting(distribution, 'web_acl_id'), 'aws_wafv2_web_acl.files.arn');

  const policy = block('files.tf', 'data "aws_iam_policy_document" "files"');
  const allowed = policy.split(/^ {2}statement \{$/m).slice(1).filter((each) => !each.includes('"Deny"'));
  assert.equal(allowed.length, 2);
  for (const statement of allowed) {
    assert.equal(setting(statement, 'identifiers'), '["cloudfront.amazonaws.com"]');
    assert.equal(setting(statement, 'variable'), '"AWS:SourceArn"');
    assert.equal(setting(statement, 'values'), '[aws_cloudfront_distribution.files.arn]');
  }

  const plan = block('files.tf', 'resource "aws_pricingplanmanager_subscription" "files"');
  assert.equal(setting(plan, 'resource_arns'), '[aws_cloudfront_distribution.files.arn, aws_wafv2_web_acl.files.arn]');
});

test('the configuration set has no suppression settings: they would override the tenants\' own lists', () => {
  assert.doesNotMatch(block('mail.tf', 'resource "aws_sesv2_configuration_set" "codes"'), /suppression/);
  assert.doesNotMatch(infra('mail.tf'), /suppression_options|suppressed_reasons/);
});

test('each role may do two things, ses:SendEmail and ses:GetSuppressedDestination, the first only from its own address and through its own tenants', () => {
  const policy = block('mail.tf', 'data "aws_iam_policy_document" "mail"');
  const statements = policy.split(/^ {2}statement \{$/m).slice(1);
  assert.deepEqual(statements.map((each) => setting(each, 'actions')), ['["ses:SendEmail"]', '["ses:GetSuppressedDestination"]']);
  const [send, look] = statements;
  assert.equal(setting(send, 'resources'),
    '[aws_sesv2_email_identity.codes.arn, aws_sesv2_configuration_set.codes.arn]');
  assert.deepEqual([...send.matchAll(/test\s*=\s*"(.+)"\n\s*variable\s*=\s*"(.+)"\n\s*values\s*=\s*(.+)/g)].map((each) => each.slice(1)), [
    ['StringEquals', 'ses:FromAddress', '[local.mail_senders[each.key]]'],
    ['StringEquals', 'ses:TenantName', 'distinct(values(each.value.mail_tenants))'],
  ]);
  assert.equal(setting(look, 'resources'), '[for name in distinct(values(each.value.mail_tenants)) : aws_sesv2_tenant.codes[name].tenant_arn]');

  const role = block('mail.tf', 'resource "aws_iam_role_policy" "mail"');
  assert.equal(setting(role, 'role'), 'aws_iam_role.mail[each.key].id');
  assert.equal(setting(role, 'policy'), 'data.aws_iam_policy_document.mail[each.key].json');
});

test('each mail role is trusted to its own service\'s Google account alone', () => {
  const trust = block('mail.tf', 'data "aws_iam_policy_document" "mail_trust"');
  const conditions = [...trust.matchAll(/variable\s*=\s*"(.+)"\n\s*values\s*=\s*(.+)/g)].map((each) => each.slice(1));
  assert.deepEqual(conditions, [
    ['accounts.google.com:oaud', '[local.mail_audiences[each.key]]'],
    ['accounts.google.com:aud', '[google_service_account.run[each.key].unique_id]'],
    ['accounts.google.com:sub', '[google_service_account.run[each.key].unique_id]'],
  ]);
  assert.equal(setting(block('mail.tf', 'resource "aws_iam_role" "mail"'), 'assume_role_policy'),
    'data.aws_iam_policy_document.mail_trust[each.key].json');
});

// SNS takes plain text from EventBridge only as a quoted string, one to a line.
test('a tenant that stops or starts sending is told by mail, with the command that starts it again', () => {
  const rule = block('mail.tf', 'resource "aws_cloudwatch_event_rule" "sending"');
  assert.match(rule, /resources\s*=\s*\[for tenant in aws_sesv2_tenant\.codes : tenant\.tenant_arn\]/);
  const target = block('mail.tf', 'resource "aws_cloudwatch_event_target" "sending"');
  assert.equal(setting(target, 'tenant'), '"$.resources[0]"');
  assert.equal(setting(target, 'origin'), '"$.detail.data.origin"');
  const lines = target.match(/<<-EOT\n([\s\S]*?)\n\s*EOT/)[1].split('\n').map((line) => line.trim());
  for (const line of lines) assert.match(line, /^"[^"\\]*"$/);
  // Who paused it decides who can start it again.
  assert.equal(lines[0], '"<what> (by <origin>): <tenant>"');
  assert.equal(lines.at(-1), '"Amazon and you can each pause it. A pause by AWS_SES ends only through Amazon\'s support."');
  assert.ok(lines.join('\n').includes('aws sesv2 update-reputation-entity-customer-managed-status --region us-east-2 '
    + '--reputation-entity-type RESOURCE --reputation-entity-reference <tenant> --sending-status REINSTATED'));
});

test('the mail\'s file holds no email address but the sender\'s, and no account number', () => {
  const text = infra('mail.tf');
  // Written out, or put together from the copy's own sender.
  for (const [address] of text.matchAll(/[^\s"'<>(]+@[^\s"'<>),]+/g)) assert.match(address, /^(codes(-test)?|\$\{copy\.mail_sender\})@/);
  assert.doesNotMatch(text, /\d{12}/);
  assert.doesNotMatch(infra('files.tf'), /@|\d{12}/);
});

test('git lets the two public halves in and no other key', () => {
  const ignored = (name) => {
    const { status } = spawnSync('git', ['-C', path.join(accounts, '..'), 'check-ignore', '--no-index', '-q', `accounts/_infra/${name}`]);
    assert.ok([0, 1].includes(status), `git answered ${status} for ${name}`);
    return status === 0;
  };
  for (const copy of ['test', 'live']) assert.equal(ignored(`files-${copy}.pub.pem`), false, copy);
  for (const name of ['files-test.pem', 'files-test.key.pem', 'files-live.pem', 'files-live.key.pem']) assert.equal(ignored(name), true, name);
});

/**
 * `deploy.sh sample` in a tree that holds the script and the sample, with a stand-in for every program it could
 * reach. git hands over a made-up site tool, and node only notes what it was given, with the files of the folder
 * that it was pointed at.
 */
function sampleTree(t, { check = 0 } = {}) {
  const at = path.join(scratch, `${trees += 1}`);
  const bin = path.join(at, 'bin');
  mkdirSync(path.join(at, 'engine', 'tools', 'site'), { recursive: true });
  mkdirSync(path.join(at, 'accounts'), { recursive: true });
  mkdirSync(bin);
  copyFileSync(path.join(accounts, 'deploy.sh'), path.join(at, 'accounts', 'deploy.sh'));
  cpSync(path.join(accounts, 'sample'), path.join(at, 'accounts', 'sample'), { recursive: true });
  writeFileSync(path.join(at, 'engine', 'tools', 'site', 'deploy.mjs'), '');
  execFileSync('tar', ['-cf', path.join(at, 'tool.tar'), '-C', path.join(at, 'engine'), 'tools']);
  const stub = (tool, script) => {
    writeFileSync(path.join(bin, tool), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  };
  const note = `echo "$(basename "$0") $*" >> "${at}/calls"`;
  stub('git', `case "$3" in cat-file) exit 0 ;; archive) cat "${at}/tool.tar" ;; *) exit 1 ;; esac`);
  for (const tool of ['gcloud', 'curl', 'npx', 'terraform', 'aws']) stub(tool, `${note}\nexit 1`);
  stub('node', `${note}
all="$*"
while [ $# -gt 0 ]; do
  case "$1" in --public|--dir) (cd "$2" && find . -type f | sort) >> "${at}/shown" ;; esac
  shift
done
case "$all" in *' check '*) exit ${check} ;; esac`);
  const run = (...args) => spawnSync('/bin/bash', [path.join(at, 'accounts', 'deploy.sh'), ...args], {
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: at, ENGINE: path.join(at, 'engine') }, encoding: 'utf8',
  });
  const lines = (file) => (existsSync(path.join(at, file)) ? readFileSync(path.join(at, file), 'utf8').trim().split('\n') : []);
  return { at, run, calls: () => lines('calls'), shown: () => lines('shown') };
}

test('deploy.sh sample --dry-run: one path, no root file, nothing from paid/', (t) => {
  const { run, calls, shown } = sampleTree(t);
  const { status, stdout, stderr } = run('sample', '--dry-run');
  assert.equal(status, 0, `${stdout}${stderr}`);
  assert.deepEqual(calls(), [
    'node accounts/tools/files.mjs check sample/r1 accounts/sample/paid/r1 --copy test --public accounts/public/sample',
    'node accounts/public/site-tool/tools/site/deploy.mjs --project fps-csarko --site fps-csarko --path /account-sample '
      + '--dir accounts/public/sample --dry-run',
  ]);
  // What is checked and what is published are the same files, and the paid ones are not among them.
  assert.deepEqual(shown(), ['./index.html', './index.html']);
});

test('deploy.sh sample stops where the paid files do not pass the check, and takes no other word', (t) => {
  const refused = sampleTree(t, { check: 1 });
  const { status, stderr } = refused.run('sample');
  assert.equal(status, 1);
  assert.match(stderr, /nothing was published/);
  assert.equal(refused.calls().length, 1);

  const other = sampleTree(t);
  for (const args of [['sample', '--channel'], ['sample', '--dry-run', 'x']]) assert.equal(other.run(...args).status, 1);
  assert.deepEqual(other.calls(), []);
});

test('deploy.sh and fronts/deploy.sh take the site tool from the same commit of the engine', () => {
  const commit = (text) => /(?:ENGINE_COMMIT|commit)=([0-9a-f]{40})/.exec(text)[1];
  assert.equal(commit(read('deploy.sh')), commit(read('../fronts/deploy.sh')));
});
