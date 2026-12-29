// The codes by email, over HTTP, against the stand-ins for Google, Stripe and Amazon.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { startLocal } from '../dev.mjs';
import { LIMITS } from '../limits.mjs';
import { accountNumber } from '../src/people.mjs';
import { idOf } from '../src/sessions.mjs';
import { createStripe } from '../src/stripe.mjs';
import { TITLES } from '../titles.mjs';
import { FORM, SUBS, createBrowser, freePort, newKept, runsAgain, signIn } from './helpers.mjs';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ADA = accountNumber('google', SUBS.Ada);
const ADA_ADDRESS = accountNumber('address', 'ada@example.com');
const CLEO = accountNumber('address', 'cleo@gmail.com');
const DORA = accountNumber('address', 'dora@example.org');
const KIM = accountNumber('address', 'kim@example.com');
const SAM = accountNumber('address', 'sam@example.com');
const COLLECTIONS = ['activity', 'attempts', 'counts', 'days', 'deletions', 'identities', 'kept', 'mails', 'moved',
  'orders', 'people', 'sessions', 'switches', 'typed'];

let clock = Date.UTC(2027, 0, 5, 10);
const now = () => clock;
// The wait before an answer is noted and not taken: a test can hold it.
const waited = [];
let holding = null;
const pause = (ms) => {
  waited.push(ms);
  return holding ?? Promise.resolve();
};

let local;
let stripe;
let mail;

before(async () => {
  local = await startLocal({ port: await freePort(), now, pause, mailTimeout: 200 });
  ({ stripe, mail } = local.fakes);
});
after(() => local?.close());

async function rows(name) {
  const found = [];
  await local.store.each(name, (row) => found.push(row));
  return found;
}

beforeEach(async () => {
  // A day later, at ten: no count of a day before is met, and no switch is still kept.
  clock = Math.floor(clock / DAY) * DAY + 3 * DAY + 10 * HOUR;
  await local.idle();
  for (const name of COLLECTIONS) {
    for (const { id } of await rows(name)) await local.store.remove(name, id);
  }
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false, fixedWhenDone: false });
  Object.assign(mail, { mood: 'ok', delay: 10_000 });
  local.lines.length = 0;
  waited.length = 0;
  holding = null;
});

const browser = () => createBrowser(local.origin);
const get = (name, id) => local.store.get(name, id);
const me = (who) => who.call('/api/me', {});
const answered = ({ status, body }) => [status, body];
const later = (ms) => { clock += ms; };
const tokenOf = (who) => who.cookie('__session');
const sessionOf = (who) => get('sessions', idOf(tokenOf(who)));
const offer = (who, title = 'noisefloor') => who.call('/api/offer', { title });
const move = (who, order, address) => who.call('/api/address', { order, address });
const subjects = (address) => mail.mailsTo(address).map((each) => each.subject);
const codeTo = (address) => /^\d{6}/.exec(mail.mailsTo(address).at(-1).text)[0];
const sentTo = async (address) => {
  await local.idle();
  return mail.mailsTo(address).length;
};
// The mails that a test causes, past those of the tests before it.
const since = async (address) => {
  const before = await sentTo(address);
  return async () => await sentTo(address) - before;
};

/** Continue to payment with a typed address, paid. */
async function buy(who, address = 'sam@example.com', { title = 'noisefloor', paid = true, record = false } = {}) {
  const answer = await who.call('/api/checkout', { title, address, form: { ...FORM, record }, keep: true });
  assert.equal(answer.status, 200, answer.text);
  const { id } = answer.body;
  if (paid) {
    stripe.pay(id);
    await stripe.send('checkout.session.completed', id);
  }
  return id;
}

/** Asks for a code. Gives the answer and what the browser kept. */
async function ask(who, address, more = {}) {
  const { kept, keptHash } = newKept();
  const sent = { provider: 'code', keptHash, goal: 'profile', title: null, chapter: null, keep: false, ...more };
  if (address !== null) sent.address = address;
  const answer = await who.call('/api/start', sent);
  return { answer, kept, id: answer.body?.id };
}

/** The whole way with a code: asked, read in the mail, typed. Gives what `/api/finish` takes. */
async function withCode(who, address, more = {}, box = address) {
  const had = await sentTo(box);
  const asked = await ask(who, address, more);
  assert.equal(asked.answer.status, 200, asked.answer.text);
  assert.equal(await sentTo(box), had + 1, 'no mail');
  const answer = await who.call('/api/code', { id: asked.id, kept: asked.kept, code: codeTo(box) });
  assert.equal(answer.status, 200, answer.text);
  return { id: asked.id, kept: asked.kept, v: answer.body.v };
}

const finish = (who, what) => who.call('/api/finish', what);

async function signInByCode(who, address, more, box) {
  const done = await finish(who, await withCode(who, address, more, box));
  assert.equal(done.status, 200, done.text);
  return done;
}

const wrongFor = (address) => (codeTo(address) === '000000' ? '000001' : '000000');

