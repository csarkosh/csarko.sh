// Sessions: how long they last, what the store holds, and who a request comes from.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../src/app.mjs';
import { clearHint, clearSession, clearStraySessions } from '../src/cookies.mjs';
import { createLog } from '../src/log.mjs';
import { createSessions, idOf, readPerson } from '../src/sessions.mjs';
import { createMemoryStore } from '../src/store.mjs';
import { copyOf } from '../copies.mjs';

const copy = copyOf('live');
const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
const START = 1_800_000_000_000;
const ANNA = 'xrpk-wgnb-nd9m-vywd';
const BEN = 'bbbb-cccc-dddd-ffff';

let clock, memory, asked, transactions, store, sessions;
beforeEach(() => {
  clock = START;
  asked = [];
  transactions = 0;
  memory = createMemoryStore();
  // The same store, with a note of every document asked for and every transaction.
  store = {
    ...memory,
    get: (name, id) => { asked.push(name); return memory.get(name, id); },
    run: (fn) => { transactions += 1; return memory.run(fn); },
  };
  sessions = createSessions({ store, now: () => clock });
});

const rows = async () => {
  const found = [];
  await store.each('sessions', async (row) => { found.push(row); });
  return found;
};

test('a token is 32 random bytes in base64url', async () => {
  const fixed = createSessions({ store, now: () => clock, random: (n) => Buffer.alloc(n, 251) });
  assert.equal((await fixed.start(ANNA, { how: 'google', keep: true })).token, Buffer.alloc(32, 251).toString('base64url'));
  const first = await sessions.start(ANNA, { how: 'google', keep: true });
  const second = await sessions.start(ANNA, { how: 'google', keep: true });
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, second.token);
});

