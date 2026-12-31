// The buy page and "It's yours" in a real browser, against the stand-ins for Google and Stripe.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import {
  TRIP, at, bodies, choose, give, later, member, nth, onPath, open, origin, refused, running, says, settled, shown,
  lookAgain, onHold, stays, stored, tabsOf, until, visible, watch,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const BUY = '/buy/noisefloor?chapter=live';
const DAY = 24 * 60 * 60 * 1000;
const REFUND = 'You have 14 days to get your money back, until you start the paid part. If your law gives you longer, you '
  + 'have that too. How refunds work';
const SOLD = 'Sold through Link, a Stripe company. Your receipt comes from Link, and your card statement says '
  + 'LINK.COM* and csarko.sh.';
const LICENCE = 'You are buying a licence to play this in your browser for as long as it is online, not a copy to '
  + 'keep. The licence';
const HASNT = "This account hasn't bought Noise Floor. Did you pay with another email address? Use that one.";
const NEW_ACCOUNT = 'This makes a new account. Bought something here before with an email address? Go back and use that '
  + 'one.';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  + 'Mobile/15E148 Instagram 300.0';
// The waits between two looks at a payment, taken short.
const QUICK = `{ const later = window.setTimeout.bind(window);
  window.setTimeout = (run, wait, ...rest) => later(run, [2000, 4000, 8000, 15000].includes(wait) ? 40 : wait, ...rest); }`;
const NO_LOCAL = `Object.defineProperty(window, 'localStorage', {
  configurable: true, get() { throw new DOMException('Access is denied.', 'SecurityError'); },
});`;

let stripe;
beforeEach(async () => {
  stripe = running().fakes.stripe;
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: true, delay: 10_000 });
  for (const name of ['orders', 'kept', 'days', 'switches']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
});

const ready = (tab) => tab.wait(`location.pathname.startsWith('/buy/')
  && document.querySelector('#buttons')?.dataset.ready !== undefined && document.querySelector('#loading').hidden`);
const text = (tab, selector) => tab.text(selector);
const seen = (tab, selector) => visible(tab, selector, true);
const gone = (tab, selector) => visible(tab, selector, false);

/** Presses a button on the stand-in for Stripe. */
async function press(tab, label = 'Pay') {
  await tab.wait("location.hostname === 'checkout.csarko.localhost' && document.readyState === 'complete'");
  await tab.eval(`[...document.querySelectorAll('button')].find((each) => each.textContent === '${label}').id = 'them'`);
  await tab.click('#them');
}

/** A sign-in through the buy page as somebody who has an account: the browser is then noted. */
async function returning(person = 'Ada', options = {}) {
  await member(person, { keep: true });
  const tab = await open(BUY, options);
  await ready(tab);
  await tab.click('#google');
  await choose(tab, person);
  await ready(tab);
  return tab;
}

async function payFrom(tab, label) {
  await tab.click('#pay');
  await press(tab, label);
}

test('the page in full, without scripts: every line above, and the licence line and then the refund line right above '
  + 'the buttons', LIMIT, async () => {
  const tab = await open('/buy/noisefloor', { scripts: false });
  await tab.eval("document.querySelectorAll('noscript').forEach((each) => each.remove())");
  const parts = await at(tab, `[...document.querySelector('main').children]
    .filter((each) => each.checkVisibility() && each.id !== 'stuck' && each.innerText.trim())
    .map((each) => each.id === 'buttons' ? 'BUTTONS' : each.innerText.replace(/\\s+/g, ' ').trim())`);
  assert.deepEqual(parts, [
    'Noise Floor',
    'The rest of Noise Floor: six more chapters, about 20 minutes.',
    'US$2.99, one time. Tax is included. The payment page may show it in your currency.',
    'Runs in your browser, on any computer or phone that played the free part.',
    'Horror, with flashing lights and loud sounds.',
    SOLD,
    LICENCE,
    REFUND,
    'BUTTONS',
    'Not now, back to the game',
  ]);
  assert.equal(await text(tab, '#buttons'), 'Continue with Google\nKeep me signed in\nContinue with email\n\nBought it before? Sign in');
  assert.equal(await at(tab, "document.querySelector('a[href=\"/terms#licence\"]') !== null"), true);
  assert.equal(await at(tab, "document.querySelector('.refund a').getAttribute('href')"), '/refunds');
});

