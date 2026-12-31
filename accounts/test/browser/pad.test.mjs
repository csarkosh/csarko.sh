// A controller in a real browser: the store page, the menu of the mark and the window, and a title that reads the
// controller itself, with a made-up one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { FORM, createBrowser } from '../helpers.mjs';
import {
  framed, member, menu, open, opened, pressIn, ready, running, standing, store, storePage, tabsOf, title, until,
} from './account.mjs';

const LIMIT = { timeout: 120_000 };
const [A, B, OPTIONS, UP, DOWN, LEFT, RIGHT] = [0, 1, 9, 12, 13, 14, 15];
const NEEDS = 'Your browser needs a click, a tap or a key for this.';

// Run before every page's and frame's own scripts: a standard controller in the place of the browser's, a browser that
// counts no press of it as the visitor's own, and the words of whatever has the focus.
const HANDS = `{
  const button = () => ({ pressed: false, touched: false, value: 0 });
  window.pad = (index) => ({ id: 'pad ' + index, index, mapping: 'standard', connected: true, timestamp: 0,
    vibrationActuator: null, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) });
  window.hands = [pad(0)];
  Navigator.prototype.getGamepads = () => {
    const out = [null, null, null, null];
    for (const each of window.hands) out[each.index] = each;
    return out;
  };
  Object.defineProperty(Navigator.prototype, 'userActivation', { configurable: true,
    get: () => ({ isActive: false, hasBeenActive: true }) });
  window.where = () => {
    let found = document.activeElement;
    while (found?.shadowRoot?.activeElement) found = found.shadowRoot.activeElement;
    if (!found || found === document.body) return null;
    return found.id || found.getAttribute('aria-label') || found.textContent.trim();
  };
}`;

const FETCHED = "performance.getEntriesByType('resource').some((each) => each.name.endsWith('/v1/pad.js'))";
const FRAMES = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30))))';
const DRAWN = "document.querySelector('#mark > *')?.shadowRoot.querySelector('button svg')";

/** Does `code` in the page and in the window's frame, where there is one. */
async function both(tab, code) {
  await tab.eval(code);
  await tab.inFrame(code).catch(() => {});
}

const set = (button, down, pad = 0) => `window.hands?.[${pad}] && Object.assign(hands[${pad}].buttons[${button}],
  { pressed: ${down}, value: ${down ? 1 : 0} })`;

async function hold(tab, button, down = true, pad = 0) {
  await both(tab, set(button, down, pad));
  await both(tab, FRAMES);
}

async function press(tab, button) {
  await hold(tab, button);
  await hold(tab, button, false);
}

const here = (tab) => tab.eval('where()');
const inside = (tab) => tab.inFrame('where()').catch(() => null);

/** Presses `button` until what has the focus, as `look` reads it, is `wanted`. */
async function reach(tab, button, wanted, look = here, most = 30) {
  const passed = [];
  for (let i = 0; i < most; i += 1) {
    const found = await look(tab);
    if (wanted.test(found ?? '')) return found;
    passed.push(found);
    await press(tab, button);
  }
  throw new Error(`no ${wanted} in: ${passed.join(', ')}`);
}

// The page's visit counter has nowhere to send to here.
const UNCOUNTED = 'navigator.sendBeacon = () => true;';

/** The store page, with a controller that is there as it loads. */
async function front({ first = '', ...options } = {}) {
  await storePage();
  const tab = await open(store, { reducedMotion: true, ...options, first: `${UNCOUNTED}\n${HANDS}\n${first}` });
  await tab.wait(DRAWN);
  await tab.wait(FETCHED);
  await tab.front();
  await tab.eval(FRAMES);
  return tab;
}

/** From the first card to the circle in the bar, and the menu open. */
async function menuOnFront(tab) {
  await press(tab, DOWN);
  await reach(tab, UP, /^(csarko|Games|Films|Sign in|Your account)/i);
  await reach(tab, RIGHT, /^(Sign in|Your account)$/);
  await press(tab, A);
  await opened(tab, true, '#mark');
  await until(async () => (await menu(tab, '#mark')).lines[0][1] === null, 'the window has come');
}

