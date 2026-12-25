/**
 * google.mjs: a stand-in for Google on this computer, for the tests and the local copy. It is as
 * strict about the client, the return address, the verifier and the code as Google is. Google does
 * not run the mailbox of Ada or of Ben; it does Cleo's, at Gmail, and Dora's, a company's.
 *
 * `mood` ('ok', 'slow' or 'down') and `delay` are for what the service calls. `issuer` and `spoil`
 * ({ claims, signer }) change the tokens it gives out.
 */

import { createHash } from 'node:crypto';
import { choices, createSigner, inMood, json, random, refusal } from './shared.mjs';

const CLIENT = { id: 'local-google', secret: 'local-secret', redirectUri: 'http://accounts.csarko.localhost:4180/auth/google' };
export const PEOPLE = [
  { name: 'Ada', sub: '100000000000000000001', email: 'ada@example.com', emailVerified: true },
  { name: 'Ben', sub: '100000000000000000002', email: 'ben@example.com', emailVerified: true },
  { name: 'Cleo', sub: '100000000000000000003', email: 'c.l.e.o@gmail.com', emailVerified: true },
  { name: 'Dora', sub: '100000000000000000004', email: 'dora@example.org', emailVerified: true, hd: 'example.org' },
];

async function formOf(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  return Object.fromEntries(new URLSearchParams(text));
}

export function createFakeGoogle({ origin, people = PEOPLE, client = CLIENT, now = Date.now }) {
  const signer = createSigner();
  const codes = new Map();
  const fake = {
    client,
    endpoints: {
      authorize: `${origin}/o/oauth2/v2/auth`,
      token: `${origin}/token`,
      keys: `${origin}/oauth2/v3/certs`,
      issuers: ['https://accounts.google.com', 'accounts.google.com'],
    },
    mood: 'ok',
    delay: 10_000,
    issuer: 'https://accounts.google.com',
    spoil: null,
    handle,
  };

  function signInPage(res, asked) {
    const wrong = asked.client_id !== client.id ? 'unknown client'
      : asked.redirect_uri !== client.redirectUri ? 'another return address'
      : asked.response_type !== 'code' || !asked.scope?.split(' ').includes('openid') ? 'no code or no openid asked for'
      : !asked.code_challenge || asked.code_challenge_method !== 'S256' ? 'no S256 challenge'
      : !asked.state || !asked.nonce ? 'no state or no nonce'
      : null;
    if (wrong) return refusal(res, 'Google', wrong);
    const chosen = people.map((person) => {
      const code = random();
      codes.set(code, { person, nonce: asked.nonce, challenge: asked.code_challenge });
      return { label: person.name, fields: { code, state: asked.state } };
    });
    choices(res, 'Google', {
      action: client.redirectUri,
      list: [...chosen, { label: 'Cancel', fields: { error: 'access_denied', state: asked.state } }],
    });
  }

  function exchange(res, sent) {
    if (sent.client_id !== client.id || sent.client_secret !== client.secret) return json(res, 401, { error: 'invalid_client' });
    if (sent.grant_type !== 'authorization_code') return json(res, 400, { error: 'unsupported_grant_type' });
    const granted = codes.get(sent.code);
    codes.delete(sent.code);
    const challenge = createHash('sha256').update(sent.code_verifier ?? '').digest('base64url');
    if (!granted || sent.redirect_uri !== client.redirectUri || challenge !== granted.challenge) {
      return json(res, 400, { error: 'invalid_grant' });
    }
    const { person, nonce } = granted;
    const iat = Math.floor(now() / 1000);
    const claims = {
      iss: fake.issuer, azp: client.id, aud: client.id, sub: person.sub, email: person.email,
      email_verified: person.emailVerified, ...(person.hd && { hd: person.hd }), nonce, iat, exp: iat + 3600,
    };
    json(res, 200, {
      access_token: random(), expires_in: 3599, token_type: 'Bearer',
      id_token: signer.token(fake.spoil?.claims?.(claims) ?? claims, fake.spoil?.signer),
    });
  }

  async function handle(req, res) {
    const url = new URL(req.url, origin);
    const asked = `${req.method} ${url.pathname}`;
    if (asked === 'GET /o/oauth2/v2/auth') return signInPage(res, Object.fromEntries(url.searchParams));
    if (asked === 'GET /oauth2/v3/certs') return inMood(fake, res, () => json(res, 200, signer.jwks));
    if (asked === 'POST /token') {
      // A sender that goes away half way gets no answer, and nothing falls over.
      const sent = await formOf(req).catch(() => null);
      return sent ? inMood(fake, res, () => exchange(res, sent)) : res.destroy();
    }
    json(res, 404, { error: 'not_found' });
  }

  return fake;
}
