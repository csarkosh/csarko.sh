// client/purchases.js in a real browser: what / lists of what was paid for, the refund button and its two screens,
// and all that a browser which has only paid finds there. The payments are made with calls, against the stand-in
// for Stripe; the page is what is tested.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORM, createBrowser, signIn } from '../helpers.mjs';
import { giftId, giftRow } from '../../src/orders.mjs';
import {
  TRIP, at, bodies, folder, later, lookAgain, member, open, origin, pressDelete, running, says, shown, stored, until, visible,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const DAY = 24 * 60 * 60 * 1000;
const CANCEL = 'Cancel this purchase and get your money back';
const ABROAD = { language: 'en-DE', zone: 'Europe/Berlin' };
// SHOTS=1 writes pictures of each state for a look by eye.
const SHOTS = process.env.SHOTS
  ? fileURLToPath(new URL('../../../docs/superpowers/sdd/2026-12-24-accounts-3-buying/shots/', import.meta.url)) : null;

let stripe;
beforeEach(async () => {
  stripe = running().fakes.stripe;
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false, delay: 10_000, refundStatus: 'succeeded' });
  for (const name of ['orders', 'typed', 'moved', 'kept', 'notices', 'days', 'switches', 'counts', 'mails']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
});

const browser = () => createBrowser(origin());
// The day of a date, as the page writes it for a reader in the zone that the tests' tabs are in. The service's clock
// runs ahead of this one in these tests.
const dayOf = (date, timeZone = 'America/New_York') => new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone })
  .format(date);
const paidOn = async (id) => dayOf((await get(id)).paidAt);

async function paid(id, country = 'US') {
  stripe.pay(id, { country });
  await stripe.send('checkout.session.completed', id);
  return id;
}

async function checkout(who, body) {
  const answer = await who.call('/api/checkout', body);
  assert.equal(answer.status, 200, answer.text);
  return answer.body.id;
}

const typed = (who, address = 'sam@example.com', { title = 'noisefloor', country = 'US' } = {}) => checkout(who, {
  title, address, form: { ...FORM, country, record: false }, keep: false,
});

/** A browser that has only paid. */
async function buyer(address, how = {}) {
  const who = browser();
  who.order = await paid(await typed(who, address, how), how.country);
  return who;
}

/** Somebody signed in who has bought `titles`. */
async function owner(titles = ['noisefloor'], { country = 'US', person = 'Ada' } = {}) {
  const who = await member(person);
  who.orders = [];
  for (const title of titles) {
    who.orders.push(await paid(await checkout(who, { title, number: who.number }), country));
  }
  return who;
}

const get = (id) => running().store.get('orders', id);
const change = async (id, changes) => running().store.set('orders', id, { ...await get(id), ...changes });
const words = async (tab, selector) => (await tab.text(selector)).replace(/\s+/g, ' ').trim();
/** The words that can be seen in each entry of a list. */
const entries = (tab, list = 'bought-list') => at(tab, `[...document.querySelectorAll('#${list} .purchase')]
  .map((each) => each.innerText.replace(/\\s+/g, ' ').trim())`);
const buttons = (tab, list = 'bought-list') => at(tab, `[...document.querySelectorAll('#${list} .purchase')]
  .map((each) => [...each.querySelectorAll('button, a')].filter((one) => one.checkVisibility())
    .map((one) => one.textContent))`);
/** The page scrolls to a field smoothly: a press while it moves would land elsewhere. */
const still = (tab) => tab.wait(`new Promise((done) => {
  let last = -1;
  const look = () => (scrollY === last ? done(true) : (last = scrollY, setTimeout(look, 100)));
  look();
})`);
const press = (tab, part, list = 'bought-list') => tab.click(`#${list} [data-part="${part}"]:not([hidden])`);
const fetched = (tab) => at(tab,
  "performance.getEntriesByType('resource').some((each) => each.name.endsWith('/client/purchases.js'))");

async function profile(as, options = {}) {
  const tab = await open('/', { as, ...options });
  await shown(tab, 'account');
  return tab;
}

test('an account with nothing to list reads that there is nothing, and purchases.js never comes', LIMIT, async () => {
  const tab = await profile(await member());
  await visible(tab, '#no-purchases');
  assert.equal(await fetched(tab), false);
});

