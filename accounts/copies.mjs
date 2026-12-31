/**
 * copies.mjs: the three copies of accounts (live, test and local) and the version of the terms.
 * The service, the pages and the tests all read it, so it must stay free of Node imports.
 */

const PROVIDERS = ['google', 'code']; // the ways to sign in, in the order of the buttons

export const COPIES = {
  live: {
    name: 'live',
    origin: 'https://accounts.csarko.sh',
    games: 'https://games.csarko.sh',
    films: 'https://films.csarko.sh',
    store: 'https://store.csarko.sh',
    hintCookie: 'cs_account',
    cookieDomain: 'csarko.sh',
    prefix: 'cs.',
    listedOnly: false,
    providers: PROVIDERS,
  },
  test: {
    name: 'test',
    origin: 'https://accounts-test.csarko.sh',
    games: 'https://games.csarko.sh',
    films: 'https://films.csarko.sh',
    store: 'https://store.csarko.sh',
    hintCookie: 'cs_account_test',
    cookieDomain: 'csarko.sh',
    prefix: 'cst.',
    listedOnly: true,
    providers: PROVIDERS,
  },
  local: {
    name: 'local',
    origin: 'http://accounts.csarko.localhost:4180',
    games: 'http://games.csarko.localhost:4180',
    films: 'http://films.csarko.localhost:4180',
    store: 'http://store.csarko.localhost:4180',
    hintCookie: 'cs_account_local',
    cookieDomain: 'csarko.localhost',
    prefix: 'csl.',
    listedOnly: false,
    providers: PROVIDERS,
  },
};

export function copyOf(name) {
  if (!Object.hasOwn(COPIES, name)) throw new RangeError(`no such copy: ${name}`);
  return COPIES[name];
}

export const TERMS_VERSION = '2026-12-30';