test('an address with an account, one with a purchase only, one never seen, one of an account by Google\'s ID, one that '
  + 'came back, and one past its limit: the same body, the same status, after two seconds, with mail quick, slow or '
  + 'down', async () => {
  for (const mood of ['ok', 'slow', 'down']) {
    for (const name of COLLECTIONS) {
      for (const { id } of await rows(name)) await local.store.remove(name, id);
    }
    later(DAY);
    mail.mood = 'ok';
    await buy(browser(), 'dora@example.org');
    const dora = browser();
    await signIn(dora, { person: 'Dora' });
    await buy(browser(), 'sam@example.com');
    await signIn(browser(), { person: 'Ada' });
    await buy(browser(), 'kim@example.com');
    mail.comesBack('kim@example.com');
    await buy(browser(), 'lee@example.com');
    await ask(browser(), 'lee@example.com');
    await local.idle();
    mail.mood = mood;
    mail.delay = 500;

    const told = [];
    for (const address of ['dora@example.org', 'sam@example.com', 'nobody@example.com', 'ada@example.com',
      'kim@example.com', 'lee@example.com']) {
      waited.length = 0;
      const { answer } = await ask(browser(), address);
      told.push([answer.status, Object.keys(answer.body), answer.cookies.length]);
      assert.equal(waited.length, 1, address);
      assert.ok(waited[0] > 1000 && waited[0] <= 2000, `${address} waits ${waited[0]}`);
    }
    assert.deepEqual(told, told.map(() => [200, ['id'], 0]), mood);
    await local.idle();
  }
});

test('the answer is not given before the two seconds are over, and it does not wait for the mail', async () => {
  await buy(browser());
  let release;
  holding = new Promise((done) => { release = done; });
  let got = false;
  const asking = ask(browser(), 'sam@example.com').then((each) => { got = true; return each; });
  await delay(100);
  assert.equal(got, false);
  release();
  await asking;

  later(MINUTE);
  holding = null;
  Object.assign(mail, { mood: 'slow', delay: 150 });
  const had = mail.mailsTo('sam@example.com').length;
  await ask(browser(), 'sam@example.com');
  assert.equal(mail.mailsTo('sam@example.com').length, had);
  await local.idle();
  assert.equal(mail.mailsTo('sam@example.com').length, had + 1);
});

test('a mail leaves only for the first two; it goes to the address as it was typed to buy, however it is spelled now',
  async () => {
    await buy(browser(), 'Sam.Buyer@Example.COM');
    const dora = browser();
    await signIn(dora, { person: 'Dora' });
    await buy(browser(), 'dora@example.org');
    await signIn(browser(), { person: 'Ada' });
    const typed = await since('Sam.Buyer@example.com');
    const theirs = await since('dora@example.org');
    for (const address of ['sam.buyer@EXAMPLE.com', 'DORA@example.org', 'nobody@example.com', 'ada@example.com']) {
      await ask(browser(), address);
    }
    assert.equal(await typed(), 1);
    assert.equal(await theirs(), 1);
    for (const address of ['nobody@example.com', 'ada@example.com']) assert.equal(await sentTo(address), 0, address);
  });

test('the mail is the code\'s: its subject, its six digits, the tenant for an address that somebody signed in with and '
  + 'for the rest, and the address for answers', async () => {
  await buy(browser(), 'ray@example.com');
  await ask(browser(), 'ray@example.com');
  await local.idle();
  const [first] = mail.mailsTo('ray@example.com');
  assert.match(first.subject, /^\d{6} is your csarko\.sh code$/);
  assert.equal(first.replyTo, 'support@csarko.sh');
  const other = first.tenant;
  later(MINUTE);
  await signInByCode(browser(), 'ray@example.com');
  later(MINUTE);
  await ask(browser(), 'ray@example.com');
  await local.idle();
  assert.notEqual(mail.mailsTo('ray@example.com').at(-1).tenant, other);
});

test('the right code in the browser that asked opens the account; the same code with another kept value, a second '
  + 'time, or after ten minutes is late', async () => {
  await buy(browser());
  const who = browser();
  const { id, kept } = await ask(who, 'sam@example.com');
  await local.idle();
  const code = codeTo('sam@example.com');
  assert.deepEqual(answered(await who.call('/api/code', { id, kept: newKept().kept, code })), [410, { error: 'late' }]);
  const right = await who.call('/api/code', { id, kept, code });
  assert.equal(right.status, 200, right.text);
  assert.deepEqual(Object.keys(right.body), ['v']);
  assert.deepEqual(answered(await who.call('/api/code', { id, kept, code })), [410, { error: 'late' }]);
  const done = await finish(who, { id, v: right.body.v, kept });
  assert.equal(done.body.done, true, done.text);
  assert.equal((await me(who)).body.person.number, SAM);

  later(MINUTE);
  const second = await ask(who, 'sam@example.com');
  await local.idle();
  later(10 * MINUTE + 1);
  assert.deepEqual(answered(await who.call('/api/code', { id: second.id, kept: second.kept, code: codeTo('sam@example.com') })),
    [410, { error: 'late' }]);
});

test('a code that is not six digits is 400 "code" and counts as no try; one with spaces is taken', async () => {
  await buy(browser());
  const who = browser();
  const { id, kept } = await ask(who, 'sam@example.com');
  await local.idle();
  for (const code of ['12345', '1234567', 'abcdef', '', 123456, null]) {
    assert.deepEqual(answered(await who.call('/api/code', { id, kept, code })), [400, { error: 'code' }], `${code}`);
  }
  assert.equal((await get('attempts', id)).tries, undefined);
  const code = codeTo('sam@example.com');
  assert.equal((await who.call('/api/code', { id, kept, code: ` ${code.slice(0, 3)} ${code.slice(3)} ` })).status, 200);
});

test('five wrong tries, then the right one: late; twenty tries at the same moment compare five', async () => {
  await buy(browser());
  const who = browser();
  const first = await ask(who, 'sam@example.com');
  await local.idle();
  const wrong = wrongFor('sam@example.com');
  for (let i = 0; i < 5; i += 1) {
    assert.deepEqual(answered(await who.call('/api/code', { id: first.id, kept: first.kept, code: wrong })),
      [400, { error: 'code' }]);
  }
  assert.deepEqual(answered(await who.call('/api/code', {
    id: first.id, kept: first.kept, code: codeTo('sam@example.com'),
  })), [410, { error: 'late' }]);

  later(MINUTE);
  const second = await ask(who, 'sam@example.com');
  await local.idle();
  const bad = wrongFor('sam@example.com');
  const all = await Promise.all(Array.from({ length: 20 }, () => (
    who.call('/api/code', { id: second.id, kept: second.kept, code: bad }))));
  assert.deepEqual(all.map((each) => each.status).sort(), [...Array(5).fill(400), ...Array(15).fill(410)]);
});