test('a US browser reads "$2.99, one time. Tax is included." and nothing about its currency', LIMIT, async () => {
  const tab = await open('/buy/noisefloor');
  await ready(tab);
  assert.equal(await text(tab, '.price'), '$2.99, one time. Tax is included.');
  const other = await open('/buy/noisefloor', { language: 'en-DE', zone: 'Europe/Berlin' });
  await ready(other);
  assert.match(await text(other, '.price'), /^US\$2\.99, one time\. Tax is included\.\s+The payment page/);
});

test('signed out, nothing under the price moves as the offer comes, in a US browser or another', LIMIT, async () => {
  const tops = (tab) => tab.eval(`['#buttons', '#leave'].map((each) => Math.round(
    document.querySelector(each).getBoundingClientRect().top + scrollY))`);
  for (const width of [390, 1280]) {
    const seenBy = [];
    for (const where of [{}, { language: 'en-DE', zone: 'Europe/Berlin' }]) {
      const held = onHold();
      const tab = await open('/buy/noisefloor', { width, answers: { '/api/offer': held.how }, ...where });
      await tab.wait("document.querySelector('#buttons').hasAttribute('data-wait')");
      await settled(tab);
      assert.equal(await tab.eval("document.querySelector('#loading').checkVisibility()"), true);
      // As it is before the script has come.
      assert.equal(await tab.eval(`(() => { const place = document.querySelector('#buttons');
        place.removeAttribute('data-wait');
        const seen = document.querySelector('#loading').checkVisibility();
        place.setAttribute('data-wait', ''); return seen; })()`), true);
      const before = await tops(tab);
      held.release();
      await ready(tab);
      await settled(tab);
      assert.deepEqual(await tops(tab), before, `${width} ${where.zone ?? 'US'}`);
      seenBy.push(before);
    }
    // What a US browser does not read keeps its room, so nothing jumps as it goes.
    assert.deepEqual(seenBy[0], seenBy[1], `${width}`);
  }
});

test('the refund line is right above "Continue to payment" on the buy page, and /finish does not repeat it; it names '
  + 'no country and no number of countries', LIMIT, async () => {
  assert.doesNotMatch(REFUND, /countr|United|Europe|\b(19|nineteen)\b/);
  const tab = await returning();
  await seen(tab, '#account');
  assert.equal(await at(tab, "document.querySelector('.refund').nextElementSibling.id"), 'buttons');
  assert.equal(await at(tab, "document.querySelector('#account button').id"), 'pay');
  assert.equal((await text(tab, '.refund')).replace(/\s+/g, ' '), REFUND);

  const fresh = await open(BUY);
  await ready(fresh);
  await fresh.click('#google');
  await choose(fresh, 'Ben');
  await shown(fresh, 'form');
  assert.equal(await text(fresh, '#make'), 'Continue to payment');
  await gone(fresh, '#refund');
  assert.equal(await at(fresh, "document.querySelector('.refund')"), null);
});