test('an owned title has one button, Play, at the right of its row, that opens the title; paid shows what the '
  + 'buyer was charged, in that currency', LIMIT, async () => {
  const ada = await owner();
  const tab = await profile(ada);
  assert.equal(await fetched(tab), true);
  await visible(tab, '#no-purchases', false);
  assert.deepEqual(await buttons(tab), [['Play', CANCEL]]);
  const links = await at(tab, "[...document.querySelectorAll('#bought-list a.btn')].map((each) => each.href)");
  assert.deepEqual(links.map((each) => new URL(each).pathname + new URL(each).search), ['/noisefloor/']);
  assert.equal(await at(tab, `(() => { const edge = (of) => Math.round(document.querySelector(of).getBoundingClientRect().right);
    return edge('#bought-list a.btn') - edge('#bought-list'); })()`), 0);
  assert.match((await entries(tab))[0], /Noise Floor \$2\.99, paid on /);

  const abroad = await profile(ada, ABROAD);
  assert.match((await entries(abroad))[0], / US\$2\.99, paid on /);
  await change(ada.orders[0], { shown: { amount: 279, currency: 'eur' } });
  await lookAgain(abroad);
  await until(async () => /€2\.79, paid on /.test((await entries(abroad))[0]));
});

test('two payments for one title are two entries, each with its own button', LIMIT, async () => {
  const cleo = await owner(['noisefloor'], { person: 'Cleo' });
  await buyer('cleo@gmail.com');
  const tab = await profile(cleo);
  assert.deepEqual((await buttons(tab)).map((each) => each.includes(CANCEL)), [true, true]);
});

test('the button is there exactly while the time runs or the buyer\'s own refund has failed; beside it in the US '
  + 'that the 14 days end early at the start, in Germany only when they began', LIMIT, async () => {
  const ada = await owner();
  const tab = await profile(ada);
  const began = `Your 14 days began on ${await paidOn(ada.orders[0])}.`;
  assert.ok((await entries(tab))[0].includes(`${began} They end early when you start the paid part.`));

  const kim = await owner(['noisefloor'], { person: 'Cleo', country: 'DE' });
  const german = await profile(kim);
  assert.ok((await entries(german))[0].includes(`Your 14 days began on ${await paidOn(kim.orders[0])}.`));
  assert.doesNotMatch((await entries(german))[0], /end early|Germany|country/);

  // The time is up: no button, and nothing about the days.
  await change(ada.orders[0], { paidAt: new Date(Date.now() - 40 * DAY) });
  const late = await profile(ada);
  assert.deepEqual(await buttons(late), [['Play']]);
  assert.doesNotMatch((await entries(late))[0], /14 days|started/);

  await change(ada.orders[0], { refund: 'failed', withdrawnAt: new Date() });
  const failed = await profile(ada);
  assert.ok((await entries(failed))[0]
    .includes('The refund did not go through. The title is open again, and we have been told.'));
  assert.ok((await buttons(failed))[0].includes(CANCEL));
});

test('started, US: no button, and the date with a link to /refunds; Germany: the button stays', LIMIT, async () => {
  const ada = await owner();
  const startedAt = new Date();
  await change(ada.orders[0], { startedAt });
  const tab = await profile(ada);
  assert.deepEqual(await buttons(tab), [['Play', 'Is something wrong with it?']]);
  assert.ok((await entries(tab))[0].includes(`You started the paid part on ${dayOf(startedAt)}. Is something wrong with it?`));
  assert.equal(await at(tab, "document.querySelector('#bought-list [data-part=started] a').getAttribute('href')"),
    '/refunds#when-something-is-wrong-with-a-title');

  const kim = await owner(['noisefloor'], { person: 'Cleo', country: 'DE' });
  await change(kim.orders[0], { startedAt: new Date() });
  const german = await profile(kim);
  assert.deepEqual(await buttons(german), [['Play', CANCEL]]);
  assert.doesNotMatch((await entries(german))[0], /You started/);
});

