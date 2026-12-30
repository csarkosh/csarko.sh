// Paying with an email address, in a real browser, against the stand-ins for Google and Stripe.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import {
  TRIP, at, bodies, choose, give, later, member, onPath, open, origin, refused, running, says, shown, stays,
  stored, tabsOf, until, visible, watch,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const BUY = '/buy/noisefloor?chapter=live';
const SAM = 'sam@example.com';
const RESTING = 'Paying with an email address is not possible right now. Use Google, or write to support@csarko.sh';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  + 'Mobile/15E148 Instagram 300.0';
// The waits between two looks at a payment, taken short.
const QUICK = `{ const later = window.setTimeout.bind(window);
  window.setTimeout = (run, wait, ...rest) => later(run, [2000, 4000, 8000, 15000].includes(wait) ? 40 : wait, ...rest); }`;
const GPC = "Object.defineProperty(navigator, 'globalPrivacyControl', { configurable: true, get: () => true });";

let stripe;
beforeEach(async () => {
  stripe = running().fakes.stripe;
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: true, delay: 10_000 });
  for (const name of ['orders', 'typed', 'moved', 'kept', 'days', 'switches', 'counts', 'mails']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
});

const ready = (tab) => tab.wait(`location.pathname.startsWith('/buy/')
  && document.querySelector('#buttons')?.dataset.ready !== undefined && document.querySelector('#loading').hidden`);
const seen = (tab, selector) => visible(tab, selector, true);
const gone = (tab, selector) => visible(tab, selector, false);
const words = async (tab, selector) => (await tab.text(selector)).replace(/\s+/g, ' ').trim();
const checked = (tab, selector) => at(tab, `document.querySelector('${selector}').checked`);
const value = (tab, selector) => at(tab, `document.querySelector('${selector}').value`);
const onStripe = (tab) => tab.wait("location.hostname === 'checkout.csarko.localhost' && document.readyState === 'complete'");

async function press(tab, label = 'Pay') {
  await onStripe(tab);
  await tab.eval(`[...document.querySelectorAll('button')].find((each) => each.textContent === '${label}').id = 'them'`);
  await tab.click('#them');
}

async function buyPage(options = {}, path = BUY) {
  const tab = await open(path, options);
  await ready(tab);
  return tab;
}

/** As if it was typed. */
const typeIn = (tab, selector, text) => tab.eval(`(() => {
  const field = document.querySelector('${selector}');
  field.focus();
  field.value = ${JSON.stringify(text)};
  field.dispatchEvent(new Event('input', { bubbles: true }));
})()`);

/** Continue with email, the address typed and the terms agreed to. */
async function fill(tab, address = SAM) {
  await tab.click('#with-email');
  await seen(tab, '#email-address');
  await typeIn(tab, '#email-address', address);
  await tab.click('#agreed');
}

/** The whole way to "It's yours.", or to wherever `label` leads. */
async function buyByEmail(options = {}, { address = SAM, keep = null, label = 'Pay' } = {}) {
  const tab = await buyPage(options);
  await fill(tab, address);
  if (keep !== null && await checked(tab, '#keep-email') !== keep) await tab.click('#keep-email');
  await tab.click('#send');
  await press(tab, label);
  return tab;
}

const dayNow = async () => (await stored.rows('orders'))[0].at.toISOString().slice(0, 10);

