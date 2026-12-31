// The whole path in a real browser: the sample title (sample/index.html, written from CONTRACT.md) with the script
// for titles, the account pages, the service and the stand-ins for Google, Stripe, Amazon and the files' delivery.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { send } from '../helpers.mjs';
import {
  choose, folder, later, member, onHold, open, origin, pressIn, ready, running, showingIn, shown, standing, stored,
  tabsOf, title, until, visible, watch, windowCame,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const DAY = 24 * 60 * 60 * 1000;
const SAM = 'sam@example.com';
const PAID_TEXT = readFileSync(new URL('../../sample/paid/r1/two.txt', import.meta.url), 'utf8').trim();
const OFF = 'Buying is off for the moment.';
const CANT = "We can't check your purchase right now. Your place is saved.";
// SHOTS=1 writes pictures of the sample's screens for a look by eye.
const SHOTS = process.env.SHOTS
  ? fileURLToPath(new URL('../../../docs/superpowers/sdd/2026-12-24-accounts-3-buying/shots/', import.meta.url)) : null;

let stripe;
let mail;
beforeEach(async () => {
  ({ stripe, mail } = running().fakes);
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: true, delay: 10_000, refundStatus: 'succeeded' });
  // A day of its own, so that no count of mails or payments from the test before is met.
  later(2 * DAY);
  for (const name of ['orders', 'typed', 'moved', 'kept', 'notices', 'days', 'switches', 'counts', 'mails']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
});

const games = () => title.replace('/test/', '');
const address = () => `${games()}/account-sample/`;
async function prepare() {
  await ready();
  cpSync(fileURLToPath(new URL('../../sample', import.meta.url)), path.join(folder, 'sample'), { recursive: true });
}

/** The sample in a tab, on its title screen. */
async function sample({ query = '', ...options } = {}) {
  await prepare();
  const tab = await open(`${address()}${query}`, options);
  if (!query) await section(tab, 'title');
  return tab;
}

// The sample moves nothing, and a tab behind another draws no frame: a plain look does.
const section = (tab, name) => tab.wait(`document.querySelector('#${name}').checkVisibility()`);
const words = async (tab, selector) => (await tab.text(selector)).replace(/\s+/g, ' ').trim();
const orders = () => stored.rows('orders');
const owned = async () => (await orders()).filter((row) => row.state === 'owned');

/** From the title screen to the end of the free part, where the offer or Carry on stands. */
async function walk(tab) {
  await tab.click('#play');
  await section(tab, 'one');
  await tab.click('#end-one');
  await tab.wait("['offer', 'carry'].some((name) => !document.getElementById(name).hidden)");
}

/** The tab that the last press opened, besides those in `known`. */
async function openedBy(tab, ...known) {
  let found;
  await until(async () => {
    found = (await tabsOf(tab)).find((each) => each !== tab && !known.includes(each));
    return Boolean(found);
  }, 'a new tab');
  return watch(found);
}

const buyReady = (tab) => tab.wait(`location.pathname === '/buy/sample'
  && document.querySelector('#buttons')?.dataset.ready !== undefined && document.querySelector('#loading').hidden`);