/** The window open from that menu, with the focus in its page. */
async function windowOnFront(tab) {
  await menuOnFront(tab);
  await press(tab, A);
  await standing(tab);
  await framed(tab, 'document.hasFocus() && Boolean(window.where?.())');
  await tab.inFrame(FRAMES);
}

test('nothing is fetched for a controller until there is one', LIMIT, async () => {
  await storePage();
  const tab = await open(store, { first: UNCOUNTED });
  await tab.wait(DRAWN);
  await delay(200);
  assert.equal(await tab.eval(FETCHED), false);
  await tab.eval(`${HANDS}\ndispatchEvent(new Event('gamepadconnected'))`);
  await tab.wait(FETCHED);
});

// Where the control in focus stands: whether it is wholly in sight under the bar, and whether it shows a ring.
const SIGHT = `(() => {
  const element = document.activeElement.shadowRoot?.activeElement ?? document.activeElement;
  const box = element.getBoundingClientRect();
  const bar = document.querySelector('.app-bar');
  const under = bar.contains(document.activeElement) ? 0 : bar.getBoundingClientRect().bottom;
  return {
    seen: box.top >= under - 1 && box.bottom <= innerHeight + 1,
    ring: element.matches(':focus-visible') || element.style.outline !== '',
    wide: document.documentElement.scrollWidth <= innerWidth,
  };
})()`;

for (const width of [320, 1440]) {
  test(`the store page at ${width} px: the first press lands on the first card, and down reaches the footer and up `
    + 'the bar, with each control in sight and ringed', LIMIT, async () => {
    const tab = await front({ width, height: 700 });
    assert.equal(await here(tab), null);
    await press(tab, DOWN);
    const [first, links] = await tab.eval(`[where(), [...document.querySelectorAll('a.card-link')].map((a) => a.id)]`);
    assert.equal(first, links[0]);
    const cards = new Set();
    // The section's link is marked as by a scroll by hand.
    const marked = () => tab.eval("document.querySelector('.app-bar [aria-current]')?.hash");
    await delay(400);
    assert.equal(await marked(), '#games');
    const within = (part) => tab.eval(`Boolean(document.activeElement.closest('${part}'))`);
    // A press that moves the focus leaves it in sight. One that finds nothing near scrolls on instead.
    const step = async (button) => {
      const from = await here(tab);
      await press(tab, button);
      if (await here(tab) === from) return;
      assert.deepEqual(await tab.eval(SIGHT), { seen: true, ring: true, wide: true }, await here(tab));
    };
    for (let i = 0; i < 30 && !await within('footer'); i += 1) {
      // What stands beside a card that is new here, where the cards are in two columns.
      if (!cards.has(await here(tab))) {
        cards.add(await here(tab));
        await step(RIGHT);
        cards.add(await here(tab));
        await step(LEFT);
      }
      await step(DOWN);
    }
    assert.equal(await within('footer'), true, [...cards].join());
    await delay(400);
    assert.equal(await marked(), '#films');
    assert.deepEqual(links.filter((each) => !cards.has(each)), []);
    for (let i = 0; i < 30 && !await within('.app-bar'); i += 1) await step(UP);
    assert.equal(await within('.app-bar'), true);
  });
}

test('a card off the screen is brought into sight by easing, and at once under Reduce Motion', LIMIT, async () => {
  for (const reducedMotion of [false, true]) {
    const tab = await front({ reducedMotion, height: 500 });
    await tab.eval("window.stops = []; addEventListener('scroll', () => stops.push(scrollY))");
    await press(tab, DOWN);
    await delay(500);
    const stops = await tab.eval('stops.length');
    assert.ok(reducedMotion ? stops === 1 : stops > 3, `${reducedMotion}: ${stops}`);
    assert.equal((await tab.eval(SIGHT)).seen, true);
  }
});

