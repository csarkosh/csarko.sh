/**
 * google.mjs: signing in with Google: the address the browser is sent to, the exchange of the code
 * it comes back with for a token that says who it is, and whether Google's word proves the address.
 */

import { readAddress } from '../address.mjs';
import { addressOf, createCheck, SignInError, withDeadline } from './token.mjs';

const GOOGLES_DOMAINS = ['gmail.com', 'googlemail.com'];

// The key of an address whose mailbox Google itself runs: its own, or a company's or school's, which
// it marks with `hd`. The domain is compared as Google wrote it, not as readAddress would make it.
function keyOf(email, hd) {
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  const runs = GOOGLES_DOMAINS.includes(domain) || (typeof hd === 'string' && hd !== '');
  return runs ? readAddress(email)?.key ?? null : null;
}

export const GOOGLE = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  keys: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
};

export function createGoogle({ id, secret, redirectUri, endpoints = GOOGLE, now = Date.now, timeout = 8000 }) {
  const check = createCheck({ endpoints, audience: id, now, timeout });

  async function exchange(signal, code, verifier) {
    let response;
    let text;
    try {
      response = await fetch(endpoints.token, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          code_verifier: verifier,
          client_id: id,
          client_secret: secret,
          redirect_uri: redirectUri,
        }),
        // The secret is not sent on to another address.
        redirect: 'manual',
        signal,
      });
      text = await response.text();
    } catch (error) {
      throw new SignInError('down', 'exchange', signal.aborted ? 'timeout' : error.cause?.code ?? error.name);
    }

    let answer;
    try {
      answer = JSON.parse(text);
    } catch {
      // Left undefined: the status says enough, or it is reported below.
    }
    const { status } = response;
    if (status !== 200) {
      const word = answer?.error;
      const known = typeof word === 'string' && /^[a-z_]{1,40}$/.test(word);
      throw new SignInError(status >= 500 ? 'down' : 'refused', 'exchange', known ? `${status} ${word}` : `${status}`);
    }
    if (typeof answer?.id_token !== 'string') {
      throw new SignInError('refused', 'exchange', answer === undefined ? '200 not-json' : '200 no-id-token');
    }
    return answer.id_token;
  }

  return {
    begin({ state, nonce, challenge }) {
      return addressOf(endpoints.authorize, {
        client_id: id,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email',
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        // So that "Use another account" can switch.
        prompt: 'select_account',
      });
    },

    finish({ code, verifier, nonce }) {
      return withDeadline(timeout, async (signal) => {
        const token = await exchange(signal, code, verifier);
        const claims = await check(token, { nonce, signal });
        const email = claims.email_verified === true && typeof claims.email === 'string' ? claims.email : null;
        return { provider: 'google', sub: claims.sub, email, key: email === null ? null : keyOf(email, claims.hd) };
      });
    },
  };
}
