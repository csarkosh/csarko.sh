// What the built files of the account pages hold, in all three copies. The words are written out here and
// not imported, so that a change to one of them is noticed.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { logoSvg } from '../../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { sceneScript } from '../../look/build.mjs';
import { build, withoutComments } from '../build.mjs';
import { copyOf } from '../copies.mjs';
import { allCountries } from '../countries.mjs';
import { TITLES } from '../titles.mjs';

const COPIES = ['local', 'test', 'live'];
// Each page's address and the file it is in.
const PAGES = {
  '/': 'index.html',
  '/signin': 'signin/index.html',
  '/finish': 'finish/index.html',
  '/terms': 'terms/index.html',
  '/privacy': 'privacy/index.html',
  '/refunds': 'refunds/index.html',
  '/404': '404.html',
  '/bought': 'bought/index.html',
};
// One for each title that a copy sells. Live sells none.
const BUY = { '/buy/noisefloor': 'buy/noisefloor/index.html', '/buy/sample': 'buy/sample/index.html' };
const pagesOf = (copy) => ({ ...PAGES, ...(copy !== 'live' && BUY) });
// The pages of the window, which a front page or a title shows in a frame: each beside the whole page it is a form of.
const SLIM = { '/w': '/', '/w/signin': '/signin', '/w/finish': '/finish' };
const slimFile = (address) => `${address.slice(1)}/index.html`;
const source = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-pages-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const folder = (copy) => path.join(scratch, 'public', copy);
const read = (copy, name) => readFileSync(path.join(folder(copy), name), 'utf8');
const html = (copy, address) => read(copy, pagesOf(copy)[address]);
const scriptsOf = (copy) => readdirSync(path.join(folder(copy), 'client')).sort();

before(async () => {
  // So that Node reads the built scripts as the modules they are.
  writeFileSync(path.join(scratch, 'package.json'), '{ "type": "module" }');
  for (const copy of COPIES) await build(copyOf(copy), pathToFileURL(`${scratch}/`));
});

/** Each page of each copy. */
const everyPage = () => COPIES.flatMap((copy) => Object.keys(pagesOf(copy)).map((address) => (
  { copy, address, page: html(copy, address), at: `${copy} ${address}` }
)));
// The page for the first tries on phones wears none of the account site's clothes, and live does not have it.
const TRY = 'try/index.html';
const andTries = () => [...everyPage(), ...['local', 'test'].map((copy) => (
  { copy, address: '/try', page: read(copy, TRY), at: `${copy} /try` }
))];

// A small reader, enough for pages that the build wrote: every start tag with its attributes.
const START_TAG = /<([a-z][a-z0-9-]*)((?:\s+[^\s"'<>/=]+(?:="[^"]*")?)*)\s*\/?>/.source;
const markupOf = (page) => page.replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2>/g, '$1</$2>')
  .replace(/<!--[\s\S]*?-->/g, '');
