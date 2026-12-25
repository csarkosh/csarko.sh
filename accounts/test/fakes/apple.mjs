/**
 * apple.mjs: a stand-in for Apple on this computer, for the tests and the local copy. Its page posts
 * the signed token straight back to the service, as Apple does.
 *
 * `mood` ('ok', 'slow' or 'down') and `delay` are for the keys, which the service fetches. `spoil`
 * ({ claims, signer }) changes the tokens it gives out.
 */

import { choices, createSigner, inMood, json, random, refusal } from './shared.mjs';

const CLIENT = { id: 'local-apple', redirectUri: 'http://accounts.csarko.localhost:4180/auth/apple' };
export const PEOPLE = [
  { name: 'Cleo', sub: '000001.0123456789abcdef0123456789abcdef.0001' },
  { name: 'Dan', sub: '000001.0123456789abcdef0123456789abcdef.0002' },
];

export function createFakeApple({ origin, people = PEOPLE, client = CLIENT, now = Date.now }) {
  const signer = createSigner();
  const fake = {
    client,
    endpoints: {
      authorize: `${origin}/auth/authorize`,
      keys: `${origin}/auth/keys`,
      issuers: ['https://appleid.apple.com'],
    },
    mood: 'ok',
    delay: 10_000,
    spoil: null,
    handle,
  };

  function signInPage(res, asked) {
    const wrong = asked.client_id !== client.id ? 'unknown client'
      : asked.redirect_uri !== client.redirectUri ? 'another return address'
      : asked.response_type !== 'code id_token' || asked.response_mode !== 'form_post' ? 'no id_token by form asked for'
      : !asked.state || !asked.nonce ? 'no state or no nonce'
      : null;
    if (wrong) return refusal(res, 'Apple', wrong);
    const iat = Math.floor(now() / 1000);
    const chosen = people.map((person) => {
      const claims = { iss: 'https://appleid.apple.com', aud: client.id, sub: person.sub, nonce: asked.nonce, iat, exp: iat + 3600 };
      const idToken = signer.token(fake.spoil?.claims?.(claims) ?? claims, fake.spoil?.signer);
      return { label: person.name, fields: { code: random(), id_token: idToken, state: asked.state } };
    });
    choices(res, 'Apple', {
      method: 'post',
      action: client.redirectUri,
      list: [...chosen, { label: 'Cancel', fields: { error: 'user_cancelled_authorize', state: asked.state } }],
    });
  }

  function handle(req, res) {
    const url = new URL(req.url, origin);
    const asked = `${req.method} ${url.pathname}`;
    if (asked === 'GET /auth/authorize') return signInPage(res, Object.fromEntries(url.searchParams));
    if (asked === 'GET /auth/keys') return inMood(fake, res, () => json(res, 200, signer.jwks));
    json(res, 404, { error: 'not_found' });
  }

  return fake;
}
