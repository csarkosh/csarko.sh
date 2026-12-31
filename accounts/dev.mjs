/**
 * dev.mjs: the whole of accounts on this computer: the service with a store in memory, stand-ins
 * for Google, Stripe, Amazon and the delivery of the paid files, and the files of the sites, all on one port. The owner's tools reach this copy's
 * data through it, since that data is in its memory and nowhere else.
 *
 *   node accounts/dev.mjs
 */

import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pickLanguage } from '../words/languages.mjs';
import { build } from './build.mjs';
import { copyOf } from './copies.mjs';
import { createServer, readBody, send } from './src/http.mjs';
import { readConfig } from './src/config.mjs';
import { createLimits } from './src/limits.mjs';
import { createLog } from './src/log.mjs';
import { createProviders, createService } from './src/service.mjs';
import { createMemoryStore } from './src/store.mjs';
import { run as runGive } from './tools/give.mjs';
import { run as runPeople } from './tools/people.mjs';
import { run as runSwitch } from './tools/switch.mjs';
import { createFakeResolver } from './test/fakes/dns.mjs';
import { createFakeFiles } from './test/fakes/files.mjs';
import { PEOPLE, createFakeGoogle } from './test/fakes/google.mjs';
import { createFakeMail } from './test/fakes/mail.mjs';
import { createFakeStripe } from './test/fakes/stripe.mjs';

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
const TOOLS = { switch: runSwitch, people: runPeople, give: runGive };
const MAX_TOOL_BYTES = 10_240;
// The policy of the store page, which Hosting sends by the rules of the store's site in the firebase.json at the root:
// the account pages stand in a frame there. Without `upgrade-insecure-requests`, which this copy does not speak.
export const STORE_POLICY = "default-src 'none'; script-src 'self' https://accounts.csarko.sh; "
  + "connect-src 'self' https://accounts.csarko.sh; img-src 'self'; font-src 'self'; style-src 'self' 'unsafe-inline'; "
  + "frame-src https://accounts.csarko.sh; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// What Hosting sends with a file of the live site, by the rules of firebase.json: every rule that
