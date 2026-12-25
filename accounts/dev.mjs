/**
 * dev.mjs: the whole of accounts on this computer: the service with a store in memory, stand-ins
 * for Google and Apple, and the files of the three sites, all on one port.
 *
 *   node accounts/dev.mjs
 */

import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyOf } from './copies.mjs';
import { createLimits } from './src/limits.mjs';
import { createLog } from './src/log.mjs';
import { createProviders, createService } from './src/service.mjs';
import { createMemoryStore } from './src/store.mjs';
import { PEOPLE as APPLE_PEOPLE, createFakeApple } from './test/fakes/apple.mjs';
import { PEOPLE as GOOGLE_PEOPLE, createFakeGoogle } from './test/fakes/google.mjs';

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

async function sendFile(req, res, folders) {
  const found = ['GET', 'HEAD'].includes(req.method) ? await fileFor(req.url, folders) : null;
  if (!found) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found\n');
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[path.extname(found.name)] ?? 'application/octet-stream',
    'content-length': found.content.length,
    'cache-control': 'no-cache',
  }).end(found.content);
}

/**
 * `copy` replaces fields of the local copy, `keys` replaces a provider's keys (null turns it off)
 * and `timeout` is how long a provider is waited for. `print` gets each log line as it is written.
 */
export async function startLocal({ port = 4180, now = Date.now, copy: changes, keys, timeout, print } = {}) {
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
    apple: createFakeApple({
      origin: at('apple'), now,
      client: { id: 'local-apple', redirectUri: `${copy.origin}/auth/apple` },
    }),
  };
  const app = createService({
    copy,
    store,
    providers: createProviders({
      copy,
      keys: { google: fakes.google.client, apple: fakes.apple.client, ...keys },
      endpoints: { google: fakes.google.endpoints, apple: fakes.apple.endpoints },
      now,
      timeout,
    }),
    limits: createLimits({ now, log }),
    log,
    now,
  });

  const front = (name) => [
    ['/account-sample/', path.join(HERE, 'sample')],
    ['/test/', path.join(HERE, 'test', 'site')],
    ['/', path.join(HERE, '..', 'fronts', 'public', name)],
  ];
  const own = [['/', path.join(HERE, 'public', 'local')]];
  const handlers = {
    accounts: (req, res) => (SERVICE_PATHS.test(req.url) ? app(req, res) : sendFile(req, res, own)),
    games: (req, res) => sendFile(req, res, front('games')),
    films: (req, res) => sendFile(req, res, front('films')),
    google: fakes.google.handle,
    apple: fakes.apple.handle,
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
      const server = http.createServer(answer);
      await once(server.listen(port, host), 'listening');
      servers.push(server);
    }
  } catch (error) {
    await close();
    throw error;
  }
  return { origin: copy.origin, store, fakes, lines, close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const local = await startLocal({ print: (line) => console.log(line) });
  const { games, films } = copyOf('local');
  console.log([
    `Accounts  ${local.origin}`,
    `Games     ${games}`,
    `Films     ${films}`,
    `Made-up people at Google: ${GOOGLE_PEOPLE.map(({ name, email }) => `${name} (${email})`).join(', ')}`,
    `Made-up people at Apple:  ${APPLE_PEOPLE.map(({ name }) => name).join(', ')}`,
    'Ctrl+C ends it.',
  ].join('\n'));
}
