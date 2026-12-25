// Stands in for gcloud, terraform, npx, curl, git and node in the tests of the owner's commands. It writes
// down what it was asked and answers from answers.json. Only `node` goes on to the real program.
const { spawnSync } = require('node:child_process');
const { appendFileSync, readFileSync } = require('node:fs');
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
function served(pathname) {
  for (const file of [pathname, `${pathname}.html`, `${pathname}/index.html`]) {
    try {
      return readFileSync(path.join(answers.site, file.endsWith('/') ? `${file}index.html` : file));
    } catch {
      // Not under this name.
    }
  }
  return fail(`404 ${pathname}`, 22);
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
    if (asked('secrets', 'versions', 'access')) {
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
    else process.stdout.write(served(url.pathname));
  },
};

const failing = answers.fail.some((start) => line.startsWith(start));
if (failing) fail('failed as the test asked');
commands[name]();
