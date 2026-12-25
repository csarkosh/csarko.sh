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

// The networks Firebase Hosting calls the service from: those of Google's own services, taken from
// https://www.gstatic.com/ipranges/goog.json. Google rents none of them out, and its VPN and the programs
// people run there call from others. One caller's calls arrive from ever new addresses in them: a month of
// calls to the visit counter, which is behind Hosting too, came from 367 (2026-12-25).
const HOSTING = new BlockList();
for (const [network, bits] of [
  ['64.233.160.0', 19], ['66.102.0.0', 20], ['66.249.64.0', 19], ['72.14.192.0', 18], ['74.125.0.0', 16],
  ['108.177.0.0', 17], ['142.250.0.0', 15], ['172.217.0.0', 16], ['172.253.0.0', 16], ['173.194.0.0', 16],
  ['192.178.0.0', 15], ['209.85.128.0', 17], ['216.58.192.0', 19], ['216.239.32.0', 19],
  ['2001:4860::', 32], ['2404:6800::', 32], ['2607:f8b0::', 32], ['2800:3f0::', 32], ['2a00:1450::', 32],
  ['2c0f:fb50::', 32],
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
// for a call through Hosting: there it is Hosting's own, and says nothing about the sender.
export function edgeOf(req) {
  const address = forwardedFor(req).at(-1) ?? req.socket.remoteAddress;
  return HOSTING.check(address ?? '', isIP(address ?? '') === 6 ? 'ipv6' : 'ipv4') ? null : networkOf(address);
}

// The one before it is who called Hosting. In a call that went around Hosting it is already the sender's
// own word, as anything further left always is.
export function callerOf(req) {
  const addresses = forwardedFor(req);
  return networkOf(addresses.at(-2) ?? addresses[0] ?? req.socket.remoteAddress);
}

// An oversized body is refused at once; what is still on its way is read and dropped, so that the
// sender gets the answer instead of a reset connection.
export function readBody(req, maxBytes) {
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
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    // The sender went away half way: nothing is left to run, and it is not the service's fault.
    req.on('error', () => reject(new Refusal(400, 'bad-request')));
  });
}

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