test('the same for an attempt without a mail, which none of the 1,000,000 codes fits', async () => {
  const who = browser();
  const { id, kept } = await ask(who, 'nobody@example.com');
  const { hash } = await get('attempts', id);
  assert.equal(hash.length, 43);
  for (let i = 0; i < 1_000_000; i += 1) {
    const code = String(i).padStart(6, '0');
    if (createHash('sha256').update(`${id}:${code}`).digest('base64url') === hash) assert.fail('a code fits');
  }
  for (let i = 0; i < 5; i += 1) {
    assert.deepEqual(answered(await who.call('/api/code', { id, kept, code: '123456' })), [400, { error: 'code' }]);
  }
  assert.deepEqual(answered(await who.call('/api/code', { id, kept, code: '123456' })), [410, { error: 'late' }]);
});

test('a try whose transaction runs again counts once, and a right one still gives its value', async () => {
  await buy(browser());
  const who = browser();
  const { id, kept } = await ask(who, 'sam@example.com');
  await local.idle();
  const again = runsAgain(local.store);
  try {
    assert.deepEqual(answered(await who.call('/api/code', { id, kept, code: wrongFor('sam@example.com') })),
      [400, { error: 'code' }]);
    assert.equal((await get('attempts', id)).tries.length, 1);
    const right = await who.call('/api/code', { id, kept, code: codeTo('sam@example.com') });
    assert.equal(right.status, 200, right.text);
    const done = await finish(who, { id, v: right.body.v, kept });
    assert.equal(done.body.done, true, done.text);
  } finally {
    again.undo();
  }
  assert.equal((await me(who)).body.person.number, SAM);
});

test('a purchase that was moved by number: the code goes to that account\'s own address, and the one typed before gets '
  + 'none for it', async () => {
  const dora = browser();
  await signIn(dora, { person: 'Dora' });
  const id = await buy(browser());
  await local.orders.move(id, { number: DORA, address: null }, { by: 'support' });
  const theirs = await since('dora@example.org');
  const old = await since('sam@example.com');
  await ask(browser(), 'dora@example.org');
  await ask(browser(), 'sam@example.com');
  assert.equal(await theirs(), 1);
  assert.equal(await old(), 0);
});

test('a purchase that was moved by number to an account that nobody signed in to: the code goes to the address typed '
  + 'now, and counts on no purchase', async () => {
  const id = await buy(browser());
  await local.orders.move(id, { number: KIM, address: null }, { by: 'support' });
  const had = (await get('mails', id))?.sent ?? 0;
  const theirs = await since('kim@example.com');
  await ask(browser(), 'kim@example.com');
  assert.equal(await theirs(), 1);
  assert.equal((await get('mails', id))?.sent ?? 0, had);
});

test('an owner that was changed at Stripe: the code goes to that account\'s own address, and the one typed before gets '
  + 'none for it', async () => {
  const dora = browser();
  await signIn(dora, { person: 'Dora' });
  const id = await buy(browser());
  await createStripe({ key: stripe.client.key, base: stripe.origin, now }).mark(id, DORA);
  await local.orders.settle(id);
  const theirs = await since('dora@example.org');
  const old = await since('sam@example.com');
  await ask(browser(), 'dora@example.org');
  await ask(browser(), 'sam@example.com');
  assert.equal(await theirs(), 1);
  assert.equal(await old(), 0);
});

test('mail says back only to a browser that has paid with that address; to any other, and before the payment, {}',
  async () => {
    const sam = browser();
    const id = await buy(sam, 'sam@example.com', { paid: false });
    mail.comesBack('sam@example.com');
    const before = await ask(sam, 'sam@example.com');
    assert.deepEqual(answered(await sam.call('/api/mail', { id: before.id })), [200, {}]);
    stripe.pay(id);
    await stripe.send('checkout.session.completed', id);
    later(MINUTE);
    const mine = await ask(sam, 'sam@example.com');
    waited.length = 0;
    assert.deepEqual(answered(await sam.call('/api/mail', { id: mine.id })), [200, { back: true }]);
    const mineWaited = waited.length;
    const other = browser();
    assert.deepEqual(answered(await other.call('/api/mail', { id: mine.id })), [200, {}]);
    const kim = browser();
    await buy(kim, 'kim@example.com');
    assert.deepEqual(answered(await kim.call('/api/mail', { id: mine.id })), [200, {}]);
    assert.deepEqual(answered(await sam.call('/api/mail', { id: 'f'.repeat(64) })), [200, {}]);
    assert.equal(mineWaited, 1);
    assert.equal(waited.length, 4);
    assert.ok(waited.every((each) => each === waited[0]), `${waited}`);
  });

test('mail that did not come back is {} for the payer too', async () => {
  const sam = browser();
  await buy(sam, 'ray@example.org');
  const { id } = await ask(sam, 'ray@example.org');
  assert.deepEqual(answered(await sam.call('/api/mail', { id })), [200, {}]);
});

