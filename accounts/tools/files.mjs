/**
 * files.mjs: puts a title's paid files into the private storage, and checks what is there.
 *
 *   node accounts/tools/files.mjs upload <title> <folder> --copy <test|live>
 *   node accounts/tools/files.mjs check <title>/<release> <folder> --copy <test|live> --public <built folder>
 *
 * The folder's own name is the release, r and a number such as r2, and a release is never written over.
 * <release>.list.json, beside it, says what was uploaded, and is there only when the upload finished.
 * check.txt, beside the releases, is what a check of the delivery asks for.
 *
 * `check` compares the folder, the list file and what is stored, and looks in the public build, by their bytes,
 * for the paid files of every release of the title, of both copies. Handed a Stripe key, in STRIPE_KEY for the command, it also compares the title's
 * price at Stripe with the list of titles.
 *
 * It uses the installed aws command with the owner's login, and asks Terraform for the storage's name.
 */

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify, stripVTControlCharacters } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import { copyOf } from '../copies.mjs';
import { PriceDiffers, StripeError, createStripe } from '../src/stripe.mjs';
import { folderOf, titleOf } from '../titles.mjs';

const USAGE = 'usage: node accounts/tools/files.mjs upload <title> <folder> --copy <test|live>, or '
  + 'check <title>/<release> <folder> --copy <test|live> --public <built folder>';

export const CHECK_TEXT = 'csarko.sh: paid files are served from this folder.\n';

const REGION = 'us-west-1';
const AT_ONCE = 8;
// A name under a release never changes what it holds.
const CACHE_CONTROL = 'public, max-age=31536000, immutable';
// By the ending. One that is not here is refused, so that a wrong type is never served for a year.
const TYPES = {
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  html: 'text/html; charset=utf-8',
  json: 'application/json',
  txt: 'text/plain; charset=utf-8',
  vtt: 'text/vtt; charset=utf-8',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  avif: 'image/avif',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  woff2: 'font/woff2',
  wasm: 'application/wasm',
  glb: 'model/gltf-binary',
  ktx2: 'image/ktx2',
  bin: 'application/octet-stream',
  // Noise Floor's own binary files: floors, the things on them, skinned bodies, movements.
  nfw: 'application/octet-stream',
  nfm: 'application/octet-stream',
  nfs: 'application/octet-stream',
  nfa: 'application/octet-stream',
};
// Video, pictures, sound and woff2 are packed already, so brotli is not tried on them.
const PACKED = new Set([
  'mp4', 'webm', 'webp', 'avif', 'png', 'jpg', 'jpeg', 'gif', 'mp3', 'ogg', 'opus', 'wav', 'm4a', 'flac', 'woff2',
]);
const RELEASE = /^r(0|[1-9]\d*)$/;
// The release that a name in a title's folder belongs to.
const RELEASE_OF = /^r(0|[1-9]\d*)(?:\/|\.list\.json$)/;

const compress = promisify(brotliCompress);
const endingOf = (name) => path.extname(name).slice(1);
const hashOf = (content) => createHash('sha256').update(content).digest('hex');

// Something that the owner has to put right. Its message is printed as it is.
class Refusal extends Error {}

async function entriesOf(dir) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    throw new Refusal(`There is no folder at ${dir}.`);
  }
}

// The names of the paid files, with / between folders. Anything that might go up by accident is refused.
async function paidNames(dir) {
  const names = [];
  const visit = async (under) => {
    for (const entry of await entriesOf(path.join(dir, under))) {
      const name = under ? `${under}/${entry.name}` : entry.name;
      if (entry.name.startsWith('.')) throw new Refusal(`${name} is hidden: take it out of the folder and run this again.`);
      if (entry.isSymbolicLink()) throw new Refusal(`${name} is a link: put the file itself there and run this again.`);
      if (entry.isDirectory()) {
        await visit(name);
        continue;
      }
      if (!entry.isFile()) throw new Refusal(`${name} is not a file: take it out of the folder and run this again.`);
      if (!Object.hasOwn(TYPES, endingOf(name))) {
        throw new Refusal(`${name} has an ending this tool does not know: add its type to accounts/tools/files.mjs, or take it out.`);
      }
      names.push(name);
    }
  };
  await visit('');
  if (!names.length) throw new Refusal(`${dir} holds no files.`);
  return names.sort();
}

