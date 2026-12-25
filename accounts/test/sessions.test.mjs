// Sessions: how long they last, what the store holds, and who a request comes from.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../src/app.mjs';
import { clearHint, clearSession, clearStraySessions } from '../src/cookies.mjs';
import { createLog } from '../src/log.mjs';
import { createSessions, readPerson } from '../src/sessions.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { copyOf } from '../copies.mjs';

const copy = copyOf('live');
const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
const START = 1_800_000_000_000;
const ANNA = 'xrpk-wgnb-nd9m-vywd';
const BEN = 'bbbb-cccc-dddd-ffff';

let clock, memory, asked, store, sessions;
beforeEach(() => {
  clock = START;
  asked = [];
  memory = createMemoryStore();
  // The same store, with a note of every document asked for.
  store = { ...memory, get: (name, id) => { asked.push(name); return memory.get(name, id); } };
  sessions = createSessions({ store, now: () => clock });
});

const rows = async () => {
  const found = [];
  await store.each('sessions', async (row) => { found.push(row); });
  return found;
};

test('a token is 32 random bytes in base64url', async () => {
  const fixed = createSessions({ store, now: () => clock, random: (n) => Buffer.alloc(n, 251) });
  assert.equal((await fixed.start(ANNA, { keep: true })).token, Buffer.alloc(32, 251).toString('base64url'));
  const first = await sessions.start(ANNA, { keep: true });
  const second = await sessions.start(ANNA, { keep: true });
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, second.token);
});

test('a kept session ends after 180 days, another after 2 days', async () => {
  for (const [keep, days] of [[true, 180], [false, 2]]) {
    clock = START;
    const { token, session } = await sessions.start(ANNA, { keep });
    assert.equal(session.person, ANNA);
    assert.equal(session.keep, keep);
    assert.deepEqual(session.endsAt, new Date(START + days * DAY));
    clock = START + days * DAY - 1;
    assert.equal((await sessions.read(token)).person, ANNA);
    clock += 1;
    assert.equal(await sessions.read(token), null, 'even while the row is still there');
  }
  assert.equal(await sessions.read('no-such-token'), null);
});

test('the store holds the SHA-256 of the token, never the token', async () => {
  const { token, session } = await sessions.start(ANNA, { keep: true });
  const found = await rows();
  assert.deepEqual(found.map((row) => row.id), [createHash('sha256').update(token).digest('hex')]);
  assert.equal(found[0].person, ANNA);
  assert.ok(!JSON.stringify([found, session]).includes(token));
});

test('renew does nothing within 24 hours, then moves the end and says so once', async () => {
  const { token } = await sessions.start(ANNA, { keep: true });
  const session = await sessions.read(token);
  clock = START + DAY - 1;
  assert.equal(await sessions.renew(session, token), false);
  assert.deepEqual((await rows())[0].endsAt, new Date(START + 180 * DAY));
  clock = START + DAY;
  assert.equal(await sessions.renew(session, token), true);
  assert.deepEqual((await rows())[0].endsAt, new Date(START + 181 * DAY));
  assert.deepEqual(session.endsAt, new Date(START + 181 * DAY));
  assert.equal(await sessions.renew(session, token), false);
  assert.equal(await sessions.renew(await sessions.read(token), token), false);
  clock += DAY;
  assert.equal(await sessions.renew(session, token), true);
});

test('two requests that renew at the same moment are told once', async () => {
  const { token } = await sessions.start(ANNA, { keep: true });
  clock = START + DAY;
  const both = [await sessions.read(token), await sessions.read(token)];
  const answers = await Promise.all(both.map((session) => sessions.renew(session, token)));
  assert.deepEqual(answers.sort(), [false, true]);
});

test('a session without "Keep me signed in" is never made longer', async () => {
  const { token, session } = await sessions.start(ANNA, { keep: false });
  clock = START + DAY + HOUR;
  assert.equal(await sessions.renew(session, token), false);
  assert.deepEqual((await rows())[0].endsAt, new Date(START + 2 * DAY));
});

test('isFresh is true for 600 seconds after freshen, then false', async () => {
  const { token, session } = await sessions.start(ANNA, { keep: true });
  assert.equal(sessions.isFresh(session), true, 'somebody has just signed in');
  clock = START + 600 * SECOND - 1;
  assert.equal(sessions.isFresh(session), true);
  clock += 1;
  assert.equal(sessions.isFresh(session), false);

  clock = START + HOUR;
  const older = await sessions.read(token);
  assert.equal(sessions.isFresh(older), false);
  await sessions.freshen(older);
  assert.equal(sessions.isFresh(older), true);
  clock += 600 * SECOND - 1;
  assert.equal(sessions.isFresh(await sessions.read(token)), true, 'the store holds it too');
  clock += 1;
  assert.equal(sessions.isFresh(older), false);
});

