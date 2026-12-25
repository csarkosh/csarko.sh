// Google: where the browser is sent, who it is when it comes back, and whose address is proven. The
// provider talks over HTTP to its fake on this computer, never to the real one.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { inspect } from 'node:util';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { GOOGLE, createGoogle } from '../src/signin/google.mjs';
import { SignInError } from '../src/signin/token.mjs';
import { createFakeGoogle } from './fakes/google.mjs';

const servers = [];
after(() => {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

async function serve(handle) {
  const server = createServer((req, res) => handle(req, res));
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

// A fake on a server of its own. `calls` is the paths asked for, and `before` can get in the way.
async function fakeOf(create, options = {}) {
  const calls = [];
  const world = { calls, before: null };
  let fake;
  const { origin } = await serve((req, res) => {
    calls.push(req.url.split('?')[0]);
    if (world.before) world.before(req, res, () => fake.handle(req, res));
    else fake.handle(req, res);
  });
  fake = create({ origin, ...options });
  return Object.assign(world, { fake, origin });
}

const google = (world, over = {}) => createGoogle({ ...world.fake.client, endpoints: world.fake.endpoints, ...over });

const STATE = 'ab'.repeat(32);
const NONCE = 'the-nonce_of-this-attempt';
const VERIFIER = 'a-verifier-of-43-characters-or-thereabouts1';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const ADA = { sub: '100000000000000000001', email: 'ada@example.com' };
const AS_ADA = { provider: 'google', ...ADA, key: null };

// What a browser without a script does with the fake's page: it reads the forms and presses one button.
async function press(url, name) {
  const page = await fetch(url);
  assert.equal(page.status, 200);
  const html = await page.text();
  const form = [...html.matchAll(/<form method="(\w+)" action="([^"]*)">(.*?)<\/form>/gs)]
    .find(([, , , inside]) => inside.includes(`<button>${name}</button>`));
  assert.ok(form, `no button for ${name}`);
  const [, method, action, inside] = form;
  const fields = Object.fromEntries(
    [...inside.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map(([, key, value]) => [key, value]),
  );
  return { method, action, fields };
}

const askedGoogle = async (provider, name = 'Ada') =>
  (await press(provider.begin({ state: STATE, nonce: NONCE, challenge: CHALLENGE }), name)).fields;

async function signInGoogle(provider, given = {}) {
  const { code } = await askedGoogle(provider);
  return provider.finish({ code, verifier: VERIFIER, nonce: NONCE, ...given });
}

// The exchange as the service makes it, straight to the fake. What `more` holds is sent too.
async function exchange(world, more = { code_verifier: VERIFIER }) {
  const { id, secret, redirectUri } = world.fake.client;
  const { code } = await askedGoogle(google(world));
  const sent = { grant_type: 'authorization_code', client_id: id, client_secret: secret, redirect_uri: redirectUri, code };
  const answer = await fetch(world.fake.endpoints.token, { method: 'POST', body: new URLSearchParams({ ...sent, ...more }) });
  return { status: answer.status, ...await answer.json() };
}

// A provider whose exchange is the test's own and hands out `idToken`, whatever it is sent. The fake
// refuses too early for some of what has to be tried: a client that is missing gets no token at all.
async function handing(world, idToken, over = {}) {
  const { origin } = await serve((req, res) => res.writeHead(200).end(JSON.stringify({ id_token: idToken })));
  return google(world, { endpoints: { ...world.fake.endpoints, token: origin }, ...over });
}

const finishWith = (provider) => provider.finish({ code: 'x', verifier: VERIFIER, nonce: NONCE });

const failed = (why, step, detail) => (error) => {
  assert.ok(error instanceof SignInError, inspect(error));
  assert.equal(error.why, why, `${error.step} ${error.detail}`);
  if (step) assert.equal(error.step, step, error.detail);
  if (detail) assert.equal(error.detail, detail);
  return true;
};

// Waits for the fake to be asked. A sign-in that ends without asking fails the test, not leaves it waiting.
const asking = (asked, finishing) => Promise.race([asked, finishing.then(() => assert.fail('finished without asking'))]);

// The address of a port that nothing listens on.
async function deadAddress() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return `http://127.0.0.1:${port}/`;
}

test('the real addresses', () => {
  assert.deepEqual(GOOGLE, {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    keys: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  });
});

test('begin carries exactly the parameters above', () => {
  const carried = (address, base) => {
    const url = new URL(address);
    assert.equal(`${url.origin}${url.pathname}`, base);
    assert.doesNotMatch(url.search, /\+/, 'a space is written %20');
    return [...url.searchParams].sort();
  };
  const of = (parameters) => [...new URLSearchParams(parameters)].sort();
  const redirectUri = 'https://accounts.csarko.sh/auth/google';

  const toGoogle = createGoogle({ id: 'an-id', secret: 'a-secret', redirectUri })
    .begin({ state: STATE, nonce: NONCE, challenge: CHALLENGE });
  assert.deepEqual(carried(toGoogle, GOOGLE.authorize), of({
    client_id: 'an-id', redirect_uri: redirectUri, response_type: 'code', scope: 'openid email', state: STATE,
    nonce: NONCE, code_challenge: CHALLENGE, code_challenge_method: 'S256', prompt: 'select_account',
  }));
  assert.match(toGoogle, /scope=openid%20email/);
});

test('a good token gives the subject', async () => {
  const world = await fakeOf(createFakeGoogle);
  assert.deepEqual(await signInGoogle(google(world)), AS_ADA);
  world.fake.issuer = 'accounts.google.com';
  assert.deepEqual(await signInGoogle(google(world)), AS_ADA);
});

test("Google's email counts only when email_verified is exactly true", async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const claims of [{ email_verified: false }, { email_verified: 'true' }, { email_verified: undefined },
    { email: undefined }, { email: 7 }]) {
    world.fake.spoil = { claims: (good) => ({ ...good, ...claims }) };
    assert.deepEqual(await signInGoogle(google(world)), { ...AS_ADA, email: null }, inspect(claims));
  }
});

// Signs in as somebody with these claims and gives the key that comes of them.
const keyFrom = async (world, claims) => {
  world.fake.spoil = { claims: (good) => ({ ...good, ...claims }) };
  return (await signInGoogle(google(world))).key;
};

test('hd, or an address at gmail.com or googlemail.com, gives a key; the same with email_verified false or "true" gives none', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const [claims, key] of [
    [{ email: 'c.l.e.o@gmail.com' }, 'cleo@gmail.com'],
    [{ email: 'Cleo+news@GoogleMail.com' }, 'cleo@gmail.com'],
    [{ email: 'cleo@GMAIL.COM' }, 'cleo@gmail.com'],
    [{ email: 'Dora@Example.org', hd: 'example.org' }, 'dora@example.org'],
    // A company can have several domains, so hd need not be that of the address.
    [{ email: 'dora@other.example', hd: 'example.org' }, 'dora@other.example'],
  ]) {
    assert.equal(await keyFrom(world, claims), key, inspect(claims));
    for (const verified of [false, 'true', undefined]) {
      assert.equal(await keyFrom(world, { ...claims, email_verified: verified }), null, inspect([claims, verified]));
    }
  }
});

