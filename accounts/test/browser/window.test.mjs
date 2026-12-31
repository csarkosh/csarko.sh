// The window that the script for titles opens over a title, in a real browser: where it stands, how it closes, what
// the title hears while it is open, and what signIn leads to in it. The title is the test's own bare page in
// test/site/, on the games host.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser, FORM } from '../helpers.mjs';
import {
  DIALOG, SHORT, becomes, choose, circle, folder, framed, give, line, member, menu, open, opened, origin, pressIn, ready,
  running, showingIn, shown, standing, stored, tabsOf, title, until, watch, windowCame,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };

const HOST = "document.querySelector('cs-window')";
const BUTTON = "document.querySelector('#slot').firstElementChild.shadowRoot.querySelector('button')";
const games = () => title.replace('/test/', '');

// Nobody owns anything when a test begins.
beforeEach(async () => {
  if (!running()) return;
  for (const name of ['orders', 'kept']) {
    for (const { id } of await stored.rows(name)) await running().store.remove(name, id);
  }
});

/** The test's title in a tab, with its mark drawn. */
async function page({ on: host = 'games', ...options } = {}) {
  await ready();
  const tab = await open(title.replace('//games.', `//${host}.`), options);
  await tab.wait('window.account !== undefined');
  return tab;
}

/** Until the menu of the mark is open and its line no longer says that a tab opens: the window has come. */
async function withWindow(tab) {
  await tab.click('#slot');
  await opened(tab);
  await until(async () => (await menu(tab)).lines[0][1] === null, 'the window has come');
}

/** Opens the window from the menu. */
async function openWindow(tab) {
  await withWindow(tab);
  await tab.click(line());
  await standing(tab);
}

const gone = (tab) => tab.front().then(() => tab.wait(`!${HOST}`));
const isOpen = (tab) => tab.eval(`Boolean(${DIALOG}?.open)`);

const inside = (tab, expression) => tab.inFrame(expression);
const onFrame = (tab, expected) => framed(tab, `location.pathname + location.search === ${JSON.stringify(expected)}
  && document.readyState === 'complete'`);

/** Where the window and its parts stand, and what stands around it. */
const places = (tab) => tab.eval(`(() => {
  const dialog = ${DIALOG};
  const style = getComputedStyle(dialog);
  const rect = (element) => {
    const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
    return { x, y, width, height, right, bottom };
  };
  return {
    box: rect(dialog), cross: rect(dialog.querySelector('button')), frame: rect(dialog.querySelector('iframe')),
    corners: style.borderRadius, ground: style.backgroundColor,
    backdrop: getComputedStyle(dialog, '::backdrop').backdropFilter,
    window: [innerWidth, innerHeight],
  };
})()`);

/** Buys noisefloor for this person, as the pages and Stripe would. */
async function buys(browser) {
  const { stripe } = running().fakes;
  const { status, body } = await browser.call('/api/checkout', { title: 'noisefloor', number: browser.number });
  assert.equal(status, 200, JSON.stringify(body));
  stripe.pay(body.id);
  await stripe.send('checkout.session.completed', body.id);
}

/** A browser that has paid for noisefloor with a typed address, and in which nobody is signed in. */
async function paidOnly() {
  const sam = createBrowser(origin());
  const { body } = await sam.call('/api/checkout', {
    title: 'noisefloor', address: 'sam@example.com', form: { ...FORM, record: false }, keep: true,
  });
  const { stripe } = running().fakes;
  stripe.pay(body.id);
  await stripe.send('checkout.session.completed', body.id);
  // The answer brings the mark that says so.
  await sam.call('/api/me', {});
  return sam;
}

/** Has the title ask about noisefloor, which brings the window, and offer it: `asked` notes what `changed` hears. */
async function offer(tab) {
  await tab.eval(`(async () => {
    window.asked = [];
    window.changed = (pass) => window.asked.push(pass.state);
    await window.account.open('noisefloor');
  })()`);
  await windowCame(tab);
}
const signIn = (tab) => tab.eval("window.account.signIn('noisefloor', { changed: window.changed })");
const asked = (tab) => tab.eval('window.asked');