test('without Google: Continue with email, the form with the address on top and "This is how you open it on another '
  + 'device.", Continue to payment, the address on Stripe\'s page, "It\'s yours."', LIMIT, async () => {
  const tab = await buyPage();
  await gone(tab, '#mail');
  await tab.click('#with-email');
  await seen(tab, '#mail');
  await gone(tab, '#google');
  assert.equal(await at(tab, "document.querySelector('#email-form').querySelector('input').id"), 'email-address');
  assert.equal(await words(tab, '#email-address + p'), 'This is how you open it on another device.');
  assert.equal(await words(tab, '#send'), 'Continue to payment');
  assert.equal(await at(tab, "document.querySelector('#send').previousElementSibling.classList.contains('refund')"), true);
  await gone(tab, '#refund-top');
  await typeIn(tab, '#email-address', SAM);
  await tab.click('#agreed');
  await tab.click('#send');
  await onStripe(tab);
  assert.match(await tab.text('body'), /receipt to sam@example\.com/);
  await press(tab);
  await shown(tab, 'yours');
  assert.equal(await at(tab, "document.querySelector('[data-view=\"yours\"] h1').textContent"), "It's yours.");
  assert.equal((await stored.rows('orders'))[0].state, 'owned');
});

test('"Use sam@gmail.com" leaves the keyboard on "Continue to payment"', LIMIT, async () => {
  const tab = await buyPage({ answers: { '/api/checkout': refused(429, 'slow-down') } });
  await fill(tab, 'sam@gmial.com');
  await tab.click('#send');
  await seen(tab, '#near');
  await tab.click('#near-use');
  await gone(tab, '#near');
  await tab.wait("document.activeElement.id === 'send'");
});

test('spaces around the address are cut; "Did you mean gmail.com?" is a question: one press takes it, another goes on '
  + 'with what was typed', LIMIT, async () => {
  for (const [button, sent] of [['#near-use', 'sam@gmail.com'], ['#near-keep', 'sam@gmial.com']]) {
    const tab = await buyPage({ answers: { '/api/checkout': refused(429, 'slow-down') } });
    await fill(tab, '  sam@gmial.com  ');
    await tab.click('#send');
    await seen(tab, '#near');
    assert.equal(await words(tab, '#near p'), 'Did you mean gmail.com?');
    assert.deepEqual(bodies(tab, '/api/checkout'), []);
    await tab.click(button);
    await until(() => bodies(tab, '/api/checkout').length === 1);
    assert.equal(bodies(tab, '/api/checkout')[0].address, sent);
    await says(tab, 'form-says', 'slow-down');
  }
});

test('the form and the box start as on /finish and /signin: for en-US in New York, for de-DE, and with '
  + 'globalPrivacyControl', LIMIT, async () => {
  const state = (tab) => at(tab, `({
    country: document.querySelector('#country').value,
    agreed: document.querySelector('#agreed').checked,
    switch: !document.querySelector('#record-switch').hidden,
    ask: !document.querySelector('#record-ask').hidden,
    on: document.querySelector('#record').checked,
  })`);
  for (const options of [{}, { language: 'de-DE', zone: 'Europe/Berlin' }, { first: GPC }]) {
    const tab = await buyPage(options);
    const keep = await checked(tab, '#keep');
    await tab.click('#with-email');
    await seen(tab, '#mail');
    const mine = await state(tab);
    assert.equal(await checked(tab, '#keep-email'), keep);

    const signIn = await open('/signin', options);
    await visible(signIn, '#ready');
    assert.equal(await checked(signIn, '#keep'), keep);
    await signIn.click('#google');
    await choose(signIn, 'Ada');
    await shown(signIn, 'form');
    assert.deepEqual(mine, await state(signIn), JSON.stringify(options));
    await stored.empty();
    later(3_600_000);
  }
});

test('two tabs of a browser that has bought nothing yet, Continue to payment in both at once, the first answer slow: '
  + 'one page is open at Stripe, and the browser holds it', LIMIT, async () => {
  const first = await buyPage();
  const second = await buyPage({ beside: first });
  for (const tab of [first, second]) await fill(tab);
  // The first one's checkout is slow to answer: the second waits its turn.
  let release;
  const slow = new Promise((done) => { release = done; });
  first.answer('/api/pay', async () => { await slow; });
  await first.click('#send');
  await until(() => bodies(first, '/api/pay').length === 1);
  await second.click('#send');
  await delay(300);
  assert.deepEqual(bodies(second, '/api/checkout'), []);
  release();
  await onStripe(first);
  await onStripe(second);
  const orders = await stored.rows('orders');
  assert.deepEqual(orders.map((row) => stripe.session(row.id).status).filter((each) => each === 'open').length, 1);
  const [session] = (await stored.rows('sessions')).filter((row) => !row.next);
  assert.deepEqual(session.holds.map((hold) => stripe.session(hold.order).status), ['open']);
});