test('an address that Google does not run gives no key', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const claims of [
    { email: 'dora@example.org' },
    { email: 'dora@example.org', hd: '' },
    { email: 'dora@example.org', hd: true },
    { email: 'dora@example.org', hd: ['example.org'] },
    { email: 'dora@example.org', hd: null },
    { email: 'cleo@gmail.com.example' },
    { email: 'cleo@notgmail.com' },
    // Only the real domain proves anything, not a spelling that is turned into it.
    { email: 'cleo@\uFF47mail.com' },
    { email: 'cleo@gmail\u3002com' },
  ]) {
    assert.equal(await keyFrom(world, claims), null, inspect(claims));
  }
});

test('what is no address gives no key, whoever vouches for it', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const claims of [{ email: 'cleo' }, { email: '...@gmail.com' }, { email: 'a@b@gmail.com' },
    { email: 'dora@example', hd: 'example.org' }, { email: undefined, hd: 'example.org' }, { email: 7, hd: 'example.org' }]) {
    assert.equal(await keyFrom(world, claims), null, inspect(claims));
  }
});

test('the subject is a string that is not empty', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const sub of ['', 7, null, ['1'], undefined]) {
    world.fake.spoil = { claims: (good) => ({ ...good, sub }) };
    await assert.rejects(signInGoogle(google(world)), failed('refused', 'token'), inspect(sub));
  }
});