/** The offer's buy button, pressed once: it opens its tab. */
async function stillBuys(tab) {
  assert.equal(await tab.eval("window.account.buy('noisefloor', { changed: window.changed })"), 'tab');
  await until(async () => (await tabsOf(tab)).length === 2, 'the buy page in a tab');
  const made = (await tabsOf(tab)).find((each) => each !== tab);
  await made.wait("location.pathname === '/buy/noisefloor' && document.readyState === 'complete'");
  await made.close();
  await tab.front();
}

/** Without the file of this name in the copy, for as long as `run` takes. */
async function without(file, run) {
  await ready();
  // The file of each language too: the local copy sends the reader's.
  const built = path.join(folder, 'public', 'local');
  const all = ['', ...readdirSync(path.join(built, 'l')).map((code) => `l/${code}`)]
    .map((under) => path.join(built, under, file));
  for (const at of all) renameSync(at, `${at}.away`);
  try {
    await run();
  } finally {
    for (const at of all) renameSync(`${at}.away`, at);
  }
}

/** What a file that is not there says in the console, which is nothing of ours. */
const pass = (tab, pattern) => {
  const left = tab.problems.filter((each) => !pattern.test(each));
  tab.problems.length = 0;
  tab.problems.push(...left);
};

test("the menu's line opens the window over the title, and no tab: the ways to sign in for nobody, the account for "
  + 'somebody, each under the words of the line', LIMIT, async () => {
  for (const [as, address, name] of [
    [null, '/w/signin?at=games&title=dayhike', 'Sign in'],
    [await member(), '/w?at=games&back=dayhike', 'View profile'],
  ]) {
    const tab = await page({ as });
    await withWindow(tab);
    // The line has lost its arrow and its words about a tab.
    assert.deepEqual((await menu(tab)).lines[0], [name, null]);
    await tab.click(line());
    await standing(tab);
    await opened(tab, false);
    await onFrame(tab, address);
    assert.deepEqual(await tab.eval(`(() => {
      const host = ${HOST};
      const dialog = ${DIALOG};
      const frame = dialog.querySelector('iframe');
      return [host.parentNode === document.documentElement, host.lang, dialog.matches(':modal'),
        dialog.getAttribute('aria-label'), frame.title, frame.allow, new URL(frame.src).origin,
        dialog.querySelector('button').getAttribute('aria-label'), document.querySelectorAll('cs-window').length];
    })()`), [true, 'en', true, name, name, 'clipboard-write; gamepad', origin(), 'Close', 1]);
    assert.equal((await tabsOf(tab)).length, 1);
    assert.equal(await tab.eval('location.href'), title);
  }
});

test('it is 480 px wide in the middle, at most the window less 48 px, and under 600 px a sheet from the bottom; the '
  + 'X is 44 px and stays in sight, and the ground is the site\'s in both themes', LIMIT, async () => {
  for (const [width, height, dark, ground] of [
    [1280, 800, true, 'rgb(32, 48, 43)'], [1280, 800, false, 'rgb(236, 242, 234)'],
    [390, 800, true, 'rgb(32, 48, 43)'], [320, 568, false, 'rgb(236, 242, 234)'], [900, 320, true, 'rgb(32, 48, 43)'],
  ]) {
    const tab = await page({ width, height, dark });
    await openWindow(tab);
    await tab.wait(`new Promise((done) => setTimeout(() => done(true), 400))`);
    const at = `${width} by ${height}`;
    const found = await places(tab);
    const { box, cross, frame } = found;
    assert.equal(found.ground, ground, at);
    assert.equal(found.backdrop, 'blur(3px)', at);
    assert.deepEqual([cross.width, cross.height], [44, 44], at);
    assert.ok(cross.x >= box.x && cross.right <= box.right && cross.y >= 0 && cross.bottom <= height, at);
    assert.ok(box.y >= 0 && box.bottom <= height + 0.5 && frame.bottom <= box.bottom, at);
    if (width < 600) {
      assert.deepEqual([box.x, box.width, box.bottom], [0, width, height], at);
      assert.ok(box.y >= 20, at);
      assert.equal(found.corners, '20px 20px 0px 0px', at);
    } else {
      assert.equal(box.width, 480, at);
      assert.ok(Math.abs(box.x - (width - box.right)) <= 1, `${at}: in the middle`);
      assert.ok(Math.abs(box.y - (height - box.bottom)) <= 1, `${at}: in the middle`);
      assert.ok(box.height <= height - 48 + 0.5, at);
      assert.equal(found.corners, '14px', at);
    }
    // As tall as its page, or as tall as fits, and then the page scrolls inside.
    const tall = await inside(tab, 'Math.ceil(document.body.getBoundingClientRect().height)');
    assert.ok(Math.abs(frame.height - tall) <= 1 || frame.height < tall, `${at}: ${frame.height} for ${tall}`);
    assert.equal(await inside(tab, 'document.documentElement.scrollWidth <= innerWidth'), true, at);
  }
});

