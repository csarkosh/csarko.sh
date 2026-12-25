/**
 * token.mjs: what a sign-in with a provider is made of, whoever the provider is: the address the
 * browser is sent to, the error a sign-in gives, the one time limit it has, and the check of the
 * signed token that says who somebody is.
 */

import { createRemoteJWKSet, customFetch, errors, jwtVerify } from 'jose';

// `why` is 'down' or 'refused'. `step` and `detail` are for the log, so nothing of the token, the
// code or the person goes into any field, and the error that caused it is not kept: jose's errors
// carry the whole content of the token.
export class SignInError extends Error {
  constructor(why, step, detail) {
    super(`sign-in ${why}`);
    this.name = 'SignInError';
    this.why = why;
    this.step = step;
    this.detail = detail;
  }
}

// A space is written %20, not "+". A plus sign in a value is already %2B here.
export function addressOf(base, parameters) {
  return `${base}?${new URLSearchParams(parameters).toString().replaceAll('+', '%20')}`;
}

// One limit for all that `work` asks for, which gets the signal that ends it.
export async function withDeadline(timeout, work) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await work(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// jose takes no signal of ours, so the waiting for its answer is ended here.
function until(signal, promise) {
  return new Promise((resolve, reject) => {
    const late = () => reject(new SignInError('down', 'keys', 'timeout'));
    if (signal.aborted) late();
    else signal.addEventListener('abort', late, { once: true });
    promise.then(resolve, reject);
  });
}

// The provider's keys, fetched and kept by jose. Sign-ins that arrive together wait for one request,
// so it is given up only when the last of them has run out of time.
function keysAt(url, timeout) {
  let waiting = 0;
  let givingUp = new AbortController();
  const jwks = createRemoteJWKSet(new URL(url), {
    timeoutDuration: timeout,
    [customFetch]: (href, options) => fetch(href, { ...options, signal: AbortSignal.any([options.signal, givingUp.signal]) }),
  });
  return async (signal, header, token) => {
    waiting += 1;
    try {
      return await until(signal, jwks(header, token));
    } catch (error) {
      // A key that is not in the list is the token's fault. Everything else means no keys.
      if (error instanceof SignInError || error instanceof errors.JWKSNoMatchingKey
        || error instanceof errors.JWKSMultipleMatchingKeys) throw error;
      throw new SignInError('down', 'keys', error.code ?? error.cause?.code ?? error.name);
    } finally {
      waiting -= 1;
      if (waiting === 0 && signal.aborted) {
        givingUp.abort();
        givingUp = new AbortController();
      }
    }
  };
}

// Made once for each provider. The check gives the claims of a token that the provider signed for
// this client, for this attempt and just now.
export function createCheck({ endpoints, audience, now, timeout }) {
  const keys = keysAt(endpoints.keys, timeout);
  return async (token, { nonce, signal }) => {
    let claims;
    try {
      ({ payload: claims } = await jwtVerify(token, (header, jws) => keys(signal, header, jws), {
        issuer: endpoints.issuers,
        // jose leaves the audience unchecked when it is given none.
        audience: audience ?? '',
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub', 'nonce'],
        maxTokenAge: '10m',
        // Without it a provider whose clock is a second ahead of ours is refused.
        clockTolerance: 30,
        currentDate: new Date(now()),
      }));
    } catch (error) {
      if (error instanceof SignInError) throw error;
      throw new SignInError('refused', 'token', [error.code ?? error.name, error.claim].filter(Boolean).join(' '));
    }
    if (typeof claims.sub !== 'string' || !claims.sub) throw new SignInError('refused', 'token', 'sub');
    if (!nonce || claims.nonce !== nonce) throw new SignInError('refused', 'token', 'nonce');
    return claims;
  };
}
