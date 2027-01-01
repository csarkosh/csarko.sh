// The three lists every part of accounts reads: the copies, the titles and the countries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COPIES, TERMS_VERSION, copyOf } from '../copies.mjs';
import { TITLES, chapterOk, folderOf, isOnSale, playUrl, priceText, titleOf } from '../titles.mjs';
import {
  START_ENDS_REFUND, SWITCHES, allCountries, guessCountry, isUsBrowser, mayBuy, mayHaveAccount, placeOf, recordStart,
} from '../countries.mjs';

const live = copyOf('live'), nf = titleOf('noisefloor', 'live'), ON = SWITCHES;
const us = { region: 'US', zone: 'America/Chicago' }, de = { region: 'DE', zone: 'Europe/Berlin' };

test('the three copies', () => {
  assert.deepEqual(Object.keys(COPIES), ['live', 'test', 'local']);
  const shape = (c) => [c.name, c.origin, c.games, c.films, c.store, c.hintCookie, c.cookieDomain, c.prefix, c.listedOnly, c.providers];
  assert.deepEqual(shape(copyOf('live')), ['live', 'https://accounts.csarko.sh', 'https://games.csarko.sh', 'https://films.csarko.sh', 'https://store.csarko.sh', 'cs_account', 'csarko.sh', 'cs.', false, ['google', 'code']]);
  assert.deepEqual(shape(copyOf('test')), ['test', 'https://accounts-test.csarko.sh', 'https://games.csarko.sh', 'https://films.csarko.sh', 'https://store.csarko.sh', 'cs_account_test', 'csarko.sh', 'cst.', true, ['google', 'code']]);
  assert.deepEqual(shape(copyOf('local')), ['local', 'http://accounts.csarko.localhost:4180', 'http://games.csarko.localhost:4180', 'http://films.csarko.localhost:4180', 'http://store.csarko.localhost:4180', 'cs_account_local', 'csarko.localhost', 'csl.', false, ['google', 'code']]);
  for (const name of ['prod', '__proto__', 'constructor', '', undefined]) assert.throws(() => copyOf(name), RangeError);
  assert.match(TERMS_VERSION, /^(?:draft|\d{4}-\d\d-\d\d)$/);
});

test('a title is found by its id, only in a copy that has it', () => {
  for (const id of ['__proto__', 'constructor', 'NOISEFLOOR', '', undefined]) assert.equal(titleOf(id, 'live'), null);
  assert.equal(titleOf('sample', 'live'), null);
  assert.ok(titleOf('sample', 'test'));
  assert.ok(titleOf('sample', 'local'));
  assert.equal(titleOf('noisefloor', 'prod'), null);
});