test('the next screen says that the paid part locks again and where the confirmation goes; "Confirm cancellation and '
  + 'refund", then the date and time in the reader\'s zone; the entry then says only that it was cancelled', LIMIT,
async () => {
  const ada = await owner();
  const tab = await profile(ada);
  await press(tab, 'cancel');
  await shown(tab, 'refund');
  const said = await words(tab, '[data-view="refund"]');
  assert.match(said, /The paid part locks again\. The whole price goes back to the card or account you paid with\./);
  assert.doesNotMatch(said, /stays open/);
  assert.match(said, /A confirmation goes to \S+@\S+\./);
  assert.equal(await words(tab, '#refund-now'), 'Confirm cancellation and refund');
  assert.equal(await at(tab, "document.querySelectorAll('[data-view=refund] input, [data-view=refund] select, "
    + "[data-view=refund] textarea').length"), 0);
  // Looking at the page again leaves the screen as it is.
  await lookAgain(tab);
  await shown(tab, 'refund');
  await tab.click('#refund-now');
  await shown(tab, 'refunded');
  assert.match(await words(tab, '[data-view="refunded"] p'),
    /^We received this on \w+ \d+, \d{4} at \d{1,2}:\d\d [AP]M\.$/);
  assert.deepEqual(bodies(tab, '/api/refund'), [{ order: ada.orders[0] }]);
  await tab.click('#refunded-back');
  await shown(tab, 'account');
  assert.deepEqual(await buttons(tab), [[]]);
  assert.match((await entries(tab))[0], /You cancelled this purchase on /);
  assert.doesNotMatch((await entries(tab))[0], /refunded|Locked/);
});

test('where another payment for the title still opens it, the next screen says that the title stays open', LIMIT,
  async () => {
    const cleo = await owner(['noisefloor'], { person: 'Cleo' });
    await buyer('cleo@gmail.com');
    const tab = await profile(cleo);
    await press(tab, 'cancel');
    await shown(tab, 'refund');
    assert.match(await words(tab, '[data-view="refund"]'), /The title stays open: another payment for it is still there\. The whole price goes back/);
    assert.doesNotMatch(await words(tab, '[data-view="refund"]'), /locks again/);
  });

test('every day on the page is the reader\'s own', LIMIT, async () => {
  const ada = await owner();
  await change(ada.orders[0], { startedAt: new Date('2026-12-20T23:30:00Z') });
  for (const [zone, day] of [['Pacific/Kiritimati', 'December 21, 2026'], ['Pacific/Pago_Pago', 'December 20, 2026']]) {
    const tab = await profile(ada, { zone });
    assert.ok((await entries(tab))[0].includes(`You started the paid part on ${day}.`), zone);
  }
});

test('a page left open while the paid part is started elsewhere: the press shows that it was started, and nothing '
  + 'is locked', LIMIT, async () => {
  const ada = await owner();
  const tab = await profile(ada);
  await change(ada.orders[0], { startedAt: new Date() });
  await press(tab, 'cancel');
  await shown(tab, 'refund');
  await tab.click('#refund-now');
  await shown(tab, 'account');
  assert.match((await entries(tab))[0], /You started the paid part on /);
  assert.equal((await get(ada.orders[0])).state, 'owned');
});

test('a payment on its way says that the bank is still working on it and has no button but Change the email address', LIMIT, async () => {
  const sam = browser();
  const id = await typed(sam);
  stripe.payLater(id);
  await stripe.send('checkout.session.completed', id);
  const tab = await open('/', { as: sam });
  await shown(tab, 'paid');
  assert.match((await entries(tab, 'paid-list'))[0],
    /Your bank is still working on it\. This opens by itself once it is paid\./);
  assert.deepEqual(await buttons(tab, 'paid-list'), [['Change the email address']]);
});