test('a tab that pays signed in and one that pays by email, pressed one after the other at once: the second waits for '
  + 'the first to leave, and one page is open at Stripe', LIMIT, async () => {
  const first = await buyPage();
  await fill(first);
  await give(first, await member('Ada'));
  const second = await open(BUY, { beside: first });
  await ready(second);
  if (await at(second, "!document.querySelector('#is-you').hidden")) await second.click('#yes');
  await seen(second, '#pay');
  let release;
  const slow = new Promise((done) => { release = done; });
  second.answer('/api/checkout', async () => { await slow; });
  await second.click('#pay');
  await until(() => bodies(second, '/api/checkout').length === 1);
  await first.click('#send');
  await delay(300);
  assert.deepEqual(bodies(first, '/api/checkout'), []);
  release();
  await onStripe(second);
  await onStripe(first);
  const orders = await stored.rows('orders');
  assert.equal(orders.map((row) => stripe.session(row.id).status).filter((each) => each === 'open').length, 1);
});

test('It\'s yours: "On another device, open it with sam@example.com" in large type, the change of it, and the receipt '
  + 'from Link named once', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  await seen(tab, '#purchase');
  assert.equal(await words(tab, '#open-with'), `On another device, open it with ${SAM}`);
  assert.equal(await at(tab, "getComputedStyle(document.querySelector('#open-with')).fontSize"), '22.4px');
  const said = await at(tab, "document.querySelector('main').innerText");
  assert.equal(said.match(/receipt/gi).length, 1);
  assert.match(said, /receipt comes from Link/);
  assert.equal(await words(tab, '#change'), 'Change the email address');
});

test('"Keep me signed in" off: "This browser forgets you when it closes, so check the address now" and Remember me '
  + 'here; on: "Sharing this device? Sign out when you are done."', LIMIT, async () => {
  const off = await buyByEmail({}, { keep: false });
  await shown(off, 'yours');
  assert.equal(await words(off, '#keep-off p'), 'This browser forgets you when it closes, so check the address now.');
  await gone(off, '#keep-on');
  await off.click('#remember');
  await seen(off, '#keep-on');
  await gone(off, '#keep-off');

  const on = await buyByEmail({}, { address: 'kim@example.com', keep: true });
  await shown(on, 'yours');
  assert.equal(await words(on, '#keep-on'), 'Sharing this device? Sign out when you are done.');
  await gone(on, '#remember');
});

test('a payment on its way: the change of the address beside it, the receipt, and no code button', LIMIT, async () => {
  const tab = await buyByEmail({ first: QUICK }, { label: 'Pay later' });
  await shown(tab, 'bank');
  await seen(tab, '#change');
  assert.equal(await words(tab, '#their-address'), SAM);
  assert.equal(await words(tab, '#receipt-to'), 'Your receipt from Link goes there.');
  // Not open yet: the address is not in large type under the words about another device, and nothing here signs out.
  assert.equal(await words(tab, '#open-with'), SAM);
  assert.equal(await at(tab, "getComputedStyle(document.querySelector('#open-with')).fontSize"), '16px');
  await gone(tab, '#keep-on');
  const buttons = await at(tab, `[...document.querySelectorAll('main button, main a.btn')]
    .filter((each) => each.checkVisibility()).map((each) => each.innerText)`);
  assert.deepEqual(buttons, ['Change the email address', 'Back to the game']);
  // The receipt went to the address that was paid with, not to the new one.
  await tab.click('#change');
  // The looks that go on meanwhile leave the keyboard where it is.
  await delay(300);
  assert.equal(await at(tab, 'document.activeElement.id'), 'new-address');
  await tab.eval("document.querySelector('#new-address').value = 'kim@example.com'");
  await tab.click('#save');
  await tab.wait("document.querySelector('#their-address').textContent === 'kim@example.com'");
  assert.equal(await words(tab, '#receipt-to'), 'Your receipt from Link went to the address you paid with.');
  await says(tab, 'change-says', 'saved');
  assert.equal(await words(tab, '#change-says'), 'Saved.');
  await tab.wait("document.activeElement.id === 'change'");
});

