// The codes by email in a real browser, against the stand-ins for Google, Stripe and Amazon.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { FORM, createBrowser, newKept } from '../helpers.mjs';
import {
  SHORT, TRIP, address, at, bodies, give, later, member, onPath, open, origin, running, says, shown, stored, until,
  visible,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const SENT = 'If something here was bought with this address, a code is on its way. Bought it with Google? Go back '
  + 'and use Google.';
const NOTHING = 'Nothing after a minute? Look in spam, check the address, or ask again. Still nothing? Write to '
  + 'support@csarko.sh.';
const BACK = 'This address takes no mail. Please check the spelling.';
const OFF = 'Codes by email are off for the moment.';
const HERE = 'Your purchase is here. We need this once.';
// The four waits before a look at the mail, taken short. The last is as long as a call may take: that one stays.
const LOOKS = `const patient = window.setTimeout.bind(window);
${[5_000, 10_000, 15_000, 30_000].map((ms) => SHORT(ms, 30)).join('\n')}
{
  const later = window.setTimeout;
  window.setTimeout = (run, ...rest) => (String(run).includes('.abort()') ? patient : later)(run, ...rest);
}`;

let stripe;
let mail;
beforeEach(async () => {
  ({ stripe, mail } = running().fakes);
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false });
  mail.mood = 'ok';
  // A day of its own, so that no count of mails from the test before is met.
  later(2 * 24 * 60 * 60 * 1000);
  for (const name of ['orders', 'typed', 'kept', 'days', 'switches', 'counts', 'mails']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
});

/** Somebody who has paid for Noise Floor with this address: the browser that did. */
async function buyer(email) {
  const who = createBrowser(origin());
  const made = await who.call('/api/checkout', {
    title: 'noisefloor', address: email, form: { ...FORM, record: false }, keep: true,
  });
  stripe.pay(made.body.id);
  await stripe.send('checkout.session.completed', made.body.id);
  return who;
}

const mails = async (email) => {
  await running().idle();
  return mail.mailsTo(email);
};
const codeTo = async (email) => /^\d{6}/.exec((await mails(email)).at(-1).text)[0];
const put = (tab, selector, value) => tab.eval(`document.querySelector('${selector}').value = ${JSON.stringify(value)}`);
const text = async (tab, selector) => (await tab.text(selector)).replace(/\s+/g, ' ').trim();

/** Types an address on /signin and asks for a code, until the field for it is there. */
async function askOn(tab, email) {
  await visible(tab, '#ready');
  await put(tab, '#email-address', email);
  await tab.click('#send-code');
  await visible(tab, '#code-form');
}

async function typeCode(tab, code) {
  await put(tab, '#code', code);
  await tab.click('#code-send');
}

test('a second device: the address, the code, "Your purchase is here. We need this once.", the title open', LIMIT,
  async () => {
    await buyer('sam@example.com');
    const tab = await open('/signin?title=noisefloor&have=1');
    await askOn(tab, 'sam@example.com');
    await typeCode(tab, await codeTo('sam@example.com'));
    await shown(tab, 'form');
    assert.equal(await text(tab, '#paid'), HERE);
    await visible(tab, '#who', false);
    await visible(tab, '#refund', false);
    assert.equal(await text(tab, '#make'), 'Continue');
    await put(tab, '#country', 'US');
    await tab.eval("document.querySelector('#country').dispatchEvent(new Event('change', { bubbles: true }))");
    await visible(tab, '#record-switch');
    await tab.click('#agreed');
    await tab.click('#make');
    await onPath(tab, '/bought?title=noisefloor');
    await shown(tab, 'yours');
    assert.equal((await stored.rows('people'))[0].country, 'US');
  });

test('"If something here was bought with this address, a code is on its way. Bought it with Google? Go back and use Google." '
  + 'for every address, and after a minute "Nothing after a minute? Look in spam, check the address, or ask again. Still '
  + 'nothing? Write to support@csarko.sh."', LIMIT, async () => {
  await buyer('sam@example.com');
  for (const email of ['sam@example.com', 'nobody@example.com']) {
    const tab = await open('/signin', { first: LOOKS });
    await askOn(tab, email);
    assert.equal(await text(tab, '#code-block > p'), SENT);
    assert.equal(await text(tab, '#code-address'), email);
    await visible(tab, '#ways', false);
    await visible(tab, '#email-way', false);
    await says(tab, 'mail-says', 'nothing');
    assert.equal(await text(tab, '#mail-says'), NOTHING);
    assert.equal(bodies(tab, '/api/mail').length, 4, email);
  }
});