// Every file of a public build, hidden and linked ones too, since any of them could be served.
async function everyFile(dir) {
  const files = [];
  const seen = new Set(); // a link may lead back to where it came from
  const visit = async (under) => {
    const at = path.join(dir, under);
    const entries = await entriesOf(at);
    const real = await realpath(at);
    if (seen.has(real)) return;
    seen.add(real);
    for (const entry of entries) {
      const name = under ? `${under}/${entry.name}` : entry.name;
      if ((await stat(path.join(dir, name))).isDirectory()) await visit(name);
      else files.push(name);
    }
  };
  await visit('');
  if (!files.length) throw new Refusal(`${dir} holds no files: give --public the folder that is deployed.`);
  return files;
}

// Runs `work` on every item, a few at a time. After a failure nothing new is started, and what is on
// its way is waited for. Resolves to the first failure, or null.
async function inTurns(items, work) {
  let next = 0;
  let failed = null;
  const lane = async () => {
    while (!failed && next < items.length) {
      const item = items[next];
      next += 1;
      try {
        await work(item);
      } catch (error) {
        failed ??= { item, error };
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, lane));
  return failed;
}

// One file as it is stored, and its line in the list file.
async function prepare(source, name) {
  const content = await readFile(path.join(source, name));
  const packed = PACKED.has(endingOf(name)) ? null : await compress(content, {
    params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY },
  });
  // At least 5% smaller, or it is not worth a browser's time to unpack.
  const br = packed !== null && packed.length < content.length && packed.length * 20 <= content.length * 19;
  const body = br ? packed : content;
  const line = { name, size: content.length, sha256: hashOf(content), stored: body.length, encoding: br ? 'br' : null };
  return { body, line };
}

async function upload({ storage, title, copy, source, print }) {
  const folder = folderOf(title, copy);
  const release = path.basename(path.resolve(source));
  const number = RELEASE.exec(release)?.[1];
  const names = number === undefined ? [] : await paidNames(source);

  const held = (await storage.list(`${folder}/`)).map(({ key }) => key.slice(folder.length + 1));
  const taken = new Set(held.map((name) => RELEASE_OF.exec(name)?.[1]).filter(Boolean).map(Number));
  const free = `r${Math.max(Number(number ?? 0), ...taken) + 1}`;
  if (number === undefined) {
    print(`The folder's name is the release, r and a number, not ${release}. The next free one is ${free}.`);
    return 1;
  }
  if (taken.has(Number(number))) {
    print(`${release} is stored already, and nothing was changed. The next free release is ${free}: name the folder so.`);
    return 1;
  }

  const made = `${title.id}/${release}`;
  const unfinished = (what, error) => {
    print(`${what} did not go up: ${error.message}`);
    print(`${made} is unfinished. ${free} is free: give the folder that name and run this again.`);
    return 1;
  };
  const put = (name, body, type, encoding = null) => (
    storage.put(`${folder}/${name}`, body, { type, cacheControl: CACHE_CONTROL, encoding })
  );

  const lines = new Map();
  const failed = await inTurns(names, async (name) => {
    const { body, line } = await prepare(source, name);
    await put(`${release}/${name}`, body, TYPES[endingOf(name)], line.encoding);
    lines.set(name, line);
  });
  if (failed) return unfinished(failed.item, failed.error);

  // The list file goes last: it is the mark that the upload finished.
  const list = names.map((name) => lines.get(name));
  let last = 'check.txt';
  try {
    if (!held.includes(last)) await put(last, Buffer.from(CHECK_TEXT), TYPES.txt);
    last = `${release}.list.json`;
    await put(last, Buffer.from(`${JSON.stringify(list, null, 1)}\n`), TYPES.json);
  } catch (error) {
    return unfinished(last, error);
  }

  const packed = list.filter((line) => line.encoding).length;
  print(`${list.length} ${list.length === 1 ? 'file' : 'files'} uploaded, ${packed} of them compressed.`);
  print(made);
  return 0;
}

