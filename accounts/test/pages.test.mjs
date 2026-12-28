// What the built files of the account pages hold, in all three copies. The words are written out here and
// not imported, so that a change to one of them is noticed.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, withoutComments } from '../build.mjs';
import { copyOf } from '../copies.mjs';
import { allCountries } from '../countries.mjs';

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
};
const source = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-pages-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
const folder = (copy) => path.join(scratch, 'public', copy);
const read = (copy, name) => readFileSync(path.join(folder(copy), name), 'utf8');
const html = (copy, address) => read(copy, PAGES[address]);
const scriptsOf = (copy) => readdirSync(path.join(folder(copy), 'client')).sort();

before(async () => {
  // So that Node reads the built scripts as the modules they are.
  writeFileSync(path.join(scratch, 'package.json'), '{ "type": "module" }');
  for (const copy of COPIES) await build(copyOf(copy), pathToFileURL(`${scratch}/`));
});

/** Each page of each copy. */
const everyPage = () => COPIES.flatMap((copy) => Object.keys(PAGES).map((address) => (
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
    const built = readdirSync(folder(copy), { recursive: true }).filter((name) => name.endsWith('.html')).sort();
    const tries = copy === 'live' ? [] : [TRY];
    assert.deepEqual(built, [...Object.values(PAGES), ...tries].sort(), copy);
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

test('a page asks at once for every script that its own script loads, and for no other', () => {
  for (const { copy, page, at } of everyPage()) {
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
const FOUND_BY = ['data-again', 'data-try-again', 'data-sign-in'];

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
      'One account for the games on games.csarko.sh and the films on films.csarko.sh. The free parts never ask '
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
      '(This account)',
      'Signed in with Google',
      'an address that Google has not checked',
      'Account number, for support',
      'Country',
      '(The record)',
      RECORD,
      `${RECORD}?`,
      `Switching it off deletes what was recorded. ${COUNTED}`,
      '(Signing out, your data and deleting)',
      'Download my data',
      'First sign in once more, so that nobody else can take it.',
      'Everything this account holds, in one file.',
      'Delete account',
      'Your purchases go with the account. Buying them again is the only way back.',
      'First sign in once more, so that nobody else can delete it.',
    ],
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
  outside: [STUCK],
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
    ['out', 'Sign out'],
    ['everywhere', 'Sign out everywhere'],
    ['download', 'Download my data'],
    ['delete', 'Delete account'],
    ['download data-again="download"', 'Sign in again'],
    ['download-now', 'Download my data'],
    ['delete data-again="delete"', 'Sign in again'],
    ['delete-now', 'Delete my account'],
    ['keep-account', 'Keep my account'],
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
    ],
    late: ['Sign in', LATE],
    cookies: ['Not signed in', COOKIES],
    trouble: ['Not signed in yet', TROUBLE],
    'not-listed': ['Not signed in yet', 'This copy is for testing. Your account number is .'],
    'other-account': ['Sign in again', OTHER],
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
    'start-says': { cookies: COOKIES, 'slow-down': SLOW, moment: MOMENT, trouble: TROUBLE },
  },
  controls: [
    ['form /terms', 'Terms', '/terms'],
    ['form /privacy', 'Privacy', '/privacy'],
    ['make', 'Make my account'],
    ['late data-sign-in', 'Sign in', '/signin'],
    ['cookies data-sign-in', 'Try again', '/signin'],
    ['trouble data-try-again', 'Try again'],
    ['not-listed data-try-again', 'Try again'],
    ['other', 'Choose another account'],
    ['other-account /', 'Your account', '/'],
    ['gone data-sign-in', 'Sign in', '/signin'],
  ],
};

// Only a copy that sells a title says that a first purchase makes an account. Live sells none yet.
const signin = (copy) => ({
  views: {},
  outside: [
    'Sign in',
    'Signing in needs JavaScript.',
    MOMENT,
    "You're signed in here already. Open your account",
    'Keep me signed in',
    'Open this in Safari or Chrome',
    'Google does not sign people in inside other apps. Copy the address and open it there.',
    '(The address to open)',
    `No Google account?${copy === 'live' ? '' : ' Your first purchase makes your account.'} The free parts need none.`,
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
    'start-says': { cookies: COOKIES, 'slow-down': SLOW, moment: MOMENT, trouble: TROUBLE },
  },
  controls: [
    ['here /', 'Open your account', '/'],
    ['google', 'Continue with Google'],
    ['copy', 'Copy the address'],
  ],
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
    const onlyRead = !['/', '/signin', '/finish'].includes(address);
    if (onlyRead) assert.deepEqual(own, ['/client/bar.js'], at);
    assert.ok(loadedFrom(page).includes(onlyRead ? '/client/mark.js' : '/client/bar.js'), at);
    assert.ok(!page.includes('/v1/account.js'), at);
  }
});

test('a page that waits for its script ends what it says with what to do if that never comes', () => {
  for (const { address, page, at } of everyPage()) {
    const scripted = ['/', '/signin', '/finish'].includes(address);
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
 * outside a template literal. A comment after code stays, and the browser gets it.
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
    if (!comment && line.split('`').length % 2 === 0) inTemplate = !inTemplate;
    if (line === kept[next]) next += 1;
    else if (!whole && !empty) wrong.push(line);
  }
  assert.equal(next, kept.length, 'the built script has a line that its source has not');
  return wrong;
}

test('a line that the build should have kept is noticed', () => {
  const lost = (source) => wronglyLeftOut(source, withoutComments(source));
  assert.deepEqual(lost('/**\n * Gone.\n */\n// Gone.\n\nconst a = 1; // Stays.\n'), []);
  assert.deepEqual(lost('const a = `one\n\ntwo`;\n'), ['']);
  assert.deepEqual(wronglyLeftOut('a();\nb(); /* c */\n', 'a();\n'), ['b(); /* c */']);
});

// The three lists that the service has too. The other scripts run in a browser alone, where their own tests are.
const LISTS = ['copies', 'countries', 'titles'];

test('the scripts reach the browser without their comments, and with everything else', async () => {
  // The sources, laid out under the names a browser gets them by, so that they can load each other.
  const sources = path.join(scratch, 'sources');
  mkdirSync(sources);
  cpSync(source('pages/client'), sources, { recursive: true });
  for (const name of LISTS) cpSync(source(`${name}.mjs`), path.join(sources, `${name}.js`));

  const load = (file) => import(pathToFileURL(file).href);
  for (const name of scriptsOf('live')) {
    const written = readFileSync(path.join(sources, name), 'utf8');
    const built = read('live', `client/${name}`);
    assert.deepEqual(built.split('\n').filter((line) => /^\s*(\/\/|\/\*|\*)/.test(line)), [], name);
    assert.deepEqual(wronglyLeftOut(written, built), [], `${name} has lost a line`);
  }
  for (const name of LISTS) {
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
      const list = LISTS.find((each) => name === `${each}.js`);
      const written = readFileSync(source(list ? `${list}.mjs` : `pages/client/${name}`), 'utf8');
      for (const code of [written, read(copy, `client/${name}`)]) {
        assert.doesNotMatch(code, /location\.hash|location\.href|document\.referrer/, `${copy} ${name}`);
        assert.doesNotMatch(code, /innerHTML|\bconsole\b|\beval\b|TODO/, `${copy} ${name}`);
      }
    }
  }
});