const onStripe = (tab) => tab.wait("location.hostname === 'checkout.csarko.localhost' && document.readyState === 'complete'");
async function press(tab, label = 'Pay') {
  await onStripe(tab);
  await tab.eval(`[...document.querySelectorAll('button')].find((each) => each.textContent === '${label}').id = 'them'`);
  await tab.click('#them');
}
const putting = (selector, value) => `(() => {
  const field = document.querySelector('${selector}');
  field.value = ${JSON.stringify(value)};
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
const put = (tab, selector, value) => tab.eval(putting(selector, value));
/** The same in the frame of the window. */
const putIn = (tab, selector, value) => tab.inFrame(putting(selector, value));

/** On the buy page: as `who` at Google, with the form for somebody new, as far as Stripe's page. */
async function toStripeByGoogle(tab, who = 'Ada') {
  await buyReady(tab);
  await tab.click('#google');
  await choose(tab, who);
  await tab.wait(`location.hostname === 'checkout.csarko.localhost' || Boolean(document.querySelector(
    '[data-view="form"]:not([hidden]), #account:not([hidden]), #is-you:not([hidden])'))`);
  if (await tab.eval("location.pathname === '/finish'")) {
    await tab.click('#agreed');
    await tab.click('#make');
  }
  await onStripe(tab);
}

/** Buys again in a browser that has had a refund: whoever is signed in pays, or the address is typed again. */
async function toPayAgain(tab, how) {
  await buyReady(tab);
  if (how !== 'Google') return toStripeByAddress(tab);
  await continueSignedIn(tab);
  return onStripe(tab);
}

/** "Continue to payment" of somebody signed in, who is asked first where this browser has no note of them. */
async function continueSignedIn(tab) {
  await buyReady(tab);
  await tab.front();
  if (await tab.eval("!document.querySelector('#is-you').hidden")) await tab.click('#yes');
  await visible(tab, '#pay');
  await tab.click('#pay');
}

/** The same with a typed address. */
async function toStripeByAddress(tab, typed = SAM) {
  await buyReady(tab);
  await tab.click('#with-email');
  await visible(tab, '#email-address');
  await put(tab, '#email-address', typed);
  await tab.click('#agreed');
  await tab.click('#send');
  await onStripe(tab);
}

const WAYS = { Google: toStripeByGoogle, 'an address': toStripeByAddress };

/** From the offer to "It's yours." in a new tab, which is given. */
async function buyFrom(tab, how = 'Google', known = []) {
  await tab.click('#keep');
  const other = await openedBy(tab, ...known);
  await section(tab, 'paused');
  await WAYS[how](other);
  await press(other);
  await shown(other, 'yours');
  return other;
}

/** Carry on, and the paid text is there. */
async function carryOn(tab) {
  await section(tab, 'carry');
  await tab.click('#carry-on');
  await reads(tab);
}
const reads = async (tab) => {
  await section(tab, 'two');
  await tab.wait(`document.querySelector('#text').textContent.trim() === ${JSON.stringify(PAID_TEXT)}`);
};
/** The paid text is refused: the offer stands, and nothing of the paid part can be had. */
async function locked(tab) {
  await section(tab, 'offer');
  // Asked for by name, with Resume or ?part=two: it has not just played the free part.
  assert.equal(await words(tab, '#offer p'), 'The rest of Sample is under a minute. Pay once.');
  assert.equal(await tab.eval("document.querySelector('#two').hidden"), true);
  assert.equal(await tab.eval("document.querySelector('#text').textContent"), '');
}

/** The sample as it is after a reload, at the paid chapter: Resume. */
async function resume(tab) {
  await tab.go(address());
  await section(tab, 'title');
  assert.equal(await words(tab, '#play'), 'Resume');
  await tab.click('#play');
  await tab.wait("['offer', 'carry', 'cant'].some((name) => !document.getElementById(name).hidden)");
}

/** What a browser says of a file or a service that it was refused: not a fault of the page. */
function quiet(tab) {
  const left = tab.problems.filter((each) => !/files\.csarko|Failed to load resource|net::ERR_|\/api\/|v1\/account\.js/.test(each));
  tab.problems.splice(0, tab.problems.length, ...left);
}

/** Cancel on the account page of this browser, confirmed, and back in the sample. */
async function refund(tab) {
  await tab.go(`${origin()}/?back=sample`);
  await tab.wait("Boolean(document.querySelector('#bought-list [data-part=\"cancel\"]:not([hidden]), "
    + "#paid-list [data-part=\"cancel\"]:not([hidden])'))");
  await visible(tab, '[data-part="cancel"]:not([hidden])');
  await tab.click('[data-part="cancel"]:not([hidden])');
  await shown(tab, 'refund');
  await tab.click('#refund-now');
  await shown(tab, 'refunded');
}

async function shots(tab, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const [width, height] of [[390, 844], [1280, 800]]) {
    await tab.resize(width, height);
    for (const theme of ['dark', 'light']) {
      await tab.scheme(theme);
      await tab.shot(path.join(SHOTS, `sample-${name}-${width}-${theme}.png`));
    }
  }
  await tab.resize(1280, 800);
  await tab.scheme('light');
}

for (const how of Object.keys(WAYS)) {
  test(`new person, new tab, pay, carry on (${how})`, LIMIT, async () => {
    const tab = await sample();
    await walk(tab);
    assert.equal(await words(tab, '#keep'), 'Keep playing, $2.99');
    // True of this title: its paid part is two lines and a film of two seconds.
    assert.equal(await words(tab, '#offer p'), 'That was the free part. The rest of Sample is under a minute. Pay once.');
    if (how === 'Google') await shots(tab, 'offer');
    await tab.click('#keep');
    const other = await openedBy(tab);
    await section(tab, 'paused');
    if (how === 'Google') await shots(tab, 'paused');
    await WAYS[how](other);
    await press(other);
    await shown(other, 'yours');
    await tab.front();
    await section(tab, 'carry');
    assert.equal((await orders())[0].startedAt, null);
    await tab.click('#carry-on');
    await reads(tab);
    assert.notEqual((await orders())[0].startedAt, null);
    await tab.wait("document.querySelector('#film').readyState === 4");
    if (how === 'Google') await shots(tab, 'paid');
  });

  test(`the tab refused: the same in one tab, back at the chapter (${how})`, LIMIT, async () => {
    const tab = await sample({ first: 'window.open = () => null;' });
    await walk(tab);
    await tab.click('#keep');
    await WAYS[how](tab);
    await press(tab);
    await shown(tab, 'yours');
    // Its address is the local copy's own, whose port is not that of this run.
    const way = new URL(await tab.eval("document.querySelector('#play').href"));
    assert.equal(way.pathname + way.search, '/account-sample/?part=two');
    // This is the game's own tab: the button goes back to the game, with no word of closing it.
    await tab.click('#leave');
    await tab.wait("location.pathname === '/account-sample/' || location.protocol === 'chrome-error:'");
    quiet(tab);
    await tab.go(`${games()}${way.pathname}${way.search}`);
    await section(tab, 'carry');
    assert.equal(await tab.eval('location.search'), '?part=two');
    await carryOn(tab);
  });

  test(`pay, close the tab at once, come back: open (${how})`, LIMIT, async () => {
    const tab = await sample();
    await walk(tab);
    await tab.click('#keep');
    const other = await openedBy(tab);
    await WAYS[how](other);
    await press(other);
    // Closed the moment the money is taken, before any page says so.
    await until(async () => (await orders()).some((row) => stripe.session(row.id).status === 'complete'));
    await other.close();
    await tab.front();
    await carryOn(tab);
  });

  test(`pay, and Stripe's message never comes: open (${how})`, LIMIT, async () => {
    const tab = await sample();
    await walk(tab);
    stripe.auto = false;
    await tab.click('#keep');
    const other = await openedBy(tab);
    await WAYS[how](other);
    // Paid at Stripe, and the buyer never comes back from there.
    stripe.pay((await orders())[0].id);
    await other.close();
    await tab.front();
    await carryOn(tab);
  });
}