test('on a low window, where a card is taller than what is seen, the link in focus is in sight, down and up', LIMIT,
  async () => {
    const tab = await front({ width: 800, height: 360 });
    for (const button of [DOWN, DOWN, DOWN, DOWN, UP, UP, UP]) {
      await press(tab, button);
      assert.deepEqual(await tab.eval(SIGHT), { seen: true, ring: true, wide: true }, await here(tab));
    }
  });

// Notes each press that reaches a link or a button, which goes nowhere.
const CLICKS = `window.clicks = [];
  addEventListener('click', (event) => {
    clicks.push(event.target.id);
    event.preventDefault();
  })`;

test('Cross presses nothing that is off the screen or under the bar: the first press goes to what is seen', LIMIT,
  async () => {
    const tab = await front({ width: 844, height: 390, reducedMotion: false });
    await tab.eval(CLICKS);
    await press(tab, DOWN);
    // On its way into sight, it is pressed already.
    await press(tab, A);
    assert.equal(await tab.eval('clicks.length'), 1);
    await delay(400);
    // Scrolled until the bar lies over it.
    await tab.eval(`scrollBy({ top: document.activeElement.getBoundingClientRect().bottom - 20, behavior: 'instant' })`);
    await press(tab, A);
    await delay(400);
    assert.equal(await tab.eval('clicks.length'), 1);
    assert.equal((await tab.eval(SIGHT)).seen, true);
    const first = await here(tab);
    await tab.eval('hands[0].axes[3] = 1');
    await tab.wait('scrollY >= document.documentElement.scrollHeight - innerHeight - 1');
    await tab.eval('hands[0].axes[3] = 0');
    await press(tab, A);
    await delay(400);
    assert.equal(await tab.eval('clicks.length'), 1);
    assert.notEqual(await here(tab), first);
    assert.equal((await tab.eval(SIGHT)).seen, true);
    await press(tab, A);
    assert.equal(await tab.eval('clicks.length'), 2);
  });

test('on the store page Cross opens a card in the same tab, the right stick scrolls, and a pointer takes the ring '
  + 'away', LIMIT, async () => {
  const tab = await front();
  await press(tab, DOWN);
  await tab.eval(`addEventListener('click', (event) => {
    window.clicked = event.target.target;
    event.preventDefault();
  })`);
  await press(tab, A);
  assert.equal(await tab.eval('clicked'), '_self');
  assert.equal(await tab.eval('document.activeElement.target'), '_blank');
  const from = await tab.eval('scrollY');
  await tab.eval('hands[0].axes[3] = 1');
  await tab.wait(`scrollY > ${from + 100}`);
  await tab.eval('hands[0].axes[3] = 0');
  await press(tab, B);
  await press(tab, OPTIONS);
  assert.equal(await tab.eval("Boolean(document.querySelector('cs-window'))"), false);
  await tab.click({ x: 5, y: 300 });
  await tab.eval(FRAMES);
  assert.equal(await tab.eval("[...document.querySelectorAll('a, button')].some((each) => each.style.outline)"), false);
});

test('the menu and the window over the store page: up from the first control takes the X, down goes back, and Circle '
  + 'closes the window and then the menu', LIMIT, async () => {
  const tab = await front({ as: await member() });
  await menuOnFront(tab);
  assert.equal((await menu(tab, '#mark')).focus, 'View profile');
  await press(tab, DOWN);
  assert.equal((await menu(tab, '#mark')).focus, 'Sign out');
  await press(tab, B);
  await opened(tab, false, '#mark');
  assert.equal(await here(tab), 'Your account');
  await press(tab, A);
  await opened(tab, true, '#mark');
  await press(tab, A);
  await standing(tab);
  await framed(tab, 'document.hasFocus() && Boolean(window.where?.())');
  const first = await inside(tab);
  await press(tab, DOWN);
  assert.notEqual(await inside(tab), first);
  await reach(tab, UP, /^Close$/);
  await press(tab, DOWN);
  await framed(tab, 'document.hasFocus()');
  await press(tab, B);
  await tab.wait("!document.querySelector('cs-window')");
  await until(async () => await here(tab) === 'Your account', 'the focus is back on the circle');
});