/** Opens the window by the keyboard, from the mark that Tab reaches. */
async function openByKeys(tab) {
  await tab.press('Tab');
  await tab.press('Enter');
  await opened(tab);
  await until(async () => (await menu(tab)).lines[0][1] === null, 'the window has come');
  await tab.press('Enter');
  await standing(tab);
}

test('it closes with the X, with Escape in the frame and out of it, with Back, and with a press beside it; the focus '
  + 'returns to the mark and the frame is taken away', LIMIT, async () => {
  const tab = await page();
  const ways = {
    'the X': () => tab.click('cs-window >>> button'),
    'the X by Enter': () => tab.press('Enter'),
    Escape: () => tab.press('Escape'),
    'Escape in the frame': async () => {
      await pressIn(tab, '#email-address');
      await tab.press('Escape');
    },
    // What Android's Back sends a dialog.
    'Back': () => tab.eval(`${DIALOG}.dispatchEvent(new Event('cancel', { cancelable: true }))`),
    'a press beside it': () => tab.click({ x: 12, y: 300 }),
  };
  await openByKeys(tab);
  // By a key the X shows that it has the focus.
  const ringed = () => tab.eval(`${DIALOG}.querySelector('button').matches(':focus-visible')`);
  assert.equal(await ringed(), true);
  for (const [way, close] of Object.entries(ways)) {
    await standing(tab);
    await close();
    await gone(tab);
    assert.equal(await tab.eval(`${BUTTON}.getRootNode().activeElement === ${BUTTON}`), true, way);
    assert.equal(await tab.eval("document.querySelectorAll('iframe').length"), 0, way);
    if (way === 'a press beside it') break;
    await tab.press('Enter');
    await opened(tab);
    await tab.press('Enter');
    await standing(tab);
  }
});

test('a key still held after it closed the window presses nothing: not the mark, and not a button of the title\'s or '
  + 'of the window\'s that called it up or away', LIMIT, async () => {
  const tab = await page();
  const held = () => tab.press('Enter', async (again) => {
    await gone(tab);
    await again();
    await again();
    await delay(100);
  });
  await openByKeys(tab);
  await held();
  assert.deepEqual(await tab.eval(`[${BUTTON}.ariaExpanded, Boolean(${HOST})]`), ['false', false]);

  await offer(tab);
  await tab.eval(`(() => {
    const button = document.createElement('button');
    window.presses = 0;
    button.onclick = () => {
      window.presses += 1;
      window.account.signIn('noisefloor', { changed: window.changed });
    };
    document.body.append(button);
    button.focus();
  })()`);
  const found = () => tab.eval(`[window.presses, Boolean(${HOST})]`);
  await tab.press('Enter');
  await standing(tab);
  await held();
  assert.deepEqual(await found(), [1, false], 'the X');

  await give(tab, await member());
  await tab.press('Enter');
  await standingFor(tab);
  await tab.eval(`${DIALOG}.querySelector('iframe').focus()`);
  await inside(tab, "document.querySelector('#have-back').focus()");
  await held();
  assert.deepEqual(await found(), [2, false], 'Back to, in the frame');
});