test('c.l.e.o@gmail.com by code and Cleo\'s Google button are one account; Ada\'s address by code is not Ada\'s Google '
  + 'account', async () => {
  await buy(browser(), 'cleo@gmail.com');
  const byCode = browser();
  await signInByCode(byCode, 'CLEO@gmail.com', {}, 'cleo@gmail.com');
  assert.equal((await me(byCode)).body.person.number, CLEO);
  const byGoogle = browser();
  const { done } = await signIn(byGoogle, { person: 'Cleo' });
  assert.equal(done.body.done, true);
  assert.equal((await me(byGoogle)).body.person.number, CLEO);
  assert.deepEqual((await me(byGoogle)).body.person.ways, ['google', 'address']);

  await buy(browser(), 'ada@example.com');
  const ada = browser();
  await signInByCode(ada, 'ada@example.com');
  assert.equal((await me(ada)).body.person.number, ADA_ADDRESS);
  const google = browser();
  await signIn(google, { person: 'Ada' });
  assert.equal((await me(google)).body.person.number, ADA);
});

test('the first sign-in to an account that a payment made: at once, form: true, the title open, nothing recorded, the '
  + 'record off; answers sets them; an account with answers keeps them', async () => {
  await buy(browser());
  const who = browser();
  const done = await signInByCode(who, 'sam@example.com', { goal: 'have', title: 'noisefloor' });
  assert.deepEqual(done.body, { done: true, next: '/bought?title=noisefloor', form: true, number: SAM });
  const { person } = (await me(who)).body;
  assert.deepEqual([person.country, person.record, person.email, person.ways], [null, false, 'sam@example.com', ['address']]);
  const row = await get('people', SAM);
  assert.deepEqual([row.terms, row.termsAt, row.record], [null, null, false]);
  assert.equal((await offer(who)).body.state, 'owned');
  assert.equal((await offer(who)).body.person.form, true);
  assert.equal((await who.call('/api/bought', { title: 'noisefloor' })).body.form, true);
  const note = await who.call('/api/note', { title: 'noisefloor', kind: 'open', visit: 'A'.repeat(22) },
    { headers: { origin: local.origin.replace('accounts', 'games') } });
  assert.deepEqual(answered(note), [409, { error: 'record-off' }]);
  assert.deepEqual(await rows('activity'), []);
  assert.deepEqual(answered(await who.call('/api/settings', { number: SAM, record: true })), [409, { error: 'form' }]);

  assert.deepEqual(answered(await who.call('/api/answers', { form: { ...FORM, agreed: false }, number: SAM })), [400, { error: 'form' }]);
  const sent = await who.call('/api/answers', { form: { ...FORM, country: 'DE', record: true }, number: SAM });
  assert.equal(sent.status, 200, sent.text);
  assert.deepEqual([sent.body.person.country, sent.body.person.record], ['DE', true]);
  assert.ok(sent.cookies.some((line) => line.startsWith('cs_account_local=S.1.')), `${sent.cookies}`);
  const again = await who.call('/api/answers', { form: { ...FORM, country: 'US', record: false }, number: SAM });
  assert.deepEqual([again.body.person.country, again.body.person.record], ['DE', true]);
  assert.equal((await offer(who)).body.person.form, undefined);
  assert.equal((await browser().call('/api/answers', { form: FORM, number: SAM })).status, 401);

  later(MINUTE);
  const second = browser();
  const done2 = await signInByCode(second, 'sam@example.com');
  assert.deepEqual([done2.body.form, (await get('people', SAM)).country], [undefined, 'DE']);
});

test('so with Google too', async () => {
  await buy(browser(), 'dora@example.org');
  const dora = browser();
  const { done } = await signIn(dora, { person: 'Dora' });
  assert.deepEqual(done.body, { done: true, next: '/', form: true });
  assert.equal((await get('people', DORA)).country, null);
  assert.equal((await offer(dora)).body.state, 'owned');
  assert.equal((await dora.call('/api/answers', { form: FORM, number: DORA })).body.person.country, 'US');
});

test('the form is asked again at the next sign-in while it has no answers, and answers that run again are stored once',
  async () => {
    await buy(browser());
    await signInByCode(browser(), 'sam@example.com');
    later(MINUTE);
    const who = browser();
    assert.equal((await signInByCode(who, 'sam@example.com')).body.form, true);
    const again = runsAgain(local.store);
    let sent;
    try {
      sent = await who.call('/api/answers', { form: FORM, number: SAM });
    } finally {
      again.undo();
    }
    assert.equal(sent.body.person.country, 'US');
  });

test('a sign-in by code whose finishing transaction runs again makes one account and one session', async () => {
  await buy(browser());
  const who = browser();
  const what = await withCode(who, 'sam@example.com');
  const again = runsAgain(local.store);
  try {
    const done = await finish(who, what);
    assert.equal(done.body.done, true, done.text);
  } finally {
    again.undo();
  }
  assert.equal((await me(who)).body.person.number, SAM);
});

test('a sign-in in a browser that holds paid checkouts for this very account: the answers on the newest one\'s typed row '
  + 'become the account\'s, with the record on only if it is still on in this browser too, and no form comes', async () => {
  for (const stillOn of [true, false]) {
    later(DAY);
    const address = stillOn ? 'sam@example.com' : 'kim@example.com';
    const who = browser();
    await buy(who, address, { record: true });
    if (!stillOn) {
      // As the browser's own switch, which comes with the page of a browser that only paid.
      const [token] = [tokenOf(who)];
      const session = await sessionOf(who);
      await local.store.set('sessions', idOf(token), { ...session, own: { ...session.own, record: false } });
    }
    const done = await signInByCode(who, address);
    assert.equal(done.body.form, undefined, address);
    const row = await get('people', accountNumber('address', address));
    assert.deepEqual([row.country, row.terms, row.record], ['US', FORM.terms, stillOn], address);
    assert.ok(row.termsAt instanceof Date, address);
  }
});