test('the titles and their values', () => {
  const all = ['live', 'test', 'local'];
  assert.deepEqual(TITLES.map((t) => [t.id, t.name, t.kind, t.path]), [
    ['games', 'Games', 'front', '/#games'],
    ['films', 'Films', 'front', '/#films'],
    ['store', 'Games and films', 'front', '/'],
    ['dayhike', 'Day Hike', 'game', '/dayhike/'],
    ['portashford', 'Port Ashford', 'game', '/portashford/'],
    ['downbelow', 'There’s Something Down Below', 'game', '/downbelow/'],
    ['ascentfromdarkness', 'The Ascent from Darkness', 'game', '/ascentfromdarkness/'],
    ['redhunt', 'The Red Hunt', 'game', '/redhunt/'],
    ['deadstorage', 'Dead Storage', 'game', '/deadstorage/'],
    ['tsikna', 'Tsikna', 'game', '/tsikna/'],
    ['noisefloor', 'Noise Floor', 'game', '/noisefloor/'],
    ['sample', 'Sample', 'game', '/account-sample/'],
  ]);
  for (const t of TITLES.filter((x) => x.id !== 'sample')) assert.deepEqual(t.copies, all, t.id);
  for (const t of TITLES.filter((x) => x.id !== 'noisefloor' && x.id !== 'sample')) {
    for (const key of ['cents', 'currency', 'taxCode', 'lookup', 'query', 'folder', 'testPath']) assert.equal(t[key], null, `${t.id} ${key}`);
    for (const key of ['onSale', 'offSale', 'chapters', 'free']) assert.deepEqual(t[key], [], `${t.id} ${key}`);
  }
  assert.deepEqual(TITLES.filter((t) => t.gratis).map((t) => t.id), ['dayhike', 'portashford', 'downbelow', 'ascentfromdarkness', 'redhunt']);
  for (const t of TITLES) assert.equal(typeof t.gratis, 'boolean', t.id);
  assert.deepEqual(nf, {
    id: 'noisefloor', name: 'Noise Floor', kind: 'game', gratis: false, cents: 299, currency: 'usd', taxCode: 'txcd_10201000',
    lookup: 'title-noisefloor', onSale: ['test', 'local'], offSale: [],
    chapters: ['flat', 'ear', 'house', 'party', 'live', 'archive', 'hall', 'dead', 'floor', 'tone'],
    free: ['flat', 'ear', 'house', 'party'], path: '/noisefloor/', testPath: '/noisefloor-test/', query: 'reel',
    folder: 'noisefloor', copies: all,
  });
  assert.deepEqual(titleOf('sample', 'test'), {
    id: 'sample', name: 'Sample', kind: 'game', gratis: false, cents: 299, currency: 'usd', taxCode: 'txcd_10201000',
    lookup: 'title-sample', onSale: ['test', 'local'], offSale: [], chapters: ['one', 'two'], free: ['one'],
    path: '/account-sample/', testPath: '/account-sample/', query: 'part', folder: 'sample', copies: ['test', 'local'],
  });
  assert.equal(TITLES.every((t) => t.free.every((c) => t.chapters.includes(c))), true);
});

test('Dead Storage is a title of every copy that nothing is sold of', () => {
  for (const name of ['live', 'test', 'local']) {
    const title = titleOf('deadstorage', name);
    assert.equal(playUrl(title, copyOf(name)), `${copyOf(name).games}/deadstorage/`);
    assert.equal(isOnSale(title, copyOf(name)), false);
    assert.equal(priceText(title, true), null);
  }
});

test('where a title plays', () => {
  assert.equal(playUrl(nf, live), 'https://games.csarko.sh/noisefloor/');
  assert.equal(playUrl(nf, live, 'live'), 'https://games.csarko.sh/noisefloor/?reel=live');
  assert.equal(playUrl(nf, copyOf('test'), 'live'), 'https://games.csarko.sh/noisefloor-test/?reel=live');
  assert.equal(playUrl(nf, copyOf('local')), 'http://games.csarko.localhost:4180/noisefloor/');
  assert.equal(playUrl(nf, live, '//evil'), 'https://games.csarko.sh/noisefloor/'); // unknown chapters are dropped
});

test('films play on the films address', () => {
  const film = { id: 'somefilm', kind: 'film', path: '/somefilm/', testPath: null, chapters: [] };
  assert.equal(playUrl(film, live), 'https://films.csarko.sh/somefilm/');
});

// `back=games` and `back=films` in sign-in links of the two old front pages have to work for ever.
test('the front pages are on the store: games and films at their part of its one page', () => {
  for (const name of ['live', 'test', 'local']) {
    const copy = copyOf(name);
    assert.deepEqual(['games', 'films', 'store'].map((id) => playUrl(titleOf(id, name), copy)),
      [`${copy.store}/#games`, `${copy.store}/#films`, `${copy.store}/`], name);
  }
});

test('a title without a test path keeps its live path on the test copy', () => {
  assert.equal(playUrl(titleOf('dayhike', 'test'), copyOf('test')), 'https://games.csarko.sh/dayhike/');
});