// What the folder, the list file and the stored names say differently, one line each.
function differences(local, listed, stored) {
  const found = [];
  const byName = new Map(listed.map((line) => [line.name, line]));
  for (const file of local) {
    const line = byName.get(file.name);
    if (!line) found.push(`${file.name} is in the folder, but not in the list file.`);
    else if (file.size !== line.size) found.push(`${file.name} is ${file.size} bytes in the folder and ${line.size} in the list file.`);
    else if (file.sha256 !== line.sha256) found.push(`${file.name} has other bytes in the folder than the list file says.`);
  }
  const inFolder = new Set(local.map((file) => file.name));
  for (const { name, stored: size } of listed) {
    if (!inFolder.has(name)) found.push(`${name} is in the list file, but not in the folder.`);
    if (!stored.has(name)) found.push(`${name} is in the list file, but not stored.`);
    else if (stored.get(name) !== size) found.push(`${name} is stored with ${stored.get(name)} bytes, and the list file says ${size}.`);
  }
  for (const name of stored.keys()) {
    if (!byName.has(name)) found.push(`${name} is stored, but not in the list file.`);
  }
  return found;
}

// What to say when Stripe's price is not the list's, or null when it is.
async function priceDifference(title, stripe) {
  try {
    await stripe.price(title);
    return null;
  } catch (error) {
    if (error instanceof PriceDiffers) return `The price at Stripe for ${title.id} differs from the list: ${error.differs.join(', ')}.`;
    if (error instanceof StripeError) return `Stripe could not be asked for the price of ${title.id}: ${error.why}.`;
    throw error;
  }
}

// Every paid file of the title by its bytes, as "<name> of <folder>/<release>": those of the release that is
// checked, `files` under `made`, and of each release that has a list file, in the folder of either copy.
async function paidEverywhere({ storage, title, made, files }) {
  const paid = new Map();
  const add = (list, release) => {
    for (const file of list) {
      if (file.size > 0 && !paid.has(file.sha256)) paid.set(file.sha256, `${file.name} of ${release}`);
    }
  };
  add(files, made);
  for (const copy of ['live', 'test']) {
    const folder = folderOf(title, copyOf(copy));
    for (const { key } of await storage.list(`${folder}/`)) {
      const release = /^(.*)\.list\.json$/.exec(key)?.[1];
      if (!release || release === made || !RELEASE.test(release.slice(folder.length + 1))) continue;
      add(JSON.parse(await storage.get(key)), release);
    }
  }
  return paid;
}

async function check({ storage, title, copy, release, source, built, stripe, print }) {
  const folder = folderOf(title, copy);
  const made = `${title.id}/${release}`;
  const local = [];
  for (const name of await paidNames(source)) {
    const content = await readFile(path.join(source, name));
    local.push({ name, size: content.length, sha256: hashOf(content) });
  }
  const shown = await everyFile(built);

  const held = await storage.list(`${folder}/`);
  const listKey = `${folder}/${release}.list.json`;
  if (!held.some(({ key }) => key === listKey)) {
    print(`${made} has no list file: it was not uploaded, or its upload did not finish.`);
    return 1;
  }
  const listed = JSON.parse(await storage.get(listKey));
  const under = `${folder}/${release}/`;
  const stored = new Map(held.filter(({ key }) => key.startsWith(under)).map(({ key, size }) => [key.slice(under.length), size]));
  const found = differences(local, listed, stored);

  // By the bytes alone: a copy under another name is still the paid file.
  const paid = await paidEverywhere({ storage, title, made: `${folder}/${release}`, files: [...listed, ...local] });
  for (const file of shown) {
    const hit = paid.get(hashOf(await readFile(path.join(built, file))));
    if (hit !== undefined) found.push(`${file} in the public build is the paid file ${hit}.`);
  }

  const price = stripe && await priceDifference(title, stripe);
  if (price) found.push(price);

  for (const line of found) print(line);
  if (found.length) return 1;
  const compared = stripe ? 'The price at Stripe is as the list says.' : 'The price at Stripe was not compared: no key was handed over.';
  print(`${made} is as the folder and its list file say, and no paid file is in the public build. ${compared}`);
  return 0;
}

const execute = promisify(execFile);
const run = (program, args) => execute(program, args, { maxBuffer: 64 * 1024 * 1024 });