test('anybody else who signs in there gets the form, with nothing filled in', async () => {
  await buy(browser(), 'kim@example.com');
  const sam = browser();
  await buy(sam, 'sam@example.com', { record: true });
  const done = await signInByCode(sam, 'kim@example.com');
  assert.equal(done.body.form, true);
  const kim = await get('people', KIM);
  assert.deepEqual([kim.country, kim.record], [null, false]);

  later(MINUTE);
  const ben = browser();
  await buy(ben, 'sam@example.com');
  const { done: google } = await signIn(ben, { person: 'Ben' });
  assert.equal(google.body.done, true);
});

test('a sign-in confirms the paid orders of that account, and /api/address is then 403 confirmed', async () => {
  const sam = browser();
  const id = await buy(sam);
  await signInByCode(sam, 'sam@example.com');
  assert.ok((await get('orders', id)).confirmedAt);
  assert.deepEqual(answered(await move(sam, id, 'kim@example.com')), [403, { error: 'confirmed' }]);
});

test('a title that is no longer sold: its owner still signs in to it on another device, with a code and with Google, '
  + 'and nothing more of it is sold', async () => {
  await buy(browser());
  const ada = browser();
  await signIn(ada);
  const made = await ada.call('/api/checkout', { title: 'noisefloor', number: ADA });
  assert.equal(made.status, 200, made.text);
  stripe.pay(made.body.id);
  await stripe.send('checkout.session.completed', made.body.id);
  const title = TITLES.find((each) => each.id === 'noisefloor');
  const { onSale } = title;
  Object.assign(title, { onSale: [], offSale: onSale });
  try {
    const goal = { goal: 'have', title: 'noisefloor' };
    assert.equal((await signInByCode(browser(), 'sam@example.com', goal)).body.next, '/bought?title=noisefloor');
    assert.equal((await signIn(browser(), goal)).done.body.next, '/bought?title=noisefloor');
    // Somebody who does not own it is not led to where it was sold.
    assert.equal((await signIn(browser(), { person: 'Ben', ...goal })).done.body.next, '/');
    for (const [refused, more] of [['buy', {}], ['have', { title: 'dayhike' }]]) {
      const { answer } = await ask(browser(), 'sam@example.com', { ...goal, goal: refused, ...more });
      assert.deepEqual(answered(answer), [400, { error: 'bad-request' }], refused);
    }
  } finally {
    Object.assign(title, { onSale, offSale: [] });
  }
});

test('delete and download take a code to the account\'s own address', async () => {
  await buy(browser());
  const who = browser();
  await signInByCode(who, 'sam@example.com');
  await who.call('/api/answers', { form: FORM, number: SAM });
  later(15 * MINUTE);
  assert.equal((await who.call('/api/download', { number: SAM })).body.error, 'not-fresh');
  await signInByCode(who, null, { goal: 'download', number: SAM }, 'sam@example.com');
  assert.equal((await who.call('/api/download', { number: SAM })).status, 200);
  later(15 * MINUTE);
  await signInByCode(who, null, { goal: 'delete', number: SAM }, 'sam@example.com');
  const { person } = (await me(who)).body;
  assert.equal((await who.call('/api/delete', { number: SAM, since: person.since })).status, 200);
});

test('a code for another account changes nothing; delete and download need somebody signed in', async () => {
  await buy(browser(), 'sam@example.com');
  await buy(browser(), 'kim@example.com');
  const who = browser();
  await signInByCode(who, 'sam@example.com');
  later(MINUTE);
  const what = await withCode(who, null, { goal: 'delete', number: SAM }, 'sam@example.com');
  const other = browser();
  await signInByCode(other, 'kim@example.com');
  // The browser is signed in to another account by now.
  later(MINUTE);
  await signInByCode(who, 'kim@example.com');
  const answer = await finish(who, what);
  assert.deepEqual(answered(answer), [409, { error: 'other-account' }]);
  assert.equal((await me(who)).body.person.number, KIM);
  assert.ok(await get('people', SAM));

  const stranger = browser();
  assert.equal((await ask(stranger, null, { goal: 'delete', number: SAM })).answer.status, 401);
  assert.deepEqual(answered((await ask(who, null, { goal: 'download', number: SAM })).answer),
    [409, { error: 'other-account' }]);
});

test('an account by Google\'s ID gets no code, and its ways are google alone', async () => {
  const ada = browser();
  await signIn(ada);
  const { body: { person } } = await me(ada);
  assert.deepEqual(person.ways, ['google']);
  const { body } = await ada.call('/api/checkout', { title: 'noisefloor', number: ADA });
  stripe.pay(body.id);
  await stripe.send('checkout.session.completed', body.id);
  assert.deepEqual((await me(ada)).body.person.ways, ['google']);
  const had = await since('ada@example.com');
  assert.equal((await ask(ada, null, { goal: 'delete', number: ADA })).answer.status, 200);
  assert.equal(await had(), 0);
});

test('an account by address with a purchase has the way "address"; one without has not', async () => {
  const cleo = browser();
  await signIn(cleo, { person: 'Cleo' });
  assert.deepEqual((await me(cleo)).body.person.ways, ['google']);
  await buy(browser(), 'cleo@gmail.com');
  assert.deepEqual((await me(cleo)).body.person.ways, ['google', 'address']);
});

test('the 2nd mail to one address within a minute, the 4th in an hour and the 6th in a day are not sent', async () => {
  await buy(browser());
  await signInByCode(browser(), 'sam@example.com');
  later(HOUR);
  const had = await since('sam@example.com');
  const tries = async (ms) => {
    await ask(browser(), 'sam@example.com');
    const got = await had();
    later(ms);
    return got;
  };
  // Within the minute.
  assert.equal(await tries(10 * SECOND), 1);
  assert.equal(await tries(MINUTE), 1);
  assert.equal(await tries(MINUTE), 2);
  assert.equal(await tries(MINUTE), 3);
  // The 4th in the hour.
  assert.equal(await tries(HOUR), 3);
  assert.equal(await tries(MINUTE), 4);
  assert.equal(await tries(HOUR), 4);
  // That was the 5th of the day with the one of the sign-in.
  assert.equal(await tries(HOUR), 4);
  assert.equal(await had(), 4);
});