test('where paid files lie: the test copy keeps its own, and a title that has none gives null', () => {
  assert.equal(folderOf(nf, live), 'noisefloor');
  assert.equal(folderOf(nf, copyOf('local')), 'noisefloor');
  assert.equal(folderOf(nf, copyOf('test')), 'test/noisefloor');
  assert.equal(folderOf(titleOf('sample', 'test'), copyOf('test')), 'test/sample');
  for (const name of ['live', 'test', 'local']) assert.equal(folderOf(titleOf('dayhike', name), copyOf(name)), null);
});

test('prices, chapters and sale', () => {
  assert.equal(priceText(nf, true), '$2.99');
  assert.equal(priceText(nf, false), 'US$2.99');
  assert.equal(priceText(titleOf('dayhike', 'live'), true), null);
  assert.equal(chapterOk(nf, 'tone'), true);
  for (const chapter of ['one', '', null, undefined]) assert.equal(chapterOk(nf, chapter), false);
  assert.equal(isOnSale(nf, live), false);
  assert.equal(isOnSale(nf, copyOf('test')), true);
  assert.equal(isOnSale(nf, copyOf('local')), true);
});

test('a copy given in the wrong form is a mistake, not a quiet wrong answer', () => {
  for (const copy of [live, undefined, null, 5, ['live']]) assert.throws(() => titleOf('noisefloor', copy), TypeError);
  for (const copy of ['test', undefined, null, {}, ['test']]) {
    assert.throws(() => isOnSale(nf, copy), TypeError);
    assert.throws(() => playUrl(nf, copy), TypeError);
    assert.throws(() => folderOf(nf, copy), TypeError);
  }
});

test('starting the paid part ends the 14 days only where that is known to be allowed', () => {
  assert.deepEqual([...START_ENDS_REFUND].sort().join(' '), 'AU BM CA CH HK ID IN JP KE NG NP NZ PH QA SA SG US VN ZM');
  const europe = { ...SWITCHES, eu: false, uk: false };
  for (const code of START_ENDS_REFUND) assert.ok(mayBuy(code, europe), `${code} is open, and outside the EU, EEA and UK`);
});

test('76 countries may have accounts and buy', () => {
  const open = ('CM EG KE NG UG ZA ZM ZW AM AU AZ BN GE HK ID IL IN JP KG KW KZ LA MO MY NP NZ PH QA SA SG TH TJ TW VN BY CH GB IS LI MD NO UA '
    + 'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK BB BM KY MX VG CA US').split(' ').sort();
  assert.deepEqual(allCountries().filter((c) => mayHaveAccount(c, ON)).sort(), open);
  assert.equal(open.length, 76);
  assert.deepEqual(allCountries().filter((c) => mayBuy(c, ON)).sort(), open);
  for (const c of ['TR', 'RS', 'AL', 'GI', 'GH', 'KR', 'BR', 'CN', 'AE', 'us', undefined]) assert.equal(mayBuy(c, ON), false);
});

test('the switches close regions and sales', () => {
  assert.deepEqual(SWITCHES, { sales: true, eu: true, uk: true, recording: true, email: true, codes: true });
  const noEu = { ...ON, eu: false };
  for (const c of ['DE', 'CY', 'MT', 'IS', 'LI', 'NO']) assert.equal(mayHaveAccount(c, noEu), false, c);
  assert.equal(allCountries().filter((c) => mayHaveAccount(c, noEu)).length, 76 - 30);
  assert.equal(mayBuy('NO', noEu), false);
  assert.equal(mayBuy('CH', noEu), true);
  assert.equal(mayBuy('GB', noEu), true);
  assert.equal(mayBuy('GB', { ...ON, uk: false }), false);
  assert.equal(mayHaveAccount('GB', { ...ON, uk: false }), false);
  assert.equal(mayBuy('US', { ...ON, sales: false }), false);
  assert.equal(mayHaveAccount('US', { ...ON, sales: false }), true);
});