test('"Send me a code to check it": the keyboard is in the field for the code; the block names no button that is not '
  + 'there, and "Change the address" opens the change of it', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  await tab.click('#send-code');
  await seen(tab, '#code-form');
  await tab.wait("document.activeElement.id === 'code'");
  assert.doesNotMatch(await words(tab, '#code-block'), /Google/);
  // The page scrolls to the field smoothly: a press while it moves would land elsewhere.
  await tab.wait(`new Promise((done) => {
    let last = -1;
    const look = () => (scrollY === last ? done(true) : (last = scrollY, setTimeout(look, 100)));
    look();
  })`);
  await tab.click('#code-change');
  await seen(tab, '#new-address');
  await tab.wait("document.activeElement.id === 'new-address'");
  assert.equal(await value(tab, '#new-address'), SAM);
});

test('the address is changed up to three times, and the 4th says "You have changed it three times. Write to '
  + 'support@csarko.sh, and we put it right."', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  for (let i = 1; i <= 3; i += 1) {
    await tab.click('#change');
    await seen(tab, '#new-address');
    await tab.eval(`document.querySelector('#new-address').value = 'kim${i}@example.com'`);
    await tab.click('#save');
    await tab.wait(`document.querySelector('#their-address').textContent === 'kim${i}@example.com'`);
    await gone(tab, '#change-form');
  }
  await tab.click('#change');
  await says(tab, 'change-says', 'no-more');
  assert.equal(await words(tab, '#change-says'),
    'You have changed it three times. Write to support@csarko.sh, and we put it right.');
  await gone(tab, '#change-form');
});

test('a change to an address that takes no mail is said so, and nothing changes', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  await tab.click('#change');
  await tab.eval("document.querySelector('#new-address').value = 'kim@nomail.example.com'");
  await tab.click('#save');
  await says(tab, 'change-says', 'no-mail');
  assert.equal(await words(tab, '#their-address'), SAM);
});

test('the page is unloaded and opened again: the address and the form are still filled in', LIMIT, async () => {
  const tab = await buyPage({ language: 'de-DE', zone: 'Europe/Berlin' });
  await fill(tab);
  await tab.click('[name="record"][value="yes"]');
  await tab.click('#keep-email');
  await tab.reload();
  await ready(tab);
  await seen(tab, '#mail');
  assert.equal(await value(tab, '#email-address'), SAM);
  assert.equal(await value(tab, '#country'), 'DE');
  assert.equal(await checked(tab, '#agreed'), true);
  assert.equal(await checked(tab, '[name="record"][value="yes"]'), true);
  assert.equal(await checked(tab, '#keep-email'), true);
  // After Back from Stripe's page too, and once it is paid nothing is kept.
  await tab.click('#send');
  await press(tab, 'Cancel');
  await ready(tab);
  assert.equal(await value(tab, '#email-address'), SAM);
  await tab.click('#send');
  await press(tab);
  await shown(tab, 'yours');
  assert.equal(await at(tab, `Object.keys(sessionStorage).filter((key) => key.endsWith('form')).length`), 0);
});