/** A value typed into the field that has the focus in the window. */
const typed = (tab, value) => tab.inFrame(`(() => {
  document.activeElement.value = ${JSON.stringify(value)};
  document.activeElement.dispatchEvent(new Event('input', { bubbles: true }));
})()`);

test('signing in by a code in the window, and the form of somebody new with its list of countries', LIMIT, async () => {
  const email = 'pia@example.com';
  const { stripe, mail } = running().fakes;
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false });
  const paid = await createBrowser(running().origin).call('/api/checkout', {
    title: 'noisefloor', address: email, form: { ...FORM, record: false }, keep: true,
  });
  stripe.pay(paid.body.id);
  await stripe.send('checkout.session.completed', paid.body.id);
  const tab = await front();
  await windowOnFront(tab);
  await reach(tab, DOWN, /^email-address$/, inside);
  await press(tab, A);
  await typed(tab, email);
  await press(tab, DOWN);
  assert.equal(await inside(tab), 'send-code');
  await press(tab, A);
  await framed(tab, "where() === 'code' || Boolean(document.querySelector('#code')?.checkVisibility())");
  await reach(tab, DOWN, /^code$/, inside);
  await running().idle();
  await typed(tab, /^\d{6}/.exec(mail.mailsTo(email).at(-1).text)[0]);
  await reach(tab, DOWN, /^code-send$/, inside);
  await press(tab, A);
  await framed(tab, "location.pathname === '/w/finish' && "
    + "Boolean(document.querySelector('#country')?.checkVisibility())");
  await reach(tab, DOWN, /^country$/, inside);
  // The list opens as the page's own, and Circle shuts it with the choice as it was.
  const [chosenBefore, at] = await tab.inFrame('[country.value, country.selectedIndex]');
  await press(tab, A);
  assert.equal(await tab.inFrame("document.querySelectorAll('select').length"), 2);
  await press(tab, DOWN);
  await press(tab, B);
  assert.deepEqual(await tab.inFrame("[document.querySelectorAll('select').length, where(), country.value]"),
    [1, 'country', chosenBefore]);
  await press(tab, A);
  await press(tab, DOWN);
  await press(tab, DOWN);
  await press(tab, A);
  assert.deepEqual(await tab.inFrame('[where(), country.selectedIndex]'), ['country', at + 2]);
  // Left and right change it too.
  await press(tab, RIGHT);
  assert.equal(await tab.inFrame('country.selectedIndex'), at + 3);
  await press(tab, LEFT);
  assert.equal(await tab.inFrame('country.selectedIndex'), at + 2);
  // A key takes the open list over: Enter and Tab choose, Escape leaves it as it was, and the window stays.
  const list = async () => {
    await tab.inFrame(FRAMES);
    return tab.inFrame("[document.querySelectorAll('select').length, country.selectedIndex]");
  };
  await press(tab, A);
  await tab.press('ArrowDown');
  await tab.press('Enter');
  assert.deepEqual(await list(), [1, at + 3]);
  assert.equal(await inside(tab), 'country');
  await press(tab, A);
  await tab.press('ArrowDown');
  await tab.press('Escape');
  assert.deepEqual(await list(), [1, at + 3]);
  assert.equal(await inside(tab), 'country');
  await press(tab, A);
  await tab.press('ArrowDown');
  await tab.press('Tab');
  assert.deepEqual(await list(), [1, at + 4]);
  assert.notEqual(await inside(tab), 'country');
  await tab.inFrame("country.value = 'US'; country.dispatchEvent(new Event('change', { bubbles: true }))");
  await reach(tab, DOWN, /^agreed$/, inside);
  await press(tab, A);
  assert.equal(await tab.inFrame('agreed.checked'), true);
  // The link in the sentence under the record is reached too, and what is said at it comes after the sentence.
  await reach(tab, DOWN, /^Privacy$/, inside);
  await press(tab, A);
  await framed(tab, `[...document.querySelectorAll('[role=status]')]
    .some((each) => each.textContent === '${NEEDS}' && each.previousElementSibling.localName === 'p')`);
  assert.equal(await inside(tab), 'Privacy');
  await reach(tab, DOWN, /^make$/, inside);
  await press(tab, A);
  await framed(tab, "location.pathname === '/w' && Boolean(document.querySelector('#out')?.checkVisibility())");
});