test('the place of a browser', () => {
  assert.deepEqual(placeOf({ language: 'en', zone: 'America/New_York' }), { region: null, zone: 'America/New_York' });
  assert.deepEqual(placeOf({ language: 'de-AT', zone: 'Europe/Vienna' }), { region: 'AT', zone: 'Europe/Vienna' });
  for (const language of ['', 'not a tag', undefined]) assert.equal(placeOf({ language, zone: 'UTC' }).region, null);
});

test('a country is guessed only when region and zone agree', () => {
  assert.equal(guessCountry({ region: 'US', zone: 'America/New_York' }), 'US');
  assert.equal(guessCountry({ region: 'IN', zone: 'Asia/Kolkata' }), 'IN'); // Intl still lists Asia/Calcutta
  assert.equal(guessCountry({ region: 'IN', zone: 'Asia/Calcutta' }), 'IN');
  assert.equal(guessCountry({ region: 'US', zone: 'America/Indianapolis' }), 'US');
  assert.equal(guessCountry({ region: 'US', zone: 'Europe/Berlin' }), null);
  assert.equal(guessCountry({ region: null, zone: 'Europe/Berlin' }), null);
  for (const [region, zone] of [['DE', 'Not/AZone'], ['DE', ''], ['DE', undefined], ['de!', 'Europe/Berlin'], ['419', 'America/Bogota'], ['ZZ', 'UTC']]) {
    assert.equal(guessCountry({ region, zone }), null, `${region} ${zone}`);
  }
});

test('a US browser', () => {
  assert.equal(isUsBrowser({ region: 'US', zone: 'Pacific/Honolulu' }), true);
  assert.equal(isUsBrowser({ region: 'CA', zone: 'America/New_York' }), false);
  assert.equal(isUsBrowser({ region: 'US', zone: 'UTC' }), false);
  assert.equal(isUsBrowser({ region: 'US', zone: undefined }), false);
});

test('how recording starts', () => {
  assert.equal(recordStart('US', { place: us, gpc: false, switches: ON }), 'on');
  assert.equal(recordStart('US', { place: de, gpc: false, switches: ON }), 'ask');
  assert.equal(recordStart('DE', { place: us, gpc: false, switches: ON }), 'ask');
  assert.equal(recordStart('US', { place: us, gpc: true, switches: ON }), 'off');
  assert.equal(recordStart('US', { place: us, gpc: false, switches: { ...ON, recording: false } }), 'off');
  assert.equal(recordStart('DE', { place: de, gpc: false, switches: { ...ON, eu: false } }), 'off');
  assert.equal(recordStart('GB', { place: us, gpc: false, switches: { ...ON, uk: false } }), 'off');
});

test('every ISO country for the form', () => {
  const all = allCountries();
  assert.ok(all.length > 240);
  assert.ok(!['EU', 'UK', 'ZZ', 'SU', 'AN', 'XK'].some((c) => all.includes(c)));
  assert.ok(all.every((c) => /^[A-Z]{2}$/.test(c)));
  assert.equal(new Set(all).size, all.length);
});

test('renamed zones match in an engine that gives names back as it got them', () => {
  const real = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (locale, { timeZone }) {
    return { resolvedOptions: () => ({ timeZone }) };
  };
  try {
    for (const [region, ...names] of [
      ['CA', 'America/Coral_Harbour', 'America/Atikokan'],
      ['IN', 'Asia/Calcutta', 'Asia/Kolkata'],
      ['NP', 'Asia/Katmandu', 'Asia/Kathmandu'],
      ['VN', 'Asia/Saigon', 'Asia/Ho_Chi_Minh'],
      ['UA', 'Europe/Kiev', 'Europe/Kyiv'],
    ]) {
      for (const zone of names) assert.equal(guessCountry({ region, zone }), region, zone);
    }
  } finally {
    Intl.DateTimeFormat = real;
  }
});
