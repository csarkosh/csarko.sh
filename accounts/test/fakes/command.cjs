// Stands in for gcloud, terraform, npx, curl, git and node in the tests of the owner's commands. It writes
// down what it was asked and answers from answers.json. Only `node` goes on to the real program.
const { spawnSync } = require('node:child_process');
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const [dir, name, ...args] = process.argv.slice(2);
const answers = JSON.parse(readFileSync(path.join(dir, 'answers.json'), 'utf8'));
const log = path.join(dir, 'calls.jsonl');
const call = { name, args, env: process.env };
if (args.includes('--data-file=-')) call.input = readFileSync(0, 'utf8');
appendFileSync(log, `${JSON.stringify(call)}\n`);

const say = (text) => process.stdout.write(text);
const asked = (...words) => words.every((word, i) => args[i] === word);
const line = [name, ...args].join(' ');

function fail(why, code = 1) {
  process.stderr.write(`stand-in ${name}: ${why}\n`);
  process.exit(code);
}

// The file Hosting would send for a path, with clean addresses.
function served(pathname, language) {
  // As with the i18n root /l: the file of the reader's language comes before the ordinary one.
  const own = language ? `/l/${require('../../../words/languages.mjs').pickLanguage(language)}` : null;
  const names = (each) => [each, `${each}.html`, `${each}/index.html`];
  for (const file of [...(own ? names(`${own}${pathname}`) : []), ...names(pathname)]) {
    try {
      return readFileSync(path.join(answers.site, file.endsWith('/') ? `${file}index.html` : file));
    } catch {
      // Not under this name.
    }
  }
  return fail(`404 ${pathname}`, 22);
}

// A secret that keeps its versions, for the tests where two runs meet: `kept` lists what it holds at
// first, and `meanwhile` is what another run stores, once, just after the read or just before the add.
function keptSecret() {
  const file = path.join(dir, 'secret.json');
  const held = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8'))
    : { versions: answers.kept.map((data) => ({ data, state: 'ENABLED' })), met: false };
  // Gives the new version's number.
  const store = (data) => held.versions.push({ data, state: 'ENABLED' });
  const meet = (at) => {
    if (held.met || answers.meanwhile?.at !== at) return;
    held.met = true;
    store(answers.meanwhile.data);
  };
  const numberOf = (name) => (name === 'latest' ? held.versions.length : Number(name));
  const [, , verb, name] = args;
  if (verb === 'describe') say(`${numberOf(name)}\n`);
  else if (verb === 'list') say(held.versions.map(({ state }, i) => `${i + 1}\t${state}\n`).reverse().join(''));
  else if (verb === 'add') {
    meet('add');
    say(`${store(call.input)}\n`);
  } else {
    const version = held.versions[numberOf(name) - 1];
    if (!version || version.state === 'DESTROYED') fail(`version ${name} is not there`);
    if (verb === 'access') {
      say(`${version.data}\n`);
      meet('read');
    } else if (verb === 'destroy') {
      version.state = 'DESTROYED';
      delete version.data;
    } else fail(`no answer for ${line}`, 99);
  }
  writeFileSync(file, JSON.stringify(held));
}

const commands = {
  node() {
    process.exit(spawnSync(process.execPath, args, { stdio: 'inherit' }).status ?? 1);
  },
  terraform() {
    if (args.includes('init')) return;
    if (!Object.hasOwn(answers.outputs, args.at(-1))) fail('Output not found');
    say(answers.outputs[args.at(-1)]);
  },
  git() {
    if (asked('status')) say(answers.git.status);
    else if (asked('rev-parse', '--short')) say(`${answers.git.head.slice(0, 7)}\n`);
    else if (asked('rev-parse', 'HEAD')) say(`${answers.git.head}\n`);
    else if (asked('rev-parse', 'origin/master')) say(`${answers.git.master}\n`);
    else if (!asked('fetch')) fail(`no answer for ${line}`, 99);
  },
  gcloud() {
    if (answers.kept && asked('secrets', 'versions')) keptSecret();
    else if (asked('secrets', 'versions', 'describe')) {
      // Unless a test says otherwise, the newest version is the one before what `add` will give.
      say(`${answers.latest ?? Number(answers.added) - 1}\n`);
    } else if (asked('secrets', 'versions', 'access')) {
      if (answers.slow) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, answers.slow);
      say(`${answers.stored}\n`);
    } else if (asked('secrets', 'versions', 'add')) say(`${answers.added}\n`);
    else if (asked('secrets', 'versions', 'list')) say(answers.versions);
    else if (asked('secrets', 'versions', 'destroy')) {
      // The real service refuses a version that is destroyed already.
      if (answers.versions.split('\n').includes(`${args[3]}\tDESTROYED`)) fail(`version ${args[3]} is destroyed already`);
    } else if (!asked('run', 'deploy') && !asked('run', 'services', 'update')) {
      fail(`no answer for ${line}`, 99);
    }
  },
  npx() {},
  curl() {
    const url = new URL(args.find((arg) => arg.startsWith('https://')));
    // The store page as -w sends it: its words, and the status under them. Null where nothing answers.
    if (url.host === 'store.csarko.sh') {
      if (answers.store === null) fail('could not resolve host', 6);
      say(answers.store);
      return;
    }
    if (url.pathname === '/health') {
      const tries = readFileSync(log, 'utf8').split('\n').filter((each) => each.includes('/health"')).length;
      if (tries <= answers.unhealthy) fail('503', 22);
    } else if (url.pathname === '/api/start') {
      // Calls that name a page are answered in turn, and the last answer goes on.
      const named = (words) => words.some((word) => word.startsWith('Origin: '));
      const nth = readFileSync(log, 'utf8').trim().split('\n').filter((each) => named(JSON.parse(each).args)).length;
      const code = named(args) ? answers.starts[Math.min(nth, answers.starts.length) - 1] : answers.startCode;
      say(code);
      if (code === '000') fail('no answer', 7);
    } else if (url.pathname === '/auth/google') say(answers.wayBack);
    else if (answers.stale.includes(url.host)) say('an older page');
    else {
      const header = args.find((arg) => arg.startsWith('Accept-Language:')) ?? '';
      process.stdout.write(served(url.pathname, answers.deaf ? '' : header.slice('Accept-Language:'.length).trim()));
    }
  },
};

// Ctrl+C or a closed window while this command runs: the signal goes to everything in the terminal, so
// only a test that runs the script in a terminal of its own may ask for it. With `caught` the program
// ends by itself instead of by the signal.
const { interrupt } = answers;
if (interrupt && line.startsWith(interrupt.at)) {
  if (interrupt.caught) process.on(interrupt.signal, () => {});
  process.kill(0, interrupt.signal);
  if (!interrupt.caught) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  process.exit(1);
}

const failing = answers.fail.some((start) => line.startsWith(start));
if (failing) fail('failed as the test asked');
commands[name]();