test('a browser that only paid sees what it paid for, with its address, "Change the email address" and "Send me a code" '
  + 'beside it, the account number, and nothing of an account', LIMIT, async () => {
  const sam = await buyer('sam@example.com');
  const tab = await open('/', { as: sam });
  await shown(tab, 'paid');
  const [entry] = await entries(tab, 'paid-list');
  assert.match(entry, /Bought with sam@example\.com Account number, for support \w{4}-\w{4}-\w{4}-\w{4} /);
  assert.deepEqual(await buttons(tab, 'paid-list'),
    [['Play', 'Change the email address', 'Send me a code', CANCEL]]);
  assert.equal(await at(tab, `document.querySelector('#paid-list [data-part="change"]')
    .closest('[data-part="bought-with"]') !== null`), true);
  for (const gone of ['#country', '#delete', '#everywhere', '#email']) await visible(tab, gone, false);

  await press(tab, 'change', 'paid-list');
  await visible(tab, '#paid-list [data-part="change-form"]');
  await tab.eval("document.querySelector('#paid-list input[type=email]').value = 'kim@example.com'");
  await tab.click('#paid-list [data-part="change-form"] button');
  await until(async () => (await entries(tab, 'paid-list'))[0].includes('Bought with kim@example.com'));

  await press(tab, 'send-code', 'paid-list');
  await visible(tab, '#code-block');
  assert.equal(await words(tab, '#code-address'), 'kim@example.com');
});

test('a browser that only paid switches its own record, which deletes what was recorded; saves a file with that '
  + 'record and nothing else, without signing in again', LIMIT, async () => {
  const sam = await buyer('sam@example.com');
  const tab = await open('/', { as: sam });
  await shown(tab, 'paid');
  await tab.click('#own-record');
  await says(tab, 'own-says', 'on');
  await tab.click('#own-download');
  await says(tab, 'own-out-says', 'downloaded');
  mkdirSync(folder, { recursive: true });
  const into = mkdtempSync(path.join(folder, 'downloads-'));
  await tab.downloads(into);
  await tab.click('#own-download');
  const file = path.join(into, 'csarko-sh-account.json');
  await until(() => existsSync(file));
  // A press is worked on one at a time: the next waits for this one to be done.
  await tab.wait("!document.querySelector('#own-download').hasAttribute('aria-disabled')");
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), ['record', 'recordAt', 'activity']);
  await tab.click('#own-forget');
  await says(tab, 'own-says', 'forgotten');
  await tab.click('#own-record');
  await says(tab, 'own-says', 'off');
});

test('signing out with an address that nobody has signed in with yet asks first, with the change of it and Sign out',
  LIMIT, async () => {
    const sam = await buyer('sam@example.com');
    const tab = await open('/', { as: sam });
    await shown(tab, 'paid');
    await tab.click('#own-out');
    await visible(tab, '#unconfirmed');
    assert.equal(await words(tab, '#unconfirmed p'),
      'You get back in with a code we send to sam@example.com. Is that address right?');
    await tab.click('#unconfirmed-change');
    await visible(tab, '#paid-list [data-part="change-form"]');
    await visible(tab, '#unconfirmed', false);
    await still(tab);
    await tab.click('#own-out');
    await tab.click('#unconfirmed-out');
    await shown(tab, 'out');
    assert.equal(await at(tab, "document.querySelectorAll('.purchase').length"), 0);
  });

test('signed in on another account, what this browser paid for is listed apart with its address; somebody signed '
  + 'in elsewhere reads that a browser keeps a record and can delete it', LIMIT, async () => {
  const ada = await member('Ada');
  const cleo = await member('Cleo');
  const sam = await buyer('cleo@gmail.com');
  await signIn(sam, { person: 'Ada' });
  const tab = await profile(sam);
  assert.equal(await at(tab, "document.querySelectorAll('#bought-list .purchase').length"), 0);
  await visible(tab, '#elsewhere');
  assert.match((await entries(tab, 'elsewhere-list'))[0], /Bought with cleo@gmail\.com/);
  assert.ok(ada);

  const first = await profile(cleo);
  await visible(first, '#browsers', false);
  const [row] = await stored.rows('typed');
  await running().store.set('activity', 'kept-by-browser', {
    person: row.own, title: 'noisefloor', kind: 'open', chapter: null, minutes: 0, device: 'computer',
    system: 'macOS', browser: 'Chrome', at: new Date(), endsAt: new Date(Date.now() + DAY),
  });
  const again = await profile(cleo);
  await visible(again, '#browsers');
  await visible(again, '#not-in-file');
  assert.equal(await words(again, '#not-in-file'),
    'The record that a browser keeps for a payment is not in the download.');
  await again.click('#forget-browsers');
  await says(again, 'record-says', 'forgotten');
  await visible(again, '#browsers', false);
  await visible(again, '#not-in-file', false);
  assert.equal((await stored.rows('activity')).filter((each) => each.person === row.own).length, 0);
});

