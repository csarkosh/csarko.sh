/**
 * shared.mjs: what a stand-in for a sign-in provider on this computer is made of: its keys and tokens,
 * the page with a button for each person, and how it can be slow or down.
 */

import { createHmac, generateKeyPairSync, randomBytes, sign as signWith } from 'node:crypto';

export const random = () => randomBytes(32).toString('base64url');

const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

// Made once, as this file loads, for all the fakes of a process. Made later, some test runs on macOS
// hung at their first request, and nobody found out why.
const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const own = pair();
const other = pair();

// Signed by hand, so that a test can ask for the tokens that a real library will not make.
// `signer` is absent, 'another-key', 'unknown-key' or 'hs256-public-key'.
export function createSigner() {
  const kid = random();
  return {
    jwks: { keys: [{ ...own.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' }] },
    token(claims, signer) {
      const hmac = signer === 'hs256-public-key';
      const header = { alg: hmac ? 'HS256' : 'RS256', kid: signer === 'unknown-key' ? random() : kid };
      const signed = `${part(header)}.${part(claims)}`;
      const signature = hmac
        ? createHmac('sha256', own.publicKey.export({ type: 'spki', format: 'pem' })).update(signed).digest()
        : signWith('sha256', signed, signer ? other.privateKey : own.privateKey);
      return `${signed}.${signature.toString('base64url')}`;
    },
  };
}

export function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
}

// For what our service calls, as the mood has it. The page is never slow or down.
export function inMood({ mood, delay }, res, answer) {
  if (mood === 'down') return json(res, 503, { error: 'temporarily_unavailable' });
  if (mood !== 'slow') return answer();
  const timer = setTimeout(answer, delay);
  // A caller that has given up leaves nothing waiting here.
  res.on('close', () => clearTimeout(timer));
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escaped = (text) => String(text).replace(/[&<>"]/g, (character) => ENTITIES[character]);

function html(res, status, provider, body) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Stand-in for ${provider}</title>
<h1>A stand-in for ${provider}</h1>
<p>This page runs on this computer. It is not ${provider}, and nothing is sent anywhere else.</p>
${body}
</html>
`);
}

export const refusal = (res, provider, why) => html(res, 400, provider, `<p>Refused: ${escaped(why)}.</p>`);

// One form for each choice, which sends its fields back to the service with no script.
export function choices(res, provider, { action, list, says = '' }) {
  html(res, 200, provider, (says ? `<p>${escaped(says)}</p>\n` : '') + list.map(({ label, fields }) => [
    `<form method="get" action="${escaped(action)}">`,
    ...Object.entries(fields).map(([name, value]) => `<input type="hidden" name="${escaped(name)}" value="${escaped(value)}">`),
    `<button>${escaped(label)}</button>`,
    '</form>',
  ].join('')).join('\n'));
}
