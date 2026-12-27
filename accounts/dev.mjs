/**
 * dev.mjs: the whole of accounts on this computer: the service with a store in memory, a stand-in
 * for Google, and the files of the three sites, all on one port. The owner's tools reach this copy's
 * data through it, since that data is in its memory and nowhere else.
 *
 *   node accounts/dev.mjs
 */

import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from './build.mjs';
import { copyOf } from './copies.mjs';
import { createServer, readBody, send } from './src/http.mjs';
import { createLimits } from './src/limits.mjs';
import { createLog } from './src/log.mjs';
import { createProviders, createService } from './src/service.mjs';
import { createMemoryStore } from './src/store.mjs';
import { run as runPeople } from './tools/people.mjs';
import { run as runSwitch } from './tools/switch.mjs';
import { PEOPLE, createFakeGoogle } from './test/fakes/google.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SERVICE_PATHS = /^\/(api|auth|hooks)\/|^\/health(\?|$)/;
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};
const TOOLS = { switch: runSwitch, people: runPeople };
const MAX_TOOL_BYTES = 10_240;

// What Hosting sends with a file of the live site, by the rules of firebase.json: every rule that
// matches the path counts, and the later one wins. The policy does not ask for https, which this
// copy does not speak: its pages' own scripts would be asked for there.
async function hostingHeaders() {
  const { hosting } = JSON.parse(await readFile(path.join(HERE, 'firebase.json'), 'utf8'));
  const rules = hosting.find((each) => each.public === 'public/live').headers.map(({ source, headers }) => {
    // Only the two shapes of source the file uses are understood.
    if (source !== '**' && !/^\/[^*?@{}()[\]]*\*\*$/.test(source)) throw new Error(`no way to match the header source ${source}`);
    return { start: source.slice(0, -2), headers };
  });
  return (asked) => {
    const found = {};
    for (const { start, headers } of rules.filter((rule) => asked.startsWith(rule.start))) {
      for (const { key, value } of headers) found[key.toLowerCase()] = value;
    }
    found['content-security-policy'] &&= found['content-security-policy'].replace('; upgrade-insecure-requests', '');
    return found;
  };
}

// A command of the owner's, run on this copy's data. The header is what no web page can send here:
// a browser asks first whether it may, and is told there is nothing.
async function answerTool(req, res, { store, copy }) {
  if (req.method !== 'POST' || req.headers['x-local-tool'] !== '1') {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found\n');
    return;
  }
  const lines = [];
  try {
    const { tool, args } = JSON.parse(await readBody(req, MAX_TOOL_BYTES));
    if (!Object.hasOwn(TOOLS, tool) || !Array.isArray(args) || !args.every((word) => typeof word === 'string')) {
      throw new TypeError('no such tool, or its words are not text');
    }
    const code = await TOOLS[tool]({ store, copy, args, print: (line) => lines.push(line) });
    send(res, { body: { lines, code } });
  } catch (error) {
    send(res, { status: 400, body: { lines: [`The local copy could not do that: ${error.message}`], code: 1 } });
  }
}

// The file a path names in `folders`, a list of [start of the path, folder] whose last start is "/".
// The path is made plain before it is joined to a folder, so no ".." reaches outside one. As on the
// real host, "/signin" finds signin.html or signin/index.html.
async function fileFor(url, folders) {
  let asked;
  try {
    asked = path.posix.normalize(decodeURIComponent(url.split('?')[0]));
  } catch {
    return null;
  }
  if (!asked.startsWith('/')) return null; // "*", or a whole address
  const [start, folder] = folders.find(([each]) => asked.startsWith(each));
  const named = path.join(folder, asked.slice(start.length));
  const names = asked.endsWith('/') ? [path.join(named, 'index.html')] : [named, `${named}.html`, path.join(named, 'index.html')];
  for (const name of names) {
    try {
      return { name, content: await readFile(name) };
    } catch {
      // Not there, or a folder: try the next.
    }
  }
  return null;
}

