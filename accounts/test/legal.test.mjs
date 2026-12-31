// What the terms, the privacy page and the refunds page promise. Each line here is one that somebody relies on,
// so a change to the texts that drops one of them is noticed.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { COPIES, TERMS_VERSION, copyOf } from '../copies.mjs';
import { SWITCHES, allCountries, mayHaveAccount } from '../countries.mjs';
import { legalPages } from '../pages/legal.mjs';

const NAMES = ['terms', 'privacy', 'refunds'];
const theme = '';
const texts = {};
const pages = {};
before(async () => {
  for (const name of NAMES) texts[name] = await readFile(new URL(`../legal/${name}.md`, import.meta.url), 'utf8');
  for (const { name, html } of legalPages({ copy: copyOf('live'), theme, texts })) pages[name] = html;
});

const main = (page) => /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(page)[1];
/** What a reader sees, on one line. */
const words = (markup) => markup.replace(/<\/(?:p|li|h[1-6]|td|th|summary)>/g, '\n').replace(/<[^>]+>/g, '')
  .replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim();
const read = (name) => words(main(pages[name]));
/** The words from the heading with this id to the next one of its size or larger. */
function under(name, id) {
  const [, size, rest] = new RegExp(`<h([23]) id="${id}">([\\s\\S]*)`).exec(main(pages[name]));
  return words(rest.split(size === '2' ? /<h2\b/ : /<h[23]\b/)[0]);
}
const says = (name, sentences) => test(`${name}: ${sentences.length} things it has to say`, () => {
  for (const sentence of sentences) {
    if (sentence instanceof RegExp) assert.match(read(name), sentence);
    else assert.ok(read(name).includes(sentence), sentence);
  }
});

says('terms', [
  'Cyrus Sarkosh runs csarko.sh',
  'You must be 18 or older.',
  "at least 60 days' notice before a paid title is taken down",
  'Sold through Link, a Stripe company.',
  'You have 14 days from the day your payment unlocks the title to get your money back, for any reason, until '
    + 'you start the paid part.',
  'No title is sold anywhere else.',
  'Many laws call this the legal guarantee of conformity',
  'One email address is one account',
  'if Google does not run the mailbox of its address, as with an Outlook address, it is an account of its own',
  'Deleting your account loses its purchases',
  'when a title is for sale',
  'every right that the law of the place where you live gives you',
]);

test('terms: the licence line stands word for word under its own heading, and Support has the address', () => {
  const line = 'You are buying a licence to play this in your browser for as long as it is online, not a copy to keep';
  assert.ok(under('terms', 'licence').includes(line));
  assert.match(under('terms', 'licence'), /at least 60 days' notice before a paid title is taken down, on the title's/);
  assert.ok(main(pages.terms).includes('href="https://link.com/terms#sold-through-link-terms"'));
  assert.match(main(pages.terms), /<h2 id="support">Support<\/h2>\s*<p><a href="mailto:support@csarko\.sh">/);
});

test('terms: every country that is open is named, and no other', () => {
  const names = new Intl.DisplayNames('en', { type: 'region' });
  const open = allCountries().filter((code) => mayHaveAccount(code, SWITCHES));
  const said = under('terms', 'countries');
  assert.ok(said.includes(`one of these ${open.length} countries: `), said);
  const listed = said.split('countries: ')[1].replace(/\.$/, '').split(', ');
  assert.deepEqual(listed, open.map((code) => names.of(code)).sort((a, b) => a.localeCompare(b, 'en')));
});

says('privacy', [
  'Cyrus Sarkosh runs csarko.sh',
  'Write to support@csarko.sh',
  'Google tells me its ID for you, your email address, and whether Google itself runs that mailbox.',
  'If a company or a school then gives the address to somebody else, that person gets into the account too, and '
    + 'you get in only for as long as your own Google sign-in works.',
  'the ID and the address are kept until you finish it, for an hour at most',
  'your account number, the title and chapter you came from and two scrambled values stay until that hour is over',
  'The database can take a day longer to delete them.',
  'For 30 days I keep the account number, the date, and a scrambled copy of the sign-in of the browser that asked.',
  'If you only switched off or emptied the record, I keep the number, the date and which of the two it was.',
  "Deleted data stays in the database's history for up to 7 days",
  'Visits and plays are also counted without your account',
  '13 months',
  'nothing is recorded without a yes',
  'Your data is never sold and never shared for ads',
  'What you watch is given to nobody else, unless the law forces me to give it to a court or an authority.',
  '"Do not sell or share" signals from your browser are honoured',
  'in the United States',
  'at least 30 days before it counts',
  'you can: see what your account keeps and take it with you',
  /correct it: .* delete it: .* complain, to me and to an authority/,
  // For when a title is for sale.
  'It goes to Stripe for the payment and to Amazon for the codes',
  'Who opened a payment page, paid, refunded or asked for a code is counted for a day, by account, address or '
    + "internet connection, under scrambled names and with Stripe's reference.",
  'It can have an activity record of its own, if that was switched on in its form. You see it and switch it off '
    + 'in that browser on your account, for as long as nobody signs in or out there.',
  'the order also keeps when, and from which account to which',
  'The files of a title you bought can stay in each browser you play it in, for the title to start at once.',
]);