test('a title\'s zoom on its root element leaves the window its own size, with the X in sight', LIMIT, async () => {
  for (const [width, height, zoom, wide] of [[390, 700, 2, 390], [1280, 800, 1.5, 480]]) {
    const tab = await page({ width, height });
    await tab.eval(`document.documentElement.style.zoom = '${zoom}'`);
    await openWindow(tab);
    const { box, cross } = await places(tab);
    const at = `${width} by ${height} at ${zoom}: ${JSON.stringify({ box, cross })}`;
    assert.deepEqual([box.width, cross.width, cross.height], [wide, 44, 44], at);
    assert.ok(box.y >= 0 && box.bottom <= height + 0.5, at);
    assert.ok(cross.x >= 0 && cross.right <= width && cross.y >= 0 && cross.bottom <= height, at);
    await tab.click('cs-window >>> button');
    await gone(tab);
  }
});

test('a press that began in the window and ended beside it, or the other way, closes nothing', LIMIT, async () => {
  const tab = await page();
  await openWindow(tab);
  // Opened by a pointer, the X has the focus with no ring around it.
  assert.deepEqual(await tab.eval(`(() => {
    const cross = ${DIALOG}.querySelector('button');
    return [cross.getRootNode().activeElement === cross, cross.matches(':focus-visible')];
  })()`), [true, false]);
  const { box } = await places(tab);
  const within = { x: box.x + 8, y: box.bottom - 8 };
  await tab.click(within, null, { upOn: { x: 12, y: 300 } });
  await tab.click({ x: 12, y: 300 }, null, { upOn: within });
  await delay(100);
  assert.equal(await isOpen(tab), true);
});

// Runs before the page's own scripts: what the page hears where a title may listen.
const LISTEN = `window.heard = [];
for (const type of ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel', 'keydown', 'keypress',
  'keyup']) {
  document.addEventListener(type, (event) => window.heard.push(type.startsWith('key') ? type + ' ' + event.key : type));
}
addEventListener('keydown', (event) => window.heard.push('window ' + event.key));`;
const heard = (tab) => tab.eval('window.heard.splice(0)');

test('while it is open the title hears no press and no key, but the end of a key that was down before', LIMIT,
  async () => {
    const tab = await page({ first: LISTEN });
    await withWindow(tab);
    await heard(tab);
    await tab.press('A', async () => {
      // The menu is the title's page as far as a letter goes: it hears it go down, and then come up in the window.
      await tab.click(line());
      await standing(tab);
    });
    assert.deepEqual(await heard(tab), ['keydown a', 'window a', 'keypress a', 'keyup a']);
    const { box } = await places(tab);
    await tab.click({ x: box.x + 8, y: box.bottom - 8 });
    for (const key of ['Tab', 'Space', 'A', 'ArrowDown', 'Enter']) {
      // Enter and Space would press the X.
      await tab.eval(`${DIALOG}.querySelector('iframe').focus()`);
      await tab.eval(`${DIALOG}.focus?.()`);
      await tab.press(key);
    }
    await tab.press('Escape');
    await gone(tab);
    await delay(50);
    assert.deepEqual(await heard(tab), []);
    await tab.press('A');
    assert.deepEqual(await heard(tab), ['keydown a', 'window a', 'keypress a', 'keyup a']);
  });

test('the page behind does not scroll and does not shift while it is open, and is as it was after', LIMIT,
  async () => {
    const tab = await page();
    await tab.eval(`(() => {
      document.documentElement.style.cssText = '--kept: yes; overflow-y: scroll';
      const tall = document.createElement('div');
      tall.style.height = '3000px';
      document.body.append(tall);
    })()`);
    const before = await tab.eval(`JSON.stringify([${BUTTON}.getBoundingClientRect(), document.body.clientWidth])`);
    await openWindow(tab);
    assert.equal(await tab.eval('getComputedStyle(document.documentElement).overflow'), 'hidden');
    assert.equal(await tab.eval(`JSON.stringify([${BUTTON}.getBoundingClientRect(), document.body.clientWidth])`),
      before);
    await tab.press('Escape');
    await gone(tab);
    assert.equal(await tab.eval('document.documentElement.style.cssText'), '--kept: yes; overflow-y: scroll;');
  });

