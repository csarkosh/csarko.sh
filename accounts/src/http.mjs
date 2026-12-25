/**
 * http.mjs: what comes in and goes out over HTTP: who sent a request, its body, the answer, and
 * the refusal that any step may throw.
 */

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

function forwardedFor(req) {
  return (req.headers['x-forwarded-for'] ?? '').split(',').map((address) => address.trim()).filter(Boolean);
}

// The last address of X-Forwarded-For is added by Google's front end, so a sender cannot choose it.
export function edgeOf(req) {
  return forwardedFor(req).at(-1) ?? req.socket.remoteAddress;
}

// The one before it is who the front end was called by. Anything further left is the sender's own word.
export function callerOf(req) {
  const addresses = forwardedFor(req);
  return addresses.at(-2) ?? addresses[0] ?? req.socket.remoteAddress;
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
