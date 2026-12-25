/**
 * helpers.mjs: a small browser for the tests of signing in, and the steps of a sign-in taken with it.
 * It keeps cookies and sends them as a real one would, follows a redirect only when it is told to,
 * and presses a button on a stand-in's page by reading the form.
 */

import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { TERMS_VERSION } from '../copies.mjs';

export const SUBS = {
  Ada: '100000000000000000001',
  Ben: '100000000000000000002',
  Cleo: '000001.0123456789abcdef0123456789abcdef.0001',
  Dan: '000001.0123456789abcdef0123456789abcdef.0002',
};
const APPLE_PEOPLE = ['Cleo', 'Dan'];

// What the sign-up page sends, from a browser in the US that has not asked to be recorded.
export const FORM = {
  country: 'US', agreed: true, terms: TERMS_VERSION, record: false, gpc: false,
  place: { region: 'US', zone: 'America/New_York' },
};

/** Every answer that set a cookie, so that a test can ask which call it was. */
export const cookiesSet = [];

let browsers = 0;

const covers = (domain, host) => host === domain || host.endsWith(`.${domain}`);
// A browser counts Secure cookies on these names although they are plain HTTP.
const secureAt = (url) => url.protocol === 'https:' || url.hostname.endsWith('.localhost');
const pathCovers = (path, asked) => asked === path || asked.startsWith(path.endsWith('/') ? path : `${path}/`);

const UNESCAPED = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };
const unescaped = (text) => text.replace(/&(amp|lt|gt|quot);/g, (entity) => UNESCAPED[entity]);

function formOf(page, label) {
  for (const [, method, action, inside] of page.matchAll(/<form method="(\w+)" action="([^"]*)">(.*?)<\/form>/gs)) {
    if (!inside.includes(`<button>${label}</button>`)) continue;
    const fields = [...inside.matchAll(/name="([^"]*)" value="([^"]*)"/g)].map(([, name, value]) => [unescaped(name), unescaped(value)]);
    return { method: method.toUpperCase(), action: unescaped(action), fields: new URLSearchParams(fields) };
  }
  throw new Error(`the page has no button ${label}`);
}

/** A port that nothing listens on, asked of the system, so that no two tests share one. */
export async function freePort() {
  const server = net.createServer();
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const { port } = server.address();
  await new Promise((closed) => server.close(closed));
  return port;
}

// A new connection each time: a test may close one local copy and start another on its port.
export function send(url, { method = 'GET', headers = {}, body, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers, agent: false, ...options }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(10_000, () => req.destroy(new Error(`no answer from ${url}`)));
    req.end(body);
  });
}

/** `origin` is the accounts pages'. Every browser has an address of its own, for the limits. */
export function createBrowser(origin) {
  const jar = new Map();
  const address = `192.0.2.${browsers += 1}`;

  function keep(url, line) {
    const [pair, ...attributes] = line.split('; ');
    const name = pair.slice(0, pair.indexOf('='));
    const set = Object.fromEntries(attributes.map((each) => {
      const [key, value = ''] = each.split('=');
      return [key.toLowerCase(), value];
    }));
    const domain = set.domain ?? url.hostname;
    if (!covers(domain, url.hostname)) return;
    const key = `${domain} ${set.path} ${name}`;
    if (set['max-age'] === '0') jar.delete(key);
    else {
      jar.set(key, {
        name, value: pair.slice(name.length + 1), domain, hostOnly: set.domain === undefined,
        path: set.path ?? '/', secure: 'secure' in set, attributes: set,
      });
    }
  }

  const sentTo = (url) => [...jar.values()]
    .filter((cookie) => (cookie.hostOnly ? url.hostname === cookie.domain : covers(cookie.domain, url.hostname)))
    .filter((cookie) => pathCovers(cookie.path, url.pathname) && (!cookie.secure || secureAt(url)))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');

  async function request(to, { method = 'GET', headers = {}, body, crossSite = false } = {}) {
    const url = new URL(to, origin);
    // A form that another site posts carries none of ours: they are SameSite=Lax.
    const cookies = crossSite && method === 'POST' ? '' : sentTo(url);
    const answer = await send(url, {
      method,
      body,
      headers: {
        'x-forwarded-for': `${address}, 10.0.0.1`,
        ...(cookies && { cookie: cookies }),
        ...(body !== undefined && { 'content-length': Buffer.byteLength(body) }),
        ...headers,
      },
    });
    const set = answer.headers['set-cookie'] ?? [];
    for (const line of set) keep(url, line);
    const json = answer.headers['content-type']?.startsWith('application/json');
    const result = {
      ...answer,
      url: url.href,
      body: json ? JSON.parse(answer.text) : null,
      location: answer.headers.location ?? null,
      cookies: set,
    };
    if (set.length) cookiesSet.push({ method, path: url.pathname, status: answer.status, body: result.body });
    return result;
  }

  const find = (name) => [...jar.values()].find((cookie) => cookie.name === name);

  return {
    request,

    /** A call of the account pages. */
    call(path, data, { headers } = {}) {
      return request(path, {
        method: 'POST',
        body: JSON.stringify(data),
        headers: { origin, 'content-type': 'text/plain;charset=UTF-8', ...headers },
      });
    },

    /** Presses a button on a page of Google's or Apple's, which are other sites to us. */
    press(page, label) {
      const { method, action, fields } = formOf(page.text, label);
      if (method === 'GET') return request(`${action}?${fields}`, { crossSite: true });
      return request(action, {
        method,
        crossSite: true,
        body: fields.toString(),
        headers: { origin: new URL(page.url).origin, 'content-type': 'application/x-www-form-urlencoded' },
      });
    },

    cookie: (name) => find(name)?.value ?? null,
    attributes: (name) => find(name)?.attributes ?? null,
    forget(name) {
      for (const [key, cookie] of jar) if (cookie.name === name) jar.delete(key);
    },
  };
}

/** What the starting page makes: a value it keeps to itself, and the hash it sends. */
export function newKept() {
  const kept = randomBytes(32).toString('base64url');
  return { kept, keptHash: createHash('sha256').update(kept).digest('base64url') };
}

/** Starts a sign-in and opens the provider's page. Nothing has been answered yet. */
export async function leave(browser, { provider, person = 'Ada', goal = 'profile', ...rest } = {}) {
  const { kept, keptHash } = newKept();
  const asked = provider ?? (APPLE_PEOPLE.includes(person) ? 'apple' : 'google');
  const start = await browser.call('/api/start', { provider: asked, keptHash, goal, ...rest });
  if (start.status !== 200) throw new Error(`start answered ${start.status} ${start.text}`);
  return { kept, keptHash, person, start, id: start.body.id, page: await browser.request(start.body.url) };
}

/** Comes back from the provider as that person. `what` is what `/api/finish` takes, without a form. */
export async function goAndReturn(browser, how) {
  const gone = await leave(browser, how);
  const back = await browser.press(gone.page, gone.person);
  const v = new URL(back.location).searchParams.get('v');
  return { ...gone, back, v, what: { id: gone.id, v, kept: gone.kept } };
}

/** A whole sign-in, with the form filled where the person is new. */
export async function signIn(browser, { form, ...how } = {}) {
  const went = await goAndReturn(browser, how);
  let done = await browser.call('/api/finish', went.what);
  if (done.body.new) done = await browser.call('/api/finish', { ...went.what, form: { ...FORM, ...form } });
  if (!done.body.done) throw new Error(`finish answered ${done.status} ${done.text}`);
  return { ...went, done };
}