// `hosting` gives the headers of firebase.json for a path, where the site is one of its sites. There a
// missing address gets the folder's 404.html, as on Hosting, with the headers that every page has.
async function sendFile(req, res, folders, hosting) {
  const reading = ['GET', 'HEAD'].includes(req.method);
  let found = reading ? await fileFor(req.url, folders) : null;
  let status = 200;
  let asked = req.url.split('?')[0];
  if (!found && reading && hosting) {
    status = 404;
    asked = '/404.html';
    found = await fileFor(asked, folders);
  }
  if (!found) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found\n');
    return;
  }
  res.writeHead(status, {
    'content-type': TYPES[path.extname(found.name)] ?? 'application/octet-stream',
    'content-length': found.content.length,
    'cache-control': 'no-cache',
    ...hosting?.(asked),
  }).end(found.content);
}

/**
 * `copy` replaces fields of the local copy, `keys` replaces a provider's keys (null turns it off)
 * and `timeout` is how long a provider is waited for. `print` gets each log line as it is written.
 * `folder` is where the files it serves are: its public/local, sample, test/site and ../fronts/public.
 */
export async function startLocal({ port = 4180, now = Date.now, copy: changes, keys, timeout, print, folder = HERE } = {}) {
  const at = (name) => `http://${name}.csarko.localhost:${port}`;
  const copy = { ...copyOf('local'), origin: at('accounts'), games: at('games'), films: at('films'), ...changes };
  const store = createMemoryStore();
  const lines = [];
  const log = createLog((line) => {
    lines.push(line);
    print?.(line);
  });
  const fakes = {
    google: createFakeGoogle({
      origin: at('google'), now,
      client: { id: 'local-google', secret: 'local-secret', redirectUri: `${copy.origin}/auth/google` },
    }),
  };
  const { app, resume } = createService({
    copy,
    store,
    providers: createProviders({
      copy,
      keys: { google: fakes.google.client, ...keys },
      endpoints: { google: fakes.google.endpoints },
      now,
      timeout,
    }),
    limits: createLimits({ now, log }),
    log,
    now,
  });

  const front = (name) => [
    ['/account-sample/', path.join(folder, 'sample')],
    ['/test/', path.join(folder, 'test', 'site')],
    ['/', path.join(folder, '..', 'fronts', 'public', name)],
  ];
  const own = [['/', path.join(folder, 'public', 'local')]];
  const headers = await hostingHeaders();
  const handlers = {
    accounts: (req, res) => {
      if (req.url === '/local/tool') answerTool(req, res, { store, copy });
      else if (SERVICE_PATHS.test(req.url)) app(req, res);
      else sendFile(req, res, own, headers);
    },
    games: (req, res) => sendFile(req, res, front('games')),
    films: (req, res) => sendFile(req, res, front('films')),
    google: fakes.google.handle,
  };
  const byHost = new Map(Object.entries(handlers).map(([name, handle]) => [`${name}.csarko.localhost:${port}`, handle]));
  const answer = (req, res) => {
    const handle = byHost.get(req.headers.host);
    if (handle) handle(req, res);
    else res.writeHead(404).end();
  };

  const servers = [];
  const close = () => Promise.all(servers.map((server) => new Promise((closed) => {
    server.close(closed);
    server.closeAllConnections();
  })));
  try {
    // Both, because a name under localhost stands for either, and only this computer reaches them.
    for (const host of ['127.0.0.1', '::1']) {
      const server = createServer(answer);
      await once(server.listen(port, host), 'listening');
      servers.push(server);
    }
  } catch (error) {
    await close();
    throw error;
  }
  return { origin: copy.origin, store, fakes, lines, resume, close };
}

// The real path, or a run through a symbolic link would quietly start nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await build(copyOf('local'));
  const local = await startLocal({ print: (line) => console.log(line) });
  const { games, films } = copyOf('local');
  console.log([
    `Accounts  ${local.origin}`,
    `Games     ${games}`,
    `Films     ${films}`,
    `Made-up people at Google: ${PEOPLE.map(({ name, email }) => `${name} (${email})`).join(', ')}`,
    'Ctrl+C ends it.',
  ].join('\n'));
}
