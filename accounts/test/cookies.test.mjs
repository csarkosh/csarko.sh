// The two cookies: how they are read, set and cleared, to the letter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAll, clearHint, clearSession, clearStraySessions, hintCookie, markOf, readCookies, sessionCookie,
  signedInCookies,
} from '../src/cookies.mjs';
import { copyOf } from '../copies.mjs';

const live = copyOf('live');

test('the session cookie is kept 180 days, or until the browser closes', () => {
  assert.equal(sessionCookie('tok', { keep: true }), '__session=tok; Path=/; Max-Age=15552000; Secure; HttpOnly; SameSite=Lax');
  assert.equal(sessionCookie('tok', { keep: false }), '__session=tok; Path=/; Secure; HttpOnly; SameSite=Lax');
  assert.equal(clearSession(), '__session=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax');
});

test('the readable cookie holds the letter, the record and the counter, for every site of the domain', () => {
  assert.equal(
    hintCookie(live, { letter: 'C', record: true, n: 5, keep: true }),
    'cs_account=C.1.5; Domain=csarko.sh; Path=/; Max-Age=15552000; Secure; SameSite=Lax',
  );
  assert.equal(
    hintCookie(copyOf('test'), { letter: 'C', record: false, n: 0, keep: false }),
    'cs_account_test=C.0.0; Domain=csarko.sh; Path=/; Secure; SameSite=Lax',
  );
  assert.equal(clearHint(live), 'cs_account=; Domain=csarko.sh; Path=/; Max-Age=0; Secure; SameSite=Lax');
});

test('a letter outside ASCII is written so that a header can carry it', () => {
  const cookie = hintCookie(live, { letter: 'Ł', record: false, n: 1, keep: false });
  assert.equal(cookie, 'cs_account=%C5%81.0.1; Domain=csarko.sh; Path=/; Secure; SameSite=Lax');
});

test('stray session cookies are cleared for the whole domain at every folder of the path, also as partitioned ones', () => {
  const stray = (path) => `__session=; Domain=csarko.sh; Path=${path}; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
  const both = (...paths) => paths.flatMap((path) => [stray(path), `${stray(path)}; Partitioned`]);
  const cleared = clearStraySessions(live, '/api/me');
  assert.equal(cleared.length, 8);
  assert.deepEqual(cleared, both('/', '/api', '/api/', '/api/me'));
  assert.deepEqual(clearStraySessions(live, '/'), both('/'));
  assert.deepEqual(clearStraySessions(live, '/api/me/'), both('/', '/api', '/api/', '/api/me', '/api/me/'));
  assert.match(clearStraySessions(copyOf('local'), '/')[0], /; Domain=csarko\.localhost; /);
});

test('the mark of somebody signed in is made from the account, and goes out with the session cookie', () => {
  const person = { email: 'ada@example.com', record: true, n: 7 };
  const mark = 'cs_account=A.1.7; Domain=csarko.sh; Path=/; Secure; SameSite=Lax';
  assert.equal(markOf(live, person, { keep: false }), mark);
  assert.deepEqual(signedInCookies(live, person, 'tok', { keep: false }), [
    '__session=tok; Path=/; Secure; HttpOnly; SameSite=Lax', mark,
  ]);
  assert.deepEqual(signedInCookies(live, { ...person, record: false }, 'tok', { keep: true }), [
    '__session=tok; Path=/; Max-Age=15552000; Secure; HttpOnly; SameSite=Lax',
    'cs_account=A.0.7; Domain=csarko.sh; Path=/; Max-Age=15552000; Secure; SameSite=Lax',
  ]);
});

test('clearing all takes the session, the mark and the strays of the path', () => {
  const strays = clearStraySessions(live, '/api/me');
  assert.deepEqual(clearAll(live, '/api/me'), [clearSession(), clearHint(live), ...strays]);
});

test('every value sent under a name is read, and no other', () => {
  assert.deepEqual(readCookies('__session=a; x=1; __session=b', '__session'), ['a', 'b']);
  assert.deepEqual(readCookies('__session=a=b;__session=', '__session'), ['a=b', '']);
  assert.deepEqual(readCookies('x__session=a; __session_x=b; __session; y=__session', '__session'), []);
  assert.deepEqual(readCookies(undefined, '__session'), []);
});