for (const how of Object.keys(WAYS)) {
  test(`refund before the start: locked at the next open; buy again: open; refund again: "support" (${how})`, LIMIT,
    async () => {
      const tab = await sample();
      await walk(tab);
      (await buyFrom(tab, how)).close();
      await tab.front();
      await section(tab, 'carry');
      await refund(tab);
      await resume(tab);
      await locked(tab);
      later(60_000);
      await tab.click('#keep');
      const again = await openedBy(tab);
      await toPayAgain(again, how);
      await press(again);
      await shown(again, 'yours');
      await again.close();
      await tab.front();
      await section(tab, 'carry');
      await refund(tab);
      await resume(tab);
      await locked(tab);
      later(60_000);
      await tab.click('#keep');
      const third = await openedBy(tab);
      // Twice refunded: the page says so as it opens, and has no way to pay.
      await buyReady(third);
      await visible(third, '#start-says [data-say="support"]');
      assert.match(await words(third, '#start-says'), /^To buy this again, write to support\.$/);
      await visible(third, '#ways', false);
      await visible(third, '#account', false);
      assert.equal((await owned()).length, 0);
      await third.close();
      await tab.front();
      await resume(tab);
      await locked(tab);
    });

  test(`with a US address: paid and back in the sample, not yet carried on: the button is there; Carry on: it is gone, `
    + `and the profile says since when (${how})`, LIMIT, async () => {
    const tab = await sample();
    await walk(tab);
    (await buyFrom(tab, how)).close();
    await tab.front();
    await section(tab, 'carry');
    // Somebody who is back and has not pressed, and somebody who plays the free part again: nothing has started.
    const notStarted = async () => {
      await section(tab, 'carry');
      await tab.go(`${origin()}/?back=sample`);
      await visible(tab, '[data-part="cancel"]');
      assert.equal((await orders())[0].startedAt, null);
    };
    await resume(tab);
    await notStarted();
    await tab.go(address());
    await section(tab, 'title');
    await tab.eval('localStorage.clear()');
    await tab.reload();
    await walk(tab);
    await notStarted();
    await resume(tab);
    await carryOn(tab);
    await tab.go(`${origin()}/?back=sample`);
    await tab.wait("document.body.innerText.includes('You started the paid part on ')");
    assert.equal(await tab.eval("Boolean(document.querySelector('[data-part=\"cancel\"]:not([hidden])'))"), false);
  });

  test(`with a German address: played to the end, and the refund goes through (${how})`, LIMIT, async () => {
    stripe.country = 'DE';
    const tab = await sample();
    await walk(tab);
    (await buyFrom(tab, how)).close();
    await tab.front();
    await carryOn(tab);
    await tab.eval("document.querySelector('#film').play()");
    await visible(tab, '#end');
    await refund(tab);
    later(60_000);
    await resume(tab);
    await locked(tab);
    assert.equal((await orders())[0].state, 'refunded');
  });

  test(`dispute opened: locked; won: open (${how})`, LIMIT, async () => {
    const tab = await sample();
    await walk(tab);
    (await buyFrom(tab, how)).close();
    await tab.front();
    await section(tab, 'carry');
    const [{ id }] = await orders();
    const dispute = stripe.dispute(id, 'needs_response');
    await until(async () => (await orders())[0].state === 'disputed');
    later(60_000);
    await resume(tab);
    await locked(tab);
    stripe.dispute(dispute.id, 'won');
    await until(async () => (await orders())[0].state === 'owned');
    later(60_000);
    await resume(tab);
    await carryOn(tab);
  });
}