test('deleting offers the refund first while the time runs, says that purchases go, and links to Stripe\'s and '
  + 'Link\'s own record', LIMIT, async () => {
  const ada = await owner();
  const tab = await profile(ada);
  await tab.click('#delete');
  await visible(tab, '#refund-first');
  const said = await words(tab, '[data-panel="delete"]');
  assert.match(said, /Your purchases go with the account/);
  assert.equal(await at(tab, "document.querySelector('[data-panel=delete] a').href"), 'https://link.com/privacy');

  await change(ada.orders[0], { paidAt: new Date(Date.now() - 40 * DAY) });
  const late = await profile(ada);
  await late.click('#delete');
  await visible(late, '[data-panel="delete"]');
  await visible(late, '#refund-first', false);
});

test('pressed again after a refund that failed, the next screen promises no confirmation, because none is sent', LIMIT,
  async () => {
    const ada = await owner();
    await change(ada.orders[0], { refund: 'failed', withdrawnAt: new Date() });
    const tab = await profile(ada);
    await press(tab, 'cancel');
    await shown(tab, 'refund');
    assert.doesNotMatch(await words(tab, '[data-view="refund"]'), /confirmation/);
  });

test('after a change of the address the account number is that of the new address', LIMIT, async () => {
  const sam = await buyer('sam@example.com');
  const tab = await open('/', { as: sam });
  await shown(tab, 'paid');
  const number = () => words(tab, '#paid-list [data-part="number"]');
  const before = await number();
  await press(tab, 'change', 'paid-list');
  await tab.eval("document.querySelector('#paid-list input[type=email]').value = 'kim@example.com'");
  await tab.click('#paid-list [data-part="change-form"] button');
  await until(async () => (await entries(tab, 'paid-list'))[0].includes('Bought with kim@example.com'));
  await until(async () => await number() === (await get(sam.order)).person);
  assert.notEqual(await number(), before);
});

if (SHOTS) {
  test('pictures', { timeout: 600_000 }, async () => {
    mkdirSync(SHOTS, { recursive: true });
    for (const dark of [false, true]) {
      for (const width of [390, 1280]) {
        for (const { id } of await stored.rows('orders')) await running().store.remove('orders', id);
        for (const { id } of await stored.rows('typed')) await running().store.remove('typed', id);
        later(3_600_000);
        const name = (state) => path.join(SHOTS, `${state}-${width}-${dark ? 'dark' : 'light'}.png`);
        const look = { dark, width, height: 900 };
        const ada = await member('Cleo');
        await (await profile(ada, look)).shot(name('profile-none'));
        const { number } = ada;
        const add = async (title) => paid(await checkout(ada, { title, number }));
        await add('noisefloor');
        await (await profile(ada, look)).shot(name('profile-one'));
        const second = await add('sample');
        const again = (title) => buyer('cleo@gmail.com', { title }).then((who) => who.order);
        const third = await again('noisefloor');
        // By the service's own clock, which runs ahead here: nothing happens to a purchase before it was made.
        const after = async (id) => new Date((await get(id)).paidAt.getTime() + 60_000);
        const failed = await again('sample');
        await change(failed, { refund: 'failed', withdrawnAt: await after(failed) });
        await change(second, { startedAt: await after(second) });
        await change(third, { state: 'refunded', refund: 'done', withdrawnAt: await after(third) });
        const tab = await profile(ada, look);
        await tab.shot(name('profile-four'));
        await press(tab, 'cancel');
        await shown(tab, 'refund');
        await tab.shot(name('confirm'));
        await tab.click('#refund-now');
        await shown(tab, 'refunded');
        await tab.shot(name('done'));
        const sam = await buyer('sam@example.com');
        const only = await open('/', { as: sam, ...look });
        await shown(only, 'paid');
        await only.shot(name('paid-browser'));
      }
    }
  });
}