/** The private bucket, through the installed aws command. Every value is a word of its own, never a shell line. */
export function createAwsStorage({ exec = run, infra = fileURLToPath(new URL('../_infra', import.meta.url)) } = {}) {
  const ask = async (program, args) => {
    try {
      return (await exec(program, args)).stdout;
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error(`${program} is not installed, or not on the PATH.`);
      // The first line that says something; terraform draws a frame above its own.
      const said = stripVTControlCharacters(String(error.stderr ?? '')).split('\n').find((line) => /[a-z]/i.test(line));
      throw new Error(`${program} failed: ${said?.trim() ?? error.message}`);
    }
  };
  let asked;
  const bucket = () => {
    asked ??= ask('terraform', [`-chdir=${infra}`, 'output', '-raw', 'files_bucket']).then((name) => {
      if (/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name)) return name;
      throw new Error('Terraform gave no name for the storage: apply accounts/_infra first, then run this again.');
    });
    return asked;
  };
  const s3 = async (verb, ...args) => ask('aws', ['s3api', verb, '--region', REGION, '--bucket', await bucket(), ...args]);
  // aws reads what it sends, and writes what it gets, as a file.
  const withFile = async (work) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'paid-'));
    try {
      return await work(path.join(dir, 'body'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };

  // Whether these bytes are what is stored under the name. Sent in one part and kept under AES256, an
  // object has its MD5 as its ETag.
  const holds = async (key, body) => {
    try {
      const { ContentLength, ETag } = JSON.parse(await s3('head-object', '--key', key, '--output', 'json'));
      return ContentLength === body.length && ETag === `"${createHash('md5').update(body).digest('hex')}"`;
    } catch {
      return false; // the put's own failure is the one to tell
    }
  };

  return {
    async list(prefix) {
      const stdout = await s3('list-objects-v2', '--prefix', prefix, '--output', 'json');
      const contents = stdout.trim() ? JSON.parse(stdout).Contents ?? [] : [];
      return contents.map(({ Key, Size }) => ({ key: Key, size: Size }));
    },
    get: (key) => withFile(async (file) => {
      await s3('get-object', '--key', key, file);
      return readFile(file);
    }),
    put: (key, body, { type, cacheControl, encoding }) => withFile(async (file) => {
      await writeFile(file, body);
      // if-none-match: the storage itself refuses to write over a name.
      try {
        await s3(
          'put-object', '--key', key, '--body', file, '--if-none-match', '*',
          '--content-type', type, '--cache-control', cacheControl,
          ...(encoding ? ['--content-encoding', encoding] : []),
        );
      } catch (error) {
        // aws sends a put again when the answer got lost, and is then refused although the bytes are stored.
        if (!error.message.includes('(PreconditionFailed)') || !(await holds(key, body))) throw error;
      }
    }),
  };
}

// What the words ask for, or null when they are not understood.
function understood(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: { copy: { type: 'string' }, public: { type: 'string' } }, allowPositionals: true });
  } catch {
    return null;
  }
  const { values: { copy, public: built }, positionals: [verb, what, source, ...more] } = parsed;
  if (!['test', 'live'].includes(copy) || !what || !source || more.length) return null;
  if (verb === 'upload' && built === undefined) return { verb, id: what, copy, source };
  const [id, release, ...rest] = what.split('/');
  if (verb === 'check' && built && RELEASE.test(release) && !rest.length) return { verb, id, release, copy, source, built };
  return null;
}

/**
 * Resolves to the exit code. `storage` is { list(prefix), get(key), put(key, body, headers) }. `key` is a
 * Stripe key that may read prices, for `check`; `base` is where Stripe is.
 */
export async function runFiles(argv, { storage = createAwsStorage(), print = console.log, key = null, base } = {}) {
  const asked = understood(argv);
  if (!asked) {
    print(USAGE);
    return 1;
  }
  const { verb, id, release, source, built } = asked;
  const copy = copyOf(asked.copy);
  const title = titleOf(id, copy.name);
  if (!title) {
    print(`There is no title ${id} on the ${copy.name} copy: see accounts/titles.mjs.`);
    return 1;
  }
  if (folderOf(title, copy) === null) {
    print(`${id} has no folder in accounts/titles.mjs, so it has no paid files.`);
    return 1;
  }
  try {
    const command = verb === 'upload' ? upload : check;
    const stripe = key ? createStripe({ key, base }) : null;
    return await command({ storage, title, copy, release, source, built, stripe, print });
  } catch (error) {
    print(error instanceof Refusal ? error.message : `That did not work: ${String(error.message).split('\n')[0]}`);
    return 1;
  }
}

// The real path, or a run through a symbolic link would quietly do nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await runFiles(process.argv.slice(2), { key: process.env.STRIPE_KEY || null });
}