test('the delete panel closes by Circle before the window does, and Sign out signs out', LIMIT, async () => {
  const tab = await front({ as: await member() });
  await windowOnFront(tab);
  await reach(tab, DOWN, /^delete$/, inside);
  await press(tab, A);
  await framed(tab, "Boolean(document.querySelector('#keep-account')?.checkVisibility())");
  await delay(100);
  // From the heading that has the focus, Cross stays in the panel.
  await press(tab, A);
  await framed(tab, `Boolean(document.activeElement.closest('[data-panel="delete"]:not([hidden])')
    && document.activeElement.matches('a, button'))`);
  await press(tab, B);
  await framed(tab, "!document.querySelector('#keep-account').checkVisibility() && where() === 'delete'");
  assert.equal(await tab.eval("Boolean(document.querySelector('cs-window'))"), true);
  await reach(tab, UP, /^out$/, inside);
  await press(tab, A);
  await framed(tab, "Boolean(document.querySelector('[data-view=\"out\"]')?.checkVisibility())");
  await press(tab, B);
  await tab.wait("!document.querySelector('cs-window')");
});

// A title with menus for a controller, as the engine's are: its own copy of what the engine looks for, how it picks
// the next one and how it presses. `heard` notes each button that it saw down.
const ENGINE = `{
  const reachable = () => [...document.querySelectorAll(
    'button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((el) => {
    if (el.disabled || el.closest('[inert]') !== null) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
    const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return top !== null && (el.contains(top) || top.contains(el));
  });
  const centre = (r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
  const nextIndex = (rects, from, way) => {
    const a = centre(from);
    let best = -1;
    let bestCost = Infinity;
    rects.forEach((r, i) => {
      const b = centre(r);
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const along = way === 'up' ? -dy : way === 'down' ? dy : way === 'left' ? -dx : dx;
      const across = way === 'up' || way === 'down' ? Math.abs(dx) : Math.abs(dy);
      if (along < 4) return;
      const cost = along + across * 2;
      if (cost < bestCost) [best, bestCost] = [i, cost];
    });
    return best;
  };
  window.heard = [];
  let before = [];
  const step = () => {
    const pads = [...navigator.getGamepads()].filter(Boolean);
    for (const pad of pads) pad.buttons.forEach((b, i) => { if (b.pressed) heard.push(pad.index + ':' + i); });
    const down = pads[0]?.buttons.map((b) => b.pressed) ?? [];
    const hit = (i) => down[i] && !before[i];
    const way = hit(12) ? 'up' : hit(13) ? 'down' : null;
    if (way) {
      const list = reachable();
      const from = document.activeElement;
      const at = list.includes(from) ? nextIndex(list.map((el) => el.getBoundingClientRect()),
        from.getBoundingClientRect(), way) : 0;
      list[at]?.focus();
    }
    if (hit(0)) document.activeElement?.click();
    before = down;
    requestAnimationFrame(step);
  };
  const start = document.createElement('button');
  start.id = 'start';
  start.textContent = 'Start';
  start.style.cssText = 'display:block;margin:24px auto';
  document.body.append(start);
  requestAnimationFrame(step);
}`;

/** The test's title with a controller there. */
async function game({ first = '', ...options } = {}) {
  await ready();
  const tab = await open(title, { ...options, first: `${HANDS}\n${first}` });
  await tab.wait('window.account !== undefined');
  await tab.wait(FETCHED);
  await tab.front();
  await tab.eval(FRAMES);
  return tab;
}