test('signing out, signing out everywhere and deleting ask first where a purchase of this browser is reached only by '
  + 'a code to an address that nobody has signed in with', LIMIT, async () => {
  await member('Ada');
  const sam = await buyer('sam@example.com');
  await signIn(sam, { person: 'Ada' });
  const signedIn = async () => (await sam.call('/api/me', {})).status;
  const tab = await profile(sam);
  const question = () => words(tab, '#ending-unconfirmed p');

  await tab.click('#out');
  await visible(tab, '#ending-unconfirmed');
  assert.equal(await question(), 'Bought in this browser with sam@example.com. You get back to it with a code we '
    + 'send to that address. Is that address right?');
  assert.equal(await words(tab, '#ending-go'), 'It\'s right, sign out');
  await tab.click('#ending-change');
  await visible(tab, '#elsewhere-list [data-part="change-form"]');
  await visible(tab, '#ending-unconfirmed', false);
  await still(tab);

  await tab.click('#everywhere');
  await visible(tab, '#ending-unconfirmed');
  assert.equal(await words(tab, '#ending-go'), 'It\'s right, sign out everywhere');
  await tab.click('#ending-change');
  await visible(tab, '#ending-unconfirmed', false);
  await still(tab);

  await tab.click('#delete');
  await visible(tab, '#ending-unconfirmed', false);
  await pressDelete(tab);
  await visible(tab, '#ending-unconfirmed');
  assert.equal(await words(tab, '#ending-go'), 'It\'s right, delete my account');
  await tab.click('#keep-account');
  await visible(tab, '#ending-unconfirmed', false);
  assert.equal(await signedIn(), 200);
  assert.equal(tab.calls.filter((call) => ['/api/signout', '/api/delete'].includes(call.path)).length, 0);

  await tab.click('#delete');
  await pressDelete(tab);
  await visible(tab, '#ending-unconfirmed');
  await tab.wait("!document.querySelector('#ending-go').matches('[data-held]')");
  await tab.click('#ending-go');
  await shown(tab, 'deleted');
});

test('once the question about the address is answered, "Sign out" signs out', LIMIT, async () => {
  await member('Ada');
  const sam = await buyer('sam@example.com');
  await signIn(sam, { person: 'Ada' });
  const tab = await profile(sam);
  await tab.click('#out');
  await visible(tab, '#ending-go');
  await tab.click('#ending-go');
  await shown(tab, 'out');
});

test('signing out takes away the typed form, the code on its way and the accounts that signed in here', LIMIT,
  async () => {
    const tab = await profile(await member('Ada'));
    const prefix = TRIP.replace(/trip$/, '');
    const kept = () => at(tab, `['form', 'code'].map((name) => sessionStorage.getItem('${prefix}' + name))
      .concat(localStorage.getItem('${prefix}seen'))`);
    await tab.eval(`(() => {
      sessionStorage.setItem('${prefix}form', '{"address":"sam@example.com"}');
      sessionStorage.setItem('${prefix}code', '{"address":"sam@example.com"}');
      localStorage.setItem('${prefix}seen', '["AB12-CD34"]');
    })()`);
    assert.ok((await kept()).every(Boolean));
    await tab.click('#out');
    await shown(tab, 'out');
    assert.deepEqual(await kept(), [null, null, null]);
  });

