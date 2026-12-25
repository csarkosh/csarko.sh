// Google and Apple: where the browser is sent, and who it is when it comes back. Each provider talks
// over HTTP to its fake on this computer, never to the real one.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { inspect } from 'node:util';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { APPLE, createApple } from '../src/signin/apple.mjs';
import { GOOGLE, createGoogle } from '../src/signin/google.mjs';
import { SignInError } from '../src/signin/token.mjs';
import { createFakeApple } from './fakes/apple.mjs';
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
const apple = (world, over = {}) => createApple({ ...world.fake.client, endpoints: world.fake.endpoints, ...over });

const STATE = 'ab'.repeat(32);
const NONCE = 'the-nonce_of-this-attempt';
const VERIFIER = 'a-verifier-of-43-characters-or-thereabouts1';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const ADA = { sub: '100000000000000000001', email: 'ada@example.com' };
const CLEO = '000001.0123456789abcdef0123456789abcdef.0001';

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
const askedApple = async (provider, name = 'Cleo') =>
  (await press(provider.begin({ state: STATE, nonce: NONCE }), name)).fields;

async function signInGoogle(provider, given = {}) {
  const { code } = await askedGoogle(provider);
  return provider.finish({ code, verifier: VERIFIER, nonce: NONCE, ...given });
}

async function signInApple(provider, given = {}) {
  const { id_token: idToken } = await askedApple(provider);
  return provider.finish({ idToken, nonce: NONCE, ...given });
}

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
  assert.deepEqual(APPLE, {
    authorize: 'https://appleid.apple.com/auth/authorize',
    keys: 'https://appleid.apple.com/auth/keys',
    issuers: ['https://appleid.apple.com'],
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

  const toApple = createApple({ id: 'an-id', redirectUri }).begin({ state: STATE, nonce: NONCE, challenge: CHALLENGE });
  assert.deepEqual(carried(toApple, APPLE.authorize), of({
    client_id: 'an-id', redirect_uri: redirectUri, response_type: 'code id_token', response_mode: 'form_post',
    state: STATE, nonce: NONCE,
  }));
  assert.match(toApple, /response_type=code%20id_token/);
});

test('a good token gives the subject', async () => {
  const atGoogle = await fakeOf(createFakeGoogle);
  assert.deepEqual(await signInGoogle(google(atGoogle)), { provider: 'google', ...ADA });
  atGoogle.fake.issuer = 'accounts.google.com';
  assert.deepEqual(await signInGoogle(google(atGoogle)), { provider: 'google', ...ADA });

  const atApple = await fakeOf(createFakeApple);
  assert.deepEqual(await signInApple(apple(atApple)), { provider: 'apple', sub: CLEO, email: null });
});

test("Google's email counts only when email_verified is exactly true", async () => {
  const world = await fakeOf(createFakeGoogle);
  for (const claims of [{ email_verified: false }, { email_verified: 'true' }, { email_verified: undefined },
    { email: undefined }, { email: 7 }]) {
    world.fake.spoil = { claims: (good) => ({ ...good, ...claims }) };
    assert.deepEqual(await signInGoogle(google(world)), { provider: 'google', sub: ADA.sub, email: null }, inspect(claims));
  }
});

test('the subject is a string that is not empty', async () => {
  for (const [create, provider, signIn] of [[createFakeGoogle, google, signInGoogle], [createFakeApple, apple, signInApple]]) {
    const world = await fakeOf(create);
    for (const sub of ['', 7, null, ['1'], undefined]) {
      world.fake.spoil = { claims: (good) => ({ ...good, sub }) };
      await assert.rejects(signIn(provider(world)), failed('refused', 'token'), inspect(sub));
    }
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
    const atGoogle = await fakeOf(createFakeGoogle);
    atGoogle.fake.spoil = spoil;
    await assert.rejects(signInGoogle(google(atGoogle)), failed('refused', 'token'));
    const atApple = await fakeOf(createFakeApple);
    atApple.fake.spoil = spoil;
    await assert.rejects(signInApple(apple(atApple)), failed('refused', 'token'));
  });
}