/** Presses Tab until `expression` of the focused element is true, then `key`. */
async function keyTo(tab, expression, key = 'Enter') {
  await tab.wait("document.readyState === 'complete'");
  for (let i = 0; i < 40; i += 1) {
    if (await tab.eval(`Boolean(document.activeElement && (${expression})(document.activeElement))`)) {
      await tab.press(key);
      return;
    }
    await tab.press('Tab');
  }
  assert.fail(`the keyboard does not reach ${expression}`);
}
const id = (name) => `(element) => element.id === '${name}'`;
const says = (text) => `(element) => element.textContent.trim() === '${text}'`;

for (const how of Object.keys(WAYS)) {
  test(`the whole purchase with the keyboard only (${how})`, LIMIT, async () => {
    const tab = await sample();
    await keyTo(tab, id('play'));
    await section(tab, 'one');
    await keyTo(tab, id('end-one'));
    await section(tab, 'offer');
    await keyTo(tab, id('keep'));
    const other = await openedBy(tab);
    await buyReady(other);
    if (how === 'Google') {
      await keyTo(other, id('google'));
      await other.wait("location.hostname === 'google.csarko.localhost' && document.readyState === 'complete'");
      await keyTo(other, says('Ada'));
      await shown(other, 'form');
      await keyTo(other, id('agreed'), 'Space');
      await keyTo(other, id('make'));
    } else {
      await keyTo(other, id('with-email'));
      await visible(other, '#email-address');
      // The field has the focus as the form opens.
      await other.wait("document.activeElement.id === 'email-address'");
      await other.type('sam');
      await put(other, '#email-address', SAM);
      await keyTo(other, id('agreed'), 'Space');
      await keyTo(other, id('send'));
    }
    await onStripe(other);
    await keyTo(other, says('Pay'));
    await shown(other, 'yours');
    await tab.front();
    await section(tab, 'carry');
    await keyTo(tab, id('carry-on'));
    await reads(tab);
  });
}

