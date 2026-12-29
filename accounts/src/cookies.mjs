/**
 * cookies.mjs: the two cookies. The session cookie belongs to the accounts host alone and no script
 * reads it. The hint cookie is readable by every site of the domain and opens nothing.
 */

import { letterOf } from './people.mjs';

export const SESSION_COOKIE = '__session';
export const KEPT_SECONDS = 180 * 24 * 60 * 60; // "Keep me signed in"

// Without a `maxAge` the cookie goes when the browser closes.
function cookie(name, value, { domain, path = '/', maxAge, httpOnly = false }) {
  return [
    `${name}=${value}`,
    domain && `Domain=${domain}`,
    `Path=${path}`,
    maxAge !== undefined && `Max-Age=${maxAge}`,
    'Secure',
    httpOnly && 'HttpOnly',
    'SameSite=Lax',
  ].filter(Boolean).join('; ');
}

export function readCookies(header = '', name) {
  const values = [];
  for (const part of header.split(';')) {
    const equals = part.indexOf('=');
    if (equals !== -1 && part.slice(0, equals).trim() === name) values.push(part.slice(equals + 1).trim());
  }
  return values;
}

export function sessionCookie(token, { keep }) {
  return cookie(SESSION_COOKIE, token, { maxAge: keep ? KEPT_SECONDS : undefined, httpOnly: true });
}

export function clearSession() {
  return cookie(SESSION_COOKIE, '', { maxAge: 0, httpOnly: true });
}

// The letter comes from a name, and a header cannot carry every letter as it is.
export function hintCookie(copy, { letter, record, n, keep }) {
  const value = `${encodeURIComponent(letter)}.${record ? 1 : 0}.${n}`;
  return cookie(copy.hintCookie, value, { domain: copy.cookieDomain, maxAge: keep ? KEPT_SECONDS : undefined });
}

export function clearHint(copy) {
  return cookie(copy.hintCookie, '', { domain: copy.cookieDomain, maxAge: 0 });
}

// The hint cookie, here called the mark, of somebody who is signed in.
export function markOf(copy, person, { keep }) {
  return hintCookie(copy, { letter: letterOf(person), record: person.record, n: person.n, keep });
}

// The mark of the session: that of who is signed in, or else that of the browser's own, which has `_` for
// a letter until something is paid here.
export function markFor(copy, person, { keep, own }) {
  if (person) return markOf(copy, person, { keep });
  return hintCookie(copy, { letter: own.letter ?? '_', record: Boolean(own.letter) && own.record, n: own.n, keep });
}

export function signedInCookies(copy, person, token, { keep }) {
  return [sessionCookie(token, { keep }), markOf(copy, person, { keep })];
}

// Another site of the domain can set a session cookie only for the whole domain, and at any path the
// request matches: "/", each folder with and without its slash, and the path itself. A browser keeps
// one set as "Partitioned" apart from an ordinary one of the same name, domain and path, so each is
// cleared both ways.
export function clearStraySessions(copy, path) {
  const paths = new Set(['/']);
  for (let slash = path.indexOf('/', 1); slash !== -1; slash = path.indexOf('/', slash + 1)) {
    paths.add(path.slice(0, slash)).add(path.slice(0, slash + 1));
  }
  paths.add(path);
  return [...paths].flatMap((each) => {
    const line = cookie(SESSION_COOKIE, '', { domain: copy.cookieDomain, path: each, maxAge: 0, httpOnly: true });
    return [line, `${line}; Partitioned`];
  });
}

// What a browser that is signed out is sent: the session, the mark and the strays, cleared.
export function clearAll(copy, path) {
  return [clearSession(), clearHint(copy), ...clearStraySessions(copy, path)];
}