test('a kept session ends after 180 days, another after 2 days', async () => {
  for (const [keep, days] of [[true, 180], [false, 2]]) {
    clock = START;
    const { token, session } = await sessions.start(ANNA, { how: 'google', keep });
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
  const { token, session } = await sessions.start(ANNA, { how: 'google', keep: true });
  const at = new Date(START);
  assert.deepEqual(await rows(), [{
    id: createHash('sha256').update(token).digest('hex'),
    person: ANNA, how: 'google', keep: true, at, endsAt: new Date(START + 180 * DAY), renewedAt: at,
  }]);
  assert.ok(!JSON.stringify([await rows(), session]).includes(token));
});

// The rows that open something: of a value that was replaced, one stays that leads to the new one.
const idsOf = async () => (await rows()).filter((row) => !row.next).map((row) => row.id).sort();
const person = async (token) => (await sessions.read(token))?.person ?? null;
// A sign-in in a browser that brought this session.
const replacing = (session, more = {}) => sessions.start(ANNA, { how: 'google', keep: true, from: session.id, ...more });

test('every start gives a new value: the one it replaces opens what it did until the new one is first read, and nothing after that', async () => {
  const first = await sessions.start(ANNA, { how: 'google', keep: false });
  const second = await replacing(first.session, { keep: true });
  assert.notEqual(second.token, first.token);
  assert.notEqual(second.session.id, first.session.id);
  assert.equal((await store.get('sessions', second.session.id)).before, first.session.id);
  assert.equal(await person(first.token), ANNA);
  assert.equal(await person(first.token), ANNA, 'also the second time');

  const read = await sessions.read(second.token);
  assert.deepEqual([read.person, read.keep, 'before' in read], [ANNA, true, false]);
  assert.equal(await person(first.token), null);
  assert.equal(await person(second.token), ANNA);
  assert.deepEqual(await idsOf(), [second.session.id]);
  assert.equal('before' in await store.get('sessions', second.session.id), false);
});

test('a session that replaces none has no "before" at all', async () => {
  for (const from of [undefined, null]) {
    const { session } = await sessions.start(ANNA, { how: 'google', keep: true, from });
    assert.equal('before' in await store.get('sessions', session.id), false);
  }
});

test('the session a new one replaces ends whoever it was for', async () => {
  const anna = await sessions.start(ANNA, { how: 'google', keep: true });
  const ben = await sessions.start(BEN, { how: 'google', keep: true, from: anna.session.id });
  assert.equal(await person(anna.token), ANNA);
  assert.equal(await person(ben.token), BEN);
  assert.equal(await person(anna.token), null);
});

test('an answer that got lost: the old value goes on, and a second start from it works as well', async () => {
  const first = await sessions.start(ANNA, { how: 'google', keep: true });
  await replacing(first.session); // the cookie with it never arrived
  assert.equal(await person(first.token), ANNA);
  const third = await replacing(first.session);
  assert.equal(await person(first.token), ANNA);
  assert.equal(await person(third.token), ANNA);
  assert.equal(await person(first.token), null);
});

test('an ordinary read is one get, and so is the second read of a new value', async () => {
  const first = await sessions.start(ANNA, { how: 'google', keep: true });
  const second = await replacing(first.session);
  const cost = async (token) => {
    asked = [];
    transactions = 0;
    await sessions.read(token);
    return [asked, transactions];
  };
  assert.deepEqual(await cost(first.token), [['sessions'], 0]);
  assert.deepEqual(await cost(second.token), [['sessions'], 1]);
  assert.deepEqual(await cost(second.token), [['sessions'], 0]);
});

test('two first reads at once both answer, and leave one row', async () => {
  const first = await sessions.start(ANNA, { how: 'google', keep: true });
  const second = await replacing(first.session);
  const both = await Promise.all([sessions.read(second.token), sessions.read(second.token)]);
  assert.deepEqual(both.map((session) => [session.person, 'before' in session]), [[ANNA, false], [ANNA, false]]);
  assert.deepEqual(await idsOf(), [second.session.id]);
});

test('a new value whose row has ended by its first read is null, and leaves the old one alone', async () => {
  const first = await sessions.start(ANNA, { how: 'google', keep: true });
  const second = await replacing(first.session, { keep: false });
  clock += 2 * DAY;
  assert.equal(await sessions.read(second.token), null);
  assert.equal(await person(first.token), ANNA);
  assert.equal((await rows()).length, 2);
});

test('a new value whose row ends or goes while it is first read is null, and leaves the old one alone', async () => {
  for (const meanwhile of [() => { clock += 2 * DAY; }, (id) => memory.remove('sessions', id)]) {
    const first = await sessions.start(ANNA, { how: 'google', keep: true });
    const second = await replacing(first.session, { keep: false });
    const slow = createSessions({
      store: { ...store, run: async (fn) => { await meanwhile(second.session.id); return memory.run(fn); } },
      now: () => clock,
    });
    assert.equal(await slow.read(second.token), null);
    assert.equal(await person(first.token), ANNA);
  }
});

test('renew does nothing within 24 hours, then moves the end and says so once', async () => {
  const { token } = await sessions.start(ANNA, { how: 'google', keep: true });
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
  const { token } = await sessions.start(ANNA, { how: 'google', keep: true });
  clock = START + DAY;
  const both = [await sessions.read(token), await sessions.read(token)];
  const answers = await Promise.all(both.map((session) => sessions.renew(session, token)));
  assert.deepEqual(answers.sort(), [false, true]);
});

test('a session without "Keep me signed in" is never made longer', async () => {
  const { token, session } = await sessions.start(ANNA, { how: 'google', keep: false });
  clock = START + DAY + HOUR;
  assert.equal(await sessions.renew(session, token), false);
  assert.deepEqual((await rows())[0].endsAt, new Date(START + 2 * DAY));
});

test('isFresh is true for 600 seconds after the sign-in that made the session, then false', async () => {
  const { token, session } = await sessions.start(ANNA, { how: 'google', keep: true });
  assert.equal(sessions.isFresh(session), true, 'somebody has just signed in');
  clock = START + 600 * SECOND - 1;
  assert.equal(sessions.isFresh(await sessions.read(token)), true);
  clock += 1;
  assert.equal(sessions.isFresh(await sessions.read(token)), false);
});

test('renew leaves the time of the sign-in alone', async () => {
  const { token } = await sessions.start(ANNA, { how: 'google', keep: true });
  clock = START + DAY;
  const session = await sessions.read(token);
  assert.equal(await sessions.renew(session, token), true);
  assert.deepEqual([session.at, (await rows())[0].at], [new Date(START), new Date(START)]);
  assert.equal(sessions.isFresh(await sessions.read(token)), false);
});

test('an ended session is not brought back by renew', async () => {
  const { token, session } = await sessions.start(ANNA, { how: 'google', keep: true });
  await sessions.end(token);
  clock = START + DAY;
  assert.equal(await sessions.renew(session, token), false);
  assert.deepEqual(await rows(), []);
});

test('endAll ends only that person\'s sessions', async () => {
  const anna = [await sessions.start(ANNA, { how: 'google', keep: true }), await sessions.start(ANNA, { how: 'google', keep: false })];
  const ben = await sessions.start(BEN, { how: 'google', keep: true });
  await sessions.endAll(ANNA);
  for (const { token } of anna) assert.equal(await sessions.read(token), null);
  assert.equal((await sessions.read(ben.token)).person, BEN);
  await sessions.end(ben.token);
  assert.equal(await sessions.read(ben.token), null);
});

test('a session is started in a transaction when one is given, and nothing is stored when that fails', async () => {
  const startIn = (t) => sessions.start(ANNA, { how: 'google', keep: true }, t);
  await assert.rejects(store.run(async (t) => {
    await startIn(t);
    assert.deepEqual(await rows(), [], 'not written before the end');
    throw new Error('stop');
  }), /stop/);
  assert.deepEqual(await rows(), []);
  const { token, session } = await store.run(startIn);
  assert.deepEqual(await idsOf(), [session.id]);
  assert.equal(session.id, idOf(token));
  assert.equal(await person(token), ANNA);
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

async function me(cookie, body = {}) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/me`, {
    method: 'POST',
    headers: { origin: copy.origin, 'content-type': 'application/json', ...(cookie !== undefined && { cookie }) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), cookies: res.headers.getSetCookie() };
}

test('a session cookie says who is calling, with the account number added', async () => {
  await store.set('people', ANNA, { name: 'Anna' });
  const { token } = await sessions.start(ANNA, { how: 'google', keep: true });
  assert.deepEqual(await me(`x=1; __session=${token}`), {
    status: 200, body: { person: { name: 'Anna', number: ANNA }, keep: true }, cookies: [],
  });
});

test('no session cookie is nobody, and the store is not asked', async () => {
  const read = readPerson({ copy, sessions, store });
  assert.equal(await read({ headers: {} }, '/api/me'), null);
  assert.equal(await read({ headers: { cookie: 'x=1' } }, '/api/me', { again: false }), null);
  assert.deepEqual(asked, []);
  assert.deepEqual(await me(undefined), { status: 401, body: { error: 'signed-out' }, cookies: [] });
});

const clearing = [clearSession(), clearHint(copy), ...clearStraySessions(copy, '/api/me')];

// A mark can be left without a session, and would say "signed in" for up to 180 days.
test('no session cookie, asked again, is 401 with the clearing cookies', async () => {
  for (const cookie of [undefined, 'x=1']) {
    assert.deepEqual(await me(cookie, { again: true }), { status: 401, body: { error: 'signed-out' }, cookies: clearing });
  }
  assert.deepEqual(asked, []);
});

test('two session cookies are still 409 {"error":"again"} with the clearing cookies at once', async () => {
  await store.set('people', ANNA, { name: 'Anna' });
  const { token } = await sessions.start(ANNA, { how: 'google', keep: true });
  asked = [];
  for (const cookie of [`__session=${token}; __session=planted`, `__session=${token}; __session=${token}`]) {
    for (const body of [{}, { again: true }]) {
      const answer = await me(cookie, body);
      assert.equal(answer.status, 409);
      assert.deepEqual(answer.body, { error: 'again' });
      assert.equal(answer.cookies.length, 8);
      assert.deepEqual(answer.cookies, clearStraySessions(copy, '/api/me'));
    }
  }
  assert.deepEqual(asked, []);
  assert.equal((await rows()).length, 1, 'the real session is left as it was');
});

// The call may have left before the value changed, so only the second answer clears.
test('a call with an ended value is 401 {"error":"signed-out"} and clears nothing; the same with again: true clears the session, the mark and the strays', async () => {
  const signedOut = async (cookie, why) => {
    for (const [body, cookies] of [[{}, []], [{ again: 'true' }, []], [{ again: 1 }, []], [{ again: true }, clearing]]) {
      assert.deepEqual(await me(cookie, body), { status: 401, body: { error: 'signed-out' }, cookies }, `${why} ${JSON.stringify(body)}`);
    }
  };
  await signedOut('__session=unknown', 'unknown');
  await signedOut('__session=', 'empty');

  await store.set('people', ANNA, { name: 'Anna' });
  const { token } = await sessions.start(ANNA, { how: 'google', keep: false });
  clock = START + 2 * DAY;
  await signedOut(`__session=${token}`, 'past its end');

  const gone = await sessions.start(BEN, { how: 'google', keep: true });
  await signedOut(`__session=${gone.token}`, 'whose person is gone');
});

// The number comes back with the address, the account does not.
test('a session that is older than its account is an ended one', async () => {
  const { token } = await sessions.start(ANNA, { how: 'google', keep: true });
  await store.set('people', ANNA, { createdAt: new Date(START + 1) });
  for (const [body, cookies] of [[{}, []], [{ again: true }, clearing]]) {
    assert.deepEqual(await me(`__session=${token}`, body), { status: 401, body: { error: 'signed-out' }, cookies });
  }
  for (const createdAt of [new Date(START), new Date(START - 1)]) {
    await store.set('people', ANNA, { createdAt });
    assert.equal((await me(`__session=${token}`)).status, 200, createdAt.toISOString());
  }
});

test('a value that a new one has replaced is ended once the new one has been used', async () => {
  await store.set('people', ANNA, { name: 'Anna' });
  const first = await sessions.start(ANNA, { how: 'google', keep: true });
  const second = await sessions.start(ANNA, { how: 'google', keep: true, from: first.session.id });
  assert.equal((await me(`__session=${first.token}`)).status, 200);
  assert.equal((await me(`__session=${second.token}`)).status, 200);
  assert.deepEqual(await me(`__session=${first.token}`), { status: 401, body: { error: 'signed-out' }, cookies: [] });
  assert.equal((await me(`__session=${second.token}`)).status, 200);
});