test('It\'s yours: Send me a code to check it; the address comes back: "This address takes no mail. Please check the '
  + 'spelling."; Change it; a code to the new one', LIMIT, async () => {
  const who = await buyer('ray@example.com');
  mail.comesBack('ray@example.com');
  const tab = await open('/bought?title=noisefloor', { as: who, first: LOOKS });
  await shown(tab, 'yours');
  await tab.click('#send-code');
  await visible(tab, '#code-form');
  await visible(tab, '#send-code', false);
  await says(tab, 'mail-says', 'back');
  assert.equal(await text(tab, '#mail-says'), BACK);
  const had = (await mails('sam@example.com')).length;
  await tab.click('#change');
  await put(tab, '#new-address', 'sam@example.com');
  await tab.click('#save');
  await visible(tab, '#code-form', false);
  await visible(tab, '#send-code');
  await tab.click('#send-code');
  await visible(tab, '#code-form');
  assert.equal(await text(tab, '#code-address'), 'sam@example.com');
  assert.equal((await mails('sam@example.com')).length, had + 1);
});

test('the page is unloaded while its owner looks for the mail: it comes back with the address and the field for the code',
  LIMIT, async () => {
    await buyer('sam@example.com');
    const tab = await open('/signin');
    await askOn(tab, 'sam@example.com');
    await tab.reload();
    await visible(tab, '#code-form');
    assert.equal(await text(tab, '#code-address'), 'sam@example.com');
    await visible(tab, '#email-way', false);
    await typeCode(tab, await codeTo('sam@example.com'));
    await shown(tab, 'form');

    const bought = await buyer('lee@example.com');
    const theirs = await open('/bought?title=noisefloor', { as: bought });
    await shown(theirs, 'yours');
    await theirs.click('#send-code');
    await visible(theirs, '#code-form');
    await theirs.reload();
    await shown(theirs, 'yours');
    await visible(theirs, '#code-form');
  });

test('the code pasted with a space in the middle is taken; the field is for digits and offers the code from the mail',
  LIMIT, async () => {
    await buyer('sam@example.com');
    const tab = await open('/signin');
    await askOn(tab, 'sam@example.com');
    assert.deepEqual(await at(tab, `['inputmode', 'autocomplete'].map((name) => document.querySelector('#code')
      .getAttribute(name))`), ['numeric', 'one-time-code']);
    const code = await codeTo('sam@example.com');
    await typeCode(tab, `${code === '000000' ? '000001' : '000000'}`);
    await says(tab, 'code-says', 'code');
    await typeCode(tab, `${code.slice(0, 3)} ${code.slice(3)}`);
    await shown(tab, 'form');
  });

test('on every account page, the buy page too, the form comes first while the account has no answers', LIMIT,
  async () => {
    await buyer('sam@example.com');
    const who = createBrowser(origin());
    const { kept, keptHash } = newKept();
    const { body } = await who.call('/api/start', {
      provider: 'code', address: 'sam@example.com', keptHash, goal: 'profile', keep: true,
    });
    const answer = await who.call('/api/code', { id: body.id, kept, code: await codeTo('sam@example.com') });
    await who.call('/api/finish', { id: body.id, kept, v: answer.body.v });
    for (const page of ['/', '/signin', '/buy/noisefloor', '/bought?title=noisefloor']) {
      const tab = await open(page, { as: who });
      await shown(tab, 'form');
      assert.equal(await at(tab, 'location.pathname'), '/finish', page);
      assert.equal(await text(tab, '#paid'), HERE, page);
    }
    const tab = await open('/bought?title=noisefloor', { as: who });
    await shown(tab, 'form');
    await put(tab, '#country', 'US');
    await tab.eval("document.querySelector('#country').dispatchEvent(new Event('change', { bubbles: true }))");
    await visible(tab, '#record-switch');
    await tab.click('#agreed');
    await tab.click('#make');
    await onPath(tab, '/bought?title=noisefloor');
    await shown(tab, 'yours');
  });

// The account that a payment made has no answers, and the sign-in on another device goes by /signin: the form
// there comes straight from /api/finish.
test('the form that follows a sign-in from /signin is taken the first time it is sent', LIMIT, async () => {
  await buyer('sam@example.com');
  const tab = await open('/signin');
  await askOn(tab, 'sam@example.com');
  await typeCode(tab, await codeTo('sam@example.com'));
  await shown(tab, 'form');
  await put(tab, '#country', 'US');
  await tab.eval("document.querySelector('#country').dispatchEvent(new Event('change', { bubbles: true }))");
  await visible(tab, '#record-switch');
  await tab.click('#agreed');
  await tab.click('#make');
  await onPath(tab, '/');
  await shown(tab, 'account');
  assert.equal(bodies(tab, '/api/answers').length, 1);
});

test('the form sends nobody to another site', LIMIT, async () => {
  const who = await member('Ada');
  const tab = await open('/finish?answers=https%3A%2F%2Fexample.com%2F', { as: who });
  await onPath(tab, '/');
});

test('the switch codes off: "Codes by email are off for the moment.", and the Google button stays', LIMIT, async () => {
  await running().store.set('switches', 'main', { codes: false });
  // Past the time that a switch is kept.
  later(120_000);
  const tab = await open('/signin');
  await visible(tab, '#ready');
  await put(tab, '#email-address', 'sam@example.com');
  await tab.click('#send-code');
  await says(tab, 'start-says', 'codes-off');
  assert.match(await text(tab, '#start-says'), new RegExp(OFF.replace('.', '\\.')));
  await visible(tab, '#google');
  await visible(tab, '#code-form', false);
});