test('Stripe leads back into another browser: "Just paid? Go back to where you started, or open it here with your '
  + 'address and a code"', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  const [order] = await stored.rows('orders');
  const other = await open(`/bought?title=noisefloor&chapter=live&s=${order.id}`);
  await shown(other, 'elsewhere');
  assert.equal(await words(other, '[data-view="elsewhere"] h1'), 'Just paid?');
  assert.equal(await words(other, '[data-view="elsewhere"] p'),
    'Go back to where you started, or open it here with your address and a code.');
  assert.doesNotMatch(await other.text('main'), /sam@/);
});

test('an Instagram agent: Continue with email reaches payment, and Google\'s button says "Open this in Safari or '
  + 'Chrome"', LIMIT, async () => {
  const tab = await buyPage({ userAgent: IPHONE });
  await gone(tab, '#google');
  assert.equal(await words(tab, '#open-instead'), 'Open this in Safari or Chrome');
  await fill(tab);
  await tab.click('#send');
  await press(tab);
  await shown(tab, 'yours');
});

test('resting, for whichever reason: "Paying with an email address is not possible right now. Use Google, or write to '
  + 'support@csarko.sh"', LIMIT, async () => {
  // Refused when the payment is asked for: by a limit or by the switch.
  const tab = await buyPage({ answers: { '/api/checkout': refused(403, 'resting') } });
  await fill(tab);
  await tab.click('#send');
  // The sentence names Google, so its button is there again.
  await says(tab, 'start-says', 'resting');
  assert.equal(await words(tab, '#start-says'), RESTING);
  await seen(tab, '#google');
  await gone(tab, '#mail');

  await running().store.set('switches', 'main', { email: false });
  later(60_000);
  const off = await buyPage();
  await off.click('#with-email');
  await says(off, 'start-says', 'resting');
  assert.equal(await words(off, '#start-says'), RESTING);
  await gone(off, '#mail');
});

test('out of the email form: after "resting", and by "Other ways to pay", the ways to pay stand there, also after a '
  + 'reload; the form keeps what was typed', LIMIT, async () => {
  const tab = await buyPage({ answers: { '/api/checkout': refused(403, 'resting') } });
  const inWays = async () => {
    await seen(tab, '#google');
    await seen(tab, '#with-email');
    await gone(tab, '#mail');
  };
  const reload = async () => {
    await tab.reload();
    await ready(tab);
  };
  await fill(tab);
  await tab.click('#send');
  await inWays();
  await reload();
  await inWays();
  await tab.click('#with-email');
  await seen(tab, '#mail');
  assert.equal(await value(tab, '#email-address'), SAM);
  // A form that was opened again comes back after a reload, as before.
  await reload();
  await seen(tab, '#mail');
  assert.equal(await words(tab, '#other-ways'), 'Other ways to pay');
  await tab.click('#other-ways');
  await inWays();
  await says(tab, 'start-says', null);
  await reload();
  await inWays();
});

test('"Did you mean gmail.com?" comes into the window, with the keyboard on its first answer, on a phone and on a '
  + 'wide screen', LIMIT, async () => {
  for (const size of [{ width: 390, height: 700 }, { width: 1280, height: 800 }]) {
    const tab = await buyPage(size);
    await fill(tab, 'sam@gmial.com');
    // As somebody who has come down to the button.
    await tab.eval("document.querySelector('#send').scrollIntoView({ block: 'end', behavior: 'instant' })");
    await tab.click('#send');
    await seen(tab, '#near');
    await tab.wait(`(() => {
      const { top, bottom } = document.querySelector('#near').getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight;
    })()`);
    assert.equal(await at(tab, 'document.activeElement.id'), 'near-use', `${size.width}`);
    assert.deepEqual(await at(tab, `[document.querySelector('#near').role,
      document.getElementById(document.querySelector('#near').getAttribute('aria-labelledby'))?.textContent]`),
    ['group', 'Did you mean gmail.com?']);
  }
});