test('on the first page "Send me a code" leaves the keyboard in the field for the code; its "Change the address" '
  + 'opens the change of that purchase, and a saved address is said so', LIMIT, async () => {
  const sam = await buyer('sam@example.com');
  const tab = await open('/', { as: sam });
  await shown(tab, 'paid');
  const part = (name) => `#paid-list [data-part="${name}"]`;
  await tab.click(part('send-code'));
  await visible(tab, '#code-form');
  await tab.wait("document.activeElement.id === 'code'");
  // The page scrolls to the field smoothly: a press while it moves would land elsewhere.
  await tab.wait(`new Promise((done) => {
    let last = -1;
    const look = () => (scrollY === last ? done(true) : (last = scrollY, setTimeout(look, 100)));
    look();
  })`);
  await tab.click('#code-change');
  await visible(tab, part('change-form'));
  await tab.wait("document.activeElement.dataset.part === 'new-address'");
  await tab.eval(`document.querySelector('${part('new-address')}').value = 'kim@example.com'`);
  await tab.click(`${part('change-form')} button`);
  await tab.wait(`document.querySelector('${part('address')}').textContent === 'kim@example.com'`);
  await visible(tab, '#paid-list [data-say="saved"]');
  assert.equal((await tab.text('#paid-list [data-say="saved"]')).trim(), 'Saved.');
  await tab.wait("document.activeElement.dataset.part === 'change'");
  // Sign out asks about the address first, and the question is where the keyboard is.
  await tab.click('#own-out');
  await visible(tab, '#unconfirmed');
  await tab.wait("document.activeElement.id === 'unconfirmed-change'");
  assert.equal(await at(tab, "document.querySelector('#unconfirmed').role"), 'group');
});

test('an entry that is not open says what happened to it: refunded, taken back by the bank, a sale not taken, or a '
  + 'bank payment not made', LIMIT, async () => {
  const ada = await owner();
  for (const [changes, sentence] of [
    [{ state: 'refunded', refund: 'done' }, 'This purchase was refunded.'],
    [{ state: 'disputed' }, 'The bank took this payment back. Write to support@csarko.sh.'],
    [{ state: 'refunded', refund: 'done', refundBy: 'service' }, 'This sale was not taken. Your money goes back to you.'],
  ]) {
    const before = await get(ada.orders[0]);
    await change(ada.orders[0], changes);
    const tab = await profile(ada);
    assert.equal((await entries(tab))[0], `Noise Floor $2.99, paid on ${dayOf(before.paidAt)} ${sentence}`);
    await change(ada.orders[0], before);
  }

  const cleo = await member('Cleo');
  const id = await checkout(cleo, { title: 'noisefloor', number: cleo.number });
  stripe.payLater(id);
  await stripe.send('checkout.session.completed', id);
  stripe.fail(id);
  await stripe.send('checkout.session.async_payment_failed', id);
  assert.equal((await entries(await profile(cleo)))[0],
    'Noise Floor $2.99 The bank did not make this payment. Nothing was charged.');
});

/** What can be pressed in the group of `selector`. */
const pressable = (tab, selector) => at(tab, `[...document.querySelector('${selector}').closest('.group')
  .querySelectorAll('button')].filter((each) => each.checkVisibility()).map((each) => each.innerText)`);
/** The buttons of a question whose words stand on more than one line. */
const broken = (tab, selector) => at(tab, `[...document.querySelectorAll('${selector} button')].filter((each) => {
  const range = document.createRange();
  range.selectNodeContents(each);
  return range.getClientRects().length > 1;
}).map((each) => each.innerText)`);
const gapAbove = (tab, selector) => at(tab, `{ const node = document.querySelector('${selector}');
  const above = [...node.parentElement.children].slice(0, [...node.parentElement.children].indexOf(node))
    .filter((each) => each.checkVisibility()).at(-1);
  const top = above ? above.getBoundingClientRect().bottom : node.parentElement.getBoundingClientRect().top;
  return node.getBoundingClientRect().top - top; }`);

test('while the question before signing out stands, with room above it, only its own buttons are there, each on one '
  + 'line at 390 px', LIMIT, async () => {
  const sam = await buyer('sam@example.com');
  const tab = await open('/', { as: sam });
  await shown(tab, 'paid');
  await tab.resize(390, 844);
  await tab.click('#own-out');
  await visible(tab, '#unconfirmed');
  assert.deepEqual(await pressable(tab, '#unconfirmed'), ['Change the address', 'It\'s right, sign out']);
  assert.ok(await gapAbove(tab, '#unconfirmed') >= 20);
  assert.deepEqual(await broken(tab, '#unconfirmed'), []);
  await tab.click('#unconfirmed-change');
  await visible(tab, '#own-out');
  await still(tab);

  await member('Ada');
  const other = await buyer('kim@example.com');
  await signIn(other, { person: 'Ada' });
  const signed = await profile(other);
  for (const [button, words, width] of [['#out', 'It\'s right, sign out', 390],
    ['#everywhere', 'It\'s right, sign out everywhere', 320], ['#delete', 'It\'s right, delete my account', 320]]) {
    await signed.resize(width, 844);
    await signed.click(button);
    if (button === '#delete') await pressDelete(signed);
    await visible(signed, '#ending-unconfirmed');
    const own = button === '#delete' ? ['Keep my account', 'Change the address', words]
      : ['Change the address', words];
    assert.deepEqual(await pressable(signed, '#ending-unconfirmed'), own, button);
    assert.ok(await gapAbove(signed, '#ending-unconfirmed') >= 20, button);
    assert.deepEqual(await broken(signed, '#ending-unconfirmed'), [], button);
    await signed.click('#ending-change');
    await visible(signed, '#out');
    await still(signed);
  }
});

