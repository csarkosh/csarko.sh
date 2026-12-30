// client/finish.js in a real browser: the way back from Google and the form that makes an account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TERMS_VERSION, copyOf } from '../../copies.mjs';
import { FORM, createBrowser } from '../helpers.mjs';
import {
  SHORT, TRIP, at, bodies, choose, focused, later, member, nth, onPath, open, origin, address, paths, refused, says,
  onHold, running, seenView, setCountry, settled, shown, stored, ticked, until, visible,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const trip = (tab) => at(tab, `JSON.parse(sessionStorage.getItem('${TRIP}'))`);
const form = (tab) => bodies(tab, '/api/finish').filter((body) => body.form).map((body) => body.form);
const signInLinks = (tab) => at(tab, `[...document.querySelectorAll('a[data-sign-in]')]
  .map((link) => link.getAttribute('href'))`);

// Runs in a page: the mark of a browser that is paying for the first time. The blank page that a tab starts on has no
// address, and refuses cookies.
const PAYING = `if (location.hostname) {
  document.cookie = '${copyOf('local').hintCookie}=_.0.5; Domain=csarko.localhost; Path=/';
}`;

/** A tab that has been to Google and back as `person`, its calls of /api/finish answered as told. */
async function back({ from = '/signin', person = 'Ada', finish, ...options } = {}) {
  // /signin sends on who it knows to be signed in. Somebody is at its button who signed in elsewhere since the page
  // asked, so the first answer is that nobody is.
  const answers = options.as && { '/api/me': nth({ 1: { status: 200, body: { person: null } } }) };
  const tab = await open(from, { ...options, answers });
  await visible(tab, '#ready');
  if (finish) tab.answer('/api/finish', finish);
  await tab.click('#google');
  await choose(tab, person);
  // /finish, or where it has gone on to already.
  await tab.wait("location.hostname.startsWith('accounts.') && location.pathname !== '/signin'");
  return tab;
}

/** The form, filled and sent. */
async function make(tab) {
  await shown(tab, 'form');
  await tab.click('#agreed');
  await tab.click('#make');
}

test('after finish the address bar holds neither value', LIMIT, async () => {
  const tab = await back({ finish: nth({ 1: { after: 700 } }) });
  await until(() => tab.calls.some((call) => call.path === '/api/finish'));
  // Gone while the first call is still under way.
  assert.equal(await address(tab), '/finish');
  const { a, v } = await trip(tab);
  assert.ok(a && v);
  await shown(tab, 'form');
  assert.equal(await address(tab), '/finish');
  assert.ok(!(await at(tab, 'location.href')).includes(v));

  // A page that the phone has thrown away goes on from what the tab holds.
  await tab.click('#agreed');
  await tab.eval('location.reload()');
  await until(() => tab.calls.filter((call) => call.path === '/api/finish').length === 2);
  await shown(tab, 'form');
  assert.deepEqual(bodies(tab, '/api/finish')[1], bodies(tab, '/api/finish')[0]);
  assert.equal(await ticked(tab, '#agreed'), false);
});

test('the form fills the country in for en-US in New York and leaves it empty for en-US in Berlin; the age box is '
  + 'always empty', LIMIT, async () => {
  for (const [zone, expected] of [['America/New_York', 'US'], ['Europe/Berlin', '']]) {
    const tab = await back({ zone });
    await shown(tab, 'form');
    assert.equal(await at(tab, "document.querySelector('#country').value"), expected, zone);
    assert.equal(await ticked(tab, '#agreed'), false);
    assert.equal(await at(tab, "document.querySelector('#email').textContent"), 'ada@example.com');
    await visible(tab, '#who');
    await visible(tab, '#bought-before', false);
    assert.equal(await focused(tab), 'h1');

    // Also a form that this page shows a second time.
    tab.answer('/api/finish', nth({ 1: refused(403, 'not-listed', { number: 'AB12-CD34' }) }));
    await tab.click('#agreed');
    await setCountry(tab, 'US');
    await tab.click('#make');
    await shown(tab, 'not-listed');
    await tab.click('[data-view="not-listed"] [data-try-again]');
    await shown(tab, 'form');
    assert.equal(await ticked(tab, '#agreed'), false, zone);
  }
});

test('without an address that Google has checked the form names none', LIMIT, async () => {
  const tab = await back({ finish: { status: 200, body: { new: true, email: null } } });
  await shown(tab, 'form');
  await visible(tab, '#who', false);
});

test('the record is a switch that is on in the US, two buttons with neither chosen in Germany, and absent with '
  + 'globalPrivacyControl', LIMIT, async () => {
  const sent = async (tab) => {
    const before = form(tab).length;
    await tab.click('#make');
    await until(() => form(tab).length > before);
    await tab.wait("!document.querySelector('#make').hasAttribute('aria-disabled')");
    await says(tab, 'form-says', 'trouble');
    await shown(tab, 'form');
    return form(tab).at(-1);
  };
  const trouble = (call) => (call.body.form ? { status: 500, body: {} } : undefined);
  const state = async (tab, expected) => {
    await visible(tab, '#record-switch', expected === 'on');
    await visible(tab, '#record-ask', expected === 'ask');
  };

  const tab = await back({ finish: trouble });
  await shown(tab, 'form');
  await state(tab, 'on');
  assert.equal(await ticked(tab, '#record'), true);
  await tab.click('#agreed');
  const place = { region: 'US', zone: 'America/New_York' };
  assert.deepEqual(await sent(tab), {
    country: 'US', agreed: true, terms: TERMS_VERSION, record: true, gpc: false, place,
  });
  await tab.click('#record');
  assert.equal((await sent(tab)).record, false);

  await setCountry(tab, 'DE');
  await state(tab, 'ask');
  assert.deepEqual(await at(tab, "[...document.querySelectorAll('[name=record]')].map((each) => each.checked)"),
    [false, false]);
  assert.deepEqual([(await sent(tab)).record, form(tab).at(-1).country], [false, 'DE']);
  await tab.click('[value=yes]');
  assert.equal((await sent(tab)).record, true);
  await tab.click('[value=no]');
  assert.equal((await sent(tab)).record, false);

  // Asked anew with every country: no answer is left over, neither No nor Yes. A refusal stays all the same.
  const answers = () => at(tab, "[...document.querySelectorAll('[name=record]')].map((each) => each.checked)");
  await setCountry(tab, 'US');
  await state(tab, 'on');
  assert.equal(await ticked(tab, '#record'), false);
  await setCountry(tab, 'DE');
  await state(tab, 'ask');
  assert.deepEqual(await answers(), [false, false]);
  await tab.click('[value=yes]');
  await setCountry(tab, 'US');
  await state(tab, 'on');
  assert.equal(await ticked(tab, '#record'), true);
  await setCountry(tab, 'DE');
  await state(tab, 'ask');
  assert.deepEqual(await answers(), [false, false]);
  await setCountry(tab, '');
  await state(tab, 'ask');

  const unnamed = await back({ zone: 'Europe/Berlin' });
  await shown(unnamed, 'form');
  await state(unnamed, 'ask');

  const private_ = await back({ finish: trouble, gpc: true });
  await shown(private_, 'form');
  await state(private_, 'off');
  await private_.click('#agreed');
  const withSignal = await sent(private_);
  assert.deepEqual([withSignal.record, withSignal.gpc], [false, true]);
});

test('a refusal of the record stays whatever country is chosen, until it is taken back or the form is shown anew',
  LIMIT, async () => {
    const tab = await back({ finish: (call) => (call.body.form ? { status: 500, body: {} } : undefined) });
    await shown(tab, 'form');
    await tab.click('#agreed');
    const germany = async () => {
      await setCountry(tab, 'DE');
      await visible(tab, '#record-ask');
    };
    const elsewhereAndBack = async () => {
      await germany();
      await setCountry(tab, 'US');
      await visible(tab, '#record-switch');
    };
    const sends = async (record) => {
      const before = form(tab).length;
      await tab.click('#make');
      await until(() => form(tab).length > before);
      await tab.wait("!document.querySelector('#make').hasAttribute('aria-disabled')");
      assert.equal(form(tab).at(-1).record, record);
    };
    await tab.click('#record');
    await elsewhereAndBack();
    await sends(false);
    await tab.click('#record');
    await elsewhereAndBack();
    await sends(true);

    // "No thanks" is a refusal too, also in the country where nothing is asked but a switch is on.
    await germany();
    await tab.click('[value=no]');
    await setCountry(tab, 'US');
    await sends(false);
    await germany();
    await tab.click('[value=yes]');
    await setCountry(tab, 'US');
    await sends(true);

    await tab.click('#record');
    tab.answer('/api/finish', nth({ 1: refused(403, 'not-listed', { number: 'AB12-CD34' }) }));
    await tab.click('#make');
    await shown(tab, 'not-listed');
    await tab.click('[data-view="not-listed"] [data-try-again]');
    await shown(tab, 'form');
    await elsewhereAndBack();
    assert.equal(await ticked(tab, '#record'), true);
  });

test('the form is not sent without the box or a country, and what it says of the box is what the box holds', LIMIT,
  async () => {
    const tab = await back();
    await shown(tab, 'form');
    const press = async () => {
      await tab.click('#make');
      await settled(tab);
      assert.deepEqual([form(tab), await stored.rows('people')], [[], []]);
    };
    await press();
    await tab.click('#agreed');
    await setCountry(tab, '');
    await press();

    // Also where the markup no longer holds the press back: the service is told what the box says.
    await setCountry(tab, 'US');
    await tab.click('#agreed');
    await tab.eval("document.querySelector('#agreed').required = false");
    await tab.click('#make');
    await says(tab, 'form-says', 'trouble');
    assert.deepEqual(form(tab).map((each) => each.agreed), [false]);
    assert.deepEqual(await stored.rows('people'), []);
  });

test('a form that takes long to be answered says "One moment.", and so does "Choose another account"', LIMIT,
  async () => {
    const slow = () => at(tab, "document.querySelector('main').hasAttribute('data-slow')");
    const sending = onHold(refused(403, 'not-listed', { number: 'AB12-CD34' }));
    const tab = await back({ finish: (call) => (call.body.form ? sending.how() : undefined) });
    await make(tab);
    await says(tab, 'form-says', 'moment');
    assert.equal(await slow(), true);
    sending.release();
    await shown(tab, 'not-listed');
    await tab.wait("!document.querySelector('main').hasAttribute('data-slow')");

    const starting = onHold(refused(429, 'slow-down'));
    tab.answer('/api/finish', refused(409, 'other-account'));
    await tab.click('[data-view="not-listed"] [data-try-again]');
    await shown(tab, 'other-account');
    tab.answer('/api/start', starting.how);
    await tab.click('#other');
    await says(tab, 'start-says', 'moment');
    assert.equal(await slow(), true);
    starting.release();
    await says(tab, 'start-says', 'slow-down');
    await tab.wait("!document.querySelector('main').hasAttribute('data-slow')");
  });

test('a country without accounts is said at once, and the form cannot be sent', LIMIT, async () => {
  const closed = "Accounts aren't open in your country yet. The free parts work everywhere.";
  const tab = await back({ finish: (call) => (call.body.form ? refused(403, 'closed') : undefined) });
  await shown(tab, 'form');
  await tab.click('#agreed');
  await setCountry(tab, 'RU');
  await says(tab, 'country-says', 'closed');
  assert.equal(await at(tab, "document.querySelector('#country').validationMessage"), closed);
  await tab.click('#make');
  assert.deepEqual(form(tab), []);

  await setCountry(tab, 'US');
  await says(tab, 'country-says');
  assert.equal(await at(tab, "document.querySelector('#country').validationMessage"), '');

  // The service knows of one that this page does not.
  await tab.click('#make');
  await says(tab, 'country-says', 'closed');
  await shown(tab, 'form');
  await tab.click('#make');
  assert.equal(form(tab).length, 1);
});

test('"closed" is not said of a country that was chosen while the form was on its way', LIMIT, async () => {
  const closed = onHold(refused(403, 'closed'));
  const tab = await back({ finish: (call) => (call.body.form ? closed.how() : undefined) });
  await shown(tab, 'form');
  await tab.click('#agreed');
  await setCountry(tab, 'GB');
  await tab.click('#make');
  await until(() => form(tab).length === 1);
  await setCountry(tab, 'US');
  closed.release();
  await tab.wait("!document.querySelector('#make').hasAttribute('aria-disabled')");
  await settled(tab);
  await says(tab, 'country-says');
  assert.equal(await at(tab, "document.querySelector('#country').validationMessage"), '');
});

test('a second press on the form does nothing, and the form makes the account', LIMIT, async () => {
  const tab = await back({
    from: '/signin?title=noisefloor&chapter=party',
    finish: (call) => (call.body.form ? { after: 700 } : undefined),
  });
  await shown(tab, 'form');
  await tab.click('#agreed');
  await tab.click('#make');
  await tab.click('#make');
  await onPath(tab, '/?back=noisefloor&chapter=party');
  await shown(tab, 'account');
  assert.equal(form(tab).length, 1);
  assert.equal(await trip(tab), null);
  assert.equal((await stored.rows('people')).length, 1);
});

test('terms that have changed load the page anew once, and the second time it is trouble', LIMIT, async () => {
  const stale = (call) => (call.body.form ? refused(409, 'terms') : undefined);
  const tab = await back({ finish: stale });
  await make(tab);
  await until(() => tab.calls.filter((call) => call.path === '/api/finish').length === 3);
  await tab.wait("document.readyState === 'complete'");
  await shown(tab, 'form');
  assert.equal(await ticked(tab, '#agreed'), false);
  await make(tab);
  await says(tab, 'form-says', 'trouble');
  await shown(tab, 'form');
  assert.equal(bodies(tab, '/api/finish').length, 4);

  // Also where the page that was loaded anew gets the same answer.
  const always = await back({ finish: refused(409, 'terms') });
  await shown(always, 'trouble');
  assert.equal(bodies(always, '/api/finish').length, 2);
});

test('an account that this copy does not list is shown its number, and can try again', LIMIT, async () => {
  const tab = await back({ finish: nth({ 1: refused(403, 'not-listed', { number: 'AB12-CD34' }) }) });
  await shown(tab, 'not-listed');
  assert.equal(await tab.text('#number'), 'AB12-CD34');
  assert.equal(await focused(tab), 'h1');
  await tab.click('[data-view="not-listed"] [data-try-again]');
  await shown(tab, 'form');
  assert.equal(bodies(tab, '/api/finish').length, 2);
});

test('with no good answer the page says so, and Try again sends the same', LIMIT, async () => {
  const tab = await back({ finish: nth({ 1: { status: 500, body: {} }, 2: { status: 500, body: {} } }) });
  await shown(tab, 'trouble');
  await tab.click('[data-view="trouble"] [data-try-again]');
  await until(() => tab.calls.filter((call) => call.path === '/api/finish').length === 2);
  await shown(tab, 'trouble');
  await tab.click('[data-view="trouble"] [data-try-again]');
  await shown(tab, 'form');
  const sent = bodies(tab, '/api/finish');
  assert.deepEqual([sent.length, sent[1], sent[2]], [3, sent[0], sent[0]]);
});

test('a phone may have slept: finish is tried four times, also after a try that took all its time', LIMIT,
  async () => {
    const lost = await back({ finish: 'cut' });
    await shown(lost, 'trouble');
    assert.equal(bodies(lost, '/api/finish').length, 4);

    const slow = await back({ finish: { after: 1500 }, first: SHORT(30_000) });
    await until(() => slow.calls.filter((call) => call.path === '/api/finish').length === 4);
    await shown(slow, 'trouble');
    assert.equal(bodies(slow, '/api/finish').length, 4);
  });

test('/finish never has two calls under way', LIMIT, async () => {
  const ada = await member();
  const tab = await back({ as: ada, finish: nth({ 1: 'lost', 2: 'cut' }) });
  await shown(tab, 'late');
  assert.deepEqual(paths(tab), ['me', 'me', 'start', 'finish', 'finish', 'finish', 'me']);
  // That no two of them were under way at once is checked after every test.
  assert.ok(tab.calls.every((call) => call.to !== null));

  // A form that is sent again while its answer is on the way, and a call that is asked for meanwhile.
  const trouble = onHold({ status: 500, body: {} });
  const held = await back({ person: 'Ben', finish: (call) => (call.body.form ? trouble.how() : undefined) });
  await make(held);
  await until(() => form(held).length === 1);
  held.answer('/api/me', { status: 200, body: {} });
  await held.click('#make');
  await held.eval("import('/client/call.js').then(({ call }) => { call('/api/me'); })");
  await settled(held);
  assert.deepEqual(paths(held), ['me', 'start', 'finish', 'finish']);
  trouble.release();
  await says(held, 'form-says', 'trouble');
  await until(() => held.calls.length === 5 && held.calls.at(-1).to !== null);
  assert.deepEqual([paths(held).at(-1), form(held).length], ['me', 1]);
});

test('the page that finished a sign-in is not left behind in the history', LIMIT, async () => {
  const tab = await back({ finish: (call) => (call.body.form ? { after: 700 } : undefined) });
  await make(tab);
  await until(() => form(tab).length === 1);
  const entries = await tab.eval('history.length');
  await onPath(tab, '/');
  assert.equal(await tab.eval('history.length'), entries);
});

test('done without its new cookies, with somebody signed in before, is late', LIMIT, async () => {
  const ada = await member();
  const tab = await back({
    from: '/signin?title=noisefloor&chapter=party', as: ada, finish: nth({ 1: 'lost' }),
  });
  await shown(tab, 'late');
  assert.deepEqual(await signInLinks(tab).then((links) => [...new Set(links)]),
    ['/signin?title=noisefloor&chapter=party']);
});

test('signed in before and done with new cookies goes on', LIMIT, async () => {
  const ada = await member();
  later(60_000);
  const tab = await back({ from: '/signin?title=noisefloor', as: ada });
  await onPath(tab, '/?back=noisefloor');
  await shown(tab, 'account');
});

test('done that got lost with nobody signed in before ends at signin, as late', LIMIT, async () => {
  const tab = await back({ finish: (call, number) => (call.body.form && number === 2 ? 'lost' : undefined) });
  await make(tab);
  await onPath(tab, '/signin?why=late');
  await visible(tab, '#ready');
  await says(tab, 'why', 'late');
  assert.ok(await trip(tab));
});

test('done with no cookies to be seen says that cookies are needed', LIMIT, async () => {
  const tab = await back({ finish: { status: 200, body: { done: true, next: '/' } } });
  await shown(tab, 'cookies');
  assert.equal(await address(tab), '/finish');

  // The mark of a browser that is paying is not one of them.
  const paying = await back({ first: PAYING, finish: { status: 200, body: { done: true, next: '/' } } });
  await shown(paying, 'cookies');
  assert.equal(await address(paying), '/finish');
});

test('without a trip /finish leads to / for somebody signed in, and else says late', LIMIT, async () => {
  const tab = await open('/finish?a=aaa&v=vvv');
  await shown(tab, 'late');
  assert.equal(await address(tab), '/finish');
  assert.deepEqual(tab.calls, []);
  assert.deepEqual(await signInLinks(tab).then((links) => [...new Set(links)]), ['/signin']);

  // A trip that has never been to Google and back.
  await tab.eval(`sessionStorage.setItem('${TRIP}', JSON.stringify(
    { kept: 'k', goal: 'profile', title: 'noisefloor', chapter: 'party', before: null }))`);
  await tab.go(`${origin()}/finish`);
  await shown(tab, 'late');
  assert.deepEqual(tab.calls, []);
  assert.deepEqual([...new Set(await signInLinks(tab))], ['/signin?title=noisefloor&chapter=party']);

  // The mark of a browser that is paying is nobody signed in.
  await tab.eval(PAYING);
  await tab.go(`${origin()}/finish`);
  await shown(tab, 'late');
  assert.equal(await address(tab), '/finish');
  assert.deepEqual(tab.calls, []);

  const ada = await member();
  const signed = await open('/finish?a=aaa&v=vvv', { as: ada });
  await onPath(signed, '/');
  await shown(signed, 'account');
});

test('with storage refused /finish says that cookies are needed, and the address is clean', LIMIT, async () => {
  const tab = await open('/finish?a=aaa&v=vvv', { storage: false });
  await shown(tab, 'cookies');
  assert.equal(await address(tab), '/finish');
  assert.deepEqual(tab.calls, []);
});

test('after a late return, signing in again still leads to the title and chapter it began with', LIMIT, async () => {
  const tab = await back({
    from: '/signin?title=noisefloor&chapter=party', finish: nth({ 1: refused(410, 'late') }),
  });
  await onPath(tab, '/signin?why=late');
  await visible(tab, '#ready');
  await says(tab, 'why', 'late');
  await tab.click('#google');
  await choose(tab);
  await make(tab);
  await onPath(tab, '/?back=noisefloor&chapter=party');
});

test('a different account than the one that was asked for is said, and another can be chosen', LIMIT, async () => {
  const tab = await back({
    from: '/signin?title=noisefloor',
    finish: nth({ 1: refused(409, 'other-account'), 2: refused(409, 'other-account') }),
  });
  await shown(tab, 'other-account');
  assert.equal(await focused(tab), 'h1');
  tab.answer('/api/start', nth({ 1: refused(429, 'slow-down') }));
  await tab.click('#other');
  await says(tab, 'start-says', 'slow-down');
  await tab.click('#other');
  await choose(tab, 'Ben');
  await tab.wait("location.pathname === '/finish'");
  await shown(tab, 'other-account');
  const [, , again] = bodies(tab, '/api/start');
  assert.deepEqual([again.goal, again.title], ['profile', 'noisefloor']);
});

test('to delete, the account chosen has to be signed in: otherwise the page says that nobody is', LIMIT, async () => {
  const ada = await member();
  const tab = await back({ as: ada, finish: refused(409, 'other-account') });
  await shown(tab, 'other-account');
  await tab.eval(`sessionStorage.setItem('${TRIP}',
    JSON.stringify({ ...JSON.parse(sessionStorage.getItem('${TRIP}')), goal: 'delete' }))`);
  await tab.go(`${origin()}/finish`);
  await shown(tab, 'other-account');
  await stored.empty();
  await tab.click('#other');
  await shown(tab, 'gone');
  assert.equal(await trip(tab), null);
});

test('"Choose another account" names the account of the trip, and where another is signed in by now leads to /', LIMIT,
  async () => {
    const ada = await member();
    const tab = await back({ from: '/signin?title=noisefloor', as: ada, finish: refused(409, 'other-account') });
    await shown(tab, 'other-account');
    // As a sign-in to delete keeps it that began while Ben was signed in.
    const ben = await member('Ben');
    await tab.eval(`sessionStorage.setItem('${TRIP}', JSON.stringify(
      { ...JSON.parse(sessionStorage.getItem('${TRIP}')), goal: 'delete', number: '${ben.number}' }))`);
    await tab.go(`${origin()}/finish`);
    await shown(tab, 'other-account');
    await tab.click('#other');
    await onPath(tab, '/?back=noisefloor');
    await shown(tab, 'account');
    assert.equal(await tab.text('#number'), ada.number);
    assert.equal(bodies(tab, '/api/start').at(-1).number, ben.number);
    assert.equal(await trip(tab), null);
    assert.deepEqual((await stored.rows('attempts')).filter((row) => row.goal === 'delete'), []);
  });

// The page's time of day, later by what a test keeps in the tab. It holds over a load of another page.
const LATER = `const wall = Date.now.bind(Date);
Date.now = () => wall() + Number(sessionStorage.getItem('test.later') ?? 0);`;

test('what Google answered is good for ten minutes: after that /finish is as without it, typed anew or gone back to',
  LIMIT, async () => {
    for (const [minutes, way] of [[9, 'typed'], [9, 'Back'], [11, 'typed'], [11, 'Back']]) {
      const at_ = `${minutes} minutes, ${way}`;
      const tab = await back({ finish: nth({ 1: { status: 500, body: {} } }), first: LATER });
      await shown(tab, 'trouble');
      await tab.go(`${origin()}/terms`);
      await tab.eval(`sessionStorage.setItem('test.later', ${minutes} * 60_000)`);
      if (way === 'typed') await tab.go(`${origin()}/finish`);
      else await tab.eval('history.back()');
      await shown(tab, minutes < 10 ? 'form' : 'late');
      assert.equal(bodies(tab, '/api/finish').length, minutes < 10 ? 2 : 1, at_);
      assert.equal(await trip(tab) === null, minutes > 10, at_);
      await tab.eval('sessionStorage.clear()');
    }
  });

test('on the page that has it, "Try again" sends what Google answered also after ten minutes', LIMIT, async () => {
  const tab = await back({ finish: nth({ 1: { status: 500, body: {} } }), first: LATER });
  await shown(tab, 'trouble');
  await tab.eval("sessionStorage.setItem('test.later', 11 * 60_000)");
  await tab.click('[data-view="trouble"] [data-try-again]');
  await shown(tab, 'form');
});

test('signed out in the meantime: nobody is signed in here any more, and the trip is over', LIMIT, async () => {
  const tab = await back({ from: '/signin?title=noisefloor&chapter=party', finish: refused(401, 'signed-out') });
  await shown(tab, 'gone');
  assert.equal(await trip(tab), null);
  assert.equal(await seenView(tab), 'gone');
  assert.deepEqual([...new Set(await signInLinks(tab))], ['/signin?title=noisefloor&chapter=party']);
});

/** A purchase with a typed address in `who`'s browser, which makes that address's account without its answers. */
async function paidFor(who, email) {
  const { stripe } = running().fakes;
  const { body } = await who.call('/api/checkout',
    { title: 'noisefloor', address: email, form: { ...FORM, record: false }, keep: false });
  stripe.pay(body.id);
  await stripe.send('checkout.session.completed', body.id);
}

const words = async (tab, selector) => (await tab.text(selector)).replace(/\s+/g, ' ').trim();

test('the form of an account that a payment made has the way out: Sign out, Download my data and "Not yours? Delete '
  + 'this account", which asks once', LIMIT, async () => {
  await stored.empty();
  await paidFor(createBrowser(origin()), 'cleo@gmail.com');
  const out = await back({ person: 'Cleo' });
  await shown(out, 'form');
  await visible(out, '#not-yours');
  assert.equal(await words(out, '#form-delete'), 'Not yours? Delete this account');
  await visible(out, '#delete-ask', false);
  await out.click('#form-download');
  await says(out, 'end-says', 'downloaded');
  await out.click('#form-out');
  await shown(out, 'out');
  // Only the browser that paid is left, with nobody signed in.
  assert.deepEqual((await stored.rows('sessions')).filter((row) => row.how), []);

  const tab = await back({ person: 'Cleo' });
  await shown(tab, 'form');
  await tab.click('#form-delete');
  await visible(tab, '#delete-ask');
  assert.equal((await stored.rows('people')).length, 1);
  await tab.click('#form-delete-now');
  await shown(tab, 'deleted');
  assert.deepEqual(await stored.rows('people'), []);
});

test('a new account\'s own form has no way out of that kind, and on the other one an address in doubt is named before '
  + 'the browser is signed out', LIMIT, async () => {
  await stored.empty();
  const fresh = await back({ person: 'Ben' });
  await shown(fresh, 'form');
  await visible(fresh, '#not-yours', false);

  await paidFor(createBrowser(origin()), 'cleo@gmail.com');
  const sam = createBrowser(origin());
  await paidFor(sam, 'kim@example.com');
  const tab = await back({ person: 'Cleo', as: sam });
  await shown(tab, 'form');
  await tab.click('#form-out');
  await visible(tab, '#doubt');
  assert.match(await words(tab, '#doubt'), /kim@example\.com/);
  assert.equal(tab.calls.filter((call) => call.path === '/api/signout').length, 0);
  await tab.click('#form-out');
  await shown(tab, 'out');
});