test('one sale too many: "Too many sales today. Your money is on its way back. Use Google, or try again tomorrow."',
  LIMIT, async () => {
    const tab = await buyPage();
    await fill(tab);
    await tab.click('#send');
    await onStripe(tab);
    await running().store.set('days', await dayNow(), { without: 10_000 });
    await press(tab);
    await shown(tab, 'locked');
    await says(tab, 'locked-says', 'too-many');
    assert.equal(await words(tab, '#locked-says'),
      'Too many sales today. Your money is on its way back. Use Google, or try again tomorrow.');
  });

test('bought here before: the address and Continue to payment in place of the two buttons, no form, and "Not you? Use '
  + 'another account"', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  await tab.go(`${origin()}/buy/sample`);
  await ready(tab);
  await seen(tab, '#bought-here');
  for (const selector of ['#google', '#with-email', '#mail', '#have']) await gone(tab, selector);
  assert.equal(await words(tab, '#bought-here'), `${SAM} Continue to payment Not you? Use another account`);
  await tab.click('#other-email');
  await seen(tab, '#with-email');
  await seen(tab, '#google');
  await tab.reload();
  await ready(tab);
  await tab.click('#pay-same');
  await onStripe(tab);
  assert.match(await tab.text('body'), /receipt to sam@example\.com/);
});

test('cookies refused: the sentence of part 1, and nobody reaches payment', LIMIT, async () => {
  const tab = await buyPage({ cookies: false });
  await says(tab, 'start-says', 'cookies');
  await tab.click('#with-email');
  await gone(tab, '#mail');
  assert.deepEqual(bodies(tab, '/api/checkout'), []);
});

test('/signin with the mark of a browser that only paid keeps it there with the ways to sign in, and still says that '
  + 'it took too long; / keeps the mark and says nothing of having been signed in', LIMIT, async () => {
  const tab = await buyByEmail({}, { keep: true });
  await shown(tab, 'yours');
  const mark = () => at(tab, "document.cookie.split('; ').find((each) => each.startsWith('cs_account_local='))");
  const before = await mark();
  assert.ok(before);
  await tab.go(`${origin()}/signin`);
  await visible(tab, '#ready');
  await visible(tab, '#google');
  await tab.go(`${origin()}/signin?why=late`);
  await visible(tab, '#ready');
  await says(tab, 'why', 'late');
  assert.equal(await at(tab, 'location.pathname'), '/signin');

  await tab.go(`${origin()}/`);
  await shown(tab, 'paid');
  assert.equal(await mark(), before);
  assert.doesNotMatch(await tab.text('main'), /not signed in here any more/);
  // And /finish without a trip does not take it for somebody.
  await tab.go(`${origin()}/finish`);
  await shown(tab, 'late');
});

test('with sales off "Bought it before? Sign in" stays for somebody who is signed out', LIMIT, async () => {
  await running().store.set('switches', 'main', { sales: false });
  later(60_000);
  const tab = await buyPage();
  await says(tab, 'start-says', 'off');
  await seen(tab, '#have');
  for (const selector of ['#google', '#with-email', '#keep']) await gone(tab, selector);
});

test('the bank and the unlocking views have the way back to the game; a failed bank payment stays visible to its '
  + 'buyer', LIMIT, async () => {
  await member('Ada', { keep: true });
  const tab = await buyPage({ first: QUICK });
  await tab.click('#google');
  await choose(tab);
  await ready(tab);
  stripe.auto = false;
  await tab.click('#pay');
  await onStripe(tab);
  Object.assign(stripe, { mood: 'slow', delay: 1500 });
  await press(tab, 'Pay later');
  await shown(tab, 'unlocking');
  await seen(tab, '#leave');
  await shown(tab, 'bank');
  Object.assign(stripe, { mood: 'ok', auto: true });
  await seen(tab, '#leave');
  const [order] = await stored.rows('orders');
  stripe.fail(order.id);
  await shown(tab, 'nothing');
  await tab.reload();
  await shown(tab, 'nothing');
  await tab.go(`${origin()}/bought?title=noisefloor&chapter=live&s=${order.id}`);
  await shown(tab, 'nothing');
});