test('the 11th for one purchase is not, also after it was moved; after a sign-in only the address\'s own limits hold',
  async () => {
    const sam = browser();
    const id = await buy(sam);
    let count = 0;
    const askAt = async (address) => {
      const had = await since(address);
      await ask(browser(), address);
      const got = await had();
      later(2 * MINUTE);
      count += got;
      return got;
    };
    for (let day = 0; day < 2; day += 1) {
      for (let i = 0; i < 5; i += 1) {
        assert.equal(await askAt('sam@example.com'), 1, `day ${day}, ${i}`);
        if (i === 2) later(HOUR);
      }
      later(DAY);
    }
    assert.equal(count, 10);
    assert.equal(await askAt('sam@example.com'), 0);
    assert.equal((await move(sam, id, 'kim@example.com')).status, 200);
    assert.equal(await askAt('kim@example.com'), 0);

    // Somebody has signed in with the address: the purchase's count no longer holds.
    const lee = browser();
    await buy(lee, 'lee@example.com');
    await signInByCode(lee, 'lee@example.com');
    later(DAY);
    for (let day = 0; day < 3; day += 1) {
      for (let i = 0; i < 5; i += 1) {
        assert.equal(await askAt('lee@example.com'), 1, `signed in, day ${day}, ${i}`);
        if (i === 2) later(HOUR);
      }
      later(DAY);
    }
  });

test('the 21st request in an hour from one connection is 429 slow-down, whatever the address', async () => {
  const who = browser();
  await buy(browser());
  const had = await since('sam@example.com');
  for (let i = 0; i < LIMITS['asks-hour']; i += 1) {
    assert.equal((await ask(who, `p${i}@example.com`)).answer.status, 200, `${i}`);
    later(10 * SECOND);
  }
  for (const address of ['sam@example.com', 'nobody@example.com']) {
    assert.deepEqual(answered((await ask(who, address)).answer), [429, { error: 'slow-down' }]);
    later(10 * SECOND);
  }
  assert.equal(await had(), 0);
});

test('the 1,001st mail of a day is not sent', async () => {
  assert.equal(LIMITS['all-mails-day'], 1000);
  await local.store.set('switches', 'main', { limits: { 'all-mails-day': 2 } });
  for (const address of ['sam@example.com', 'kim@example.com', 'lee@example.com']) await buy(browser(), address);
  const got = [];
  for (const address of ['sam@example.com', 'kim@example.com', 'lee@example.com']) {
    const had = await since(address);
    assert.equal((await ask(browser(), address)).answer.status, 200);
    got.push(await had());
  }
  assert.deepEqual(got, [1, 1, 0]);
});

test('refunded, and nobody ever signed in: no more mail', async () => {
  const id = await buy(browser());
  stripe.refund(id);
  await local.orders.settle(id);
  assert.equal((await get('orders', id)).state, 'refunded');
  const had = await since('sam@example.com');
  await ask(browser(), 'sam@example.com');
  assert.equal(await had(), 0);
});

test('refunded, and somebody has signed in before: codes go on', async () => {
  const who = browser();
  const id = await buy(who);
  await signInByCode(who, 'sam@example.com');
  stripe.refund(id);
  await local.orders.settle(id);
  later(MINUTE);
  const had = await since('sam@example.com');
  await ask(browser(), 'sam@example.com');
  assert.equal(await had(), 1);
});

test('the switch codes off: 503 codes-off, and sessions stay as they are', async () => {
  await buy(browser());
  const who = browser();
  await signInByCode(who, 'sam@example.com');
  await local.store.set('switches', 'main', { codes: false });
  later(MINUTE);
  const had = await since('sam@example.com');
  assert.deepEqual(answered((await ask(browser(), 'sam@example.com')).answer), [503, { error: 'codes-off' }]);
  assert.equal(await had(), 0);
  assert.equal((await me(who)).body.person.number, SAM);
});

test('an address that is no address is 400 address, and a request that names no goal is 400', async () => {
  for (const address of ['', 'sam', 'a@b', 'sam@@example.com', null, 5]) {
    assert.deepEqual(answered((await ask(browser(), address === null ? undefined : address)).answer),
      [400, { error: 'address' }], `${address}`);
  }
  assert.equal((await ask(browser(), 'sam@example.com', { goal: 'nothing' })).answer.status, 400);
  assert.equal((await ask(browser(), 'sam@example.com', { keptHash: 'x' })).answer.status, 400);
  assert.equal((await ask(browser(), 'sam@example.com', { goal: 'buy' })).answer.status, 400);
});

test('on the test copy an account that is not listed gets no mail and the same answer', async () => {
  const test = await startLocal({ port: await freePort(), now, pause, copy: { listedOnly: true } });
  try {
    const who = createBrowser(test.origin);
    await test.store.set('switches', 'main', { people: [SAM] });
    const got = [];
    for (const address of ['sam@example.com', 'kim@example.com']) {
      await test.store.set('orders', `cs_${address.split('@')[0]}`, {
        person: accountNumber('address', address), state: 'owned', title: 'noisefloor', at: new Date(clock),
        paidAt: new Date(clock), typed: false, confirmedAt: null,
      });
      const { kept, keptHash } = newKept();
      const answer = await who.call('/api/start', { provider: 'code', address, keptHash, goal: 'profile', keep: false });
      assert.ok(kept);
      got.push([answer.status, Object.keys(answer.body)]);
    }
    await test.idle();
    assert.deepEqual(got, [[200, ['id']], [200, ['id']]]);
    assert.equal(test.fakes.mail.mailsTo('sam@example.com').length, 1);
    assert.equal(test.fakes.mail.mailsTo('kim@example.com').length, 0);
  } finally {
    await test.close();
  }
});