test('a slot that the title drops while the window is open takes nothing with it', LIMIT, async () => {
  const tab = await page();
  await openWindow(tab);
  await tab.eval("document.querySelector('#slot').remove()");
  assert.equal(await isOpen(tab), true);
  await tab.click('cs-window >>> button');
  await gone(tab);
  assert.equal(await tab.eval('document.activeElement === document.body'), true);
});

test("opened by a pointer while the title's canvas had the focus, it gives the focus back to the canvas, and the "
  + "title's name is carried in the address as it is written", LIMIT, async () => {
  const tab = await page();
  await tab.eval(`(() => {
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    document.body.append(canvas);
    canvas.focus();
    document.querySelector('#slot').replaceChildren();
    window.account.mark('a&b c', document.querySelector('#slot'));
  })()`);
  await openWindow(tab);
  await onFrame(tab, '/w/signin?at=games&title=a%26b+c');
  await tab.click('cs-window >>> button');
  await gone(tab);
  assert.equal(await tab.eval('document.activeElement.localName'), 'canvas');
});

test('the mark is drawn anew while the window is open, as the cookie changes', LIMIT, async () => {
  const tab = await page();
  await openWindow(tab);
  await give(tab, await member());
  await becomes(tab, circle('A'), '#slot', 3_000);
  // And the frame goes on to the account by itself.
  await onFrame(tab, '/w?back=dayhike&at=games');
});

test('a code by email stays in the window, which is the account once it is taken', LIMIT, async () => {
  const ada = await member();
  await buys(ada);
  await paidOnly();
  const { mail } = running().fakes;
  const tab = await page();
  await openWindow(tab);
  await showingIn(tab, '#email-address');
  await inside(tab, "document.querySelector('#email-address').value = 'sam@example.com'");
  await pressIn(tab, '#send-code');
  await showingIn(tab, '#code');
  await until(() => mail.mailsTo('sam@example.com').length > 0, 'the code is sent');
  await inside(tab, `document.querySelector('#code').value = '${
    /^\d{6}/.exec(mail.mailsTo('sam@example.com').at(-1).text)[0]}'`);
  await pressIn(tab, '#code-send');
  await framed(tab, "location.pathname === '/w/finish' || location.pathname === '/w'");
  assert.equal((await tabsOf(tab)).length, 1);
  assert.equal(await tab.eval('location.href'), title);
});

test('no word from the frame in 10 seconds: the window says so, with the whole page in a new tab', LIMIT, async () => {
  const tab = await page({
    first: `${SHORT(10_000, 300)}\nwindow.addEventListener('message', (e) => e.stopImmediatePropagation(), true);`,
  });
  await withWindow(tab);
  await tab.click(line());
  await tab.wait(`${DIALOG}?.querySelector('a') !== null`);
  assert.deepEqual(await tab.eval(`(() => {
    const dialog = ${DIALOG};
    const link = dialog.querySelector('a');
    return [dialog.querySelector('.wait p').textContent, link.textContent, link.href, link.target, link.rel];
  })()`), ['This is taking too long.', 'Open it in a new tab', `${origin()}/signin?title=dayhike`, '_blank',
    'noopener']);
  // The frame that says nothing is not in the way of a press.
  await tab.click('cs-window >>> a');
  await until(async () => (await tabsOf(tab)).length === 2, 'the whole page in a tab');
  await (await tabsOf(tab)).find((each) => each !== tab).close();
});

test('under reduced motion it comes and goes with nothing moving', LIMIT, async () => {
  const tab = await page({ reducedMotion: true });
  await withWindow(tab);
  await tab.click(line());
  await tab.wait(`${DIALOG}?.open`);
  assert.deepEqual(await tab.eval(`[getComputedStyle(${DIALOG}).animationDuration,
    getComputedStyle(${DIALOG}, '::backdrop').animationDuration,
    getComputedStyle(${DIALOG}.querySelector('iframe')).transitionDuration]`), ['0s', '0s', '0s, 0s']);
  await tab.press('Escape');
  await gone(tab);
});