const atRest = (tab) => tab.eval(`[...navigator.getGamepads()].map((pad) => pad && [pad.index, pad.id,
  pad.buttons.some((b) => b.pressed), pad.axes.some(Boolean)])`);
const swapped = (tab) => tab.eval("Object.hasOwn(navigator, 'getGamepads')");

test('a title steers to the circle and presses it as one of its own, and hears nothing from the window until every '
  + 'button is let go', LIMIT, async () => {
  const tab = await game();
  await tab.eval(ENGINE);
  await press(tab, DOWN);
  await reach(tab, UP, /^Sign in$/);
  await press(tab, DOWN);
  assert.equal(await here(tab), 'start');
  await press(tab, UP);
  assert.equal(await here(tab), 'Sign in');
  assert.equal(await swapped(tab), false);
  await hold(tab, A);
  await opened(tab);
  await hold(tab, A, false);
  await until(async () => (await menu(tab)).lines[0][1] === null, 'the window has come');
  assert.equal(await swapped(tab), true);
  const heard = await tab.eval('heard.length');
  await press(tab, A);
  await standing(tab);
  await framed(tab, 'document.hasFocus() && Boolean(window.where?.())');
  await press(tab, DOWN);
  await press(tab, UP);
  await hold(tab, B);
  await tab.wait("!document.querySelector('cs-window')");
  await tab.eval(FRAMES);
  assert.equal(await swapped(tab), true);
  assert.deepEqual((await atRest(tab))[0], [0, 'pad 0', false, false]);
  assert.equal(await tab.eval('heard.length'), heard);
  await hold(tab, B, false);
  await until(async () => !await swapped(tab), 'the browser\'s own is back');
  await press(tab, DOWN);
  assert.ok(await tab.eval('heard.length') > heard);
});

test('the element of the mark is no stop of its own for the Tab key', LIMIT, async () => {
  const tab = await game();
  await tab.wait("document.querySelector('#slot > span[tabindex]')");
  await tab.eval(ENGINE);
  const stops = [];
  for (let i = 0; i < 3; i += 1) {
    await tab.press('Tab');
    stops.push(await here(tab));
  }
  assert.deepEqual(stops.filter((each) => each === 'Sign in').length, 1, stops.join());
});

test('over a title a press that needs a tab says so at the control and keeps the focus there', LIMIT, async () => {
  const tab = await game();
  await tab.click('#slot');
  await opened(tab);
  await until(async () => (await menu(tab)).lines[0][1] === null, 'the window has come');
  await press(tab, DOWN);
  await press(tab, A);
  await standing(tab);
  await framed(tab, 'document.hasFocus() && Boolean(window.where?.())');
  await reach(tab, DOWN, /^google$/, inside);
  await press(tab, A);
  await framed(tab, "document.querySelector('[role=status]:not(#stuck)')?.textContent !== undefined");
  assert.equal(await tab.inFrame("document.querySelector('#google + [role=status]')?.textContent"), NEEDS);
  assert.equal(await inside(tab), 'google');
  assert.equal((await tabsOf(tab)).length, 1);
});

test('two controllers come at rest to the title, a button of either holds it quiet, and one that is taken out is no '
  + 'longer waited for', LIMIT, async () => {
  const tab = await game();
  await tab.eval('hands.push(pad(1))');
  await tab.click('#slot');
  await opened(tab);
  await tab.eval(FRAMES);
  await hold(tab, A, true, 1);
  assert.deepEqual(await atRest(tab), [[0, 'pad 0', false, false], [1, 'pad 1', false, false], null, null]);
  await press(tab, B);
  await opened(tab, false);
  await tab.eval(FRAMES);
  assert.equal(await swapped(tab), true);
  await tab.eval('hands.pop()');
  await until(async () => !await swapped(tab), 'the browser\'s own is back');
  await tab.click('#slot');
  await opened(tab);
  assert.equal(await swapped(tab), true);
  await tab.eval('hands.pop()');
  await tab.press('Escape');
  await opened(tab, false);
  await until(async () => !await swapped(tab), 'the browser\'s own is back');
});