test('Amazon down, slow or paused: the same answer, and log.alert("mail", { error }) with the error\'s name alone',
  async () => {
    await buy(browser(), 'sam@example.com');
    for (const mood of ['down', 'slow', 'paused']) {
      later(2 * HOUR);
      local.lines.length = 0;
      Object.assign(mail, { mood, delay: 600 });
      const { answer } = await ask(browser(), 'sam@example.com');
      assert.equal(answer.status, 200, mood);
      await local.idle();
      const alerts = local.lines.map((line) => JSON.parse(line)).filter((line) => line.alert === 'mail');
      assert.equal(alerts.length, 1, mood);
      assert.deepEqual(Object.keys(alerts[0]).sort(), ['alert', 'error', 'severity'], mood);
      assert.match(alerts[0].error, /^[A-Za-z0-9]+$/, mood);
    }
  });

test('no log line holds an address or a code', async () => {
  const who = browser();
  await buy(who);
  await signInByCode(who, 'sam@example.com');
  await who.call('/api/answers', { form: FORM, number: SAM });
  const code = codeTo('sam@example.com');
  for (const line of local.lines) {
    assert.ok(!line.includes('@'), line);
    assert.ok(!line.includes(code), line);
  }
});

test('a copy without a sender has no codes: start is 503 codes-off', async () => {
  const other = await startLocal({ port: await freePort(), now, pause, mail: null });
  try {
    const who = createBrowser(other.origin);
    const { keptHash } = newKept();
    const answer = await who.call('/api/start', { provider: 'code', address: 'sam@example.com', keptHash, goal: 'profile' });
    assert.deepEqual([answer.status, answer.body], [503, { error: 'codes-off' }]);
  } finally {
    await other.close();
  }
});

test('a code whose account is deleted, or whose one purchase is paid back, before it is typed makes no account',
  async () => {
    await buy(browser());
    const first = browser();
    await signInByCode(first, 'sam@example.com');
    await first.call('/api/answers', { form: FORM, number: SAM });
    later(MINUTE);
    const other = browser();
    const what = await withCode(other, 'sam@example.com');
    const { person } = (await me(first)).body;
    assert.equal((await first.call('/api/delete', { number: SAM, since: person.since })).status, 200);
    assert.deepEqual(answered(await finish(other, what)), [410, { error: 'late' }]);
    assert.equal(await get('people', SAM), null);

    const id = await buy(browser(), 'kim@example.com');
    const who = browser();
    const kims = await withCode(who, 'kim@example.com');
    stripe.refund(id);
    await local.orders.settle(id);
    assert.deepEqual(answered(await finish(who, kims)), [410, { error: 'late' }]);
    assert.equal(await get('people', KIM), null);
  });

test('where the database fails at a read that only a buyer\'s address leads to, the answer is the same as for any '
  + 'other', async () => {
  await buy(browser());
  const { get: read } = local.store;
  local.store.get = async (name, id) => {
    if (name === 'typed') throw Object.assign(new Error('no answer'), { name: 'Unavailable' });
    return read.call(local.store, name, id);
  };
  const told = [];
  try {
    for (const address of ['sam@example.com', 'nobody@example.com']) {
      waited.length = 0;
      const { answer } = await ask(browser(), address);
      told.push([answer.status, Object.keys(answer.body), waited.length]);
    }
  } finally {
    local.store.get = read;
  }
  assert.deepEqual(told, [[200, ['id'], 1], [200, ['id'], 1]]);
  assert.ok(local.lines.some((line) => JSON.parse(line).alert === 'mail'));
});

// --- asked again where no mail goes out ---

const typeCode = (who, { id, kept }, code) => who.call('/api/code', { id, kept, code });
const askAgain = (who, address, earlier, more) => ask(who, address, {
  earlier: { id: earlier.id, kept: earlier.kept }, ...more,
});

test('asked again within a minute, or past a mail limit, no mail goes and the code in the mail still fits in this browser', async () => {
  await buy(browser());
  const who = browser();
  const first = await ask(who, 'sam@example.com');
  assert.equal(await sentTo('sam@example.com') > 0, true);
  const had = mail.mailsTo('sam@example.com').length;
  const code = codeTo('sam@example.com');
  const second = await askAgain(who, 'SAM@example.com', first);
  const third = await askAgain(who, 'sam@example.com', second);
  assert.deepEqual([second.answer.status, Object.keys(second.answer.body)], [200, ['id']]);
  assert.equal(await sentTo('sam@example.com'), had);
  assert.equal((await typeCode(who, third, code)).status, 200);
});

test('asking again gives the code in the mail no guesses anew, and every address is answered alike', async () => {
  await buy(browser());
  for (const address of ['sam@example.com', 'nobody@example.com']) {
    const who = browser();
    const first = await ask(who, address);
    await local.idle();
    const code = address.startsWith('sam') ? codeTo(address) : '123456';
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 3; i += 1) assert.equal((await typeCode(who, first, wrong)).body.error, 'code');
    const second = await askAgain(who, address, first);
    const told = [];
    for (let i = 0; i < 2; i += 1) told.push((await typeCode(who, second, wrong)).body.error);
    // The five guesses at the code in the mail are spent, three before and two after.
    told.push((await typeCode(who, second, code)).body.error);
    assert.deepEqual(told, ['code', 'code', 'code'], address);
    assert.equal((await typeCode(who, first, code)).body.error, 'code', 'nor at the request before');
  }
});