test('messages are taken from the frame alone, and leave from that of a front page alone', LIMIT, async () => {
  const tab = await page();
  await openWindow(tab);
  await tab.eval("window.postMessage({ cs: 'close' }, location.origin)");
  await inside(tab, `window.parent.postMessage({ cs: 'leave', url: '${games()}/home/#left' }, '*')`);
  await delay(100);
  assert.deepEqual([await isOpen(tab), await tab.eval('location.href')], [true, title]);
});

test('on the store the window goes to Google in the page itself', LIMIT, async () => {
  const tab = await page({ on: 'store' });
  await tab.eval(`(() => {
    const slot = document.querySelector('#slot');
    slot.replaceChildren();
    window.account.mark('store', slot);
  })()`);
  await openWindow(tab);
  await onFrame(tab, '/w/signin?at=store&title=store');
  await pressIn(tab, '#google');
  await choose(tab);
  await tab.wait(`location.origin === '${games().replace('//games.', '//store.')}' && location.hash === '#finish'`);
  // The store page is not built here.
  pass(tab, /404|Failed to load|favicon/);
});

test('a front page that opens the window itself is asked at the press', LIMIT, async () => {
  for (const [as, expected] of [[null, false], [await member(), true]]) {
    const tab = await page({ as });
    await tab.eval(`(() => {
      window.presses = [];
      const slot = document.querySelector('#slot');
      slot.replaceChildren();
      window.account.mark('store', slot, { window: (account) => window.presses.push(account) > 0 });
    })()`);
    await withWindow(tab);
    await tab.click(line());
    await opened(tab, false);
    assert.deepEqual(await tab.eval('[window.presses, document.querySelectorAll("cs-window").length]'), [[expected], 0]);
  }
});

test('where the window does not come, or cannot be shown, the line opens a tab as before, with its arrow and words',
  LIMIT, async () => {
    const line1 = ['Sign in', 'Sign in, opens in a new tab'];
    const asTab = async (tab) => {
      await tab.click('#slot');
      await opened(tab);
      await delay(300);
      assert.deepEqual((await menu(tab)).lines[0], line1);
      await tab.click(line());
      await until(async () => (await tabsOf(tab)).length === 2, 'a second tab');
      const made = (await tabsOf(tab)).find((each) => each !== tab);
      await made.wait("location.pathname === '/signin' && document.readyState === 'complete'");
      assert.equal(await isOpen(tab), false);
      await made.close();
      await tab.front();
    };
    await without('v1/window.js', async () => {
      const tab = await page();
      await asTab(tab);
      await tab.eval("window.account.open('noisefloor')");
      assert.equal(await tab.eval("window.account.signIn('noisefloor')"), 'tab');
      // A file that is not there comes without the header that lets a title read it.
      await delay(200);
      pass(tab, /window\.js/);
    });
    await asTab(await page({ first: 'delete HTMLDialogElement.prototype.showModal;' }));
  });

test('a page whose own rules keep the frame out gets the whole page in a tab', LIMIT, async () => {
  const tab = await page();
  await tab.eval(`(() => {
    const rule = document.createElement('meta');
    rule.httpEquiv = 'Content-Security-Policy';
    rule.content = "frame-src 'self'";
    document.head.append(rule);
  })()`);
  await withWindow(tab);
  await tab.click(line());
  await until(async () => (await tabsOf(tab)).length === 2, 'the whole page in a tab');
  await gone(tab);
  const made = watch((await tabsOf(tab)).find((each) => each !== tab));
  await made.wait("location.pathname === '/signin'");
  pass(tab, /Content Security Policy/);
});

test('a rule that a page only reports keeps nothing out: the window stays, and no tab opens', LIMIT, async () => {
  const tab = await page();
  await openWindow(tab);
  // What a browser sends for a `Content-Security-Policy-Report-Only` header that names other frames.
  await tab.eval(`document.dispatchEvent(new SecurityPolicyViolationEvent('securitypolicyviolation', {
    effectiveDirective: 'frame-src', violatedDirective: 'frame-src', blockedURI: '${origin()}/w/signin',
    documentURI: location.href, originalPolicy: "frame-src 'self'", disposition: 'report', statusCode: 200,
  }))`);
  await delay(400);
  assert.deepEqual([await isOpen(tab), (await tabsOf(tab)).length], [true, 1]);
});