test('"Nothing here yet" is not shown where a purchase stands under "Paid for in this browser, on another account"',
  LIMIT, async () => {
    await member('Ada');
    const sam = await buyer('sam@example.com');
    await signIn(sam, { person: 'Ada' });
    const tab = await profile(sam);
    await visible(tab, '#elsewhere-list .purchase');
    await visible(tab, '#no-purchases', false);
  });

test('every line that says what happened to an entry has one look, and "Is something wrong with it?" stays in one '
  + 'piece', LIMIT, async () => {
  const tab = await profile(await owner());
  const looks = await at(tab, `['refunded', 'disputed', 'too-many', 'unpaid', 'processing', 'failed', 'cancelled',
    'started'].map((part) => document.querySelector('#bought-list [data-part="' + part + '"]').className)`);
  assert.deepEqual(looks, Array(8).fill('fine'));
  assert.equal(await at(tab, `getComputedStyle(document.querySelector('#bought-list [data-part="started"] a')).whiteSpace`),
    'nowrap');
});

test('a title that was given stands in a row like a purchase, with its day and no price, and a free one in none', LIMIT, async () => {
  const ada = await owner();
  for (const [title, name] of [['redhunt'], ['deadstorage'], ['next-game', 'Next Game']]) {
    const row = giftRow({ person: ada.number, title, name, at: new Date() });
    await running().store.set('orders', giftId(title, ada.number), row);
  }
  const tab = await profile(ada, { width: 460 });
  await fetched(tab);
  const said = await entries(tab);
  assert.equal(said.length, 3);
  for (const each of said.filter((text) => !text.startsWith('Noise Floor'))) {
    assert.match(each, /^(Next Game|Dead Storage) \w+ \d+, \d{4} (Play|Not out yet\.)$/);
  }
  const heights = await at(tab, `[...document.querySelectorAll('#bought-list .purchase')]
    .filter((each) => !each.textContent.includes('$')).map((each) => each.querySelector('.title-row').offsetHeight)`);
  assert.ok(heights.length === 2 && heights.every((height) => height <= 48), String(heights));
  // What opens a title stands at the right of its row, in every row, on the narrowest phone as well.
  for (const lang of ['en-US', 'de-DE', 'ru-RU']) {
    const narrow = await profile(ada, { width: 320, language: lang });
    const rows = await at(narrow, `[...document.querySelectorAll('#bought-list .title-row')].map((row) => {
      const [cover, words, ...rest] = [...row.children].filter((each) => !each.hidden).map((each) => each.getBoundingClientRect());
      const edge = row.getBoundingClientRect().right;
      return cover.width === 44 && cover.height === 44 && cover.right <= words.left && rest.length === 1 && Math.abs(rest[0].right - edge) < 1 && rest[0].left >= words.right && rest[0].top < words.bottom;
    })`);
    assert.deepEqual(rows, [true, true, true], lang);
    // A title has its own picture, and one that nobody has listed yet a plain tile.
    assert.deepEqual(await at(narrow, `[...document.querySelectorAll('#bought-list .purchase')].map((each) => [each.dataset.title,
      /\\/assets\\/cover-([a-z]+)\\./.exec(getComputedStyle(each.querySelector('.cover')).backgroundImage)?.[1] ?? null]).sort()`),
    [['deadstorage', 'deadstorage'], ['next-game', null], ['noisefloor', 'noisefloor']]);
  }
});