test('the code that a browser goes on with ends when it did, and only that browser and that address go on with it', async () => {
  await buy(browser(), 'sam@example.com');
  await buy(browser(), 'kim@example.com');
  const who = browser();
  const first = await ask(who, 'sam@example.com');
  await local.idle();
  const code = codeTo('sam@example.com');
  for (const [address, earlier] of [
    ['kim@example.com', first], ['sam@example.com', { id: first.id, kept: newKept().kept }],
  ]) {
    await ask(browser(), address);
    const other = await askAgain(who, address, earlier);
    assert.equal((await typeCode(who, other, code)).body.error, 'code', address);
  }
  later(30 * SECOND);
  const again = await askAgain(who, 'sam@example.com', first);
  later(10 * MINUTE);
  const last = await askAgain(who, 'sam@example.com', again);
  assert.notEqual((await typeCode(who, last, code)).status, 200);
});

test('a code that was gone on with does not fit once its own end has passed, though the later request is alive', async () => {
  await buy(browser());
  const who = browser();
  const first = await ask(who, 'sam@example.com');
  await local.idle();
  const code = codeTo('sam@example.com');
  later(30 * SECOND);
  const second = await askAgain(who, 'sam@example.com', first);
  later(9 * MINUTE + 45 * SECOND);
  assert.equal((await typeCode(who, second, code)).body.error, 'code');
});

test('pressed again after an answer that was lost, the code in the mail still fits, with the guesses that are left', async () => {
  await buy(browser());
  const who = browser();
  const first = await ask(who, 'sam@example.com');
  await local.idle();
  const code = codeTo('sam@example.com');
  const wrong = code === '000000' ? '000001' : '000000';
  assert.equal((await typeCode(who, first, wrong)).body.error, 'code');
  later(10 * SECOND);
  // These two answers never reach the page, which goes on naming the request that it knows.
  const lost = await askAgain(who, 'sam@example.com', first);
  assert.equal((await typeCode(who, lost, wrong)).body.error, 'code');
  await askAgain(who, 'sam@example.com', first);
  const third = await askAgain(who, 'sam@example.com', first);
  for (let i = 0; i < 2; i += 1) assert.equal((await typeCode(who, third, wrong)).body.error, 'code');
  // Four wrong ones so far: the fifth guess is the last.
  assert.equal((await typeCode(who, third, code)).status, 200);
});

test('a new code whose answer was lost is the one that fits after "Ask again"', async () => {
  await buy(browser());
  const who = browser();
  const first = await ask(who, 'sam@example.com');
  await local.idle();
  const had = mail.mailsTo('sam@example.com').length;
  later(2 * MINUTE);
  await askAgain(who, 'sam@example.com', first);
  await local.idle();
  assert.equal(mail.mailsTo('sam@example.com').length, had + 1);
  const code = codeTo('sam@example.com');
  later(10 * SECOND);
  const restore = runsAgain(local.store);
  const third = await askAgain(who, 'sam@example.com', first).finally(() => restore.undo());
  assert.equal(mail.mailsTo('sam@example.com').length, had + 1);
  assert.equal((await typeCode(who, third, code)).status, 200);
});

test('a code that is gone on with is stored once, also where the transaction runs again', async () => {
  await buy(browser());
  const who = browser();
  const first = await ask(who, 'sam@example.com');
  await local.idle();
  const code = codeTo('sam@example.com');
  const restore = runsAgain(local.store);
  const second = await askAgain(who, 'sam@example.com', first).finally(restore);
  assert.equal((await typeCode(who, second, code)).status, 200);
});

// --- a deletion that stopped ---

test('a deletion that stopped halfway is taken up when a code is asked for its address, and neither the answer nor '
  + 'its time tells of it', async () => {
  await buy(browser());
  await signInByCode(browser(), 'sam@example.com');
  await local.store.set('deletions', SAM, { askedAt: new Date(clock), by: 'x', done: false, endsAt: null });
  const real = local.store.removeWhere;
  let release;
  const gate = new Promise((done) => { release = done; });
  local.store.removeWhere = async (...args) => {
    await gate;
    return real(...args);
  };
  later(MINUTE);
  const { answer } = await ask(browser(), 'sam@example.com').finally(() => { local.store.removeWhere = real; });
  // The answer has come while the deletion still waits.
  assert.deepEqual([answer.status, Object.keys(answer.body)], [200, ['id']]);
  assert.equal((await get('deletions', SAM)).done, false);
  release();
  await local.idle();
  assert.equal((await get('deletions', SAM)).done, true);
  assert.equal(await get('people', SAM), null);
});

test('the form names the account it was shown for, and another signed in is 409 other-account', async () => {
  await buy(browser());
  const who = browser();
  await signInByCode(who, 'sam@example.com');
  for (const more of [{}, { number: KIM }]) {
    assert.deepEqual(answered(await who.call('/api/answers', { form: FORM, ...more })), [409, { error: 'other-account' }]);
  }
  assert.equal((await get('people', SAM)).country, null);
  assert.equal((await who.call('/api/answers', { form: FORM, number: SAM })).status, 200);
});

test('a refund that looked done and then fails leaves the code mails counted on the purchase', async () => {
  const id = await buy(browser());
  stripe.refund(id);
  await stripe.send('refund.created', id);
  stripe.refundFails(id);
  await stripe.send('refund.failed', id);
  const had = (await get('mails', id))?.sent ?? 0;
  const mails = await since('sam@example.com');
  await ask(browser(), 'sam@example.com');
  assert.equal(await mails(), 1);
  assert.equal((await get('mails', id))?.sent, had + 1);
});