test('renew and freshen leave each other\'s times alone', async () => {
  const { token } = await sessions.start(ANNA, { keep: true });
  clock = START + DAY;
  const one = await sessions.read(token);
  const other = await sessions.read(token);
  await sessions.freshen(one);
  assert.equal(await sessions.renew(other, token), true);
  assert.equal(sessions.isFresh(await sessions.read(token)), true);
});

test('an ended session is not brought back by renew or freshen', async () => {
  const { token, session } = await sessions.start(ANNA, { keep: true });
  await sessions.end(token);
  clock = START + DAY;
  assert.equal(await sessions.renew(session, token), false);
  await sessions.freshen(session);
  assert.equal(sessions.isFresh(session), false);
  assert.deepEqual(await rows(), []);
});

test('endAll ends only that person\'s sessions', async () => {
  const anna = [await sessions.start(ANNA, { keep: true }), await sessions.start(ANNA, { keep: false })];
  const ben = await sessions.start(BEN, { keep: true });
  await sessions.endAll(ANNA);
  for (const { token } of anna) assert.equal(await sessions.read(token), null);
  assert.equal((await sessions.read(ben.token)).person, BEN);
  await sessions.end(ben.token);
  assert.equal(await sessions.read(ben.token), null);
});

// Through the shell of the service, as a browser would see it.
let server;
before(async () => {
  const me = {
    method: 'POST', path: '/api/me', who: 'page', signedIn: true,
    run: ({ person, session }) => ({ body: { person, keep: session.keep } }),
  };
  const app = createApp({
    copy,
    routes: [me],
    limits: { allow: () => true },
    log: createLog(() => {}),
    readPerson: (...args) => readPerson({ copy, sessions, store })(...args),
  });
  server = http.createServer(app);
  await once(server.listen(0, '127.0.0.1'), 'listening');
});
after(() => {
  server.closeAllConnections();
  server.close();
});

async function me(cookie) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/me`, {
    method: 'POST',
    headers: { origin: copy.origin, 'content-type': 'application/json', ...(cookie !== undefined && { cookie }) },
    body: '{}',
  });
  return { status: res.status, body: await res.json(), cookies: res.headers.getSetCookie() };
}

test('a session cookie says who is calling, with the account number added', async () => {
  await store.set('people', ANNA, { name: 'Anna' });
  const { token } = await sessions.start(ANNA, { keep: true });
  assert.deepEqual(await me(`x=1; __session=${token}`), {
    status: 200, body: { person: { name: 'Anna', number: ANNA }, keep: true }, cookies: [],
  });
});

test('no session cookie is nobody, and the store is not asked', async () => {
  assert.equal(await readPerson({ copy, sessions, store })({ headers: {} }, '/api/me'), null);
  assert.equal(await readPerson({ copy, sessions, store })({ headers: { cookie: 'x=1' } }, '/api/me'), null);
  assert.deepEqual(asked, []);
});

test('two session cookies answer 409 {"error":"again"} with the four clearing cookies, and neither is read', async () => {
  await store.set('people', ANNA, { name: 'Anna' });
  const { token } = await sessions.start(ANNA, { keep: true });
  asked = [];
  for (const cookie of [`__session=${token}; __session=planted`, `__session=${token}; __session=${token}`]) {
    const answer = await me(cookie);
    assert.equal(answer.status, 409);
    assert.deepEqual(answer.body, { error: 'again' });
    assert.equal(answer.cookies.length, 4);
    assert.deepEqual(answer.cookies, clearStraySessions(copy, '/api/me'));
  }
  assert.deepEqual(asked, []);
  assert.equal((await rows()).length, 1, 'the real session is left as it was');
});

test('one unknown or ended session answers 401 {"error":"signed-out"}, clears the session, the hint and the strays', async () => {
  const signedOut = {
    status: 401,
    body: { error: 'signed-out' },
    cookies: [clearSession(), clearHint(copy), ...clearStraySessions(copy, '/api/me')],
  };
  assert.deepEqual(await me('__session=unknown'), signedOut);
  assert.deepEqual(await me('__session='), signedOut);

  await store.set('people', ANNA, { name: 'Anna' });
  const { token } = await sessions.start(ANNA, { keep: false });
  clock = START + 2 * DAY;
  assert.deepEqual(await me(`__session=${token}`), signedOut, 'past its end');

  const gone = await sessions.start(BEN, { keep: true });
  assert.deepEqual(await me(`__session=${gone.token}`), signedOut, 'whose person is gone');
});
