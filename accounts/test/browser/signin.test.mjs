// client/signin.js in a real browser, with what it shares: how a sign-in begins and how a call goes out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyOf } from '../../copies.mjs';
import {
  SHORT, TRIP, at, bodies, give, member, nth, onHold, onPath, open, origin, paths, refused, says, settled, stays,
  until, visible,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const COOKIES = 'Signing in and buying need cookies. Allow them for csarko.sh and try again.';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  + 'Mobile/15E148 Instagram 300.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 '
  + 'Chrome/130.0 Mobile Safari/537.36';

const FIREFOX = 'Mozilla/5.0 (Android 14; Mobile; rv:130.0) Gecko/130.0 Firefox/130.0';

const ready = (tab) => visible(tab, '#ready');
const ticked = (tab) => at(tab, "document.querySelector('#keep').checked");
const trip = (tab) => at(tab, `JSON.parse(sessionStorage.getItem('${TRIP}'))`);
const keep = (tab, held) => tab.eval(`sessionStorage.setItem('${TRIP}', ${JSON.stringify(JSON.stringify(held))})`);
const HELD = {
  kept: 'k'.repeat(43), goal: 'delete', keep: false, title: 'noisefloor', chapter: 'party', before: null,
};

/** Loads another address of this site in the same tab. */
async function go(tab, pathname) {
  const load = () => tab.go(`${origin()}${pathname}`);
  // Where the last press is still on its way to the address that answers nothing, that cuts this one short.
  await load().catch(load);
  await ready(tab);
}

test('the box "Keep me signed in" is ticked for en-US in America/New_York, empty for en-DE and for en-US in '
  + 'Europe/Berlin', LIMIT, async () => {
  for (const [language, zone, expected] of [
    ['en-US', 'America/New_York', true], ['en-DE', 'Europe/Berlin', false], ['en-US', 'Europe/Berlin', false],
  ]) {
    const tab = await open('/signin', { language, zone });
    await ready(tab);
    assert.equal(await ticked(tab), expected, `${language} ${zone}`);
    await visible(tab, '#google');
    await visible(tab, '#elsewhere', false);
    // Only the call that wakes the service.
    assert.deepEqual(paths(tab), ['me']);
  }
});

test('with the mark of a browser that is paying, a sign-in starts without asking who is signed in', LIMIT,
  async () => {
    const tab = await open('/signin', { answers: { '/api/start': stays() } });
    await ready(tab);
    await tab.eval(`document.cookie = '${copyOf('local').hintCookie}=_.0.5; Domain=csarko.localhost; Path=/'`);
    await tab.click('#google');
    await until(() => paths(tab).includes('start'));
    assert.deepEqual(paths(tab), ['me', 'start']);
  });

test(`with cookies refused, or storage refused, signin says "${COOKIES}" and Google is never opened`, LIMIT,
  async () => {
    for (const options of [{ cookies: false }, { storage: false }]) {
      const tab = await open('/signin', options);
      await ready(tab);
      await says(tab, 'start-says', 'cookies');
      assert.equal(await tab.text('#start-says'), COOKIES);
      await tab.click('#google');
      await settled(tab);
      await says(tab, 'start-says', 'cookies');
      await tab.wait("!document.querySelector('#google').hasAttribute('aria-disabled')");
      assert.deepEqual(paths(tab), ['me']);
      assert.equal(await at(tab, 'location.pathname'), '/signin');
    }
  });

test('an iPhone agent without Safari/ or an Android one with "; wv)" shows "Open this in Safari or Chrome" and a '
  + 'button that copies the address', LIMIT, async () => {
  for (const userAgent of [IPHONE, ANDROID]) {
    const tab = await open('/signin?title=noisefloor', { userAgent });
    await ready(tab);
    await visible(tab, '#elsewhere');
    // A code works there, so only Google's button goes.
    await visible(tab, '#google', false);
    await visible(tab, '#send-code');
    assert.match(await tab.text('#elsewhere'), /^Open this in Safari or Chrome/);
    const address = `${origin()}/signin?title=noisefloor`;
    await tab.eval(`Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async (text) => { window.copied = text; } } })`);
    await tab.click('#copy');
    await says(tab, 'copy-says', 'copied');
    assert.equal(await at(tab, 'window.copied'), address);

    await tab.eval("navigator.clipboard.writeText = async () => { throw new Error('no') }");
    await tab.click('#copy');
    await says(tab, 'copy-says', 'select');
    const marked = await at(tab, `{ const field = document.activeElement;
      return [field.id, field.value.slice(field.selectionStart, field.selectionEnd)]; }`);
    assert.deepEqual(marked, ['address', address]);
  }
  for (const userAgent of [`${IPHONE} Safari/604.1`, FIREFOX]) {
    const browser = await open('/signin', { userAgent });
    await ready(browser);
    await visible(browser, '#ways');
    await visible(browser, '#elsewhere', false);
  }
});

test('the copied address holds the title and chapter and nothing else, also when the page was opened with a fragment',
  LIMIT, async () => {
    const address = (tab) => at(tab, "document.querySelector('#address').value");
    const tab = await open('/signin?why=cancelled&title=noisefloor&chapter=party&x=1#id_token=abc', {
      userAgent: IPHONE,
    });
    await ready(tab);
    assert.equal(await address(tab), `${origin()}/signin?title=noisefloor&chapter=party`);
    for (const [asked, expected] of [
      ['/signin?title=noisefloor&chapter=nowhere', '/signin?title=noisefloor'],
      ['/signin?title=nothing&chapter=party', '/signin'],
      ['/signin?chapter=party', '/signin'],
    ]) {
      await go(tab, asked);
      assert.equal(await address(tab), `${origin()}${expected}`, asked);
    }
  });

test('signin says why somebody came back and takes title and goal from the trip only then, the box whenever there is '
  + 'one', LIMIT, async () => {
  const tab = await open('/signin', { answers: { '/api/start': stays() }, first: SHORT(10_000) });
  await ready(tab);
  await keep(tab, HELD);
  for (const why of ['cancelled', 'late', 'down', 'refused']) {
    await go(tab, `/signin?why=${why}`);
    await says(tab, 'why', why);
  }
  await go(tab, '/signin?why=anything');
  await says(tab, 'why');
  // What this tab chose stands, also on a page that says nothing of a sign-in.
  assert.equal(await ticked(tab), false);

  // Without "why" the rest is nobody's business: the title of the address, the goal of a plain sign-in.
  await go(tab, '/signin?title=noisefloor');
  await tab.click('#google');
  // Once the page has kept its own trip, so that it does not write over the next one.
  await tab.wait(`sessionStorage.getItem('${TRIP}')?.includes('"profile"')`);
  const [plain] = bodies(tab, '/api/start');
  assert.deepEqual([plain.goal, plain.keep, plain.title, plain.chapter], ['profile', false, 'noisefloor', null]);

  await keep(tab, HELD);
  await go(tab, '/signin?why=cancelled');
  assert.equal(await ticked(tab), false);
  await tab.click('#google');
  await until(() => bodies(tab, '/api/start').length === 2);
  const again = bodies(tab, '/api/start')[1];
  assert.deepEqual([again.goal, again.keep, again.title, again.chapter], ['delete', false, 'noisefloor', 'party']);

  // A title in the address comes before the one of the trip.
  await go(tab, '/signin?why=cancelled&title=dayhike');
  await tab.click('#google');
  await until(() => bodies(tab, '/api/start').length === 3);
  assert.deepEqual([bodies(tab, '/api/start')[2].title, bodies(tab, '/api/start')[2].chapter], ['dayhike', null]);
});

// Runs before a page's scripts: notes whatever on /signin is ever to be seen to press or to fill in.
const WATCH = `if (location.pathname === '/signin') new MutationObserver(() => {
  for (const each of document.querySelectorAll('main :is(button, input, a)')) {
    if (each.checkVisibility({ visibilityProperty: true })) sessionStorage.setItem('test.offered', each.id);
  }
}).observe(document, { subtree: true, childList: true, attributes: true });`;
const offered = (tab) => at(tab, "sessionStorage.getItem('test.offered')");

test('somebody signed in is sent on to the account page and is never offered a way to sign in', LIMIT, async () => {
  const ada = await member();
  for (const [asked, landed] of [
    ['/signin', '/'],
    ['/signin?title=noisefloor&chapter=party', '/?back=noisefloor&chapter=party'],
    ['/signin?why=late', '/'],
    ['/signin?why=cancelled', '/'],
    ['/signin?title=noisefloor&have=1', '/?back=noisefloor'],
  ]) {
    const tab = await open(asked, { as: ada, first: WATCH });
    await onPath(tab, landed);
    assert.equal(await offered(tab), null, asked);
  }
});

test('a second sign-in to delete or download that did not work out says why, and can be tried again', LIMIT, async () => {
  const ada = await member();
  for (const goal of ['delete', 'download']) {
    const tab = await open('/terms', { as: ada, answers: { '/api/start': stays() } });
    await settled(tab);
    await keep(tab, { ...HELD, goal, title: null, chapter: null });
    await go(tab, '/signin?why=cancelled');
    await says(tab, 'why', 'cancelled');
    await tab.click('#google');
    await until(() => bodies(tab, '/api/start').length === 1);
    assert.equal(bodies(tab, '/api/start')[0].goal, goal);
  }
});

test('while it is asked who is signed in the page says "One moment." only, and Back does not return to it', LIMIT,
  async () => {
    const ada = await member();
    const held = onHold(undefined);
    const tab = await open('/terms', { as: ada, first: WATCH });
    await settled(tab);
    // Only the call of /signin is held: the pages of this site ask too, for the circle in their bar.
    let calls = 0;
    tab.answer('/api/me', () => ((calls += 1) === 1 ? held.how() : undefined));
    await tab.go(`${origin()}/signin?why=late`);
    await visible(tab, '#loading');
    await visible(tab, '#ready', false);
    assert.equal(await tab.text('#loading'), 'One moment.');
    held.release();
    await onPath(tab, '/');
    assert.equal(await offered(tab), null);
    await tab.eval('history.back()');
    await onPath(tab, '/terms');
  });

test('somebody signed out sees the ways, and nothing about being signed in or about Google accounts', LIMIT,
  async () => {
    const tab = await open('/signin', { first: WATCH });
    await ready(tab);
    await visible(tab, '#google');
    assert.notEqual(await offered(tab), null);
    assert.doesNotMatch(await tab.text('main'), /signed in here|No Google account/);
  });

test('a page that the browser kept shows no way to sign in while it loads again for somebody signed in since', LIMIT,
  async () => {
    const tab = await open('/signin');
    await ready(tab);
    await give(tab, await member());
    assert.deepEqual(await at(tab, `{
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      return ['ready', 'loading'].map((id) => document.getElementById(id).hidden);
    }`), [true, false]);
    await onPath(tab, '/');
  });

test('the button leaves for Google with a trip that holds what the service was not told', LIMIT, async () => {
  const tab = await open('/signin?title=noisefloor&chapter=party', { answers: { '/api/start': stays() } });
  await ready(tab);
  await tab.click('#keep');
  await tab.click('#google');
  await until(() => bodies(tab, '/api/start').length === 1);
  const [sent] = bodies(tab, '/api/start');
  await tab.wait(`sessionStorage.getItem('${TRIP}') !== null`);
  const held = await trip(tab);
  assert.equal(Buffer.from(held.kept, 'base64url').length, 32);
  assert.match(held.kept, /^[\w-]{43}$/);
  assert.equal(sent.keptHash, createHash('sha256').update(held.kept).digest('base64url'));
  assert.deepEqual(sent, {
    provider: 'google', keptHash: sent.keptHash, goal: 'profile', keep: false, title: 'noisefloor', chapter: 'party',
  });
  assert.deepEqual(held, {
    kept: held.kept, goal: 'profile', keep: false, title: 'noisefloor', chapter: 'party', before: null,
  });
  // Nobody was signed in, and nobody had to be asked.
  assert.deepEqual(paths(tab), ['me', 'start']);
});

test('to sign in once more, the trip holds since when; and where the service does not say who is signed in, the '
  + 'ways stand', LIMIT, async () => {
  const ada = await member();
  const tab = await open('/signin?fresh=download', { as: ada, answers: { '/api/start': stays() } });
  await ready(tab);
  // A mark does not say whether somebody is signed in or has only paid, so that is asked first.
  assert.deepEqual(paths(tab), ['me']);
  await tab.click('#google');
  await until(() => tab.calls.length === 3);
  assert.deepEqual(paths(tab), ['me', 'me', 'start']);
  await tab.wait(`sessionStorage.getItem('${TRIP}') !== null`);
  assert.equal((await trip(tab)).before, ada.signedInAt);

  const plain = await open('/signin', { as: ada, answers: { '/api/me': { status: 500, body: {} } } });
  await ready(plain);
  await plain.click('#google');
  await says(plain, 'start-says', 'trouble');
  assert.deepEqual(paths(plain), ['me', 'me']);
});

test('what stands in the way of Google is said, and signed out goes on as a plain sign-in', LIMIT, async () => {
  const answers = nth({ 1: refused(429, 'slow-down'), 2: refused(503, 'off'), 3: 'cut', 4: 'cut' });
  const tab = await open('/signin', { answers: { '/api/start': answers } });
  await ready(tab);
  for (const sentence of ['slow-down', 'trouble', 'trouble']) {
    await tab.click('#google');
    await tab.wait("!document.querySelector('#google').hasAttribute('aria-disabled')");
    await says(tab, 'start-says', sentence);
  }
  // Without an answer it asked once more.
  assert.equal(bodies(tab, '/api/start').length, 4);

  await keep(tab, HELD);
  await go(tab, '/signin?why=cancelled');
  tab.answer('/api/start', nth({ 3: stays() }));
  await tab.click('#google');
  await until(() => bodies(tab, '/api/start').length === 7);
  const sent = bodies(tab, '/api/start').slice(4);
  assert.deepEqual(sent.map(({ goal, again }) => [goal, again]), [
    ['delete', undefined], ['delete', true], ['profile', undefined],
  ]);
});

test('another account signed in makes a sign-in once more a plain one', LIMIT, async () => {
  const ada = await member();
  const answers = nth({ 1: refused(409, 'other-account'), 2: stays() });
  const tab = await open('/signin?fresh=delete&title=noisefloor', { as: ada, answers: { '/api/start': answers } });
  await ready(tab);
  const before = tab.calls.length;
  await tab.click('#google');
  await until(() => tab.calls.length === before + 4);
  // Somebody is signed in, so who and since when is asked anew.
  assert.deepEqual(paths(tab).slice(before), ['me', 'start', 'me', 'start']);
  const [first, second] = bodies(tab, '/api/start');
  assert.deepEqual([first.goal, first.number], ['delete', ada.number]);
  assert.deepEqual([second.goal, second.number, second.title], ['profile', undefined, 'noisefloor']);
  await tab.wait(`sessionStorage.getItem('${TRIP}')?.includes('"profile"')`);
  assert.equal((await trip(tab)).before, ada.signedInAt);
});

test('a box that was unticked is still so after Back from Google', LIMIT, async () => {
  const tab = await open('/signin');
  await ready(tab);
  await tab.click('#keep');
  assert.equal(await ticked(tab), false);
  await tab.click('#google');
  await tab.wait("location.hostname === 'google.csarko.localhost'");
  await tab.eval('history.back()');
  await onPath(tab, '/signin');
  await ready(tab);
  await tab.wait("!document.querySelector('#google').hasAttribute('aria-disabled')");
  assert.equal(await ticked(tab), false);
});

test('a start that takes long says "One moment." until it is answered', LIMIT, async () => {
  const slow = () => at(tab, "document.querySelector('main').hasAttribute('data-slow')");
  const first = onHold(refused(429, 'slow-down'));
  const tab = await open('/signin', { answers: { '/api/start': first.how }, first: SHORT(10_000) });
  await ready(tab);
  await tab.click('#google');
  await says(tab, 'start-says', 'moment');
  assert.equal(await slow(), true);
  first.release();
  await says(tab, 'start-says', 'slow-down');
  await tab.wait("!document.querySelector('#google').hasAttribute('aria-disabled')");
  assert.equal(await slow(), false);

  // Where the page is still there after all, neither is left.
  const second = onHold(stays());
  tab.answer('/api/start', second.how);
  await tab.click('#google');
  await says(tab, 'start-says', 'moment');
  second.release();
  await tab.wait("!document.querySelector('#google').hasAttribute('aria-disabled')");
  await says(tab, 'start-says');
  assert.equal(await slow(), false);
});

test('a browser without AbortSignal.timeout, as an older Safari, still leaves for Google', LIMIT, async () => {
  const tab = await open('/signin', { first: 'delete AbortSignal.timeout;' });
  await ready(tab);
  await tab.click('#google');
  await tab.wait("location.hostname === 'google.csarko.localhost'");
});

test('a press while Google is being asked for does nothing, and the button works again if the page stayed', LIMIT,
  async () => {
    const tab = await open('/signin', { answers: { '/api/start': stays() }, first: SHORT(10_000, 1500) });
    await ready(tab);
    await tab.click('#google');
    await tab.click('#google');
    await until(() => bodies(tab, '/api/start').length === 1);
    await tab.wait("!document.querySelector('#google').hasAttribute('aria-disabled')");
    assert.equal(bodies(tab, '/api/start').length, 1);
    await tab.click('#google');
    await until(() => bodies(tab, '/api/start').length === 2);
  });

test('a late answer to nobody, or to somebody signed out, says so', LIMIT, async () => {
  const tab = await open('/signin?why=late');
  await ready(tab);
  await says(tab, 'why', 'late');
  assert.deepEqual(paths(tab), ['me']);

  const ada = await member();
  const ended = await open('/signin?why=late', { as: ada, answers: { '/api/me': refused(401, 'signed-out') } });
  await ready(ended);
  await says(ended, 'why', 'late');

  const silent = await open('/signin?why=late', { as: ada, answers: { '/api/me': { status: 500, body: {} } } });
  await ready(silent);
  await says(silent, 'why', 'late');
});

const CALLS = ['me', 'settings', 'signout', 'delete', 'download', 'start', 'finish'];

test('a __session planted for the whole domain at /, /api or the path of a call, with and without Partitioned, is '
  + 'gone before the first call', LIMIT, async () => {
  const tab = await open('/signin');
  await ready(tab);
  const planted = async () => (await tab.cookies()).filter((cookie) => cookie.name === '__session');
  let atTheCall = null;
  // The first call of a page is the one that wakes the service.
  tab.answer('/api/me', async () => {
    atTheCall = await planted();
    return { status: 200, body: { person: null } };
  });
  const where = ['/', '/api', '/api/', ...CALLS.map((name) => `/api/${name}`)];
  await tab.eval(`for (const path of ${JSON.stringify(where)}) {
    for (const kind of ['SameSite=Lax', 'SameSite=None; Partitioned']) {
      document.cookie = '__session=planted; Domain=csarko.localhost; Path=' + path + '; Secure; ' + kind;
    }
  }`);
  await until(async () => (await planted()).length === where.length * 2);
  await tab.reload();
  await until(() => atTheCall !== null);
  assert.deepEqual(atTheCall, []);
});

test('the whole way there and back keeps to the page it says', LIMIT, async () => {
  const tab = await open('/signin');
  await ready(tab);
  await tab.click('#google');
  await tab.wait("location.hostname === 'google.csarko.localhost'");
  await tab.eval('history.back()');
  await onPath(tab, '/signin');
  await ready(tab);
  await tab.wait("!document.querySelector('#google').hasAttribute('aria-disabled')");
});

test('signin with a title only wakes the service, with the call that counts no opened buy page', LIMIT, async () => {
  const tab = await open('/signin?title=noisefloor');
  await ready(tab);
  assert.deepEqual(paths(tab), ['me']);
});

test('"Change the address" under the code leaves the keyboard in the field for the address', LIMIT, async () => {
  const tab = await open('/signin');
  await ready(tab);
  await tab.eval("document.querySelector('#email-address').value = 'sam@example.com'");
  await tab.click('#send-code');
  await visible(tab, '#code-form');
  await tab.wait("document.activeElement.id === 'code'");
  await tab.eval("document.querySelector('#code-change').scrollIntoView({ behavior: 'instant' })");
  await tab.wait(`new Promise((done) => {
    let last = -1;
    const look = () => (scrollY === last ? done(true) : (last = scrollY, setTimeout(look, 100)));
    look();
  })`);
  await tab.click('#code-change');
  await visible(tab, '#email-address');
  await tab.wait("document.activeElement.id === 'email-address'");
});
