/**
 * http.mjs: what comes in and goes out over HTTP: the server, who sent a request, its body, the
 * answer, and the refusal that any step may throw.
 */

import http from 'node:http';
import { BlockList, isIP } from 'node:net';

export class Refusal extends Error {
  constructor(status, code, { cookies = [], extra = {} } = {}) {
    super(code);
    this.name = 'Refusal';
    this.status = status;
    this.code = code;
    this.cookies = cookies;
    this.extra = extra;
  }
}

/**
 * The server `app` answers through. A request that has not arrived whole after `requestTimeout` gets
 * 408; Node's own five minutes would let a body that never ends hold a call all that time. Both
 * numbers count only when the server is made with them.
 */
export function createServer(app, { requestTimeout = 10_000, connectionsCheckingInterval = 2_000 } = {}) {
  return http.createServer({ requestTimeout, connectionsCheckingInterval }, app);
}

// Where Firebase Hosting calls the service from: the pool of Google's own fetchers, as Google lists it in
// https://developers.google.com/static/crawling/ipranges/user-triggered-fetchers-google.json, in whole /24s.
// One caller's calls arrive from ever new addresses in it: a month of calls to the visit counter, which is
// behind Hosting too, came from 367 (2026-12-25). Google's crawlers, its VPN and what it rents out have other
// pools.
const HOSTING = new BlockList();
for (const [network, bits] of [
  ['64.233.172.0', 23], ['66.102.6.0', 23], ['66.102.8.0', 23], ['66.249.80.0', 22], ['66.249.84.0', 23],
  ['66.249.88.0', 24], ['66.249.93.0', 24], ['74.125.208.0', 21], ['142.250.32.0', 23], ['172.253.180.0', 22],
  ['192.178.8.0', 21], ['2001:4860:4801:4000::', 55],
]) HOSTING.addSubnet(network, bits, `ipv${isIP(network)}`);

function forwardedFor(req) {
  return (req.headers['x-forwarded-for'] ?? '').split(',').map((address) => address.trim()).filter(Boolean);
}

// The eight numbers of an IPv6 address. The URL parser writes every spelling in hex with at most one
// "::", but it takes no zone, so that goes first.
function groupsOf(address) {
  const written = new URL(`http://[${address.split('%')[0]}]`).hostname.slice(1, -1);
  const [left, right] = written.split('::').map((part) => (part ? part.split(':') : []));
  const gap = right ? Array(8 - left.length - right.length).fill('0') : [];
  return [...left, ...gap, ...(right ?? [])].map((group) => parseInt(group, 16));
}

// What the limits count. One household can send from any address of its IPv6 /56, so that is counted
// as one. Text that is no address is all one too, so that a sender cannot make up callers from it.
function networkOf(address) {
  const version = isIP(address ?? '');
  // Written out anew: the text cut from X-Forwarded-For can be a view that keeps the whole header, and
  // the limits would hold that for an hour. The other returns below build their own strings.
  if (version === 4) return address.split('.').map(Number).join('.');
  if (version !== 6) return 'unknown';
  const groups = groupsOf(address);
  // An IPv4 address in IPv6 dress.
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return groups.slice(6).flatMap((group) => [group >> 8, group & 0xff]).join('.');
  }
  const first56 = [...groups.slice(0, 3), groups[3] & 0xff00];
  return `${first56.map((group) => group.toString(16)).join(':')}::/56`;
}

// The last address of X-Forwarded-For is added by Google's front end, so a sender cannot choose it. Null
// where it is one of Hosting's, which says nothing about the sender.
export function edgeOf(req) {
  const address = forwardedFor(req).at(-1) ?? req.socket.remoteAddress;
  return HOSTING.check(address ?? '', isIP(address ?? '') === 6 ? 'ipv6' : 'ipv4') ? null : networkOf(address);
}

// The one before it: the caller of the pages, for a call that came through them. It is counted together with
// edgeOf's address, which holds for every call.
export function callerOf(req) {
  const addresses = forwardedFor(req);
  return networkOf(addresses.at(-2) ?? addresses[0] ?? req.socket.remoteAddress);
}

// An oversized body is refused at once; what is still on its way is read and dropped, so that the
// sender gets the answer instead of a reset connection.
export function readBytes(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => reject(new Refusal(413, 'too-large'));
    if (Number(req.headers['content-length']) > maxBytes) {
      tooLarge();
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
      else tooLarge();
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    // The sender went away half way: nothing is left to run, and it is not the service's fault.
    req.on('error', () => reject(new Refusal(400, 'bad-request')));
  });
}

export const readBody = async (req, maxBytes) => (await readBytes(req, maxBytes)).toString('utf8');

export function send(res, { status = 200, body, cookies = [], goTo }, headers = {}) {
  const text = body === undefined || goTo ? '' : JSON.stringify(body);
  const code = goTo ? 303 : status;
  res.writeHead(code, {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...(text && { 'content-type': 'application/json; charset=utf-8' }),
    ...(code !== 204 && { 'content-length': Buffer.byteLength(text) }),
    ...(goTo && { location: goTo }),
    ...(cookies.length && { 'set-cookie': cookies }),
    ...headers,
  });
  res.end(text);
}