// ---- signIn: "Already bought it?" --------------------------------------------

test('signIn answers "panel" and opens the window to sign in to the title; closed with nothing done, changed runs '
  + 'once, and buy still works', LIMIT, async () => {
  const tab = await page();
  await offer(tab);
  assert.equal(await signIn(tab), 'panel');
  await standing(tab);
  await onFrame(tab, '/w/signin?at=games&title=noisefloor&have=1');
  assert.equal(await tab.eval(`${DIALOG}.getAttribute('aria-label')`), 'Sign in');
  assert.deepEqual(await asked(tab), []);
  await tab.press('Escape');
  await gone(tab);
  await tab.wait('window.asked.length === 1');
  await delay(1_200);
  assert.deepEqual(await asked(tab), ['signed-out']);
  assert.equal((await tabsOf(tab)).length, 1);
  await stillBuys(tab);
});

test('signed in there, and the title theirs: the window closes by itself and changed runs with owned', LIMIT,
  async () => {
    const ada = await member();
    await buys(ada);
    const tab = await page();
    await offer(tab);
    await signIn(tab);
    await standing(tab);
    await give(tab, ada);
    await gone(tab);
    await tab.wait("window.asked.includes('owned')");
    assert.deepEqual(await asked(tab), ['owned']);
  });

test('paid for in this browser, with nobody signed in: the window closes by itself, while it shows the ways to sign '
  + 'in or as it opens, and changed runs with owned', LIMIT, async () => {
  const sam = await paidOnly();
  const tab = await page();
  await offer(tab);
  await signIn(tab);
  await standing(tab);
  await showingIn(tab, '#google');
  await give(tab, sam);
  await gone(tab);
  await tab.wait("window.asked.includes('owned')");
  assert.deepEqual(await asked(tab), ['owned']);

  assert.equal(await signIn(tab), 'panel');
  await gone(tab);
  await tab.wait('window.asked.length === 2');
  assert.deepEqual(await asked(tab), ['owned', 'owned']);
});

test('a wait is over at the first look that finds what it waits for, with no second look', LIMIT, async () => {
  let looks = 0;
  await until(() => {
    looks += 1;
    return looks === 2;
  });
  assert.equal(looks, 2);
});

const HAVE = '#have:not([hidden])';
/** Until the window says how the title stands for somebody signed in: what it says, and what it offers. */
async function standingFor(tab) {
  await showingIn(tab, HAVE);
  await standing(tab);
  return inside(tab, `(() => {
    const have = document.querySelector('#have');
    const seen = (selector) => [...have.querySelectorAll(selector)]
      .filter((each) => each.checkVisibility()).map((each) => each.innerText.replace(/\\s+/g, ' ').trim());
    return {
      heading: [...document.querySelectorAll('h1')].filter((each) => each.checkVisibility()).map((each) => each.innerText),
      who: seen('.who'), says: seen('[data-say]'), buttons: seen('button'),
      links: [...document.querySelectorAll('a[href]')].filter((each) => each.checkVisibility()).length,
    };
  })()`);
}

test('signed in and the title not theirs: the window says who, and that they have not bought it, with no way to the '
  + 'account; "Back to" closes onto the offer, where buying still works', LIMIT, async () => {
  const tab = await page({ as: await member() });
  await offer(tab);
  assert.equal(await signIn(tab), 'panel');
  assert.deepEqual(await standingFor(tab), {
    heading: ['You\u2019re signed in'.replace('\u2019', "'")],
    who: ['ada@example.com'],
    says: ["This account hasn't bought Noise Floor."],
    buttons: ['Back to Noise Floor', 'Use another account'],
    links: 0,
  });
  await onFrame(tab, '/w/signin?at=games&title=noisefloor&have=1');
  await pressIn(tab, '#have-back');
  await gone(tab);
  await tab.wait('window.asked.length === 1');
  assert.deepEqual(await asked(tab), ['not-owned']);
  await stillBuys(tab);
});

