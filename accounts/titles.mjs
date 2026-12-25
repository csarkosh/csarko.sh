/**
 * titles.mjs: every title and front page, what is free in it and what it costs. The price in the
 * game, on the buy page and at the payment provider all come from this one list. Browsers load it
 * too, so it must stay free of Node imports.
 */

const EVERY_COPY = ['live', 'test', 'local'];

const unsold = (id, name, kind, path) => ({
  id, name, kind, path,
  cents: null, currency: null, taxCode: null, lookup: null, query: null, folder: null, testPath: null,
  onSale: [], chapters: [], free: [],
  copies: EVERY_COPY,
});

export const TITLES = [
  unsold('games', 'Games', 'front', '/'),
  unsold('films', 'Films', 'front', '/'),
  unsold('dayhike', 'Day Hike', 'game', '/dayhike/'),
  unsold('portashford', 'Port Ashford', 'game', '/portashford/'),
  unsold('downbelow', 'There’s Something Down Below', 'game', '/downbelow/'),
  unsold('ascentfromdarkness', 'The Ascent from Darkness', 'game', '/ascentfromdarkness/'),
  unsold('redhunt', 'The Red Hunt', 'game', '/redhunt/'),
  {
    id: 'noisefloor',
    name: 'Noise Floor',
    kind: 'game',
    cents: 399,
    currency: 'usd',
    taxCode: 'txcd_10201000',
    lookup: 'title-noisefloor',
    onSale: ['test', 'local'],
    chapters: ['flat', 'ear', 'house', 'party', 'live', 'archive', 'hall', 'dead', 'floor', 'tone'],
    free: ['flat', 'ear', 'house', 'party'],
    path: '/noisefloor/',
    testPath: '/noisefloor-test/',
    query: 'reel',
    folder: 'noisefloor',
    copies: EVERY_COPY,
  },
  {
    id: 'sample',
    name: 'Sample',
    kind: 'game',
    cents: 399,
    currency: 'usd',
    taxCode: 'txcd_10201000',
    lookup: 'title-sample',
    onSale: ['test', 'local'],
    chapters: ['one', 'two'],
    free: ['one'],
    path: '/account-sample/',
    testPath: '/account-sample/',
    query: 'part',
    folder: 'sample',
    copies: ['test', 'local'],
  },
];

export function titleOf(id, copy) {
  return TITLES.find((title) => title.id === id && title.copies.includes(copy)) ?? null;
}

export function chapterOk(title, chapter) {
  return title.chapters.includes(chapter);
}

// A chapter that is not the title's is dropped, so nothing from outside reaches the address.
export function playUrl(title, copy, chapter = null) {
  const site = title.kind === 'film' || title.id === 'films' ? copy.films : copy.games;
  const path = (copy.name === 'test' && title.testPath) || title.path;
  return `${site}${path}${chapterOk(title, chapter) ? `?${title.query}=${chapter}` : ''}`;
}

export function priceText(title, inUs) {
  if (title.cents === null) return null;
  return `${inUs ? '$' : 'US$'}${(title.cents / 100).toFixed(2)}`;
}

export function isOnSale(title, copy) {
  return title.onSale.includes(copy.name);
}