test('the way back closes the tab from the bank view', LIMIT, async () => {
  const first = await buyByEmail({ first: QUICK }, { label: 'Pay later' });
  await shown(first, 'bank');
  await first.eval(`void window.open('${origin()}/bought?title=noisefloor', '_blank')`);
  await until(async () => (await tabsOf(first)).length === 2);
  const second = watch((await tabsOf(first))[1]);
  await shown(second, 'bank');
  await second.click('#leave');
  await until(async () => (await tabsOf(first)).length === 1);
});

test('/finish opened too late to buy leads back to the buy page, which says so', LIMIT, async () => {
  const tab = await open(BUY, { answers: { '/api/finish': stays() } });
  await ready(tab);
  await tab.click('#google');
  await choose(tab);
  await tab.wait("location.pathname === '/finish'");
  await tab.wait(`JSON.parse(sessionStorage.getItem('${TRIP}'))?.answeredAt > 0`);
  await tab.eval(`sessionStorage.setItem('${TRIP}', JSON.stringify({
    ...JSON.parse(sessionStorage.getItem('${TRIP}')), answeredAt: Date.now() - 11 * 60_000 }))`);
  await tab.reload();
  await onPath(tab, '/buy/noisefloor?chapter=live&why=late');
  await ready(tab);
  await says(tab, 'why', 'late');
});

test('hours after a payment page that nobody paid, Continue to payment leads to a payment page again', LIMIT, async () => {
  const tab = await buyPage();
  await fill(tab);
  await tab.click('#send');
  await onStripe(tab);
  later(3 * 3_600_000);
  const back = await buyPage({ beside: tab });
  await fill(back);
  await back.click('#send');
  await onStripe(back);
});

test('once somebody has signed in with the address, "It\'s yours." offers no change of it', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  await seen(tab, '#change');
  const [order] = await stored.rows('orders');
  await running().store.set('orders', order.id, { ...order, confirmedAt: new Date() });
  await tab.eval('location.reload()');
  await shown(tab, 'yours');
  await seen(tab, '#purchase');
  await gone(tab, '#change');
});

test('with the change of the address open, neither the link to it nor the code button stands above it, and no empty '
  + 'place is left under them', LIMIT, async () => {
  const tab = await buyByEmail();
  await shown(tab, 'yours');
  const gap = await at(tab, `document.querySelector('#keep-on').getBoundingClientRect().top
    - document.querySelector('#change').getBoundingClientRect().bottom`);
  assert.equal(gap, 20);
  await tab.click('#change');
  await seen(tab, '#change-form');
  await gone(tab, '#change');
  await gone(tab, '#send-code');
  await tab.click('#save');
  await gone(tab, '#change-form');
  await seen(tab, '#change');
  await seen(tab, '#send-code');
});

test('"Unlocking" that lasts long: "Try again" is the one solid button, and the way back stands quiet under it, with '
  + 'a gap', LIMIT, async () => {
  const quick = `{ const later = window.setTimeout.bind(window); window.setTimeout = (run, wait, ...rest) =>
    later(run, [1000, 2000, 4000, 8000, 15000].includes(wait) ? 5 : wait, ...rest); }`;
  const tab = await open('/bought?title=noisefloor&chapter=live&s=abc', {
    first: quick, patience: true, answers: { '/api/bought': { status: 200, body: { state: 'open-page' } } },
  });
  await shown(tab, 'unlocking');
  await seen(tab, '#look-again');
  assert.equal(await at(tab, "document.querySelector('#leave').className"), 'btn quiet');
  assert.equal(await at(tab, `document.querySelector('#leave').getBoundingClientRect().top
    - document.querySelector('#look-again').getBoundingClientRect().bottom`), 10);
});