test('signed in there without the title, by Google in its tab: the window says that they have not bought it', LIMIT,
  async () => {
    await member();
    const tab = await page();
    await offer(tab);
    await signIn(tab);
    await standing(tab);
    const before = await tabsOf(tab);
    await pressIn(tab, '#google');
    let made;
    await until(async () => (made = (await tabsOf(tab)).find((each) => !before.includes(each))), 'a new tab');
    watch(made);
    await choose(made);
    await until(async () => (await tabsOf(tab)).length === 1, 'the tab closes itself');
    assert.equal((await standingFor(tab)).says[0], "This account hasn't bought Noise Floor.");
    await tab.wait("window.asked.length === 1");
    assert.deepEqual(await asked(tab), ['not-owned']);
  });

test('somebody new: the form comes first, and then the window says that they have not bought it', LIMIT, async () => {
  const tab = await page();
  await offer(tab);
  await signIn(tab);
  await standing(tab);
  const before = await tabsOf(tab);
  await pressIn(tab, '#google');
  let made;
  await until(async () => (made = (await tabsOf(tab)).find((each) => !before.includes(each))), 'a new tab');
  watch(made);
  await choose(made);
  await shown(made, 'form');
  await made.click('#agreed');
  await made.click('#make');
  await until(async () => (await tabsOf(tab)).length === 1, 'the tab closes itself');
  assert.equal((await standingFor(tab)).says[0], "This account hasn't bought Noise Floor.");
});

test('"Use another account" signs out here and shows the ways to sign in again, in the same window', LIMIT,
  async () => {
    const tab = await page({ as: await member() });
    await offer(tab);
    await signIn(tab);
    await standingFor(tab);
    await pressIn(tab, '#have-other');
    await showingIn(tab, '#google');
    await onFrame(tab, '/w/signin?at=games&title=noisefloor&have=1');
    await tab.wait("window.asked.includes('signed-out')");
    assert.equal(await isOpen(tab), true);
    await tab.click('cs-window >>> button');
    await gone(tab);
    await stillBuys(tab);
  });

test('where the service cannot say how the title stands, the window says so, and never that it is not bought', LIMIT,
  async () => {
    const tab = await page({ as: await member() });
    await offer(tab);
    tab.answer('/api/me', { status: 500 });
    await signIn(tab);
    const found = await standingFor(tab);
    assert.deepEqual([found.says, found.who, found.buttons, found.links], [
      ['Something is not working here right now. Try again in a minute.'], [],
      ['Back to Noise Floor', 'Use another account'], 0,
    ]);
  });

test('bought elsewhere while it says that this account has not: the window closes by itself', LIMIT, async () => {
  const ada = await member();
  const { body } = await ada.call('/api/me', {});
  const tab = await page({ as: ada });
  await offer(tab);
  await signIn(tab);
  await standingFor(tab);
  tab.answer('/api/me', {
    status: 200, body: { ...body, purchases: [{ title: 'noisefloor', state: 'owned' }] },
  });
  await gone(tab);
});

test('where the bank is still working on it, the window says so, and closes by itself once it is paid', LIMIT,
  async () => {
  const ada = await member();
  const { body } = await ada.call('/api/me', {});
  const tab = await page({ as: ada });
  await offer(tab);
  tab.answer('/api/me', {
    status: 200, body: { ...body, purchases: [{ title: 'noisefloor', state: 'processing' }] },
  });
  await signIn(tab);
  assert.deepEqual((await standingFor(tab)).says,
    ['Your bank is still working on it. This opens by itself once it is paid.']);
  tab.answer('/api/me', {
    status: 200, body: { ...body, purchases: [{ title: 'noisefloor', state: 'owned' }] },
  });
  await gone(tab);
});

test('signed out elsewhere while it says how the title stands: the ways to sign in again', LIMIT, async () => {
  const tab = await page({ as: await member() });
  await offer(tab);
  await signIn(tab);
  await standingFor(tab);
  const other = await open('/?back=dayhike', { beside: tab });
  await shown(other, 'account');
  await other.click('#out');
  await shown(other, 'out');
  await tab.front();
  await showingIn(tab, '#google');
});