test('privacy: a table names both cookies, what they hold and how long', () => {
  const [cookies] = main(pages.privacy).match(/<table>[\s\S]*?<\/table>/);
  const rows = cookies.match(/<tr>[\s\S]*?<\/tr>/g).map((row) => row.match(/<t[hd]>[\s\S]*?<\/t[hd]>/g).map(words));
  assert.deepEqual(rows[0], ['Cookie', 'What it holds', 'How long']);
  assert.deepEqual(rows.slice(1).map(([name]) => name.split(',')[0]), ['__session', COPIES.live.hintCookie]);
  assert.match(rows[1][2], /180 days .* two days at most/);
});

test('privacy: whoever gets data is named, and the right to object has a heading of its own', () => {
  const who = under('privacy', 'who-else-gets-it');
  for (const name of ['Google', 'Amazon', 'Stripe and Link', 'Other players']) assert.ok(who.includes(name), name);
  assert.match(under('privacy', 'you-can-object'), /You can object to everything that rests on an interest of mine/);
});

test('privacy: every kind of data says how long it is kept', () => {
  const KEPT = {
    'your-account': ['These are kept until you delete the account', 'when you sign out there'],
    'signing-in-with-google': ['for an hour at most', 'a day longer to delete them'],
    'the-activity-record': ['13 months for each entry'],
    'deleting-your-account': ['For 30 days I keep the account number', 'for up to 7 days', 'within 180 days'],
    'when-a-title-is-for-sale': ['for seven years after the year of the purchase', 'for a day if no payment comes'],
    pages: ['A visit is kept for two years'],
    games: ['These reports are kept for 400 days'],
    'playing-together': ['gone from my server within a day', 'stays with the reports for 400 days'],
    'internet-addresses': ['for a few months, against abuse', 'for 30 days'],
    'tips-and-mail': ['for seven years after the year of the tip', 'Amazon keeps a copy for a year'],
  };
  for (const [id, times] of Object.entries(KEPT)) {
    for (const time of times) assert.ok(under('privacy', id).includes(time), `${id}: ${time}`);
  }
});

test('privacy: one link each switches the counting off', () => {
  const links = [...main(pages.privacy).matchAll(/href="([^"]+#visits-off)"/g)].map(([, link]) => link);
  assert.deepEqual(links, [
    ...['csarko.sh', 'store.csarko.sh', 'apps.csarko.sh', 'donate.csarko.sh'].map((host) => `https://${host}/#visits-off`),
    ...['dayhike', 'portashford', 'ascentfromdarkness', 'downbelow', 'redhunt']
      .map((game) => `https://games.csarko.sh/${game}/?telemetry=off#visits-off`),
  ]);
});

says('refunds', [
  'You have 14 days, counted from the day your payment unlocks the title, until you start the paid part. Any reason '
    + 'will do',
  'while it is there, you can use it',
  'The paid part counts as started once you go into it for the first time, on any device. Paying alone does not',
  'If you live in another country than that, the country where you live counts',
  'Cancel this purchase and get your money back',
  'Confirm cancellation and refund',
  'until the end of the fifteenth day after the day your payment unlocked the title',
  'because the last day is a Saturday, a Sunday or a public holiday, the button stays that long too',
  'shows the date and the time, and I email you what you sent, with both',
  'The refund starts right away, and within 14 days at the latest.',
  'Sold through Link, a Stripe company. Your receipt comes from Link, and your card statement says LINK.COM* and '
    + 'csarko.sh.',
  // The law's own words: Annex I(B) of Directive 2011/83/EU.
  'Model withdrawal form (complete and return this form only if you wish to withdraw from the contract)',
  'I/We (*) hereby give notice that I/We (*) withdraw from my/our (*) contract of sale of the following goods (*)/for '
    + 'the provision of the following service (*), Ordered on (*)/received on (*), Name of consumer(s), Address of '
    + 'consumer(s), Signature of consumer(s) (only if this form is notified on paper), Date (*) Delete as appropriate.',
]);

test('the refund rule is said once for everybody, never without what a law may add to it, and names no place', () => {
  const RULE = [['terms', 'in-short'], ['terms', 'buying-a-title'], ['refunds', 'when-you-get-your-money-back']];
  for (const [name, id] of RULE) {
    const said = under(name, id);
    assert.match(said, /You have 14 days[^.]* until you start the paid part\./, `${name} ${id}`);
    assert.ok(said.includes('If the law where you live lets you change your mind even after you have started, you keep '
      + 'the full 14 days.'), `${name} ${id}`);
  }
  // Which countries those are is the button's to know: START_ENDS_REFUND in countries.mjs.
  for (const name of ['terms', 'refunds']) {
    const said = words(main(pages[name])).replace(/ Countries You can open an account if .*? Support /, ' ');
    assert.doesNotMatch(said, /\bEU\b|\bUK\b|Europe|United Kingdom|Canada|every other country|\d+ countries/, name);
  }
});

test('refunds: what is wrong with a title is put right after the start and after the 14 days too', () => {
  const said = under('refunds', 'when-something-is-wrong-with-a-title');
  assert.match(said, /also after you have started it and after the 14 days/);
  assert.match(said, /I repair it within 30 days of your message, or you get your money back\./);
  assert.match(said, /If somebody paid with your card or account without asking you/);
  assert.match(said, /within 60 days of paying you can also ask Link/i);
  assert.match(said, /rights? that the law of the place where you live gives you/);
  assert.match(under('terms', 'when-something-is-wrong-with-a-title'), /also after you have started it/);
});

test('nowhere is the 14-day right given up', () => {
  const GIVEN_UP = /waive|give up|forfeit|lose[sd]? (?:the|your|this|that) right|no refund|non-refundable/i;
  for (const name of NAMES) assert.doesNotMatch(read(name), GIVEN_UP, name);
});

test('none of the three has a phone number, a street address or a gap that was not filled', () => {
  for (const name of NAMES) {
    const said = read(name);
    assert.doesNotMatch(said, /\+?\d[\d ().-]{8,}\d/, name);
    assert.doesNotMatch(said, /\b\d+ (?:\w+ ){1,3}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|drive|suite)\b/i);
    assert.doesNotMatch(said, /\b[A-Z]{2} \d{5}\b|p\.? ?o\.? box/i, name);
    assert.doesNotMatch(said, /[{}\u2013\u2014]|undefined/, name);
  }
});

