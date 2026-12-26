/**
 * helpers.mjs: a small browser for the tests of signing in, and the steps of a sign-in taken with it.
 * It keeps cookies and sends them as a real one would, follows a redirect only when it is told to,
 * and presses a button on a stand-in's page by reading the form. A way to do something at any one call to
 * the database, and to look at what a local copy has stored.
 */

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { TERMS_VERSION } from '../copies.mjs';
import { idOf } from '../src/sessions.mjs';

export const SUBS = {
  Ada: '100000000000000000001',
  Ben: '100000000000000000002',
  Cleo: '100000000000000000003',
  Dora: '100000000000000000004',
};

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
  for (const [, action, inside] of page.matchAll(/<form method="get" action="([^"]*)">(.*?)<\/form>/gs)) {
    if (!inside.includes(`<button>${label}</button>`)) continue;
    const fields = [...inside.matchAll(/name="([^"]*)" value="([^"]*)"/g)].map(([, name, value]) => [unescaped(name), unescaped(value)]);
    return { action: unescaped(action), fields: new URLSearchParams(fields) };
  }
  throw new Error(`the page has no button ${label}`);
}

const STORE_CALLS = ['get', 'set', 'remove', 'list', 'each', 'bump', 'removeWhere'];

/**
 * Counts the calls to a store and does `act` at call number `at`: `before` it reaches the database, or
 * `after` it has landed and before its caller hears of it. An `act` that throws makes that call fail:
 * before, it never lands; after, it has landed all the same. What `act` itself asks of the store is not
 * counted, so it can be a whole other request. Every method of the store is a call. Inside `run` each
 * `get` is one, and so is the commit, when the function has returned and its writes land. `tick` is
 * done at every call. The store is changed in place; `undo` puts it back.
 */
export function atCall(store, { at, side = 'before', act, tick = () => {} }) {
  const real = Object.fromEntries([...STORE_CALLS, 'run'].map((name) => [name, store[name]]));
  let calls = 0;
  let acting = false;

  const count = () => {
    tick();
    calls += 1;
    return calls;
  };
  async function actAt(number, here) {
    if (number !== at || side !== here) return;
    acting = true;
    try {
      await act();
    } finally {
      acting = false;
    }
  }
  async function counted(reach) {
    if (acting) return reach();
    const number = count();
    await actAt(number, 'before');
    const result = await reach();
    await actAt(number, 'after');
    return result;
  }

  for (const name of STORE_CALLS) store[name] = (...args) => counted(() => real[name](...args));
  store.run = async (fn) => {
    if (acting) return real.run(fn);
    let commit;
    const result = await real.run(async (t) => {
      const value = await fn({ ...t, get: (...args) => counted(() => t.get(...args)) });
      commit = count();
      await actAt(commit, 'before');
      return value;
    });
    await actAt(commit, 'after');
    return result;
  };
  return { calls: () => calls, undo: () => Object.assign(store, real) };
}

/**
 * Stores what every transaction of a store writes, then runs it once more and gives what that second run
 * gives, as Firestore's client does where the commit landed and only its answer was lost. The store is
 * changed in place; `undo` puts it back.
 */
export function runsAgain(store) {
  const { run } = store;
  store.run = async (fn) => {
    await run(fn);
    return run(fn);
  };
  return { undo: () => Object.assign(store, { run }) };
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

// A server that ends before it says anything would otherwise be waited for without end. 'close' comes
// after all of its output, so a line said just before the end still counts.
export async function firstLine(child) {
  const ended = once(child, 'close').then(([code, signal]) => {
    throw new Error(`the server ended before it said anything: code ${code}, signal ${signal}`);
  });
  const [first] = await Promise.race([once(child.stdout.setEncoding('utf8'), 'data'), ended]);
  return first;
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

  async function request(to, { method = 'GET', headers = {}, body } = {}) {
    const url = new URL(to, origin);
    const cookies = sentTo(url);
    const answer = await send(url, {
      method,
      body,
      headers: {
        'x-forwarded-for': `${address}, 66.249.84.1`,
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
    if (set.length) {
      const names = set.map((line) => line.slice(0, line.indexOf('=')));
      cookiesSet.push({ method, path: url.pathname, status: answer.status, body: result.body, names });
    }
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

    /** Presses a button on a page of Google's, which is another site to us. */
    press(page, label) {
      const { action, fields } = formOf(page.text, label);
      return request(`${action}?${fields}`);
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

/**
 * What a sign-in to delete or to download names: the account that this browser is signed in to, as the page
 * that leads there shows it. Nothing where nobody is, and for any other goal.
 */
async function namedFor(browser, goal) {
  if (goal !== 'delete' && goal !== 'download') return {};
  return { number: (await browser.call('/api/me', {})).body.person?.number };
}

/** Starts a sign-in and opens Google's page. Nothing has been answered yet. */
export async function leave(browser, { person = 'Ada', goal = 'profile', ...rest } = {}) {
  const { kept, keptHash } = newKept();
  const account = await namedFor(browser, goal);
  const start = await browser.call('/api/start', { provider: 'google', keptHash, goal, ...account, ...rest });
  if (start.status !== 200) throw new Error(`start answered ${start.status} ${start.text}`);
  return { kept, keptHash, person, start, id: start.body.id, page: await browser.request(start.body.url) };
}

/** Comes back from Google as that person. `what` is what `/api/finish` takes, without a form. */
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

/** A call to the database that fails, as `act` of `atCall` or in the place of a method of the store. */
export const STOP = () => { throw new TypeError('the database did not answer'); };

/** What accounts, sign-ins and deletions are stored in. */
const COLLECTIONS = ['activity', 'attempts', 'deletions', 'identities', 'people', 'sessions'];

/** What is stored in the local copy that `running` gives, and somebody with an account. `now` is its clock. */
export function lookInto(running, now) {
  let recorded = 0;

  async function rows(name) {
    const found = [];
    await running().store.each(name, (row) => found.push(row));
    return found;
  }
  const rowsFor = async (name, number) => running().store.list(name, 'person', number);
  const record = (number, at = now()) => {
    recorded += 1;
    return running().store.set('activity', `row-${recorded}`, { person: number, title: 'dayhike', at: new Date(at) });
  };

  return {
    rows,
    rowsFor,
    record,
    everything: () => Promise.all(COLLECTIONS.map(rows)),

    async empty() {
      for (const name of COLLECTIONS) {
        for (const { id } of await rows(name)) await running().store.remove(name, id);
      }
    },

    async assertGone(number) {
      assert.equal(await running().store.get('people', number), null);
      for (const name of ['identities', 'sessions', 'activity']) {
        assert.deepEqual(await rowsFor(name, number), [], name);
      }
    },

    /**
     * Somebody who has an account, is signed in and has something recorded. `asks` is what a delete call from
     * that browser hands to `ask`.
     */
    async member(person, number, how = {}) {
      const browser = createBrowser(running().origin);
      await signIn(browser, { person, ...how });
      await record(number);
      const session = browser.cookie('__session');
      const { createdAt } = await running().store.get('people', number);
      return { browser, number, session, asks: { by: idOf(session), createdAt } };
    },
  };
}