test('delete with a code: the profile offers it, the code goes to the account\'s address, and the panel is open again',
  LIMIT, async () => {
    await buyer('sam@example.com');
    const who = createBrowser(origin());
    const { kept, keptHash } = newKept();
    const { body } = await who.call('/api/start', {
      provider: 'code', address: 'sam@example.com', keptHash, goal: 'profile', keep: true,
    });
    const answer = await who.call('/api/code', { id: body.id, kept, code: await codeTo('sam@example.com') });
    await who.call('/api/finish', { id: body.id, kept, v: answer.body.v });
    await who.call('/api/answers', { form: FORM, number: (await who.call('/api/me', {})).body.person.number });
    later(20 * 60_000);
    const tab = await open('/', { as: who });
    await shown(tab, 'account');
    await visible(tab, '#by-code');
    await visible(tab, '#with-google', false);
    await tab.click('#delete');
    await visible(tab, '[data-code="delete"]');
    await visible(tab, '[data-again="delete"]', false);
    await tab.click('[data-code="delete"]');
    await onPath(tab, '/signin?fresh=delete');
    await visible(tab, '#ready');
    await visible(tab, '#google', false);
    await visible(tab, '#email-address', false);
    await tab.click('#send-code');
    await visible(tab, '#code-form');
    await visible(tab, '#code-change', false);
    await typeCode(tab, await codeTo('sam@example.com'));
    await onPath(tab, '/');
    await shown(tab, 'account');
    await visible(tab, '#delete-now');
    assert.equal(await at(tab, `sessionStorage.getItem('${TRIP}')`), null);
    await until(async () => (await address(tab)) === '/');
  });

test('the form that a code led to is unloaded: it comes back, and leads on to where its owner was going', LIMIT,
  async () => {
    await buyer('sam@example.com');
    const tab = await open('/signin?title=noisefloor&have=1');
    await askOn(tab, 'sam@example.com');
    await typeCode(tab, await codeTo('sam@example.com'));
    await shown(tab, 'form');
    await tab.reload();
    await shown(tab, 'form');
    assert.equal(await at(tab, 'location.pathname'), '/finish');
    await put(tab, '#country', 'US');
    await tab.eval("document.querySelector('#country').dispatchEvent(new Event('change', { bubbles: true }))");
    await visible(tab, '#record-switch');
    await tab.click('#agreed');
    await tab.click('#make');
    await onPath(tab, '/bought?title=noisefloor');
  });

test('"Ask again" for a delete, in a browser that is signed out by now, shows who is signed in', LIMIT, async () => {
  await buyer('sam@example.com');
  const who = createBrowser(origin());
  const { kept, keptHash } = newKept();
  const { body } = await who.call('/api/start', {
    provider: 'code', address: 'sam@example.com', keptHash, goal: 'profile', keep: true,
  });
  const answer = await who.call('/api/code', { id: body.id, kept, code: await codeTo('sam@example.com') });
  await who.call('/api/finish', { id: body.id, kept, v: answer.body.v });
  await who.call('/api/answers', { form: FORM, number: (await who.call('/api/me', {})).body.person.number });
  const tab = await open('/signin?fresh=delete', { as: who });
  await visible(tab, '#ready');
  await tab.click('#send-code');
  await visible(tab, '#code-form');
  for (const { id } of await stored.rows('sessions')) await running().store.remove('sessions', id);
  await tab.click('#code-again');
  await onPath(tab, '/');
});

test('"Ask again" within a minute sends no mail, and the code that is in the mail still fits', LIMIT, async () => {
  await buyer('sam@example.com');
  const tab = await open('/signin');
  await askOn(tab, 'sam@example.com');
  const code = await codeTo('sam@example.com');
  const had = (await mails('sam@example.com')).length;
  await tab.click('#code-again');
  await until(() => bodies(tab, '/api/start').length === 2);
  // Until the page has its answer the press is still worked on: the field is emptied then, and "Send" does nothing.
  await tab.wait("!document.querySelector('#code-again').hasAttribute('aria-disabled')");
  assert.equal((await mails('sam@example.com')).length, had);
  await typeCode(tab, code);
  await shown(tab, 'form');
});

test('under a code being typed, "Ask again" and "Change the address" stand apart, each 44 px high, and the line for '
  + 'who has no Google account is gone until the field is', LIMIT, async () => {
  await buyer('sam@example.com');
  const tab = await open('/signin?title=noisefloor&have=1');
  await askOn(tab, 'sam@example.com');
  await visible(tab, '#no-google', false);
  const [again, change] = await at(tab, `['#code-again', '#code-change'].map((each) => {
    const { left, right, height } = document.querySelector(each).getBoundingClientRect();
    return { left, right, height };
  })`);
  assert.ok(again.height >= 44 && change.height >= 44);
  assert.ok(change.left - again.right >= 20);
  await tab.click('#code-change');
  await visible(tab, '#no-google');
});