test('a link within the three leads to a heading that is there', () => {
  for (const name of NAMES) {
    for (const [, page, id] of main(pages[name]).matchAll(/href="(?:\/(terms|privacy|refunds))?#([\w-]+)"/g)) {
      assert.ok(pages[page ?? name].includes(` id="${id}"`), `${name}: #${id}`);
    }
  }
});

const dated = (date) => Object.fromEntries(NAMES.map((name) => (
  [name, texts[name].replace(/^\{date: .*\}$/m, `{date: ${date}}`)]
)));
const robots = (html) => html.includes('<meta name="robots" content="noindex" />');

test('a draft says so and is kept from search engines; a dated text says since when and can be found', () => {
  const [draft] = legalPages({ copy: copyOf('live'), theme, texts: dated('draft'), version: 'draft' });
  assert.match(words(main(draft.html)), /^Terms Draft, not in force yet\./);
  assert.match(draft.html, / data-draft>/);
  assert.ok(robots(draft.html));
  for (const copy of Object.values(COPIES)) {
    for (const { name, html } of legalPages({ copy, theme, texts: dated('2027-01-04'), version: '2027-01-04' })) {
      assert.match(main(html), /In force since <time datetime="2027-01-04">January 4, 2027<\/time>\./, name);
      assert.doesNotMatch(html, / data-draft/);
      assert.equal(robots(html), copy.name === 'test', `${copy.name} ${name}`);
    }
  }
});

test('the version that people agree to is the date in the terms', () => {
  assert.equal(/^\{date: (.*)\}$/m.exec(texts.terms)[1], TERMS_VERSION);
  const make = (version, date) => () => legalPages({ copy: copyOf('live'), theme, texts: dated(date), version });
  assert.throws(make('2027-01-04', '2027-01-05'), /TERMS_VERSION/);
  assert.throws(make('2027-01-04', 'soon'), /terms\.md/);
  assert.throws(make('2027-02-31', '2027-02-31'), /terms\.md/);
});

// What the refunds page says of the other pages. The text is the owner's to change.
test('refunds: the button that step 3 names is the one on the refund screen', async () => {
  const home = await readFile(new URL('../pages/home.mjs', import.meta.url), 'utf8');
  const [, button] = /id="refund-now" type="button">([^<]+)</.exec(home);
  assert.ok(read('refunds').includes(`Press ${button}`), button);
});
test('refunds: what the buy page is said to say before paying, it says', async () => {
  const buy = await readFile(new URL('../pages/buy.mjs', import.meta.url), 'utf8');
  assert.ok(!read('refunds').includes('The page where you buy says this too') || buy.includes('Paying alone does not'));
});
