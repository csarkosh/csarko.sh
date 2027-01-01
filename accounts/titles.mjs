/**
 * titles.mjs: every title and front page, what is free in it and what it costs. The price in the
 * game, on the buy page and at the payment provider all come from this one list. Browsers load it
 * too, so it must stay free of Node imports.
 * A title that is no longer sold has that copy moved from `onSale` to `offSale`: its owners still sign in to it, and
 * its buy page stays and says that buying is off.
 */

const EVERY_COPY = ['live', 'test', 'local'];

const unsold = (id, name, kind, path) => ({
  id, name, kind, path,
  cents: null, currency: null, taxCode: null, lookup: null, query: null, folder: null, testPath: null,
  onSale: [], offSale: [], chapters: [], free: [],
  copies: EVERY_COPY,
  gratis: false,
});

// A whole game with nothing in it to buy. It is never a purchase, so no profile lists it.
const gratis = (id, name, path) => ({ ...unsold(id, name, 'game', path), gratis: true });

export const TITLES = [
  // The front page of games and films is one, on the store. Sign-in links name `games` and `films` still.
  unsold('games', 'Games', 'front', '/#games'),
  unsold('films', 'Films', 'front', '/#films'),
  unsold('store', 'Games and films', 'front', '/'),
  gratis('dayhike', 'Day Hike', '/dayhike/'),
  gratis('portashford', 'Port Ashford', '/portashford/'),
  gratis('downbelow', 'There’s Something Down Below', '/downbelow/'),
  gratis('ascentfromdarkness', 'The Ascent from Darkness', '/ascentfromdarkness/'),
  gratis('redhunt', 'The Red Hunt', '/redhunt/'),
  unsold('deadstorage', 'Dead Storage', 'game', '/deadstorage/'),
  unsold('tsikna', 'Tsikna', 'game', '/tsikna/'),
  {
    id: 'noisefloor',
    name: 'Noise Floor',
    kind: 'game',
    cents: 299,
    currency: 'usd',
    taxCode: 'txcd_10201000',
    lookup: 'title-noisefloor',
    onSale: ['test', 'local'],
    offSale: [],
    chapters: ['flat', 'ear', 'house', 'party', 'live', 'archive', 'hall', 'dead', 'floor', 'tone'],
    free: ['flat', 'ear', 'house', 'party'],
    path: '/noisefloor/',
    testPath: '/noisefloor-test/',
    query: 'reel',
    folder: 'noisefloor',
    copies: EVERY_COPY,
    gratis: false,
  },
  {
    id: 'sample',
    name: 'Sample',
    kind: 'game',
    cents: 299,
    currency: 'usd',
    taxCode: 'txcd_10201000',
    lookup: 'title-sample',
    onSale: ['test', 'local'],
    offSale: [],
    chapters: ['one', 'two'],
    free: ['one'],
    path: '/account-sample/',
    testPath: '/account-sample/',
    query: 'part',
    folder: 'sample',
    copies: ['test', 'local'],
    gratis: false,
  },
];

// A copy given in the wrong form throws, because the answer would be wrong without a sign of it.
function checkCopy(copy) {
  if (typeof copy?.name !== 'string') throw new TypeError('copy is not one of COPIES');
}

/** `copy` is the copy's name here, and the copy itself in the functions below. */
export function titleOf(id, copy) {
  if (typeof copy !== 'string') throw new TypeError('copy is not the name of a copy');
  return TITLES.find((title) => title.id === id && title.copies.includes(copy)) ?? null;
}

export function chapterOk(title, chapter) {
  return title.chapters.includes(chapter);
}

// A chapter that is not the title's is dropped, so nothing from outside reaches the address.
export function playUrl(title, copy, chapter = null) {
  checkCopy(copy);
  const site = { front: copy.store, film: copy.films, game: copy.games }[title.kind];
  const path = (copy.name === 'test' && title.testPath) || title.path;
  return `${site}${path}${chapterOk(title, chapter) ? `?${title.query}=${chapter}` : ''}`;
}

// Where a title's paid files lie in the storage, or null for a title that has none. The test copy keeps its own.
export function folderOf(title, copy) {
  checkCopy(copy);
  if (title.folder === null) return null;
  return copy.name === 'test' ? `test/${title.folder}` : title.folder;
}

export function priceText(title, inUs) {
  if (title.cents === null) return null;
  return `${inUs ? '$' : 'US$'}${(title.cents / 100).toFixed(2)}`;
}

export function isOnSale(title, copy) {
  checkCopy(copy);
  return title.onSale.includes(copy.name);
}
