/**
 * apple.mjs: signing in with Apple: the address the browser is sent to. Apple posts the signed token
 * back with the browser, so there is no exchange, and only the ID is asked for.
 */

import { addressOf, createCheck, withDeadline } from './token.mjs';

export const APPLE = {
  authorize: 'https://appleid.apple.com/auth/authorize',
  keys: 'https://appleid.apple.com/auth/keys',
  issuers: ['https://appleid.apple.com'],
};

export function createApple({ id, redirectUri, endpoints = APPLE, now = Date.now, timeout = 8000 }) {
  const check = createCheck({ endpoints, audience: id, now, timeout });

  return {
    begin({ state, nonce }) {
      return addressOf(endpoints.authorize, {
        client_id: id,
        redirect_uri: redirectUri,
        response_type: 'code id_token',
        response_mode: 'form_post',
        state,
        nonce,
      });
    },

    finish({ idToken, nonce }) {
      return withDeadline(timeout, async (signal) => {
        const { sub } = await check(idToken, { nonce, signal });
        return { provider: 'apple', sub, email: null };
      });
    },
  };
}