test('"It\'s yours" says when the 14 days end: with a US address "... until you start the paid part.", with a German '
  + 'one without it, and nothing of it once those days are over; opening that page starts nothing', LIMIT, async () => {
  for (const [country, line] of [
    ['US', 'You have 14 days to get your money back, until you start the paid part.'],
    ['DE', 'You have 14 days to get your money back.'],
  ]) {
    stripe.country = country;
    const tab = await returning();
    await payFrom(tab);
    await shown(tab, 'yours');
    const days = () => at(tab, `[...document.querySelectorAll('#days-start, #days-all')]
      .filter((each) => !each.hidden).map((each) => each.innerText.replace(/\\s+/g, ' '))`);
    assert.deepEqual(await days(), [line], country);
    assert.match((await text(tab, 'main')).replace(/\s+/g, ' '), /It's yours\..*Sold through Link/);

    later(40 * DAY);
    await tab.reload();
    await shown(tab, 'yours');
    assert.deepEqual(await days(), [], country);
    assert.equal((await stored.rows('orders'))[0].startedAt, null);
    await running().store.remove('orders', (await stored.rows('orders'))[0].id);
  }
});

test('a new person: Google, the form with "Continue to payment", then Stripe, "It\'s yours."', LIMIT, async () => {
  const tab = await open(BUY);
  await ready(tab);
  await tab.click('#google');
  await choose(tab);
  await shown(tab, 'form');
  await gone(tab, '#bought-before');
  await tab.click('#agreed');
  assert.equal(await text(tab, '#make'), 'Continue to payment');
  await tab.click('#make');
  await press(tab);
  await shown(tab, 'yours');
  assert.equal(await at(tab, "document.querySelector('[data-view=\"yours\"] h1').textContent"), "It's yours.");
  assert.equal(await at(tab, 'location.pathname'), '/bought');
  const [order] = await stored.rows('orders');
  assert.equal(order.state, 'owned');
});

test('a returning person sees which account it is, "Continue to payment" and "Not you? Use another account"', LIMIT,
  async () => {
    const tab = await returning();
    await seen(tab, '#account');
    await gone(tab, '#ways');
    assert.equal(await text(tab, '#account'), 'Signed in as ada@example.com\n\nContinue to payment\nNot you? Use another account');
  });

test('someone who owns it lands on "It\'s yours." at once', LIMIT, async () => {
  const tab = await returning();
  await payFrom(tab);
  await shown(tab, 'yours');
  await tab.go(`${origin()}${BUY}`);
  await shown(tab, 'yours');
  assert.equal(await at(tab, 'location.pathname + location.search'), '/bought?title=noisefloor&chapter=live');
});

test('"Already bought it?" with an account that has not: the sentence, and the buttons to buy', LIMIT, async () => {
  await member('Ada', { keep: true });
  const tab = await open('/signin?title=noisefloor&chapter=live&have=1');
  await visible(tab, '#ready');
  await tab.click('#google');
  await choose(tab);
  await ready(tab);
  await says(tab, 'why', 'hasnt');
  assert.equal(await text(tab, '#why'), HASNT);
  await seen(tab, '#pay');
  assert.equal(await at(tab, 'location.search'), '?chapter=live&have=1');
});

test('"Use another account", then a second Google person: the buy page names the second one', LIMIT, async () => {
  await member('Ben', { keep: true });
  const tab = await returning('Ada');
  await tab.click('#other');
  await seen(tab, '#google');
  await tab.click('#google');
  await choose(tab, 'Ben');
  await ready(tab);
  await seen(tab, '#account');
  assert.equal(await text(tab, '#who'), 'ben@example.com');
});

test('"Yes, that\'s me" leaves the keyboard on "Continue to payment"', LIMIT, async () => {
  const tab = await open(BUY, { as: await member('Ada', { keep: true }) });
  await ready(tab);
  await tab.click('#yes');
  await seen(tab, '#account');
  await tab.wait("document.activeElement.id === 'pay'");
});

test('an account without a note in this browser is asked about by its address before any payment; a yes is remembered, '
  + 'and without storage it is asked each time', LIMIT, async () => {
  const ada = await member('Ada', { keep: true });
  const tab = await open(BUY, { as: ada });
  await ready(tab);
  await seen(tab, '#is-you');
  await gone(tab, '#pay');
  assert.equal(await text(tab, '#is-you p'), 'You are signed in as ada@example.com. Is that you?');
  await tab.click('#yes');
  await seen(tab, '#account');
  await tab.reload();
  await ready(tab);
  await seen(tab, '#account');
  assert.deepEqual(bodies(tab, '/api/checkout'), []);

  const forgetful = await open(BUY, { as: ada, first: NO_LOCAL });
  await ready(forgetful);
  await forgetful.click('#yes');
  await seen(forgetful, '#account');
  await forgetful.reload();
  await ready(forgetful);
  await seen(forgetful, '#is-you');
});

test('cancel at Google and at Stripe: back on the buy page, "Nothing was charged.", and trying again from there reaches '
  + 'payment', LIMIT, async () => {
  await member('Ada', { keep: true });
  const tab = await open(BUY);
  await ready(tab);
  await tab.click('#google');
  await choose(tab, 'Cancel');
  await ready(tab);
  await says(tab, 'why', 'cancelled');
  assert.equal(await text(tab, '#why'), 'Nothing was charged.');
  assert.match(await at(tab, 'location.search'), /^\?chapter=live&why=cancelled/);
  await tab.click('#google');
  await choose(tab);
  await ready(tab);
  await payFrom(tab, 'Cancel');
  await ready(tab);
  await says(tab, 'why', 'cancelled');
  await payFrom(tab);
  await shown(tab, 'yours');
});

test('a new person from "Already bought it?" first reads the line about a new account; one who came to buy or from the '
  + 'mark does not', LIMIT, async () => {
  const from = async (address, person) => {
    const tab = await open(address);
    await tab.wait("document.readyState === 'complete'");
    await visible(tab, '#google');
    await tab.click('#google');
    await choose(tab, person);
    await shown(tab, 'form');
    return tab;
  };
  const have = await from('/signin?title=noisefloor&chapter=live&have=1', 'Ada');
  await seen(have, '#bought-before');
  assert.equal((await text(have, '#bought-before')).replace(/\s+/g, ' '), NEW_ACCOUNT);
  await gone(await from(BUY, 'Ben'), '#bought-before');
  await gone(await from('/signin', 'Cleo'), '#bought-before');
});

test('cookies refused, and an Instagram agent: the same two messages as on /signin, and Google is never opened', LIMIT,
  async () => {
    const tab = await open(BUY, { cookies: false });
    await ready(tab);
    await says(tab, 'start-says', 'cookies');
    await tab.click('#google');
    await settled(tab);
    await says(tab, 'start-says', 'cookies');
    assert.deepEqual(bodies(tab, '/api/start'), []);
    assert.equal(await at(tab, 'location.pathname'), '/buy/noisefloor');

    const insta = await open(BUY, { userAgent: IPHONE });
    await ready(insta);
    // An address pays there, so the ways to pay stand; Google's button says where Google works.
    await seen(insta, '#with-email');
    await gone(insta, '#google');
    await insta.click('#open-instead');
    await seen(insta, '#elsewhere');
    await gone(insta, '#ways');
    assert.match(await text(insta, '#elsewhere'), /^Open this in Safari or Chrome\n/);
    assert.equal(await at(insta, "document.querySelector('#address').value"), `${origin()}${BUY}`);
  });

test('the message late, Stripe slow: "Payment received. Unlocking…", then "It\'s yours." without a click', LIMIT,
  async () => {
    const tab = await returning('Ada', { first: QUICK });
    stripe.auto = false;
    await tab.click('#pay');
    await tab.wait("location.hostname === 'checkout.csarko.localhost'");
    Object.assign(stripe, { mood: 'slow', delay: 700 });
    await press(tab);
    await shown(tab, 'unlocking');
    assert.equal(await text(tab, '[data-view="unlocking"] p'), 'Payment received. Unlocking…');
    await shown(tab, 'yours');
  });

test('payment on its way: "Your bank is still working on it. It can take a few days. You can close this page." and '
  + 'the page that is looked at again asks, also when it has stopped asking by itself', LIMIT, async () => {
  const tab = await returning('Ada', { first: QUICK });
  await payFrom(tab, 'Pay later');
  await shown(tab, 'bank');
  assert.equal(await text(tab, '[data-view="bank"] p'),
    'Your bank is still working on it. It can take a few days. You can close this page.');
  // Ten minutes of looks, taken short.
  await until(() => bodies(tab, '/api/bought').length >= 44);
  await delay(500);
  const asked = bodies(tab, '/api/bought').length;
  await delay(500);
  assert.equal(bodies(tab, '/api/bought').length, asked);
  const [order] = await stored.rows('orders');
  stripe.succeed(order.id);
  await lookAgain(tab);
  await shown(tab, 'yours');
});

test('"Payment received. Unlocking…" that lasts ten minutes says that it takes longer, with support\'s address and a '
  + 'button to try again', LIMIT, async () => {
  const answers = { '/api/bought': { status: 200, body: { state: 'open-page' } } };
  const tab = await open('/bought?title=noisefloor&s=cs_test_a', { first: QUICK, answers });
  await shown(tab, 'unlocking');
  await gone(tab, '#slow');
  await seen(tab, '#slow');
  assert.equal(await text(tab, '#slow p'), 'This takes longer than usual. If it does not open, write to '
    + 'support@csarko.sh');
  assert.equal(await text(tab, '#look-again'), 'Try again');
  tab.answer('/api/bought', { status: 200, body: { state: 'owned', days: 'all' } });
  await tab.click('#look-again');
  await shown(tab, 'yours');
});

test('an answer that does not come says that something is not working, not that buying is off, and the press asks '
  + 'again', LIMIT, async () => {
  for (const answer of [{ status: 500, body: {} }, 'cut']) {
    const tab = await open(BUY, { answers: { '/api/offer': answer } });
    await ready(tab);
    await says(tab, 'start-says', 'trouble');
    assert.equal(await text(tab, '#start-says'), 'Something is not working here right now. Try again in a minute.');
    for (const selector of ['#google', '#pay', '#yes', '#not-me']) await gone(tab, selector);
    tab.answer('/api/offer', null);
    await tab.click('#again');
    await visible(tab, '#ways');
    await says(tab, 'start-says', null);
  }
});

test('"Use another account" shows the ways to pay, an address among them, for an account that is noted here and for '
  + 'one that is asked about', LIMIT, async () => {
  const noted = await returning('Ada');
  const asked = await open(BUY, { as: await member('Ben', { keep: true }) });
  await ready(asked);
  for (const [tab, button, block] of [[noted, '#other', '#account'], [asked, '#not-me', '#is-you']]) {
    await seen(tab, block);
    const starts = bodies(tab, '/api/start').length;
    await tab.click(button);
    for (const selector of ['#google', '#with-email', '#have']) await seen(tab, selector);
    await gone(tab, block);
    assert.equal(bodies(tab, '/api/start').length, starts);
  }
  await noted.click('#with-email');
  await seen(noted, '#email-address');
});

test('sales off: "Buying is off for the moment." and no way to pay', LIMIT, async () => {
  const ada = await member('Ada', { keep: true });
  const none = async (tab) => {
    await ready(tab);
    await says(tab, 'start-says', 'off');
    assert.equal(await text(tab, '#start-says'), 'Buying is off for the moment.');
    for (const selector of ['#google', '#pay', '#yes', '#not-me']) await gone(tab, selector);
    await seen(tab, '#leave');
  };
  await running().store.set('switches', 'main', { sales: false });
  later(60_000);
  await none(await open(BUY));
  await none(await open(BUY, { as: ada }));
  // Turned off between the page and the press.
  await running().store.remove('switches', 'main');
  later(60_000);
  const tab = await returning('Ada');
  tab.answer('/api/checkout', refused(503, 'sales-off'));
  await tab.click('#pay');
  await none(tab);
});

test('support: "To buy this again, write to support."', LIMIT, async () => {
  const ada = await member('Ada', { keep: true });
  await running().store.set('orders', 'cs_lost', {
    person: ada.number, how: 'google', title: 'noisefloor', state: 'disputed', lost: true, readAt: new Date(), at: new Date(),
    owes: false,
  });
  const tab = await open(BUY, { as: ada });
  await ready(tab);
  await says(tab, 'start-says', 'support');
  assert.equal(await text(tab, '#start-says'), 'To buy this again, write to support.');
  for (const selector of ['#google', '#pay', '#yes']) await gone(tab, selector);
});

const GAME = 'http://games.csarko.localhost:4180/noisefloor/?reel=live';

test('Back to the game closes a tab that a page opened, as the game does; where the browser will not close it, "Close '
  + 'this tab to go back to your game, or play here." appears with a link to the chapter', LIMIT, async () => {
  const tab = await returning();
  const another = async () => {
    await tab.eval(`void window.open('${origin()}${BUY}', '_blank')`);
    await until(async () => (await tabsOf(tab)).length === 2);
    const opened = watch((await tabsOf(tab))[1]);
    await ready(opened);
    return opened;
  };
  const kept = await another();
  await kept.eval('window.close = () => {}');
  await kept.click('#leave');
  await seen(kept, '#back-says [data-say="close"]');
  assert.equal(await text(kept, '#back-says'), 'Close this tab to go back to your game, or play here.');
  assert.equal(await at(kept, "document.querySelector('#play').href"), GAME);
  await kept.close();

  const closing = await another();
  await closing.click('#leave');
  await until(async () => (await tabsOf(tab)).length === 1);
});

test('in the tab the game was in, "Back to the game" goes back to it, with no word of closing a tab', LIMIT,
  async () => {
    // This tab showed a page before the account site.
    const tab = await returning();
    await tab.eval('window.close = () => { document.title = "closed"; }');
    await tab.click('#leave');
    await tab.wait("location.hostname === 'games.csarko.localhost' || location.protocol === 'chrome-error:'");
    // Nothing may listen there: what the browser says of that is no fault of the page.
    tab.problems.splice(0);
  });

test('"Keep me signed in" is as it was left, after coming back from Google without a sign-in', LIMIT, async () => {
  const tab = await open(BUY);
  await ready(tab);
  assert.equal(await at(tab, "document.querySelector('#keep').checked"), true);
  await tab.click('#keep');
  await tab.click('#google');
  await choose(tab, 'Cancel');
  await ready(tab);
  assert.equal(await at(tab, "document.querySelector('#keep').checked"), false);
});

test('a sign-in that has ended by the press on "Continue to payment" is not called a different account', LIMIT, async () => {
  const tab = await returning();
  for (const { id } of await stored.rows('sessions')) await running().store.remove('sessions', id);
  await tab.click('#pay');
  await visible(tab, '#ways');
  await says(tab, 'why', null);
});

test('while a new person is on the way to the payment by itself, nothing else on the page can be pressed', LIMIT,
  async () => {
    const tab = await open(BUY);
    await ready(tab);
    await tab.click('#google');
    await choose(tab);
    await shown(tab, 'form');
    const held = onHold(stays());
    tab.answer('/api/checkout', held.how);
    await tab.click('#agreed');
    await tab.click('#make');
    await until(() => bodies(tab, '/api/checkout').length === 1);
    assert.equal(await at(tab, "document.querySelector('#pay').getAttribute('aria-disabled')"), 'true');
    const before = bodies(tab, '/api/start').length;
    await tab.click('#other');
    held.release();
    await settled(tab);
    await delay(300);
    assert.equal(bodies(tab, '/api/start').length, before);
    await gone(tab, '#google');
  });

test('another account signed in since the page was shown: nothing is paid, the page names that one and says so', LIMIT,
  async () => {
    const tab = await returning('Ada');
    await give(tab, await member('Ben', { keep: true }));
    await tab.click('#pay');
    await says(tab, 'why', 'other-account');
    await seen(tab, '#is-you');
    assert.equal(await text(tab, '#who-asked'), 'ben@example.com');
    assert.deepEqual(await stored.rows('orders'), []);
  });

test('late at Google, and a finish that is too late: back on the buy page, or for "Already bought it?" on /signin',
  LIMIT, async () => {
    for (const [from, back] of [
      [BUY, '/buy/noisefloor?chapter=live&why=late'],
      ['/signin?title=noisefloor&chapter=live&have=1', '/signin?title=noisefloor&chapter=live&have=1&why=late'],
    ]) {
      const tab = await open(from, { answers: { '/api/finish': refused(410, 'late') } });
      await visible(tab, '#google');
      await tab.click('#google');
      await choose(tab);
      await onPath(tab, back);
    }
    // A return that the service no longer knows lands on /signin, which sends a buyer back to the buy page.
    const tab = await open(BUY, { answers: { '/api/start': stays() } });
    await ready(tab);
    await tab.click('#google');
    await tab.wait(`sessionStorage.getItem('${TRIP}') !== null`);
    await tab.go(`${origin()}/signin?why=late`);
    await onPath(tab, '/buy/noisefloor?chapter=live&why=late');
  });

test('/bought with a checkout this browser does not hold leads to the sign-in for that title; a refunded one is locked',
  LIMIT, async () => {
    const tab = await returning('Ada');
    await payFrom(tab);
    await shown(tab, 'yours');
    const [order] = await stored.rows('orders');
    const address = `${origin()}/bought?title=noisefloor&chapter=live&s=${order.id}`;
    const other = await open(address);
    await shown(other, 'elsewhere');
    assert.equal(await at(other, "document.querySelector('a[data-sign-in]').getAttribute('href')"),
      '/signin?title=noisefloor&chapter=live&have=1');
    await running().store.set('orders', order.id, { ...await running().store.get('orders', order.id), state: 'refunded' });
    await tab.go(address);
    await shown(tab, 'locked');
    await says(tab, 'locked-says', 'refunded');
  });

const TOO_MANY = 'Too many tries from this network. Wait a minute, or an hour if that does not help.';

test('a buy page that meets the limit says so', LIMIT, async () => {
  const tab = await open(BUY, { answers: { '/api/offer': refused(429, 'slow-down') } });
  await ready(tab);
  await says(tab, 'start-says', 'slow-down');
  assert.equal(await text(tab, '#start-says'), TOO_MANY);
  await seen(tab, '#again');
  assert.equal(await text(tab, '#again'), 'Try again');
  // Once the limit has passed, the press brings what the page is for.
  tab.answer('/api/offer', null);
  await tab.click('#again');
  await visible(tab, '#ways');
  await gone(tab, '#again');
  await says(tab, 'start-says', null);
});

test('"It\'s yours" that meets the limit says so, with and without a checkout in its address', LIMIT, async () => {
  for (const pathname of ['/bought?title=noisefloor', '/bought?title=noisefloor&s=cs_test_a']) {
    const tab = await open(pathname, { answers: { '/api/bought': refused(429, 'slow-down') } });
    await says(tab, 'slow-says', 'slow-down');
    assert.equal((await text(tab, '#slow-says')).trim(), TOO_MANY);
    assert.ok(!(await at(tab, 'document.querySelector("main").innerText')).includes('Something is not working'));
  }
});