for (const how of Object.keys(WAYS)) {
  test(`two tabs, Continue to payment in both: one open checkout at the fake Stripe (${how})`, LIMIT, async () => {
    const tab = await sample(how === 'Google' ? { as: await member('Ada', { keep: true }) } : {});
    await walk(tab);
    await tab.click('#keep');
    const one = await openedBy(tab);
    await buyReady(one);
    await tab.front();
    await tab.click('#paused [data-leave]');
    await tab.click('#play');
    await section(tab, 'offer');
    await tab.click('#keep');
    const two = await openedBy(tab, one);
    await buyReady(two);
    for (const each of [one, two]) {
      if (how === 'Google') await continueSignedIn(each).then(() => onStripe(each));
      else await toStripeByAddress(each);
    }
    const open = (await orders()).filter((row) => stripe.session(row.id).status === 'open');
    assert.equal(open.length, 1);
    await press(two);
    await shown(two, 'yours');
    await tab.front();
    await carryOn(tab);
  });
}

test('two tabs with two addresses: one payment, and it belongs to the address on the page that was paid', LIMIT,
  async () => {
    const tab = await sample();
    await walk(tab);
    await tab.click('#keep');
    const one = await openedBy(tab);
    await buyReady(one);
    await tab.front();
    await tab.click('#paused [data-leave]');
    await tab.click('#play');
    await section(tab, 'offer');
    await tab.click('#keep');
    const two = await openedBy(tab, one);
    await buyReady(two);
    await toStripeByAddress(one, 'ray@example.com');
    await toStripeByAddress(two, SAM);
    assert.equal((await orders()).filter((row) => stripe.session(row.id).status === 'open').length, 1);
    await press(two);
    await shown(two, 'yours');
    assert.equal(await words(two, '#their-address'), SAM);
    const [paid, ...more] = await owned();
    assert.deepEqual(more, []);
    assert.equal((await stored.rows('typed')).find((row) => row.id === paid.id).address, SAM);
    await one.reload();
    await one.wait("document.readyState === 'complete'");
    assert.equal(await one.eval("[...document.querySelectorAll('button')].some((each) => each.textContent === 'Pay')"), false);
    quiet(one);
    await tab.front();
    await carryOn(tab);
  });

