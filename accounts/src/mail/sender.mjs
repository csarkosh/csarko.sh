/**
 * sender.mjs: the calls to Amazon that send the mails, made without Amazon's library. The service has no
 * key of its own: Google says who it is, and for that Amazon lends a key for an hour. Every call carries
 * Amazon's signature, version 4. What it throws has Amazon's name for the error and nothing of the call.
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

// Where Google and Amazon are. A test and the local copy give a stand-in's addresses.
export const AMAZON = {
  metadata: 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity',
  sts: 'https://sts.us-east-2.amazonaws.com/',
  ses: 'https://email.us-east-2.amazonaws.com',
};

// Amazon's own address for trying a sender: it takes every mail and keeps none.
const SIMULATOR = 'success@simulator.amazonses.com';
const SESSION_NAME = 'csarko-accounts';
// A borrowed key is left this long before its end, so that none ends on the way.
const SPARE = 5 * 60_000;

const failure = (name) => Object.assign(new Error(`the mail's sender: ${name}`), { name });

// Amazon names an error in a header or in one of three places of the body. Anything that is not a plain
// word is not taken, so that no text of an answer gets into a log.
function nameOf({ status, headers, body }) {
  const said = headers.get('x-amzn-errortype') ?? body?.__type ?? body?.Error?.Code ?? body?.code;
  const name = String(said ?? '').split(':')[0].split('#').pop();
  return /^[A-Za-z0-9]{1,80}$/.test(name) ? name : `Status${status}`;
}

// The errors of fetch can name the address asked, which for the list of returned mail holds a person's.
async function ask(url, options) {
  try {
    const response = await fetch(url, { ...options, redirect: 'manual' });
    const text = await response.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      // Left undefined: the identity token is plain text, and a failure has its status.
    }
    return { status: response.status, headers: response.headers, text, body };
  } catch {
    throw failure(options.signal.aborted ? 'TimeoutError' : 'NetworkError');
  }
}

/**
 * The sender of one copy. `tenants` are Amazon's two: `known` for an address that somebody has signed in
 * with before, `other` for the rest, so that trouble with the second does not stop the first. `timeout` is
 * all that one call of `send` or `cameBack` waits, the borrowing of the key included.
 */
export function createSender({
  role, audience, from, replyTo, region = 'us-east-2', set, tenants, endpoints = AMAZON, now = Date.now, timeout = 5000,
}) {
  let held = null; // { key: a promise of it, until }

  async function lend(signal) {
    const identity = await ask(`${endpoints.metadata}?audience=${encodeURIComponent(audience)}&format=full`,
      { headers: { 'Metadata-Flavor': 'Google' }, signal });
    if (identity.status !== 200) throw failure(nameOf(identity));
    const answer = await ask(endpoints.sts, {
      method: 'POST',
      headers: { accept: 'application/json' },
      body: new URLSearchParams({
        Action: 'AssumeRoleWithWebIdentity',
        Version: '2011-06-15',
        RoleArn: role,
        RoleSessionName: SESSION_NAME,
        WebIdentityToken: identity.text.trim(),
      }),
      signal,
    });
    const lent = answer.body?.AssumeRoleWithWebIdentityResponse?.AssumeRoleWithWebIdentityResult?.Credentials;
    if (answer.status !== 200 || !lent) throw failure(nameOf(answer));
    // Amazon writes the end as a number of seconds, or as a date in words.
    const end = typeof lent.Expiration === 'number' ? lent.Expiration * 1000 : Date.parse(lent.Expiration);
    return { id: lent.AccessKeyId, secret: lent.SecretAccessKey, token: lent.SessionToken, end };
  }

  // Calls that come at the same moment share one borrowing.
  function borrow(signal) {
    if (held && now() < held.until) return held;
    const mine = { until: Infinity };
    mine.key = lend(signal).then(
      (key) => {
        mine.until = key.end - SPARE || 0;
        return key;
      },
      (error) => {
        if (held === mine) held = null;
        throw error;
      },
    );
    held = mine;
    return mine;
  }

  async function call(method, path, body) {
    const signal = AbortSignal.timeout(timeout);
    const request = {
      method,
      url: `${endpoints.ses}${path}`,
      headers: body ? { 'content-type': 'application/json' } : {},
      body,
    };
    for (let again = true; ;) {
      const lent = borrow(signal);
      let key;
      try {
        key = await lent.key;
      } catch (error) {
        // A borrowing that another call began ends with that call's time, which is shorter than this one's.
        if (error.name !== 'TimeoutError' || signal.aborted) throw error;
        continue;
      }
      const { host, ...headers } = signRequest(request, key, { service: 'ses', region, now });
      const answer = await ask(request.url, { method, headers, body, signal });
      // 403 says that nothing was done: the key may have ended early.
      if (answer.status !== 403 || !again) return answer;
      again = false;
      if (held === lent) held = null;
    }
  }

  const tenantOf = (known) => (known ? tenants.known : tenants.other);

  async function send({ to, mail, known }) {
    const answer = await call('POST', '/v2/email/outbound-emails', JSON.stringify({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      ...(replyTo && { ReplyToAddresses: [replyTo] }),
      Content: {
        Simple: {
          Subject: { Data: mail.subject, Charset: 'UTF-8' },
          Body: { Text: { Data: mail.text, Charset: 'UTF-8' } },
        },
      },
      ConfigurationSetName: set,
      TenantName: tenantOf(known),
    }));
    if (answer.status !== 200) throw failure(nameOf(answer));
  }

  return {
    send,

    // Whether mail to this address came back or was marked as unwanted. Without the tenant's name Amazon
    // would read the list of the whole account instead.
    async cameBack(to, { known }) {
      const query = new URLSearchParams({ TenantName: tenantOf(known) });
      const answer = await call('GET', `/v2/email/suppression/addresses/${encodeURIComponent(to)}?${query}`);
      if (answer.status === 404) return false;
      if (answer.status !== 200) throw failure(nameOf(answer));
      return ['BOUNCE', 'COMPLAINT'].includes(answer.body?.SuppressedDestination?.Reason);
    },

    async test() {
      const mail = { subject: 'csarko.sh: a test of the sender', text: 'A test of the sender of csarko.sh.' };
      for (const known of [true, false]) await send({ to: SIMULATOR, mail, known });
    },
  };
}