const BAD = {
  'another audience': { claims: (good) => ({ ...good, aud: 'somebody-else' }) },
  'another issuer': { claims: (good) => ({ ...good, iss: 'https://accounts.example.com' }) },
  'another nonce': { claims: (good) => ({ ...good, nonce: 'of-another-attempt' }) },
  'no nonce': { claims: (good) => ({ ...good, nonce: undefined }) },
  'no expiry': { claims: (good) => ({ ...good, exp: undefined }) },
  'no time of issue': { claims: (good) => ({ ...good, iat: undefined }) },
  expired: { claims: (good) => ({ ...good, exp: good.iat - 60 }) },
  'issued 11 minutes ago': { claims: (good) => ({ ...good, iat: good.iat - 660 }) },
  'issued 60 seconds from now': { claims: (good) => ({ ...good, iat: good.iat + 60 }) },
  'signed by another key': { signer: 'another-key' },
  'a key that is not in the list': { signer: 'unknown-key' },
  'HS256 with the public key': { signer: 'hs256-public-key' },
};

for (const [bad, spoil] of Object.entries(BAD)) {
  test(`a token is refused: ${bad}`, async () => {
    const world = await fakeOf(createFakeGoogle);
    world.fake.spoil = spoil;
    await assert.rejects(signInGoogle(google(world)), failed('refused', 'token'));
  });
}

test('the log is told which check failed', async () => {
  const world = await fakeOf(createFakeGoogle);
  const expected = [
    ['another audience', 'ERR_JWT_CLAIM_VALIDATION_FAILED aud'],
    ['another nonce', 'nonce'],
    ['expired', 'ERR_JWT_EXPIRED exp'],
    ['HS256 with the public key', 'ERR_JOSE_ALG_NOT_ALLOWED'],
    ['signed by another key', 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED'],
    ['a key that is not in the list', 'ERR_JWKS_NO_MATCHING_KEY'],
  ];
  for (const [bad, detail] of expected) {
    world.fake.spoil = BAD[bad];
    await assert.rejects(signInGoogle(google(world)), failed('refused', 'token', detail), bad);
  }
});

test('a clock 20 seconds ahead of ours is accepted', async () => {
  const world = await fakeOf(createFakeGoogle);
  world.fake.spoil = { claims: (good) => ({ ...good, iat: good.iat + 20 }) };
  assert.equal((await signInGoogle(google(world))).sub, ADA.sub);
});

test('the age of a token is measured by now()', async () => {
  const world = await fakeOf(createFakeGoogle);
  const later = () => Date.now() + 11 * 60_000;
  await assert.rejects(signInGoogle(google(world, { now: later })), failed('refused', 'token'));
});

test('without a nonce to compare with, or a client id, nothing is accepted', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const nonce of [undefined, null, '']) {
    await assert.rejects(signInGoogle(google(world), { nonce }), failed('refused', 'token'), inspect(nonce));
  }
  world.fake.spoil = { claims: (good) => ({ ...good, nonce: null }) };
  await assert.rejects(signInGoogle(google(world), { nonce: null }), failed('refused', 'token'));
  world.fake.spoil = null;
  // jose leaves the audience unchecked when it is given none.
  const { id_token: idToken } = await exchange(world);
  assert.equal((await finishWith(await handing(world, idToken))).sub, ADA.sub, 'the token itself is good');
  await assert.rejects(finishWith(await handing(world, idToken, { id: undefined })), failed('refused', 'token'));
});

test('what is no token at all is refused', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const idToken of ['', 'not.a.token']) {
    await assert.rejects(finishWith(await handing(world, idToken)), failed('refused', 'token'), inspect(idToken));
  }
});

test('Google refuses a wrong secret, verifier, return address or code', async () => {
  const world = await fakeOf(createFakeGoogle);
  const grant = failed('refused', 'exchange', '400 invalid_grant');
  const client = failed('refused', 'exchange', '401 invalid_client');
  await assert.rejects(signInGoogle(google(world, { secret: 'wrong' })), client);
  for (const verifier of ['wrong', undefined]) {
    await assert.rejects(signInGoogle(google(world), { verifier }), grant, inspect(verifier));
  }
  await assert.rejects(signInGoogle(google(world), { code: 'made-up' }), grant);

  const provider = google(world);
  const { code } = await askedGoogle(provider);
  await provider.finish({ code, verifier: VERIFIER, nonce: NONCE });
  await assert.rejects(provider.finish({ code, verifier: VERIFIER, nonce: NONCE }), grant, 'a code used twice');

  const { code: another } = await askedGoogle(provider);
  const elsewhere = google(world, { redirectUri: 'http://accounts.example.com/auth/google' });
  await assert.rejects(elsewhere.finish({ code: another, verifier: VERIFIER, nonce: NONCE }), grant);
});