/** Signs the tab of a second browser in from the sample's offer, with Google or with a code. */
async function signInFrom(tab, how, typed = SAM) {
  // The window over the sample, which is shut by itself once the title turns out to be theirs. It is on its way
  // once the sample has asked what is owned, and a press before it has come would open a tab.
  await windowCame(tab);
  await tab.click('#have');
  await standing(tab);
  await showingIn(tab, '#ready');
  if (how === 'Google') {
    await pressIn(tab, '#google');
    const other = await openedBy(tab);
    await choose(other, 'Ada');
  } else {
    await putIn(tab, '#email-address', typed);
    await pressIn(tab, '#send-code');
    await showingIn(tab, '#code-form');
    await running().idle();
    await putIn(tab, '#code', /^\d{6}/.exec(mail.mailsTo(typed).at(-1).text)[0]);
    await pressIn(tab, '#code-send');
    // An account that a payment made is asked once what a new one is asked.
    await showingIn(tab, '#agreed');
    await putIn(tab, '#country', 'US');
    await pressIn(tab, '#agreed');
    await pressIn(tab, '#make');
  }
  await tab.front();
  await tab.wait("!document.querySelector('cs-window')");
}

for (const how of Object.keys(WAYS)) {
  test(`another browser: sign in with Google, or address and code: the whole title is open (${how})`, LIMIT, async () => {
    const first = await sample();
    await walk(first);
    (await buyFrom(first, how)).close();
    await first.front();
    await section(first, 'carry');

    const tab = await sample();
    await walk(tab);
    await section(tab, 'offer');
    await signInFrom(tab, how === 'Google' ? 'Google' : 'a code');
    await tab.front();
    await carryOn(tab);
    await tab.eval("document.querySelector('#film').play()");
    await visible(tab, '#end');
  });
}

test('a slip in the address: Change it on "It\'s yours", then the code in another browser with the right one', LIMIT,
  async () => {
    const first = await sample();
    await walk(first);
    await first.click('#keep');
    const buy = await openedBy(first);
    await toStripeByAddress(buy, 'sma@example.com');
    await press(buy);
    await shown(buy, 'yours');
    await buy.click('#change');
    await visible(buy, '#new-address');
    await put(buy, '#new-address', SAM);
    await buy.click('#save');
    await buy.wait(`document.querySelector('#their-address').textContent === '${SAM}'`);

    const tab = await sample();
    await walk(tab);
    await signInFrom(tab, 'a code');
    await tab.front();
    await carryOn(tab);
  });

test('"blocked": the sample asks for a click, then goes on', LIMIT, async () => {
  const tab = await sample({
    first: `Object.defineProperty(Navigator.prototype, 'userActivation', {
      configurable: true, get: () => ({ isActive: !window.block, hasBeenActive: true }),
    }); window.block = true;`,
  });
  await walk(tab);
  await tab.click('#keep');
  await section(tab, 'blocked');
  assert.equal(await words(tab, '#again'), 'Click, tap or press Enter to continue');
  assert.equal((await tabsOf(tab)).length, 1);
  await tab.eval('window.block = false');
  await tab.click('#again');
  await section(tab, 'paused');
  const other = await openedBy(tab);
  await toStripeByGoogle(other);
  await press(other);
  await shown(other, 'yours');
  await tab.front();
  await carryOn(tab);
});

test('cancel at Google, at the form and at Stripe: still paused, nothing charged', LIMIT, async () => {
  const tab = await sample();
  await walk(tab);
  await tab.click('#keep');
  const other = await openedBy(tab);
  const stillPaused = async () => {
    await tab.front();
    await section(tab, 'paused');
    // Coming back to the title asks how it stands. The next press waits for that answer.
    await delay(100);
    await until(() => tab.calls.every((call) => call.to !== null));
    assert.deepEqual((await orders()).filter((row) => stripe.session(row.id).status === 'complete'), []);
  };
  await buyReady(other);
  await other.click('#google');
  await choose(other, 'Cancel');
  await buyReady(other);
  await stillPaused();
  // At the form that asks a new person: the tab is closed there.
  await other.click('#google');
  await choose(other, 'Ada');
  await shown(other, 'form');
  await other.close();
  await stillPaused();
  assert.deepEqual(await orders(), []);
  await tab.click('#paused [data-leave]');
  await tab.click('#play');
  await section(tab, 'offer');
  await tab.click('#keep');
  const again = await openedBy(tab);
  await toStripeByAddress(again);
  await press(again, 'Cancel');
  await buyReady(again);
  await stillPaused();
  await tab.click('#check');
  await tab.wait("!document.querySelector('#check').disabled");
  await section(tab, 'paused');
  assert.equal((await owned()).length, 0);
  await resume(tab);
  await locked(tab);
});