const attributesOf = (rest) => Object.fromEntries([...rest.matchAll(/([^\s"'<>/=]+)(?:="([^"]*)")?/g)]
  .map(([, key, value = '']) => [key.toLowerCase(), value]));

function tags(page) {
  const markup = markupOf(page);
  const found = [...markup.matchAll(new RegExp(START_TAG, 'gi'))];
  // One written another way would be passed over, and with it whatever it says.
  assert.equal(found.length, markup.match(/<[a-z]/gi)?.length ?? 0, 'a start tag that this reader cannot read');
  return found.map(([, name, rest]) => ({ name: name.toLowerCase(), attributes: attributesOf(rest) }));
}

// Elements that have no end tag.
const EMPTY = new Set(['br', 'hr', 'img', 'input', 'link', 'meta', 'source']);

/** The page as a tree: each element with its name, its attributes and what is inside, the text as strings. */
function tree(page) {
  tags(page); // It says so where a tag cannot be read.
  const top = { name: '', attributes: {}, inside: [] };
  const open = [top];
  const token = new RegExp(`</([a-z][a-z0-9-]*)\\s*>|${START_TAG}|<![^>]*>|[^<]+|<`, 'gi');
  for (const [all, end, name, rest] of markupOf(page).matchAll(token)) {
    if (end) {
      assert.equal(open.pop().name, end.toLowerCase(), `an end tag out of place: ${all}`);
    } else if (name) {
      const element = { name: name.toLowerCase(), attributes: attributesOf(rest), inside: [] };
      open.at(-1).inside.push(element);
      if (!EMPTY.has(element.name)) open.push(element);
    } else if (!all.startsWith('<!')) {
      open.at(-1).inside.push(all);
    }
  }
  assert.equal(open.length, 1, 'an element without its end tag');
  return top;
}

/** Every element under `node`, in the order of the page, with those that it is in, the nearest last. */
function under(node, around = []) {
  return node.inside.filter((child) => typeof child !== 'string')
    .flatMap((element) => [{ ...element, around }, ...under(element, [...around, element])]);
}

/** What the browser fetches to show the page. A canonical address names the page and is not fetched. */
function loadedFrom(page) {
  const all = tags(page);
  const inSets = [...page.matchAll(/image-set\(([^;{}]*)/g)]
    .flatMap(([, list]) => [...list.matchAll(/(?<!url\()["']([^"']*)["']/g)].map(([, file]) => file));
  return [
    ...all.flatMap(({ attributes }) => [attributes.src, attributes.srcset, attributes.poster]),
    ...all.filter(({ name, attributes }) => name === 'link' && attributes.rel !== 'canonical')
      .map(({ attributes }) => attributes.href),
    ...[...page.matchAll(/url\(\s*["']?([^"')]*)/g)].map(([, file]) => file),
    ...inSets,
  ].filter((file) => file !== undefined);
}

const plain = (markup) => markup.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim();

/** Every element of one name, none of them inside another of that name: its attributes and its words. */
const elements = (page, name) => [...page.matchAll(new RegExp(`<${name}\\b([^>]*)>([\\s\\S]*?)</${name}>`, 'g'))]
  .map(([, attributes, inside]) => ({ attributes, inside, words: plain(inside) }));

test('the reader here leaves no start tag out without saying so', () => {
  for (const markup of ["<img src='https://example.com/a.png' alt=''>", '<img src=https://example.com/a.png>',
    "<p onclick='go()'>"]) {
    assert.throws(() => tags(`<main>${markup}</main>`), /a start tag that this reader cannot read/, markup);
  }
});

test('what a page loads is found, a poster and a picture in a set among them', () => {
  const page = `<video poster="https://example.com/p.png"></video>
<style>a { background: image-set("https://example.com/i.png" 1x, '/two.png' 2x); }</style>`;
  assert.deepEqual(loadedFrom(page), ['https://example.com/p.png', 'https://example.com/i.png', '/two.png']);
});

test('the build writes these pages and no other', () => {
  for (const copy of COPIES) {
    // Those of the languages, under l/, are languages.test.mjs's.
    const built = readdirSync(folder(copy), { recursive: true })
      .filter((name) => name.endsWith('.html') && !name.startsWith('l/')).sort();
    const tries = copy === 'live' ? [] : [TRY];
    assert.deepEqual(built, [...Object.values(pagesOf(copy)), ...Object.keys(SLIM).map(slimFile), ...tries].sort(), copy);
  }
  for (const { page, at } of andTries()) assert.match(page, /<h1[^>]*>[^<]+<\/h1>/, at);
});

test('/ and the legal pages can be indexed; the others and the whole test copy carry noindex', () => {
  for (const { copy, address, page, at } of andTries()) {
    const robots = tags(page).filter((tag) => tag.name === 'meta' && tag.attributes.name === 'robots')
      .map((tag) => tag.attributes.content);
    const data = elements(page, 'script').filter((script) => script.attributes.includes('application/ld+json'));
    if (copy !== 'test' && ['/', '/terms', '/privacy', '/refunds'].includes(address)) {
      const own = `${copyOf(copy).origin}${address}`;
      assert.deepEqual(robots, [], at);
      assert.equal(tags(page).find((tag) => tag.attributes.rel === 'canonical')?.attributes.href, own, at);
      assert.equal(data.length, 1, at);
      assert.equal(JSON.parse(data[0].inside)['@graph'][0].url, own, at);
    } else {
      assert.deepEqual(robots, ['noindex'], at);
      assert.equal(data.length, 0, at);
    }
  }
});

test('every page links Terms, Privacy and Support at its foot, and Refunds is reached from the terms', () => {
  for (const { page, at } of everyPage()) {
    const [footer] = elements(page, 'footer');
    const links = elements(footer.inside, 'a').map((link) => [/href="([^"]*)"/.exec(link.attributes)[1], link.words]);
    assert.deepEqual(links, [
      ['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/terms#support', 'Support'],
    ], at);
  }
  for (const copy of COPIES) {
    assert.match(html(copy, '/terms'), /<a href="\/refunds">Refunds<\/a>/, copy);
    assert.match(html(copy, '/terms'), /id="support"[^>]*>[^<]*<\/h2>\s*<p><a href="mailto:support@csarko\.sh">/, copy);
  }
});

test('no page has an inline script, loads anything from another origin, or holds an email address other than '
  + 'support@csarko.sh', () => {
  const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
  const addresses = (text) => [...new Set(text.match(EMAIL))].filter((found) => found !== 'support@csarko.sh');
  for (const { copy, page, at } of andTries()) {
    for (const { attributes, inside } of elements(page, 'script')) {
      if (attributes.includes('type="application/ld+json"')) continue;
      assert.match(attributes, /^ type="module" src="\/[^"/\\][^"]*"$/, at);
      assert.equal(inside, '', at);
    }
    const all = tags(page);
    assert.deepEqual(all.flatMap((tag) => Object.keys(tag.attributes)).filter((key) => key.startsWith('on')), [], at);
    assert.doesNotMatch(page, /javascript:|@import|\u2014/i, at);
    assert.deepEqual(addresses(page), [], at);
    assert.ok(all.every(({ attributes }) => !attributes.href?.startsWith('mailto:')
      || attributes.href === 'mailto:support@csarko.sh'), at);

    const loaded = loadedFrom(page);
    assert.ok(loaded.length > 0, at);
    for (const file of loaded) {
      assert.match(file, /^\/(?![/\\])/, at);
      assert.ok(existsSync(path.join(folder(copy), file)), `${at}: ${file} is not in the folder`);
    }
  }
  for (const copy of COPIES) {
    for (const name of scriptsOf(copy)) {
      assert.deepEqual(addresses(read(copy, `client/${name}`)), [], `${copy} ${name}`);
    }
  }
});

/** The pages of the window, of each copy. */
const slimPages = () => COPIES.flatMap((copy) => Object.keys(SLIM).map((address) => (
  { copy, address, page: read(copy, slimFile(address)), whole: html(copy, SLIM[address]), at: `${copy} ${address}` }
)));

// What the window's sign-in has beside the whole page's: how the title stands, over its offer.
const OFFERED = ['doubt-address', 'have', 'have-back', 'have-doubt', 'have-email', 'have-heading', 'have-number',
  'have-other', 'have-says'];

test('a page of the window has no bar, no foot, no landscape and no address of its own, and keeps what its scripts go '
  + 'by', () => {
  const ids = (page) => tags(page).map((tag) => tag.attributes.id).filter((id) => id && id !== 'me').sort();
  for (const { copy, address, page, whole, at } of slimPages()) {
    const all = tags(page);
    const names = all.map((tag) => tag.name);
    for (const gone of ['header', 'footer', 'nav']) assert.ok(!names.includes(gone), `${at}: ${gone}`);
    assert.doesNotMatch(page, /skip-link"|class="hero"|data-scene|scene-cabin|application\/ld\+json/, at);
    assert.ok(!all.some((tag) => tag.attributes.rel === 'canonical'), at);
    assert.deepEqual(all.filter((tag) => tag.name === 'meta' && tag.attributes.name === 'robots')
      .map((tag) => tag.attributes.content), ['noindex'], at);
    const main = all.find((tag) => tag.name === 'main');
    assert.deepEqual([main.attributes['data-copy'], 'data-slim' in main.attributes], [copy, true], at);
    assert.ok(!('data-slim' in tags(whole).find((tag) => tag.name === 'main').attributes), at);
    assert.deepEqual(ids(page), [...ids(whole), ...(address === '/w/signin' ? OFFERED : [])].sort(), at);
    assert.match(page, /overscroll-behavior: contain/, at);
    for (const file of loadedFrom(page)) {
      assert.match(file, /^\/(?![/\\])/, at);
      assert.ok(existsSync(path.join(folder(copy), file)), `${at}: ${file} is not in the folder`);
    }
  }
});

test('a page of the window says what the whole page does, and besides that how a sign-in in another tab goes and, over '
  + 'an offer, how the title stands', () => {
  const sentencesOf = (page) => [...page.matchAll(/<p data-say="([^"]*)"[^>]*>([\s\S]*?)<\/p>/g)]
    .map(([, name, words]) => `${name}: ${plain(words)}`);
  const OTHER = 'other-tab: Finish signing in in the other tab.';
  const BLOCKED = 'blocked: Your browser blocked the new tab. Allow it and try again.';
  const WITH_EMAIL = 'blocked-email: Your browser blocked the new tab. Allow it and try again, or use your email address.';
  const STANDS = ["none: This account hasn't bought .",
    'bank: Your bank is still working on it. This opens by itself once it is paid.'];
  for (const { copy, address, page, whole, at } of slimPages()) {
    const own = new Set(sentencesOf(whole));
    const more = sentencesOf(page).filter((sentence) => !own.has(sentence));
    const byEmail = address === '/w/signin' && copy !== 'live';
    const signIns = byEmail ? [OTHER, BLOCKED, WITH_EMAIL] : [OTHER, BLOCKED];
    assert.deepEqual(more, address === '/w/signin' ? [...STANDS, ...signIns] : signIns, at);
    assert.deepEqual([...own].filter((sentence) => !sentencesOf(page).includes(sentence)), [], at);
  }
});

test('a page asks at once for every script that its own script loads, and for no other', () => {
  for (const { copy, page, at } of [...everyPage(), ...slimPages()]) {
    const all = tags(page);
    const own = all.filter((tag) => tag.name === 'script' && tag.attributes.type === 'module')
      .map((tag) => tag.attributes.src);
    const early = all.filter((tag) => tag.attributes.rel === 'modulepreload').map((tag) => tag.attributes.href);
    const needed = new Set(own);
    for (const address of needed) {
      for (const [, named] of read(copy, address).matchAll(/(?:\bfrom|^\s*import)\s*['"]([^'"]+)['"]/gm)) {
        needed.add(new URL(named, `https://pages.invalid${address}`).pathname);
      }
    }
    assert.deepEqual(early.sort(), [...needed].filter((address) => !own.includes(address)).sort(), at);
  }
});

const textOf = (node) => (typeof node === 'string' ? node : node.inside.map(textOf).join(''));

// The words of one of these are one line, whatever is in it.
const ONE_LINE = new Set(['h1', 'h2', 'p', 'dt', 'label', 'legend']);

/**
 * What `node` says, a line each. Not the views in it, the sentences of its places, the countries, or a button
 * or link that stands by itself, which are held elsewhere. Words outside the elements above are a line too, and
 * so is a name that is only read out, in brackets. A choice says in square brackets what it sends.
 */
function linesOf(node) {
  return node.inside.flatMap((child) => {
    if (typeof child === 'string') return plain(child) ? [plain(child)] : [];
    const { name, attributes } = child;
    if (['data-view', 'data-say'].some((key) => key in attributes) || name === 'button' || name === 'a') return [];
    if (name === 'option' && attributes.value) return [];
    const named = attributes['aria-label'] ? [`(${attributes['aria-label']})`] : [];
    if (!ONE_LINE.has(name)) return [...named, ...linesOf(child)];
    const radio = under(child).find((each) => each.attributes.type === 'radio');
    return [...named, `${plain(textOf(child))}${radio ? ` [${radio.attributes.value}]` : ''}`];
  });
}

// What a script finds a button or a link by, where it has no id.
const FOUND_BY = ['data-again', 'data-code', 'data-try-again', 'data-sign-in'];

/**
 * A button as [what it is called here, its words], a link with its address too. What has no id is called by
 * its panel, view or paragraph and by what a script finds it by, or else by its address.
 */
function control(element) {
  const { name, attributes, around } = element;
  const holder = ['data-panel', 'data-view', 'id']
    .map((key) => around.findLast((each) => key in each.attributes)?.attributes[key])
    .find((value) => value !== undefined);
  const by = FOUND_BY.find((key) => key in attributes);
  const how = by ? `${by}${attributes[by] && `="${attributes[by]}"`}` : attributes.href;
  const words = plain(textOf(element));
  const called = attributes.id ?? `${holder} ${how}`;
  return name === 'a' ? [called, words, attributes.href ?? null] : [called, words];
}

/** Everything that stands in <main>. */
function wordsOf(page) {
  const main = under(tree(page)).find((each) => each.name === 'main');
  const all = under(main);
  const views = {};
  for (const element of all.filter(({ attributes }) => 'data-view' in attributes)) {
    const name = element.attributes['data-view'];
    assert.ok(!(name in views), `the view ${name} is there twice`);
    views[name] = linesOf(element);
  }
  const places = {};
  for (const element of all.filter(({ attributes }) => 'data-say' in attributes)) {
    const { id } = element.around.at(-1).attributes;
    const name = element.attributes['data-say'];
    places[id] ??= {};
    assert.ok(!(name in places[id]), `${id} has ${name} twice`);
    places[id][name] = plain(textOf(element));
  }
  const controls = all.filter(({ name }) => name === 'button' || name === 'a').map(control);
  return { views, outside: linesOf(main), places, controls };
}

const STUCK = 'This is taking too long. Load the page again.';
const RECORD = 'Keep a record on my account of what I play and watch here, to make the next ones better';
const COUNTED = 'Visits and plays are also counted without your account. See Privacy.';
const TROUBLE = 'Something is not working here right now. Try again in a minute.';
const COOKIES = 'Signing in and buying need cookies. Allow them for csarko.sh and try again.';
const LATE = 'That took too long. Please sign in again.';
const OTHER = 'That is a different account. Nothing was changed.';
const SLOW = 'Too many tries from this network. Wait a minute, or an hour if that does not help.';
const MOMENT = 'One moment.';

const HOME = {
  views: {
    intro: [
      'Your csarko.sh account',
      'One account for the games and films on store.csarko.sh. The free parts never ask '
        + 'for one. Make one when you want the rest of a game or film, and it opens on every device you sign in on.',
      'What it keeps',
      'Your email address, your country, what you buy and, only while that is switched on, a record of what you '
        + 'play and watch here. Privacy has the whole list. You can download all of it or delete the account at any '
        + 'time.',
    ],
    loading: ['Your account', MOMENT],
    account: [
      'Your account',
      'Purchases',
      'Nothing here yet. What you buy shows up here.',
      'Paid for in this browser, on another account',
      '(This account)',
      'Signed in with Google',
      'Your email address',
      'an address that Google has not checked',
      'Account number, for support',
      'Country',
      '(The record)',
      RECORD,
      `${RECORD}?`,
      `Switching it off deletes what was recorded. ${COUNTED}`,
      'A browser that paid for something on this account keeps a record here too.',
      '(Signing out, your data and deleting)',
      'The record that a browser keeps for a payment is not in the download.',
      'Download my data',
      'First sign in once more, so that nobody else can take it.',
      'Everything this account holds, in one file.',
      'Delete account',
      'Your purchases go with the account. Buying them again is the only way back.',
      'If you want your money back for a purchase, cancel that purchase first.',
      'Stripe and Link keep their own record of a payment. Ask them at link.com/privacy.',
      'First sign in once more, so that nobody else can delete it.',
      'Bought in this browser with . You get back to it with a code we send to that address. Is that address right?',
      // What the script writes on the button that goes on.
      "It's right, sign out",
      "It's right, sign out everywhere",
      "It's right, delete my account",
    ],
    paid: [
      'What you bought here',
      'Nothing is open here at the moment.',
      // No Google button stands here.
      'If something here was bought with this address, a code is on its way.',
      '',
      'Code from the mail',
      '(The record of this browser)',
      'Keep a record of what I play and watch in this browser, to make the next ones better',
      `Switching it off deletes what was recorded. ${COUNTED}`,
      '(Your data and signing out)',
      'You get back in with a code we send to . Is that address right?',
    ],
    refund: [
      'Cancel this purchase',
      ',',
      'The paid part locks again. The title stays open: another payment for it is still there. The whole price goes '
        + 'back to the card or account you paid with.',
      'A confirmation goes to .',
      'A confirmation goes to the address that your receipt went to.',
    ],
    refunded: ['Purchase cancelled', 'We received this on at .'],
    trouble: ['Your account', TROUBLE],
    out: ["You're signed out", 'This browser has forgotten you. The free parts work as before.'],
    everywhere: ["You're signed out everywhere", 'Every browser that was signed in to this account has forgotten it.'],
    ended: ["You're not signed in here any more", 'Sign in again to see your account.'],
    gone: [
      'Nobody is signed in here any more',
      'Your account is most likely deleted. To be sure, sign in again: if it is gone, you are asked to make a new one.',
    ],
    deleted: [
      'Your account is deleted',
      'Nobody is signed in here any more. The free parts work as before, and you can make a new account at any time.',
    ],
  },
  // The entry for one purchase, which client/purchases.js copies.
  outside: [
    // The price alone, or this with its day, which the script chooses between.
    ', paid on', 'Bought with Account number, for support', 'Your email address', 'A gift', 'Not out yet.',
    'This purchase was refunded.',
    'The bank took this payment back. Write to support@csarko.sh.', 'This sale was not taken. Your money goes back to you.',
    'The bank did not make this payment. Nothing was charged.',
    'Your bank is still working on it. This opens by itself once it is paid.',
    'The refund did not go through. The title is open again, and we have been told.',
    'Your 14 days began on . They end early when you start the paid part.',
    'You started the paid part on . Is something wrong with it?',
    'You cancelled this purchase on .', STUCK,
  ],
  places: {
    'back-says': { close: 'Close this tab to go back to . Or open it here.' },
    'country-says': {
      leaving: 'Moving away from the US switches the record off and deletes what was recorded.',
      saved: 'Saved.',
      closed: "Accounts aren't open there yet, so your country was not changed. Your account stays as it is.",
      'other-account': OTHER,
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'record-says': {
      on: 'Switched on.',
      off: 'Switched off, and what was recorded is deleted.',
      forgotten: 'What was recorded is deleted.',
      'other-account': OTHER,
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'ending-says': {
      downloaded: 'Your data is in the file csarko-sh-account.json.',
      unfinished: "It isn't certain that your account is deleted. Press Delete my account again to finish it.",
      'other-account': OTHER,
      'slow-down': SLOW,
      cookies: COOKIES,
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'mail-says': {
      back: 'This address takes no mail. Please check the spelling.',
      nothing: 'Nothing after a minute? Look in spam, check the address, or ask again. Still nothing? Write to '
        + 'support@csarko.sh.',
    },
    'code-says': {
      code: 'That is not the code. Please check it.',
      late: 'That code does not work any more. Ask again.',
      'codes-off': 'Codes by email are off for the moment.',
      cookies: COOKIES,
      'slow-down': SLOW,
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'own-says': {
      on: 'Switched on.',
      off: 'Switched off, and what was recorded is deleted.',
      forgotten: 'What was recorded is deleted.',
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'own-out-says': {
      downloaded: 'Your data is in the file csarko-sh-account.json.',
      'slow-down': SLOW,
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'refund-says': { 'slow-down': SLOW, moment: MOMENT, trouble: TROUBLE },
    'purchase-says': {
      'bad-address': 'Please check the spelling of the address.',
      'no-mail': 'This address takes no mail. Please check the spelling.',
      'no-more': 'The address cannot be changed again. Write to support@csarko.sh.',
      locked: 'The address cannot be changed any more.',
      saved: 'Saved.',
      'codes-off': 'Codes by email are off for the moment.',
      cookies: COOKIES,
      'slow-down': SLOW,
      moment: MOMENT,
      trouble: TROUBLE,
    },
  },
  controls: [
    ['intro data-sign-in', 'Sign in', '/signin'],
    ['intro /privacy', 'Privacy', '/privacy'],
    ['close', 'Back to'],
    ['play', 'Or open it here.', null],
    ['save-country', 'Save'],
    ['record-yes', 'Yes'],
    ['record-no', 'No thanks'],
    ['account /privacy', 'Privacy', '/privacy'],
    ['forget', 'Delete what was recorded'],
    ['forget-browsers', 'Delete that record'],
    ['out', 'Sign out'],
    ['everywhere', 'Sign out everywhere'],
    ['download', 'Download my data'],
    ['delete', 'Delete account'],
    ['download data-again="download"', 'Sign in again'],
    ['download data-code="download"', 'Send me a code'],
    ['download-now', 'Download my data'],
    ['delete https://link.com/privacy', 'link.com/privacy', 'https://link.com/privacy'],
    ['delete data-again="delete"', 'Sign in again'],
    ['delete data-code="delete"', 'Send me a code'],
    ['delete-now', 'Delete my account'],
    ['keep-account', 'Keep my account'],
    ['ending-change', 'Change the address'],
    ['ending-go', ''],
    ['code-send', 'Sign in'],
    ['code-again', 'Ask again'],
    ['code-change', 'Change the address'],
    ['paid /privacy', 'Privacy', '/privacy'],
    ['own-forget', 'Delete what was recorded'],
    ['own-download', 'Download my data'],
    ['own-out', 'Sign out'],
    ['unconfirmed-change', 'Change the address'],
    ['unconfirmed-out', 'It\'s right, sign out'],
    ['refund-now', 'Confirm cancellation and refund'],
    ['refund-keep', 'Keep it'],
    ['refunded-back', 'Back to your purchases'],
    ['purchase-entry undefined', 'Change the email address'],
    ['purchase-entry undefined', 'Send me a code'],
    ['purchase-entry undefined', 'Save'],
    ['purchase-entry undefined', 'Play', null],
    ['purchase-entry undefined', 'Skip to the full part', null],
    ['purchase-entry /refunds#when-something-is-wrong-with-a-title', 'Is something wrong with it?',
      '/refunds#when-something-is-wrong-with-a-title'],
    ['purchase-entry undefined', 'Cancel this purchase and get your money back'],
    ['reload', 'Try again'],
    ['out data-sign-in', 'Sign in', '/signin'],
    ['everywhere data-sign-in', 'Sign in', '/signin'],
    ['ended data-sign-in', 'Sign in', '/signin'],
    ['gone data-sign-in', 'Sign in', '/signin'],
  ],
};

const FINISH = {
  views: {
    working: ['Signing you in', 'Signing in needs JavaScript.', MOMENT],
    form: [
      'Almost there',
      'Your purchase is here. We need this once.',
      'A new account for',
      'This makes a new account. Bought something here before with an email address? Go back and use that one.',
      'Where do you live?',
      'Choose a country',
      'I am 18 or older and I agree to the Terms',
      RECORD,
      `${RECORD}?`,
      'Yes [yes]',
      'No thanks [no]',
      COUNTED,
      'Your purchases go with the account. Buying them again is the only way back.',
      'This browser also paid for something with , which you get back to with a code we send there. If that address '
        + 'is right, press again.',
    ],
    late: ['Sign in', LATE],
    cookies: ['Not signed in', COOKIES],
    trouble: ['Not signed in yet', TROUBLE],
    'not-listed': ['Not signed in yet', 'This copy is for testing. Your account number is .'],
    'other-account': ['Sign in again', OTHER],
    out: ["You're signed out", 'This browser has forgotten you. The free parts work as before.'],
    deleted: ['Your account is deleted', 'Nobody is signed in here any more. The free parts work as before.'],
    gone: [
      'Nobody is signed in here any more',
      'Sign in again to go on. If your account was deleted, you are asked to make a new one.',
    ],
  },
  outside: [STUCK],
  places: {
    'country-says': {
      closed: "Accounts aren't open in your country yet. The free parts work everywhere.",
    },
    'form-says': { moment: MOMENT, trouble: TROUBLE },
    'end-says': {
      downloaded: 'Your data is in the file csarko-sh-account.json.',
      stale: 'First sign out, then sign in again and try once more.',
      'slow-down': SLOW,
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'start-says': { cookies: COOKIES, 'slow-down': SLOW, moment: MOMENT, trouble: TROUBLE },
  },
  controls: [
    ['form /terms', 'Terms', '/terms'],
    ['form /privacy', 'Privacy', '/privacy'],
    ['make', 'Make my account Continue to payment Continue'],
    ['form-out', 'Sign out'],
    ['form-download', 'Download my data'],
    ['form-delete', 'Not yours? Delete this account'],
    ['form-delete-now', 'Delete my account'],
    ['late data-sign-in', 'Sign in', '/signin'],
    ['cookies data-sign-in', 'Try again', '/signin'],
    ['trouble data-try-again', 'Try again'],
    ['not-listed data-try-again', 'Try again'],
    ['other', 'Choose another account'],
    ['other-account /', 'Your account', '/'],
    ['gone data-sign-in', 'Sign in', '/signin'],
  ],
};

// Only a copy that sells a title says that a first purchase makes an account. Live sells none yet, so it has no
// account that a code could go to, and asks for no address.
const signin = (copy) => ({
  views: {},
  outside: [
    'Sign in',
    'Signing in needs JavaScript.',
    MOMENT,
    'Keep me signed in',
    ...(copy === 'live' ? [] : ['Your email address']),
    'If something here was bought with this address, a code is on its way. Bought it with Google? Go back and use Google.',
    '',
    'Code from the mail',
    'Open this in Safari or Chrome',
    'Google does not sign people in inside other apps. Copy the address and open it there.',
    '(The address to open)',
    STUCK,
  ],
  places: {
    why: {
      cancelled: 'Nothing happened. You can try again.',
      late: LATE,
      down: "Signing in isn't working right now. Try again in a minute.",
      refused: "That didn't work. Please sign in again.",
    },
    'copy-says': { copied: 'Copied.', select: 'Copy the marked address above.' },
    'mail-says': {
      back: 'This address takes no mail. Please check the spelling.',
      nothing: 'Nothing after a minute? Look in spam, check the address, or ask again. Still nothing? Write to '
        + 'support@csarko.sh.',
    },
    'code-says': {
      code: 'That is not the code. Please check it.',
      late: 'That code does not work any more. Ask again.',
      'codes-off': 'Codes by email are off for the moment.',
      cookies: COOKIES,
      'slow-down': SLOW,
      moment: MOMENT,
      trouble: TROUBLE,
    },
    'start-says': {
      'bad-address': 'That does not look like an email address. Please check it.',
      'codes-off': 'Codes by email are off for the moment.',
      cookies: COOKIES,
      'slow-down': SLOW,
      moment: MOMENT,
      trouble: TROUBLE,
      'other-account': OTHER,
    },
  },
  controls: [
    ['google', 'Continue with Google'],
    ...(copy === 'live' ? [] : [['send-code', 'Send me a code']]),
    ['code-send', 'Sign in'],
    ['code-again', 'Ask again'],
    ['code-change', 'Go back'],
    ['copy', 'Copy the address'],
  ],
});

test('a title that is no longer sold keeps its buy page and the field for an address where it was sold', async () => {
  const title = TITLES.find((each) => each.id === 'noisefloor');
  const sample = TITLES.find((each) => each.id === 'sample');
  const lists = [title, sample].map((each) => [each, each.onSale]);
  const after = path.join(scratch, 'off-sale');
  mkdirSync(after);
  try {
    for (const [each, onSale] of lists) Object.assign(each, { onSale: [], offSale: onSale });
    for (const copy of ['local', 'live']) await build(copyOf(copy), pathToFileURL(`${after}/`));
  } finally {
    for (const [each, onSale] of lists) Object.assign(each, { onSale, offSale: [] });
  }
  const built = (copy, name) => path.join(after, 'public', copy, name);
  for (const [copy, sold] of [['local', true], ['live', false]]) {
    assert.equal(existsSync(built(copy, BUY['/buy/noisefloor'])), sold, copy);
    assert.equal(/id="email-way"/.test(readFileSync(built(copy, PAGES['/signin']), 'utf8')), sold, copy);
  }
});

test('every word, button and link of /, /signin and /finish is the one meant, and there is no other', () => {
  for (const copy of COPIES) {
    for (const [address, meant] of [['/', HOME], ['/signin', signin(copy)], ['/finish', FINISH]]) {
      const found = wordsOf(html(copy, address));
      // One part at a time, so that what is said of a difference names it.
      for (const part of ['views', 'outside', 'places', 'controls']) {
        assert.deepEqual(found[part], meant[part], `${copy} ${address}: ${part}`);
      }
    }
  }
});

test('every page says which copy it is of, which its scripts go by', () => {
  for (const { copy, page, at } of everyPage()) {
    assert.equal(tags(page).find((tag) => tag.name === 'main').attributes['data-copy'], copy, at);
  }
});

test('every place that says something for a script is read out as it changes', () => {
  for (const { address, page, at } of everyPage()) {
    for (const { attributes, around } of under(tree(page))) {
      if (!('data-say' in attributes)) continue;
      const place = around.at(-1).attributes;
      // It is there before the page shows itself, so it has no change to read out.
      if (address === '/signin' && place.id === 'why') continue;
      assert.equal(place.role, 'status', `${at} #${place.id}`);
    }
  }
});

test('the form for a new account is not left or sent half done', () => {
  for (const copy of COPIES) {
    const all = under(tree(html(copy, '/finish')));
    const inForm = all.filter(({ around }) => around.some((each) => each.attributes.id === 'form'));
    // A link that opened in the same tab would take with it what has been filled in.
    const links = inForm.filter(({ name }) => name === 'a');
    assert.ok(links.length > 0, copy);
    for (const { attributes } of links) {
      assert.deepEqual([attributes.target, attributes.rel], ['_blank', 'noopener'], `${copy} ${attributes.href}`);
    }
    for (const id of ['agreed', 'country']) {
      assert.ok('required' in inForm.find(({ attributes }) => attributes.id === id).attributes, `${copy} #${id}`);
    }
    // Nobody can have bought by email address yet, so the line for those who did is not shown.
    assert.ok('hidden' in all.find(({ attributes }) => attributes.id === 'bought-before').attributes, copy);
  }
});

test('every account page has the circle in its bar, and loads what draws it, and never the script for titles', () => {
  for (const { address, page, at } of everyPage()) {
    const [bar] = elements(page, 'header');
    const circles = tags(bar.inside).filter((tag) => tag.attributes.id === 'me').map((tag) => tag.attributes);
    assert.deepEqual(circles, [{
      class: 'me', id: 'me', href: '/', 'aria-label': 'Your account', title: 'Your account',
      ...(address === '/' && { 'aria-current': 'page' }),
    }], at);
    const own = tags(page).filter((tag) => tag.name === 'script' && tag.attributes.type === 'module')
      .map((tag) => tag.attributes.src);
    const onlyRead = !['/', '/signin', '/finish', '/bought', ...Object.keys(BUY)].includes(address);
    if (onlyRead) assert.deepEqual(own, ['/client/bar.js'], at);
    assert.ok(loadedFrom(page).includes(onlyRead ? '/client/mark.js' : '/client/bar.js'), at);
    assert.ok(!page.includes('/v1/account.js'), at);
  }
});

test('the bar of every page has the logo, leading to csarko.sh, and then the games and films of its copy', () => {
  const logo = logoSvg(readFileSync(source('../public/favicon.svg'), 'utf8'));
  for (const { copy, page, at } of everyPage()) {
    const [bar] = elements(page, 'header');
    const [name, ...links] = elements(bar.inside, 'a');
    assert.ok(name.attributes.includes('href="https://csarko.sh/"'), at);
    const picture = tags(name.inside).find((tag) => tag.name === 'img').attributes;
    assert.deepEqual([picture.src, picture.alt], ['/logo.svg', 'csarko.sh'], at);
    assert.deepEqual(links.slice(0, 2).map((link) => [/href="([^"]*)"/.exec(link.attributes)[1], link.words]), [
      [`${copyOf(copy).store}/#games`, 'Games'], [`${copyOf(copy).store}/#films`, 'Films'],
    ], at);
    assert.equal(read(copy, 'logo.svg'), logo, at);
  }
});

// The landscape's script is a budget of its own, beside those of the page's own scripts (check.py, BUDGET_SCENE).
const BUDGET_SCENE = 9_000;

test('/signin alone has the cabin behind it, with its script of look/ under a name that is its hash', () => {
  const built = sceneScript('cabin');
  const file = `assets/scene-cabin.${createHash('sha256').update(built).digest('hex').slice(0, 8)}.js`;
  assert.ok(gzipSync(built).length <= BUDGET_SCENE, `${gzipSync(built).length} B compressed`);
  for (const { copy, address, page, at } of everyPage()) {
    const all = tags(page);
    const scenes = all.filter((tag) => 'data-scene' in tag.attributes);
    const scripts = all.filter((tag) => tag.name === 'script' && tag.attributes.src?.startsWith('/assets/'));
    const theme = all.filter((tag) => tag.attributes.name === 'theme-color').map((tag) => tag.attributes.content);
    if (address !== '/signin') {
      assert.deepEqual([scenes, scripts], [[], []], at);
      assert.deepEqual(theme, ['#16231f', '#dbe5dc'], at);
      continue;
    }
    assert.equal(read(copy, file), built, at);
    assert.deepEqual(scripts.map((tag) => tag.attributes.src), [`/${file}`], at);
    assert.deepEqual(theme, ['#22343c', '#c0d4dc'], at);
    assert.deepEqual(scenes.map((tag) => tag.attributes), [
      { class: 'scene', 'data-scene': '', 'aria-hidden': 'true' },
    ], at);
    // The scene keeps quiet around the heading and around the block that holds the form.
    const calm = under(tree(page)).filter((each) => 'data-calm' in each.attributes);
    assert.deepEqual(calm.map((each) => [each.name, each.attributes['data-calm']]), [['h1', ''], ['div', 'box']], at);
    assert.ok(under(calm[1]).some((each) => each.attributes.id === 'ready'), at);
  }
});

test('a page that waits for its script ends what it says with what to do if that never comes', () => {
  for (const { address, page, at } of everyPage()) {
    const scripted = ['/', '/signin', '/finish', '/bought', ...Object.keys(BUY)].includes(address);
    assert.equal(/<p id="stuck">[^<]*<\/p>$/.test(elements(page, 'main')[0].inside.trimEnd()), scripted, at);
    assert.equal(page.includes('id="stuck"'), scripted, at);
    assert.equal(page.includes('<noscript><style>#stuck { display: none; }</style></noscript>'), scripted, at);
  }
});

test('the countries are those the service knows, by their English names', () => {
  const english = new Intl.DisplayNames('en', { type: 'region' });
  const expected = allCountries()
    .map((code) => [code, english.of(code)])
    .sort(([, a], [, b]) => a.localeCompare(b, 'en'));
  const options = (page) => elements(page, 'option')
    .map(({ attributes, words }) => [/value="([^"]*)"/.exec(attributes)[1], words]);
  for (const copy of COPIES) {
    const [empty, ...form] = options(html(copy, '/finish'));
    assert.equal(empty[0], '', copy);
    assert.deepEqual(form, expected, `${copy} /finish`);
    assert.deepEqual(options(html(copy, '/')), expected, `${copy} /`);
  }
});

test('every id is there once, and every label, description and link within a page finds its target', () => {
  for (const { page, at } of everyPage()) {
    const all = tags(page);
    const ids = all.map((tag) => tag.attributes.id).filter((id) => id !== undefined);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], `${at}: twice`);
    const named = all.flatMap(({ attributes }) => [
      attributes.for,
      ...['aria-labelledby', 'aria-describedby', 'aria-controls'].flatMap((key) => attributes[key]?.split(' ') ?? []),
      attributes.href?.startsWith('#') ? attributes.href.slice(1) : undefined,
    ]).filter((id) => id !== undefined);
    assert.deepEqual(named.filter((id) => !ids.includes(id)), [], `${at}: nothing has this id`);
  }
});

test("Google's logo is its own file, under a name that is its hash", () => {
  for (const { copy, page, at } of everyPage()) {
    const logos = [...page.matchAll(/--google-logo: url\("([^"]*)"\)/g)].map(([, address]) => address);
    const expected = ['dark', 'light'].map((scheme) => {
      const bytes = readFileSync(source(`pages/google/${scheme}.png`));
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
      const address = `/assets/google-${scheme}.${hash}.png`;
      assert.ok(readFileSync(path.join(folder(copy), address)).equals(bytes), `${copy} ${address}`);
      return address;
    });
    assert.deepEqual(logos, expected, at);
  }
});

// A function of one module is never equal to that of another, so each stands as its name and its arguments.
function comparable(value) {
  if (typeof value === 'function') return `function ${value.name}(${value.length})`;
  if (Array.isArray(value)) return value.map(comparable);
  if (value instanceof Set) return new Set([...value].map(comparable));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, comparable(each)]));
}

/**
 * The lines of a script that the built one lacks and should not: all but whole-line comments, and empty lines
 * outside a template literal. A line outside one comes without its indentation. A comment after code stays, and
 * the browser gets it.
 */
function wronglyLeftOut(source, built) {
  const kept = built.split('\n');
  const wrong = [];
  let next = 0;
  let inComment = false;
  let inTemplate = false;
  for (const line of source.split('\n')) {
    const opens = !inComment && !inTemplate && /^\s*\/\*/.test(line);
    const comment = inComment || opens || (!inTemplate && /^\s*\/\//.test(line));
    // A block comment is a whole line's only where nothing follows its end.
    if (inComment || opens) inComment = !line.includes('*/');
    const whole = comment && (!line.includes('*/') || /\*\/\s*$/.test(line));
    const empty = !inTemplate && line.trim() === '';
    const sent = inTemplate ? line : line.trimStart();
    if (!comment && line.split('`').length % 2 === 0) inTemplate = !inTemplate;
    if (sent === kept[next]) next += 1;
    else if (!whole && !empty) wrong.push(line);
  }
  assert.equal(next, kept.length, 'the built script has a line that its source has not');
  return wrong;
}

test('a line that the build should have kept is noticed', () => {
  const lost = (source) => wronglyLeftOut(source, withoutComments(source));
  assert.deepEqual(lost('/**\n * Gone.\n */\n// Gone.\n\nconst a = 1; // Stays.\n'), []);
  assert.deepEqual(lost('const a = `one\n\ntwo`;\n'), ['']);
  // Indentation is not sent, but for what a template holds.
  assert.deepEqual(lost('if (a) {\n  b(`c\n  d`, \'  e\');\n}\n'), []);
  assert.deepEqual(wronglyLeftOut('a();\nb(); /* c */\n', 'a();\n'), ['b(); /* c */']);
});

// The lists that the service has too, each with its source. The other scripts run in a browser alone, where their
// own tests are.
const LISTS = new Map([['copies', 'copies.mjs'], ['countries', 'countries.mjs'], ['place', 'place.js'], ['titles', 'titles.mjs']]);

test('the scripts reach the browser without their comments and indentation, and with everything else', async () => {
  // The sources, laid out under the names a browser gets them by, so that they can load each other.
  const sources = path.join(scratch, 'sources');
  mkdirSync(sources);
  cpSync(source('pages/client'), sources, { recursive: true });
  for (const [name, from] of LISTS) cpSync(source(from), path.join(sources, `${name}.js`));

  const load = (file) => import(pathToFileURL(file).href);
  for (const name of scriptsOf('live')) {
    const written = readFileSync(path.join(sources, name), 'utf8');
    const built = read('live', `client/${name}`);
    assert.deepEqual(built.split('\n').filter((line) => /^\s*(\/\/|\/\*|\*)/.test(line)), [], name);
    assert.deepEqual(wronglyLeftOut(written, built), [], `${name} has lost a line`);
  }
  for (const name of LISTS.keys()) {
    const [got, meant] = await Promise.all([
      load(path.join(folder('live'), 'client', `${name}.js`)), load(path.join(sources, `${name}.js`)),
    ]);
    assert.deepEqual(comparable({ ...got }), comparable({ ...meant }), name);
  }
  const { COPIES: listed } = await load(path.join(folder('live'), 'client', 'copies.js'));
  assert.equal(listed.live.origin, 'https://accounts.csarko.sh');
});

test('no script reads where the page came from or what follows the #, writes HTML, or speaks to the console', () => {
  for (const copy of COPIES) {
    for (const name of scriptsOf(copy)) {
      const written = readFileSync(source(LISTS.get(name.slice(0, -3)) ?? `pages/client/${name}`), 'utf8');
      for (const code of [written, read(copy, `client/${name}`)]) {
        assert.doesNotMatch(code, /location\.hash|location\.href|document\.referrer/, `${copy} ${name}`);
        assert.doesNotMatch(code, /innerHTML|\bconsole\b|\beval\b|TODO/, `${copy} ${name}`);
      }
    }
  }
});