test('Google refuses a code that comes with no verifier', async () => {
  const world = await fakeOf(createFakeGoogle);
  const without = await exchange(world, {});
  assert.deepEqual([without.status, without.error], [400, 'invalid_grant']);
  // The same request with the verifier goes through, so nothing else was wrong with it.
  const sent = await exchange(world);
  assert.deepEqual([sent.status, sent.error], [200, undefined]);
});

test("the fake's page refuses an unknown client and another return address", async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const over of [{ id: 'somebody-else' }, { redirectUri: 'http://accounts.example.com/auth' }]) {
    const page = await fetch(google(world, over).begin({ state: STATE, nonce: NONCE, challenge: CHALLENGE }));
    assert.equal(page.status, 400, inspect(over));
    assert.doesNotMatch(await page.text(), /<form/);
  }
});

test("the fake's page says what it is, and works without a script", async () => {
  const world = await fakeOf(createFakeGoogle);
  const returnTo = 'http://accounts.csarko.localhost:4180/auth/google';
  const names = ['Ada', 'Ben', 'Cleo', 'Dora'];
  world.fake.mood = 'down'; // the mood is for what the service calls, not for the page
  const url = google(world).begin({ state: STATE, nonce: NONCE, challenge: CHALLENGE });
  const html = await (await fetch(url)).text();
  assert.match(html, /stand-in/);
  assert.match(html, /on this computer/);
  assert.doesNotMatch(html, /<script|\son\w+=|\u2014/i);
  assert.deepEqual([...html.matchAll(/<button>([^<]*)<\/button>/g)].map(([, name]) => name), [...names, 'Cancel']);
  assert.deepEqual(await press(url, 'Cancel'), { method: 'get', action: returnTo, fields: { error: 'access_denied', state: STATE } });
  const chosen = await press(url, names[1]);
  assert.equal(chosen.action, returnTo);
  assert.equal(chosen.fields.state, STATE);
  assert.ok(chosen.fields.code);
});

test('the fake vouches with hd for the company address only', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const [name, email, key] of [
    ['Ada', 'ada@example.com', null], ['Ben', 'ben@example.com', null],
    ['Cleo', 'c.l.e.o@gmail.com', 'cleo@gmail.com'], ['Dora', 'dora@example.org', 'dora@example.org'],
  ]) {
    const { code } = await askedGoogle(google(world), name);
    const who = await google(world).finish({ code, verifier: VERIFIER, nonce: NONCE });
    assert.deepEqual([who.email, who.key], [email, key], name);
  }
});

test('the fakes take other people and another client', async () => {
  const world = await fakeOf(createFakeGoogle, {
    people: [{ name: 'Eve <&>', sub: '3', email: 'eve@example.com', emailVerified: false }],
    client: { id: 'an-id', secret: 'a-secret', redirectUri: 'https://accounts.example.com/auth/google' },
  });
  const provider = google(world);
  const { code } = await askedGoogle(provider, 'Eve &lt;&amp;&gt;');
  assert.deepEqual(await provider.finish({ code, verifier: VERIFIER, nonce: NONCE }), { provider: 'google', sub: '3', email: null, key: null });
});

test('any other answer to the exchange is refused, and a 5xx is down', async () => {
  const world = await fakeOf(createFakeGoogle);
  let answer;
  const { origin } = await serve((req, res) => answer(res));
  const provider = google(world, { endpoints: { ...world.fake.endpoints, token: origin } });
  const reply = (status, body, headers = {}) => (res) => res.writeHead(status, headers).end(body);
  const cases = [
    [reply(503, '{"error":"backend_error"}'), 'down', '503 backend_error'],
    [reply(500, '<h1>oh no</h1>'), 'down', '500'],
    [reply(400, '{"error":"invalid_request"}'), 'refused', '400 invalid_request'],
    [reply(400, '{"error":"ada@example.com"}'), 'refused', '400'],
    [reply(400, `{"error":"${'a'.repeat(41)}"}`), 'refused', '400'],
    [reply(403, 'null'), 'refused', '403'],
    [reply(302, '', { location: world.fake.endpoints.keys }), 'refused', '302'],
    [reply(200, 'welcome'), 'refused', '200 not-json'],
    [reply(200, '{"access_token":"x"}'), 'refused', '200 no-id-token'],
    [reply(200, 'null'), 'refused', '200 no-id-token'],
    [(res) => res.destroy(), 'down'],
    [(res) => { res.writeHead(200, { 'content-length': '100' }); res.write('{', () => res.destroy()); }, 'down'],
  ];
  for (const [given, why, detail] of cases) {
    answer = given;
    await assert.rejects(provider.finish({ code: 'x', verifier: VERIFIER, nonce: NONCE }), failed(why, 'exchange', detail), detail);
  }
});