test('over a title, the window opened by a pointer is closed by Circle', LIMIT, async () => {
  const tab = await game();
  await tab.click('#slot');
  await opened(tab);
  await until(async () => (await menu(tab)).lines[0][1] === null, 'the window has come');
  await tab.click('#slot >>> [role="group"] button:nth-of-type(1)');
  await standing(tab);
  await framed(tab, FETCHED);
  await tab.inFrame(FRAMES);
  await press(tab, B);
  await tab.wait("!document.querySelector('cs-window')");
});

test('the window opened before there was a controller, with the page around the last to read it: Circle still closes '
  + 'the panel first, and up stays in the frame', LIMIT, async () => {
  await storePage();
  const tab = await open(store, { as: await member(), reducedMotion: true,
    first: `${UNCOUNTED}\n${HANDS}\nwindow.hands = [];` });
  await tab.wait(DRAWN);
  await tab.click('#mark');
  await opened(tab, true, '#mark');
  await until(async () => (await menu(tab, '#mark')).lines[0][1] === null, 'the window has come');
  await tab.click('#mark >>> [role="group"] button:nth-of-type(1)');
  await pressIn(tab, '#delete');
  await framed(tab, "Boolean(document.querySelector('#keep-account')?.checkVisibility())");
  const comes = "window.hands = [pad(0)]; dispatchEvent(new Event('gamepadconnected'))";
  await tab.inFrame(comes);
  await framed(tab, FETCHED);
  await delay(100);
  await tab.eval(comes);
  await tab.wait(FETCHED);
  await delay(400);
  await press(tab, B);
  await framed(tab, "!document.querySelector('#keep-account').checkVisibility()");
  assert.equal(await tab.eval("Boolean(document.querySelector('cs-window'))"), true);
  await press(tab, UP);
  assert.equal(await tab.eval('document.activeElement.localName'), 'cs-window');
  assert.equal(await tab.eval("document.activeElement.shadowRoot.activeElement.localName"), 'iframe');
});

test('with a purchase, and a panel left open behind the view of a refund, one Circle goes back', LIMIT, async () => {
  const { stripe } = running().fakes;
  Object.assign(stripe, { mood: 'ok', country: 'US', auto: false });
  const ada = await member('Ada', { keep: true });
  const { body } = await ada.call('/api/checkout', { title: 'noisefloor', number: ada.number });
  stripe.pay(body.id);
  await stripe.send('checkout.session.completed', body.id);
  const tab = await front({ as: ada });
  await windowOnFront(tab);
  await pressIn(tab, '#delete');
  await framed(tab, "Boolean(document.querySelector('#keep-account')?.checkVisibility())");
  await pressIn(tab, '#bought-list [data-part="cancel"]');
  await framed(tab, "Boolean(document.querySelector('#refund-now')?.checkVisibility())");
  await delay(100);
  await press(tab, B);
  await framed(tab, "Boolean(document.querySelector('[data-view=\"account\"]')?.checkVisibility())");
});

test('a mark in a slot inside a shadow root of the title is steered like any other', LIMIT, async () => {
  const tab = await game();
  await tab.eval(`(() => {
    const host = document.createElement('div');
    document.body.append(host);
    const slot = document.createElement('div');
    host.attachShadow({ mode: 'open' }).append(slot);
    slot.id = 'deep';
    slot.style.cssText = 'position:fixed;top:8px;left:8px;width:44px;height:44px';
    window.account.mark('dayhike', slot);
    window.deep = slot;
  })()`);
  await tab.wait("deep.querySelector('span[tabindex]')");
  await tab.eval("deep.querySelector('span').click()");
  await tab.wait("!deep.querySelector('span').shadowRoot.querySelector('.layer').hidden");
  await tab.eval(FRAMES);
  assert.equal(await swapped(tab), true);
  await press(tab, B);
  await tab.wait("deep.querySelector('span').shadowRoot.querySelector('.layer').hidden");
  await until(async () => !await swapped(tab), 'the browser\'s own is back');
});