test('Not now while Carry on is on its way: the title screen stays', LIMIT, async () => {
  const tab = await sample();
  await walk(tab);
  (await buyFrom(tab)).close();
  await tab.front();
  await section(tab, 'carry');
  const start = onHold(null);
  tab.answer('/api/open', start.how);
  await tab.click('#carry-on');
  await tab.click('#carry [data-leave]');
  await section(tab, 'title');
  start.release();
  await until(async () => (await orders())[0].startedAt !== null);
  await tab.wait("!document.querySelector('#carry-on').disabled");
  await section(tab, 'title');
  assert.equal(await tab.eval("document.querySelector('#text').textContent"), '');
});

test('a film is refused as the person leaves: the title screen stays', LIMIT, async () => {
  const tab = await sample();
  await walk(tab);
  (await buyFrom(tab)).close();
  await tab.front();
  await carryOn(tab);
  // Nothing kept and no service: the new address that is asked for does not come.
  const renewal = onHold('cut');
  tab.answer('/api/open', renewal.how);
  await tab.eval("localStorage.removeItem('csl.pass.sample'); document.querySelector('#film').dispatchEvent(new Event('error'))");
  await until(() => tab.calls.some((call) => call.path === '/api/open' && call.to === null));
  await tab.click('#two [data-leave]');
  await section(tab, 'title');
  renewal.release();
  await until(() => tab.calls.every((call) => call.to !== null));
  await delay(300);
  await section(tab, 'title');
  quiet(tab);
});

test('the service down in the free part: nothing is noticed; at the offer: "Buying is off for the moment."', LIMIT,
  async () => {
    // Somebody whom the service has seen, and a new visitor, whom the script answers without asking.
    const ada = await member('Ada', { keep: true });
    for (const as of [ada, undefined]) {
      const tab = await sample({ as, answers: { '/api/open': 'cut', '/api/note': 'cut' } });
      await walk(tab);
      await section(tab, 'offer');
      if (as) {
        await tab.click('#keep');
        await tab.wait(`document.querySelector('#says').textContent === '${OFF}'`);
        assert.equal((await tabsOf(tab)).length, 1);
      } else {
        tab.answer('/api/offer', 'cut');
        await tab.click('#keep');
        const other = await openedBy(tab);
        await buyReady(other);
        other.answer('/api/offer', 'cut');
        await other.reload();
        await visible(other, '#start-says [data-say="trouble"]');
        assert.equal(await words(other, '#start-says'),
          'Something is not working here right now. Try again in a minute.');
        quiet(other);
      }
      quiet(tab);
    }

    // The script itself does not come: the free part is as ever, and there is nothing to buy with.
    // In both places: the ordinary one, and that of an English browser, which comes first.
    const scripts = ['v1', 'l/en/v1'].map((each) => path.join(folder, 'public', 'local', each, 'account.js'));
    for (const script of scripts) renameSync(script, `${script}.away`);
    try {
      const tab = await sample();
      await walk(tab);
      assert.equal(await words(tab, '#keep'), 'Keep playing');
      await tab.click('#keep');
      await tab.wait(`document.querySelector('#says').textContent === '${OFF}'`);
      quiet(tab);
    } finally {
      for (const script of scripts) renameSync(`${script}.away`, script);
    }
  });

test('the service down for an owner: it opens with the kept ticket', LIMIT, async () => {
  const tab = await sample();
  await walk(tab);
  (await buyFrom(tab)).close();
  await tab.front();
  await carryOn(tab);
  tab.answer('/api/open', 'cut');
  await resume(tab);
  await carryOn(tab);
  // With nothing kept there is nothing to go by.
  await tab.eval("localStorage.removeItem('csl.pass.sample')");
  await resume(tab);
  await section(tab, 'cant');
  assert.equal(await words(tab, '#cant p'), CANT);
  quiet(tab);
});