test('the log is told which check failed', async () => {
  const world = await fakeOf(createFakeApple);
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
    await assert.rejects(signInApple(apple(world)), failed('refused', 'token', detail), bad);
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
  const world = await fakeOf(createFakeApple);
  for (const nonce of [undefined, null, '']) {
    await assert.rejects(signInApple(apple(world), { nonce }), failed('refused', 'token'), inspect(nonce));
  }
  world.fake.spoil = { claims: (good) => ({ ...good, nonce: null }) };
  await assert.rejects(signInApple(apple(world), { nonce: null }), failed('refused', 'token'));
  world.fake.spoil = null;
  // jose leaves the audience unchecked when it is given none.
  const { id_token: idToken } = await askedApple(apple(world));
  await assert.rejects(apple(world, { id: undefined }).finish({ idToken, nonce: NONCE }), failed('refused', 'token'));
});

test('what is no token at all is refused', async () => {
  const world = await fakeOf(createFakeApple);
  for (const idToken of [undefined, '', 'not.a.token', 7]) {
    await assert.rejects(apple(world).finish({ idToken, nonce: NONCE }), failed('refused', 'token'), inspect(idToken));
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
  const { id, secret, redirectUri } = world.fake.client;
  async function exchange(more) {
    const { code } = await askedGoogle(google(world));
    const sent = { grant_type: 'authorization_code', client_id: id, client_secret: secret, redirect_uri: redirectUri, code };
    const answer = await fetch(world.fake.endpoints.token, { method: 'POST', body: new URLSearchParams({ ...sent, ...more }) });
    return [answer.status, (await answer.json()).error];
  }
  assert.deepEqual(await exchange({}), [400, 'invalid_grant']);
  // The same request with the verifier goes through, so nothing else was wrong with it.
  assert.deepEqual(await exchange({ code_verifier: VERIFIER }), [200, undefined]);
});

test("the fakes' pages refuse an unknown client and another return address", async () => {
  for (const [create, provider] of [[createFakeGoogle, google], [createFakeApple, apple]]) {
    const world = await fakeOf(create);
    for (const over of [{ id: 'somebody-else' }, { redirectUri: 'http://accounts.example.com/auth' }]) {
      const page = await fetch(provider(world, over).begin({ state: STATE, nonce: NONCE, challenge: CHALLENGE }));
      assert.equal(page.status, 400, inspect(over));
      assert.doesNotMatch(await page.text(), /<form/);
    }
  }
});

test("the fakes' pages say what they are, and work without a script", async () => {
  const cases = [
    [createFakeGoogle, google, ['Ada', 'Ben'], 'get', { error: 'access_denied' }, 'http://accounts.csarko.localhost:4180/auth/google'],
    [createFakeApple, apple, ['Cleo', 'Dan'], 'post', { error: 'user_cancelled_authorize' }, 'http://accounts.csarko.localhost:4180/auth/apple'],
  ];
  for (const [create, provider, names, method, cancelled, returnTo] of cases) {
    const world = await fakeOf(create);
    world.fake.mood = 'down'; // the mood is for what the service calls, not for the page
    const url = provider(world).begin({ state: STATE, nonce: NONCE, challenge: CHALLENGE });
    const html = await (await fetch(url)).text();
    assert.match(html, /stand-in/);
    assert.match(html, /on this computer/);
    assert.doesNotMatch(html, /<script|\son\w+=|\u2014/i);
    assert.deepEqual([...html.matchAll(/<button>([^<]*)<\/button>/g)].map(([, name]) => name), [...names, 'Cancel']);
    assert.deepEqual(await press(url, 'Cancel'), { method, action: returnTo, fields: { ...cancelled, state: STATE } });
    const chosen = await press(url, names[1]);
    assert.equal(chosen.action, returnTo);
    assert.equal(chosen.fields.state, STATE);
    assert.ok(chosen.fields.code);
  }
});

test('the fakes take other people and another client', async () => {
  const world = await fakeOf(createFakeGoogle, {
    people: [{ name: 'Eve <&>', sub: '3', email: 'eve@example.com', emailVerified: false }],
    client: { id: 'an-id', secret: 'a-secret', redirectUri: 'https://accounts.example.com/auth/google' },
  });
  const provider = google(world);
  const { code } = await askedGoogle(provider, 'Eve &lt;&amp;&gt;');
  assert.deepEqual(await provider.finish({ code, verifier: VERIFIER, nonce: NONCE }), { provider: 'google', sub: '3', email: null });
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

test('keys that cannot be fetched give down, and are asked for again next time', async () => {
  const world = await fakeOf(createFakeApple);
  for (const [keys, detail] of [[await deadAddress(), 'ECONNREFUSED'], [`${world.origin}/nowhere`, 'ERR_JOSE_GENERIC']]) {
    const provider = apple(world, { endpoints: { ...world.fake.endpoints, keys } });
    await assert.rejects(signInApple(provider), failed('down', 'keys', detail), keys);
  }
  const provider = apple(world);
  world.fake.mood = 'down';
  await assert.rejects(signInApple(provider), failed('down', 'keys'));
  world.fake.mood = 'ok';
  assert.equal((await signInApple(provider)).sub, CLEO);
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
    const atGoogle = await fakeOf(createFakeGoogle);
    Object.assign(atGoogle.fake, { mood, delay });
    await assert.rejects(signInGoogle(google(atGoogle, { timeout: 50 })), failed('down', 'exchange'), mood);
    const atApple = await fakeOf(createFakeApple);
    Object.assign(atApple.fake, { mood, delay });
    await assert.rejects(signInApple(apple(atApple, { timeout: 50 })), failed('down', 'keys'), mood);
  }
});

test('a slow fake waits 10 seconds unless told otherwise', async () => {
  for (const create of [createFakeGoogle, createFakeApple]) {
    const { fake } = await fakeOf(create);
    assert.equal(fake.mood, 'ok');
    assert.equal(fake.delay, 10_000);
  }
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
  for (const [create, provider, signIn, held, sub] of [
    [createFakeGoogle, google, signInGoogle, '/token', ADA.sub],
    [createFakeApple, apple, signInApple, '/auth/keys', CLEO],
    [createFakeGoogle, google, signInGoogle, '/oauth2/v3/certs', ADA.sub],
  ]) {
    for (const answered of [true, false]) {
      const world = await fakeOf(create);
      let arrived, send;
      const asked = new Promise((resolve) => { arrived = resolve; });
      world.before = (req, res, answer) => {
        if (req.url !== held) return answer();
        send = answer;
        arrived();
      };
      const { code, id_token: idToken } = await (provider === google ? askedGoogle : askedApple)(provider(world));
      const pass = handClock(t);
      const finishing = provider(world).finish({ code, idToken, verifier: VERIFIER, nonce: NONCE });
      finishing.catch(() => {});
      await asking(asked, finishing);
      pass(7999);
      if (answered) {
        send();
        assert.equal((await finishing).sub, sub, held);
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
  const atApple = await fakeOf(createFakeApple);
  const secrets = [ADA.sub, ADA.email, CLEO, NONCE, VERIFIER, 'local-secret', 'eyJ'];
  const errors = [];
  const caught = async (promise) => errors.push(await promise.then(() => assert.fail('accepted'), (error) => error));

  for (const spoil of Object.values(BAD)) {
    atApple.fake.spoil = spoil;
    const { id_token: idToken, code } = await askedApple(apple(atApple));
    secrets.push(idToken, code);
    await caught(apple(atApple).finish({ idToken, nonce: NONCE }));
    world.fake.spoil = spoil;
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
