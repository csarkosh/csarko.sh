/**
 * files.mjs: a stand-in for the delivery of the paid files on this computer, for the tests and the
 * local copy. It checks a ticket as CloudFront does and answers as CloudFront may at worst: a refusal
 * has no header that lets another site's page read it, so that the page sees no answer at all.
 *
 * Every title's folder, test/ too, is served from `root`: the sample's paid files unless told otherwise.
 * `mood` is 'ok', 'slow' (`delay` holds each answer back) or 'cut' (a file breaks off in the middle).
 */

import { verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inMood } from './shared.mjs';

const PAID = fileURLToPath(new URL('../../sample/paid', import.meta.url));
const TYPES = { txt: 'text/plain; charset=utf-8', json: 'application/json', mp4: 'video/mp4', webm: 'video/webm' };

const BACK = { '-': '+', _: '=', '~': '/' };
const decoded = (text) => Buffer.from(text.replace(/[-_~]/g, (character) => BACK[character]), 'base64');

export function createFakeFiles({ origin, publicKey, root = PAID, now = Date.now }) {
  const fake = { mood: 'ok', delay: 10_000, handle };

  // Whether the query holds a ticket for this address.
  function opens(url) {
    const [policy, signature, keyId, hash] = ['Policy', 'Signature', 'Key-Pair-Id', 'Hash-Algorithm']
      .map((name) => url.searchParams.get(name));
    if (!policy || !signature || !keyId || hash !== 'SHA256') return false;
    const signed = decoded(policy);
    if (!verify('sha256', signed, publicKey, decoded(signature))) return false;
    const { Resource, Condition } = JSON.parse(signed).Statement[0];
    return Resource.endsWith('*') && `${url.origin}${url.pathname}`.startsWith(Resource.slice(0, -1))
      && now() / 1000 < Condition.DateLessThan['AWS:EpochTime'];
  }

  // The file under `root` that a path names, or null. No part of a name may lead elsewhere.
  async function fileAt(pathname) {
    try {
      const parts = pathname.split('/').slice(1).map(decodeURIComponent);
      if (parts[0] === 'test') parts.shift();
      const name = parts.slice(1);
      if (!name.length || name.some((part) => part === '..' || /[/\\]/.test(part))) return null;
      return { content: await readFile(path.join(root, ...name)), name: name.at(-1) };
    } catch {
      return null;
    }
  }

  async function answer(req, res) {
    const url = new URL(`${origin}${req.url}`);
    if (!['GET', 'HEAD'].includes(req.method) || !opens(url)) return res.writeHead(403).end();
    const cors = req.headers.origin === undefined ? {} : { 'access-control-allow-origin': '*' };
    const file = await fileAt(url.pathname);
    if (!file) return res.writeHead(404, cors).end();
    send(req, res, cors, file);
  }

  function send(req, res, cors, { content, name }) {
    const headers = {
      ...cors,
      'content-type': TYPES[path.extname(name).slice(1)] ?? 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
      'accept-ranges': 'bytes',
    };
    let status = 200;
    let body = content;
    const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '') ?? [];
    if (first || last) {
      const from = first ? Number(first) : Math.max(content.length - Number(last), 0);
      const to = first && last ? Math.min(Number(last), content.length - 1) : content.length - 1;
      if (from > to) return res.writeHead(416, { ...cors, 'content-range': `bytes */${content.length}` }).end();
      status = 206;
      body = content.subarray(from, to + 1);
      headers['content-range'] = `bytes ${from}-${to}/${content.length}`;
    }
    res.writeHead(status, { ...headers, 'content-length': body.length });
    if (req.method === 'HEAD') return res.end();
    if (fake.mood !== 'cut') return res.end(body);
    res.flushHeaders();
    res.write(body.subarray(0, body.length >> 1), () => res.destroy());
  }

  function handle(req, res) {
    inMood(fake, res, () => answer(req, res).catch(() => res.writeHead(403).end()));
  }

  return fake;
}