test('after a test play the service\'s log holds no person, title, address or code', LIMIT, async () => {
  const from = running().lines.length;
  const tab = await sample();
  await walk(tab);
  (await buyFrom(tab, 'an address')).close();
  await tab.front();
  await carryOn(tab);
  const second = await sample();
  await walk(second);
  await signInFrom(second, 'a code');
  await second.front();
  await carryOn(second);
  const code = /^\d{6}/.exec(mail.mailsTo(SAM).at(-1).text)[0];
  const [order] = await orders();
  const lines = running().lines.slice(from);
  assert.ok(lines.length > 0);
  for (const secret of [/sample/i, /sam@/, /example\.com/, new RegExp(code), new RegExp(order.person), new RegExp(order.id),
    /Ada/,]) {
    assert.deepEqual(lines.filter((line) => secret.test(line)), [], String(secret));
  }
});

test('the paid film plays, and goes on with a new address after a refusal', LIMIT, async () => {
  const tab = await sample();
  await walk(tab);
  (await buyFrom(tab)).close();
  await tab.front();
  await carryOn(tab);
  const film = () => tab.eval("[document.querySelector('#film').currentTime, document.querySelector('#film').src]");
  await tab.eval("document.querySelector('#film').play()");
  await visible(tab, '#end');

  // In the middle of it: a new address, and the same second.
  await tab.eval("document.querySelector('#film').currentTime = 1.2");
  const [, before] = await film();
  // A day on, the service's new address is another one.
  later(DAY);
  await tab.eval("document.querySelector('#film').dispatchEvent(new Event('error'))");
  await tab.wait(`document.querySelector('#film').src !== ${JSON.stringify(before)}
    && document.querySelector('#film').readyState >= 1`);
  assert.ok(Math.abs((await film())[0] - 1.2) < 0.3, String((await film())[0]));

  // The delivery refuses the kept address: its time is over there, and not yet in this browser.
  await resume(tab);
  later(2 * DAY);
  const kept = await tab.eval("JSON.parse(localStorage['csl.pass.sample']).ticket");
  await tab.click('#carry-on');
  await reads(tab);
  await tab.wait(`!document.querySelector('#film').src.includes(${JSON.stringify(kept)})`);
  await tab.wait("document.querySelector('#film').readyState === 4");
  await tab.eval("document.querySelector('#film').play()");
  await visible(tab, '#end');
  quiet(tab);
});

test('every route in the service\'s own list that is for the pages is 403 from games. and films.; open, owned, note '
  + 'and out are the only ones that are not', LIMIT, async () => {
  await prepare();
  const { port, host } = new URL(origin());
  const from = [games(), games().replace('games.', 'films.')];
  const ask = (route, site) => send(`http://127.0.0.1:${port}${route.path}`, {
    method: route.method, headers: { host, origin: site, 'content-type': 'application/json' }, body: '{}',
  });
  const pages = running().routes.filter((route) => route.who === 'page');
  assert.ok(pages.length > 15, String(pages.length));
  for (const route of pages) {
    for (const site of from) assert.equal((await ask(route, site)).status, 403, `${route.path} from ${site}`);
  }
  const titles = running().routes.filter((route) => route.who === 'title');
  assert.deepEqual(titles.map((route) => route.path).sort(), ['/api/note', '/api/open', '/api/out', '/api/owned']);
  for (const route of titles) {
    for (const site of from) assert.notEqual((await ask(route, site)).status, 403, `${route.path} from ${site}`);
  }
  assert.deepEqual(running().routes.filter((route) => !['page', 'title'].includes(route.who)).map((route) => route.path)
    .filter((each) => each.startsWith('/api/')), []);
});