// Only the keys fail: the exchange goes well.
const KEYS_PATH = '/oauth2/v3/certs';
const onlyTheKeys = (failing) => (req, res, answer) => (req.url === KEYS_PATH ? failing(res, answer) : answer());

test('keys that cannot be fetched give down, and are asked for again next time', async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const [keys, detail] of [[await deadAddress(), 'ECONNREFUSED'], [`${world.origin}/nowhere`, 'ERR_JOSE_GENERIC']]) {
    const provider = google(world, { endpoints: { ...world.fake.endpoints, keys } });
    await assert.rejects(signInGoogle(provider), failed('down', 'keys', detail), keys);
  }
  const provider = google(world);
  world.before = onlyTheKeys((res) => res.writeHead(503).end());
  await assert.rejects(signInGoogle(provider), failed('down', 'keys'));
  world.before = null;
  assert.equal((await signInGoogle(provider)).sub, ADA.sub);
});

test('the keys are fetched once for a provider', async () => {
  const world = await fakeOf(createFakeGoogle);
  const provider = google(world);
  await signInGoogle(provider);
  await signInGoogle(provider);
  assert.equal(world.calls.filter((path) => path === '/oauth2/v3/certs').length, 1);
});

test('a provider that answers after 60 ms with timeout 50, or with 503, gives why === "down"', async () => {
  for (const [mood, delay] of [['slow', 60], ['down', 0]]) {
    const world = await fakeOf(createFakeGoogle);
    Object.assign(world.fake, { mood, delay });
    await assert.rejects(signInGoogle(google(world, { timeout: 50 })), failed('down', 'exchange'), mood);
  }
  // And the same of the keys alone.
  const late = (res, answer) => {
    const timer = setTimeout(answer, 1000);
    res.on('close', () => clearTimeout(timer));
  };
  for (const failing of [late, (res) => res.writeHead(503).end()]) {
    const world = await fakeOf(createFakeGoogle);
    world.before = onlyTheKeys(failing);
    await assert.rejects(signInGoogle(google(world, { timeout: 500 })), failed('down', 'keys'));
  }
});

test('a slow fake waits 10 seconds unless told otherwise', async () => {
  const { fake } = await fakeOf(createFakeGoogle);
  assert.equal(fake.mood, 'ok');
  assert.equal(fake.delay, 10_000);
});

test('the time allowed is one for the whole of finish, not one for each request', async () => {
  const world = await fakeOf(createFakeGoogle);
  Object.assign(world.fake, { mood: 'slow', delay: 400 });
  await assert.rejects(signInGoogle(google(world, { timeout: 600 })), failed('down', 'keys', 'timeout'));
});

test('the request still open when the time ends is given up', async () => {
  const world = await fakeOf(createFakeGoogle);
  let givenUp;
  const closed = new Promise((resolve) => { givenUp = resolve; });
  // The exchange takes 400 of the 800 ms, and the keys never come.
  world.before = (req, res, answer) => {
    if (req.url === '/token') setTimeout(answer, 400);
    else if (req.url === '/oauth2/v3/certs') res.on('close', () => givenUp('given up'));
    else answer();
  };
  await assert.rejects(signInGoogle(google(world, { timeout: 800 })), failed('down', 'keys', 'timeout'));
  // Well before the 800 ms that the request itself would be allowed, which began 400 ms in.
  assert.equal(await Promise.race([closed, sleep(200, 'still open')]), 'given up');
});