// matches the path counts, and the later one wins. The policy does not ask for https, which this
// copy does not speak: its pages' own scripts would be asked for there.
async function hostingHeaders(copy) {
  const { hosting } = JSON.parse(await readFile(path.join(HERE, 'firebase.json'), 'utf8'));
  const rules = hosting.find((each) => each.public === 'public/live').headers.map(({ source, headers }) => {
    // Only the three shapes of source the file uses are understood: all, all under a path, and one path.
    if (source !== '**' && !/^\/[^*?@{}()[\]]*(\*\*)?$/.test(source)) throw new Error(`no way to match the header source ${source}`);
    const under = source.endsWith('**');
    return { matches: (asked) => (under ? asked.startsWith(source.slice(0, -2)) : asked === source), headers };
  });
  // The policy names the live copy's sites: here they are this copy's.
  const live = copyOf('live');
  return (asked) => {
    const found = {};
    for (const { headers } of rules.filter((rule) => rule.matches(asked))) {
      for (const { key, value } of headers) found[key.toLowerCase()] = value;
    }
    found['content-security-policy'] &&= found['content-security-policy'].replace('; upgrade-insecure-requests', '')
      .replace(live.games, copy.games).replace(live.films, copy.films).replace(live.store, copy.store);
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
// real host, "/signin" finds signin.html or signin/index.html, and where the site has an i18n root in `i18n`,
// the file of the reader's language under it comes before the ordinary one.
async function fileFor(url, folders, i18n) {
  let asked;
  try {
    asked = path.posix.normalize(decodeURIComponent(url.split('?')[0]));
  } catch {
    return null;
  }
  if (!asked.startsWith('/')) return null; // "*", or a whole address
  return (i18n && await named(`${i18n}${asked}`, folders)) || named(asked, folders);
}

async function named(asked, folders) {
  const [start, folder] = folders.find(([each]) => asked.startsWith(each));
  const file = path.join(folder, asked.slice(start.length));
  const names = asked.endsWith('/') ? [path.join(file, 'index.html')] : [file, `${file}.html`, path.join(file, 'index.html')];
  for (const name of names) {
    try {
      return { name, content: await readFile(name) };
    } catch {
      // Not there, or a folder: try the next.
    }
  }
  return null;
}

// `hosting` gives the headers for a path, where this file knows those that Hosting sends there. There a
// missing address gets the folder's 404.html, as on Hosting, with the headers that every page has. `root` is
// the site's i18n root.
async function sendFile(req, res, folders, root, hosting) {
  const reading = ['GET', 'HEAD'].includes(req.method);
  const i18n = root && `${root}/${pickLanguage(req.headers['accept-language'])}`;
  let found = reading ? await fileFor(req.url, folders, i18n) : null;
  let status = 200;
  let asked = req.url.split('?')[0];
  if (!found && reading && hosting) {
    status = 404;
    asked = '/404.html';
    found = await fileFor(asked, folders, i18n);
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
 * `copy` replaces fields of the local copy, `keys` replaces the keys of Google, Stripe or the files (null turns it off),
 * `mail` the settings of the sender (null turns it off), `timeout` is how long a provider is waited for,
 * `mailTimeout` how long one mail is, and `pause` stands in for the waits before an answer. `print` gets each log line as it is written.
 * `folder` is where the files it serves are: its public/local, sample, test/site and ../fronts/public.
 */
export async function startLocal({
  port = 4180, now = Date.now, copy: changes, keys, mail, timeout, mailTimeout, pause, print, folder = HERE,
} = {}) {
  const at = (name) => `http://${name}.csarko.localhost:${port}`;
  const copy = { ...copyOf('local'), origin: at('accounts'), games: at('games'), films: at('films'), store: at('store'), ...changes };
  const store = createMemoryStore();
  const lines = [];
  const log = createLog((line) => {
    lines.push(line);
    print?.(line);
  });
  // Made anew at each start: they open nothing but the stand-in.
  const made = (...parts) => [...parts, randomBytes(24).toString('hex')].join('_');
  const stripe = { key: made('rk', 'test'), hook: made('whsec') };
  const pair = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const fakes = {
    google: createFakeGoogle({
      origin: at('google'), now,
      client: { id: 'local-google', secret: 'local-secret', redirectUri: `${copy.origin}/auth/google` },
    }),
    stripe: createFakeStripe({ origin: at('checkout'), hook: `${copy.origin}/hooks/stripe`, secret: stripe.hook, key: stripe.key, now }),
    mail: createFakeMail({ origin: at('mail'), now }),
    files: createFakeFiles({ origin: at('files'), publicKey: pair.publicKey, root: path.join(folder, 'sample', 'paid'), now }),
  };
  // Nothing on this computer asks a real name server.
  const resolver = createFakeResolver();
  // What the service is given as its keys, and it sends its messages by itself, as Stripe does.
  Object.assign(fakes.stripe, { client: stripe, auto: true });
  // What config.mjs would read, with the stand-ins' keys.
  const sending = {
    role: 'arn:aws:iam::000000000000:role/local', audience: 'local', from: 'codes@code.csarko.localhost', set: 'local',
    known: 'local-known', other: 'local-other',
  };
  const config = {
    ...readConfig({ COPY: 'local' }), copy,
    keys: { google: fakes.google.client, stripe, files: { key: pair.privateKey }, ...keys },
    files: { origin: at('files'), keyId: 'local' },
    mail: mail === undefined ? sending : mail,
  };
  const { app, routes, orders, resume, idle } = createService({
    copy,
    store,
    providers: createProviders({
      copy,
      keys: config.keys,
      endpoints: { google: fakes.google.endpoints },
      now,
      timeout,
    }),
    limits: createLimits({ now, log }),
    log,
    now,
    config,
    endpoints: { stripe: fakes.stripe.origin, mail: fakes.mail.endpoints },
    resolver,
    pause,
    mailTimeout,
  });

  const front = (name) => [
    ['/account-sample/', path.join(folder, 'sample')],
    ['/test/', path.join(folder, 'test', 'site')],
    ['/', path.join(folder, '..', 'fronts', 'public', name)],
  ];
  const own = [['/', path.join(folder, 'public', 'local')]];
  const headers = await hostingHeaders(copy);
  const policy = STORE_POLICY.replaceAll(copyOf('live').origin, copy.origin);
  // The titles that stand in here for real ones are none of the store's, and keep their own rules.
  const storeHeaders = (asked) => (/^\/(test|account-sample)\//.test(asked) ? {} : { 'content-security-policy': policy });
  const handlers = {
    accounts: (req, res) => {
      if (req.url === '/local/tool') answerTool(req, res, { store, copy });
      else if (SERVICE_PATHS.test(req.url)) app(req, res);
      else sendFile(req, res, own, '/l', headers);
    },
    games: (req, res) => sendFile(req, res, front('games')),
    films: (req, res) => sendFile(req, res, front('films'), '/l'),
    store: (req, res) => sendFile(req, res, front('store'), '/l', storeHeaders),
    google: fakes.google.handle,
    checkout: fakes.stripe.handle,
    mail: fakes.mail.handle,
    files: fakes.files.handle,
  };
  const byHost = new Map(Object.entries(handlers).map(([name, handle]) => [`${name}.csarko.localhost:${port}`, handle]));
  const answer = (req, res) => {
    const handle = byHost.get(req.headers.host);
    if (handle) handle(req, res);
    else res.writeHead(404).end();
  };

  const servers = [];
  const close = () => {
    fakes.stripe.close();
    return Promise.all(servers.map((server) => new Promise((closed) => {
      server.close(closed);
      server.closeAllConnections();
    })));
  };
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
  return { origin: copy.origin, store, fakes, resolver, lines, routes, orders, resume, idle, close };
}

// The real path, or a run through a symbolic link would quietly start nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await build(copyOf('local'));
  const local = await startLocal({ print: (line) => console.log(line) });
  const { games, films, store } = copyOf('local');
  console.log([
    `Accounts  ${local.origin}`,
    `Games     ${games}`,
    `Films     ${films}`,
    `Store     ${store}`,
    `Mails     ${local.fakes.mail.endpoints.ses}`,
    `Made-up people at Google: ${PEOPLE.map(({ name, email }) => `${name} (${email})`).join(', ')}`,
    'Ctrl+C ends it.',
  ].join('\n'));
}
