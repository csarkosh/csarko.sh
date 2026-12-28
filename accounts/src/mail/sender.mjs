/**
 * sender.mjs: the calls to Amazon that send the codes, made without Amazon's library. For now it
 * holds Amazon's signature, version 4, which every such call carries.
 */

import { createHash, createHmac } from 'node:crypto';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

// encodeURIComponent leaves five characters as they are, which Amazon wants encoded too.
const encode = (text) => encodeURIComponent(text)
  .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// Amazon's order is by code, not by language.
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The path is encoded once more on top of how it is sent: right for every service of Amazon's but S3.
const pathOf = (url) => url.pathname.split('/').map(encode).join('/');

const queryOf = (url) => [...url.searchParams]
  .map(([name, value]) => [encode(name), encode(value)])
  .sort(([a, x], [b, y]) => order(a, b) || order(x, y))
  .map((pair) => pair.join('='))
  .join('&');

const SIGNED = ['content-type', 'host', 'x-amz-date', 'x-amz-security-token'];

/**
 * The headers to send `request`, `{ method, url, headers, body }`, with: its own, their names in small
 * letters, and those of the signature. `token` comes with a borrowed key only.
 */
export function signRequest(request, { id, secret, token }, { service, region, now = Date.now }) {
  const url = new URL(request.url);
  const time = new Date(now()).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const headers = {
    ...Object.fromEntries(Object.entries(request.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value])),
    host: url.host,
    'x-amz-date': time,
    ...(token && { 'x-amz-security-token': token }),
  };
  const signed = SIGNED.filter((name) => Object.hasOwn(headers, name));
  const canonical = [
    request.method,
    pathOf(url),
    queryOf(url),
    ...signed.map((name) => `${name}:${String(headers[name]).trim().replace(/ +/g, ' ')}`),
    '',
    signed.join(';'),
    sha256(request.body ?? ''),
  ].join('\n');

  const scope = [time.slice(0, 8), region, service, 'aws4_request'];
  const key = scope.reduce(hmac, `AWS4${secret}`);
  const signature = hmac(key, ['AWS4-HMAC-SHA256', time, scope.join('/'), sha256(canonical)].join('\n'));
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope.join('/')}, `
      + `SignedHeaders=${signed.join(';')}, Signature=${signature.toString('hex')}`,
  };
}