test('one sign-in that runs out of time leaves the keys to another still waiting for them', async () => {
  const world = await fakeOf(createFakeGoogle);
  let keysAsked, sendKeys, exchanges = 0;
  const asked = new Promise((resolve) => { keysAsked = resolve; });
  world.before = (req, res, answer) => {
    if (req.url === '/token' && ++exchanges === 1) setTimeout(answer, 500);
    else if (req.url === '/oauth2/v3/certs') {
      sendKeys = answer;
      keysAsked();
    } else answer();
  };
  const provider = google(world, { timeout: 1000 });
  const { code: firstCode } = await askedGoogle(provider);
  const { code: secondCode } = await askedGoogle(provider);
  const first = provider.finish({ code: firstCode, verifier: VERIFIER, nonce: NONCE });
  const ranOut = assert.rejects(first, failed('down', 'keys'));
  await asking(asked, first);
  const second = provider.finish({ code: secondCode, verifier: VERIFIER, nonce: NONCE });
  await ranOut;
  sendKeys();
  assert.equal((await second).sub, ADA.sub);
});

// Holds back the long waits, ours and the one jose puts on its request for the keys, until the test
// says that so much time has passed. Short waits, and Node's own, run as ever.
function handClock(t) {
  const real = globalThis.setTimeout;
  const waits = [];
  let passed = 0;
  t.mock.method(globalThis, 'setTimeout', (run, ms, ...rest) => {
    if (!(ms >= 5000)) return real(run, ms, ...rest);
    waits.push({ run, due: passed + ms });
    // A real timer, so that a library can call unref on it, stopped at once so that none is left.
    const timer = real(() => {}, ms);
    clearTimeout(timer);
    return timer;
  });
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('too slow', 'TimeoutError')), ms);
    return controller.signal;
  });
  return (ms) => {
    passed += ms;
    for (const wait of waits.splice(0)) {
      if (wait.due <= passed) wait.run();
      else waits.push(wait);
    }
  };
}

test('the wait ends after 8 seconds unless told otherwise, and not sooner', async (t) => {
  for (const held of ['/token', KEYS_PATH]) {
    for (const answered of [true, false]) {
      const world = await fakeOf(createFakeGoogle);
      let arrived, send;
      const asked = new Promise((resolve) => { arrived = resolve; });
      world.before = (req, res, answer) => {
        if (req.url !== held) return answer();
        send = answer;
        arrived();
      };
      const { code } = await askedGoogle(google(world));
      const pass = handClock(t);
      const finishing = google(world).finish({ code, verifier: VERIFIER, nonce: NONCE });
      finishing.catch(() => {});
      await asking(asked, finishing);
      pass(7999);
      if (answered) {
        send();
        assert.equal((await finishing).sub, ADA.sub, held);
      } else {
        pass(1);
        await assert.rejects(finishing, failed('down', undefined, 'timeout'), held);
      }
      t.mock.restoreAll();
    }
  }
});

test('no timer is left behind', async () => {
  const timers = () => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;
  const world = await fakeOf(createFakeGoogle);
  const before = timers();
  await signInGoogle(google(world, { timeout: 60_000 }));
  await assert.rejects(signInGoogle(google(world, { timeout: 60_000, secret: 'wrong' })), failed('refused'));
  assert.equal(timers(), before);
});

test('the message of a SignInError never holds the token or the code', async () => {
  const world = await fakeOf(createFakeGoogle);
  const secrets = [ADA.sub, ADA.email, NONCE, VERIFIER, 'local-secret', 'eyJ'];
  const errors = [];
  const caught = async (promise) => errors.push(await promise.then(() => assert.fail('accepted'), (error) => error));

  for (const spoil of Object.values(BAD)) {
    world.fake.spoil = spoil;
    const { id_token: idToken } = await exchange(world);
    secrets.push(idToken);
    await caught(finishWith(await handing(world, idToken)));
    await caught(signInGoogle(google(world)));
  }
  const { code } = await askedGoogle(google(world));
  secrets.push(code);
  await caught(google(world, { secret: 'wrong' }).finish({ code, verifier: VERIFIER, nonce: NONCE }));
  await caught(google(world, { timeout: 0 }).finish({ code, verifier: VERIFIER, nonce: NONCE }));

  for (const error of errors) {
    assert.ok(error instanceof SignInError, inspect(error));
    assert.equal(error.cause, undefined);
    assert.deepEqual(Object.keys(error).sort(), ['detail', 'name', 'step', 'why']);
    const written = `${error.message}\n${error.stack}\n${JSON.stringify(error)}\n${inspect(error, { depth: 10, showHidden: true })}`;
    for (const secret of secrets) assert.ok(!written.includes(secret), `${secret} in ${written}`);
  }
});
