/**
 * chrome.mjs: a headless Chrome for tests, driven over the DevTools protocol with Node's own WebSocket. It
 * has a profile of its own and reaches this computer only. Each tab is opened as if it were in a browser of
 * its own, unless it is opened beside another.
 *
 *   const chrome = await launch();
 *   const tab = await chrome.open(url, { width: 390, language: 'fr-CA', cookies: false });
 *   await tab.click('#google');
 *   await chrome.close();
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const MAC = 'Google Chrome.app/Contents/MacOS/Google Chrome';
export const PLACES = [
  `/Applications/${MAC}`, path.join(homedir(), 'Applications', MAC),
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
];

const FLAGS = [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
  '--use-mock-keychain', '--password-store=basic', '--disable-background-networking',
  '--disable-component-update', '--disable-default-apps', '--disable-sync',
  // A window counts as hidden by the one that came after it, and is not drawn any more.
  '--disable-backgrounding-occluded-windows',
  // A test goes nowhere but to this computer.
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.0.0.1',
];

/** How long a test waits for anything on a page: longer than a busy computer stands still. */
export const PATIENCE = 20_000;

// The same on every computer, whatever it is set to.
const DEFAULTS = {
  width: 1280, height: 800, dark: false, reducedMotion: false, language: 'en-US', zone: 'America/New_York',
  userAgent: null, gpc: false, cookies: true, storage: true, scripts: true, first: null,
};

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  'Shift+Tab': { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  A: { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, text: 'a' },
};

// Scripts that run before a page's own, where an option asks for one.
const onNavigator = (name, value) => (
  `Object.defineProperty(Navigator.prototype, '${name}', { get: () => ${value}, configurable: true });`
);
const NO_STORAGE = `for (const name of ['localStorage', 'sessionStorage']) {
  Object.defineProperty(window, name, {
    configurable: true,
    get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); },
  });
}`;

const isApi = (url) => new URL(url).pathname.startsWith('/api/');

// Runs in the page: where to press, or why nobody could. After " >>> " a selector looks into the shadow root
// of the element before it, or of that element's first child, as of a slot with the mark in it.
async function aim(selector) {
  const [outer, ...inner] = selector.split(' >>> ');
  const element = inner.reduce((found, part) => (
    (found?.shadowRoot ?? found?.firstElementChild?.shadowRoot)?.querySelector(part)
  ), document.querySelector(outer));
  if (!element) return { why: 'there is no such element' };
  // What is fading in or moving is let to finish, but not waited for without end.
  const moving = document.getAnimations()
    .filter((each) => each.playState === 'running' && each.effect.target.contains(element)
      && Number.isFinite(each.effect.getComputedTiming().endTime));
  await Promise.race([
    Promise.all(moving.map((each) => each.finished.catch(() => {}))),
    new Promise((done) => { setTimeout(done, 3000); }),
  ]);
  const measure = () => {
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const box = element.getBoundingClientRect();
    const shown = element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const visible = shown && box.width > 0 && box.height > 0;
    if (!visible) return { why: 'it is not visible' };
    if (element.matches(':disabled')) return { why: 'it is disabled' };
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const top = element.getRootNode().elementFromPoint(x, y);
    if (element.contains(top)) return { x, y };
    if (!top) return { why: 'its middle is off the screen' };
    const why = `it is covered by <${top.localName}${top.id && ` id="${top.id}"`}>`;
    return { why, easing: top === document.documentElement };
  };
  // While the page eases from one state to another, nothing of it is under the pointer.
  let found = measure();
  for (const end = performance.now() + 3000; found.easing && performance.now() < end; found = measure()) {
    await new Promise((done) => { setTimeout(done, 20); });
  }
  return found;
}

// Runs in the page.
function seen(selector) {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`nothing matches ${selector}`);
  return element.checkVisibility({ visibilityProperty: true }) ? element.innerText : '';
}

// Makes a call of the page's from here, so that the browser never sees the answer. Whatever name the
// address has, it goes to this computer.
function ask({ url, method, headers, postData }) {
  const to = new URL(url);
  const length = postData !== undefined && { 'content-length': Buffer.byteLength(postData) };
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: to.port, path: `${to.pathname}${to.search}`, method, agent: false,
      headers: { ...headers, ...length, host: to.host },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, rawHeaders: res.rawHeaders, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(postData);
  });
}

// Longer than anything here takes. A test that cannot go on fails and says so, and holds nothing up.
const LONGEST = 60_000;

/** Commands and events of the protocol, over one socket. A session stands for one tab, and none for the browser. */
function connect(socket) {
  let sent = 0;
  const waiting = new Map();
  const heard = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) {
      heard.get(message.sessionId)?.(message.method, message.params);
      return;
    }
    const { method, resolve, reject, timer } = waiting.get(message.id) ?? {};
    if (!timer) return; // given up on
    clearTimeout(timer);
    waiting.delete(message.id);
    if (message.error) reject(new Error(`${method}: ${message.error.message}`));
    else resolve(message.result);
  });
  socket.addEventListener('close', () => {
    for (const { method, reject, timer } of waiting.values()) {
      clearTimeout(timer);
      reject(new Error(`${method}: Chrome is gone`));
    }
    waiting.clear();
  });
  return {
    heard,
    send(method, params = {}, sessionId = undefined) {
      return new Promise((resolve, reject) => {
        if (socket.readyState !== WebSocket.OPEN) throw new Error(`${method}: Chrome is gone`);
        sent += 1;
        const id = sent;
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`${method}: no answer in ${LONGEST / 1000} s`));
        }, LONGEST);
        waiting.set(id, { method, resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
    },
  };
}

/** Sets a new tab up before anything runs in it, and gives what a test does with it. */
async function createTab({ send, heard }, { sessionId, targetId, context }, options) {
  const tell = (method, params) => send(method, params, sessionId);
  const problems = [];
  const calls = [];
  const answers = new Map();
  const byRequest = new Map();
  let loads = 0;
  let moves = 0; // how often the tab has come to show another page
  const documents = new Map(); // the one that sent each request, by the request
  let shows = null; // the address of that page
  const worlds = new Map(); // where a page's own scripts run, by the frame
  let closed = false;

  // A call has its end once. Chrome tells of the answer to one whose page has gone only in the head as it
  // came, and nothing of an answer that is given here, so both are noted too.
  const end = (call, status = call.status) => Object.assign(call, { status, to: call.to ?? Date.now() });
  const heardOf = (requestId, status) => {
    const call = byRequest.get(requestId);
    if (call) end(call, status);
  };

  async function answer({ requestId, request, networkId }) {
    const url = new URL(request.url);
    let call = null;
    if (isApi(url) && request.method !== 'OPTIONS') {
      let body = request.postData ?? null;
      try {
        body = JSON.parse(body);
      } catch {
        // Not JSON: kept as it was sent.
      }
      call = { path: url.pathname, body, from: Date.now(), to: null, status: 0, page: shows };
      // Which document sent it, which Chrome may tell only after this.
      Object.defineProperty(call, 'document', { get: () => documents.get(networkId) });
      calls.push(call);
      byRequest.set(networkId ?? requestId, call);
    }
    const given = call && answers.get(call.path);
    const what = given ? await given.how(call, given.count += 1) : undefined;
    const fail = async () => {
      await tell('Fetch.failRequest', { requestId, errorReason: 'ConnectionFailed' });
      if (call) end(call);
    };
    const fulfill = async (status, responseHeaders, body) => {
      await tell('Fetch.fulfillRequest', {
        requestId, responseCode: status, responseHeaders, body: Buffer.from(body).toString('base64'),
      });
      if (call) end(call, status);
    };

    if (what === 'cut') return fail();
    if (what === 'lost') {
      // The browser names its cookies among the headers of a request.
      await ask(request);
      return fail();
    }
    if (what?.status !== undefined) {
      // With `sent` the call reaches the service all the same, and only its answer is another one.
      if (what.sent) await ask(request);
      // To a page of another host the answer says, as the service's own do, that it may be read there.
      const from = request.headers.Origin;
      return fulfill(what.status, [
        ...(from ? [
          { name: 'access-control-allow-origin', value: from },
          { name: 'access-control-allow-credentials', value: 'true' },
        ] : []),
        { name: 'content-type', value: 'application/json; charset=utf-8' },
        { name: 'cache-control', value: 'no-store' },
      ], JSON.stringify(what.body ?? {}));
    }
    // A page instead of an answer, as Hosting can give one of its own.
    if (what?.html !== undefined) {
      const from = request.headers.Origin;
      return fulfill(what.html, [
        ...(from ? [
          { name: 'access-control-allow-origin', value: from },
          { name: 'access-control-allow-credentials', value: 'true' },
        ] : []),
        { name: 'content-type', value: 'text/html; charset=utf-8' },
      ], '<!DOCTYPE html>');
    }
    if (what?.after !== undefined) await delay(what.after);
    else if (what !== undefined && what !== null) throw new TypeError(`no such answer: ${JSON.stringify(what)}`);
    // Of a call that a page makes as it is left, Chrome tells nothing more unless its answer is stopped too.
    if (options.cookies) return tell('Fetch.continueRequest', { requestId, interceptResponse: !networkId });
    // A browser that keeps no cookies: the answer comes from here, without those it would set.
    const got = await ask(request);
    const headers = [];
    for (let i = 0; i < got.rawHeaders.length; i += 2) {
      const [name, value] = [got.rawHeaders[i], got.rawHeaders[i + 1]];
      if (!/^(set-cookie|content-length|transfer-encoding)$/i.test(name)) headers.push({ name, value });
    }
    return fulfill(got.status, headers, got.body);
  }

  const events = {
    'Runtime.executionContextCreated': ({ context }) => {
      if (context.auxData?.isDefault) worlds.set(context.auxData.frameId, context.id);
    },
    'Page.lifecycleEvent': ({ frameId, name }) => {
      if (name === 'load' && frameId === targetId) loads += 1;
    },
    'Page.frameNavigated': ({ frame }) => {
      if (frame.id !== targetId) return;
      moves += 1;
      shows = frame.url;
    },
    'Runtime.exceptionThrown': ({ exceptionDetails }) => {
      problems.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
    },
    'Runtime.consoleAPICalled': ({ type, args }) => {
      if (type === 'error' || type === 'assert') {
        problems.push(args.map((arg) => arg.description ?? String(arg.value)).join(' '));
      }
    },
    'Log.entryAdded': ({ entry }) => {
      // What the browser says of a call to the service is in `calls`, with its status.
      if (entry.level === 'error' && !(entry.source === 'network' && entry.url && isApi(entry.url))) {
        problems.push([entry.text, entry.url].filter(Boolean).join(' '));
      }
    },
    'Network.requestWillBeSent': ({ requestId, loaderId }) => {
      documents.set(requestId, loaderId);
    },
    // The answer is there with its head: a body that the page does not read may never count as loaded.
    'Network.responseReceived': ({ requestId, response }) => heardOf(requestId, response.status),
    'Network.responseReceivedExtraInfo': ({ requestId, statusCode }) => heardOf(requestId, statusCode),
    'Network.loadingFailed': ({ requestId, corsErrorStatus }) => {
      // An answer that may not be read is none.
      heardOf(requestId, corsErrorStatus ? 0 : undefined);
    },
    'Fetch.requestPaused': (paused) => {
      const { requestId, responseStatusCode, responseErrorReason } = paused;
      if (responseStatusCode !== undefined || responseErrorReason) {
        heardOf(requestId, responseStatusCode ?? 0);
        tell('Fetch.continueRequest', { requestId }).catch(() => {});
        return;
      }
      answer(paused).catch((error) => {
        // A call that the page dropped, by going elsewhere, can no longer be answered.
        if (closed || /Invalid InterceptionId/.test(error.message)) return;
        problems.push(`the tool could not answer ${paused.request.url}: ${error.message}`);
        tell('Fetch.failRequest', { requestId: paused.requestId, errorReason: 'Failed' }).catch(() => {});
      });
    },
  };
  heard.set(sessionId, (method, params) => events[method]?.(params));

  const { width, height, dark, reducedMotion, language, zone, userAgent, gpc, cookies, storage, scripts, first }
    = options;
  const media = [
    { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' },
    { name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' },
  ];
  const settings = [
    ['Page.enable'], ['Page.setLifecycleEventsEnabled', { enabled: true }], ['Runtime.enable'], ['Network.enable'],
    ['Log.enable'],
    ['Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }],
    ['Emulation.setEmulatedMedia', { features: media }],
    ['Emulation.setUserAgentOverride', { userAgent, acceptLanguage: language }],
    ['Emulation.setLocaleOverride', { locale: language }],
    ['Emulation.setTimezoneOverride', { timezoneId: zone }],
    ['Fetch.enable', { patterns: [{ urlPattern: cookies ? '*://*/api/*' : '*' }] }],
    !scripts && ['Emulation.setScriptExecutionDisabled', { value: true }],
    !cookies && ['Emulation.setDocumentCookieDisabled', { disabled: true }],
    gpc && ['Network.setExtraHTTPHeaders', { headers: { 'Sec-GPC': '1' } }],
    ...[gpc && onNavigator('globalPrivacyControl', true), !cookies && onNavigator('cookieEnabled', false),
      !storage && NO_STORAGE, first]
      .map((source) => source && ['Page.addScriptToEvaluateOnNewDocument', { source }]),
    // Last: a tab that a page opens is held back until here.
    ['Runtime.runIfWaitingForDebugger'],
  ].filter(Boolean);
  // All sent before any is waited for, since a held tab answers some of them only once it runs.
  await Promise.all(settings.map(([method, params]) => tell(method, params).catch((error) => {
    // Tabs beside each other can share a process, and it has its language already.
    if (!/override is already in effect/.test(error.message)) throw error;
  })));

  async function evaluate(expression, contextId = undefined) {
    const { result, exceptionDetails } = await tell('Runtime.evaluate', {
      expression, contextId, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (exceptionDetails) {
      const { exception, text } = exceptionDetails;
      throw new Error(exception?.description ?? String(exception?.value ?? text));
    }
    return result.value;
  }
  const inPage = (fn, ...args) => evaluate(`(${fn})(${args.map((arg) => JSON.stringify(arg)).join()})`);
  // In the newest frame of the page, which must be of the page's site: one of another has a process of its own.
  async function inFrame(expression) {
    const { frameTree } = await tell('Page.getFrameTree');
    const world = worlds.get(frameTree.childFrames?.at(-1)?.frame.id);
    if (!world) throw new Error('there is no frame to run it in');
    return evaluate(expression, world);
  }
  const front = () => tell('Page.bringToFront');
  async function loadedSince(before, what) {
    for (const end = Date.now() + PATIENCE; loads === before; await delay(10)) {
      if (Date.now() > end) throw new Error(`${what} did not finish loading in ${PATIENCE} ms`);
    }
  }

  const tab = {
    problems,
    calls,
    eval: (expression) => evaluate(expression),
    inFrame,
    // `how` is an answer for every call of that path, or a function that gives each call its own.
    answer: (pathname, how) => {
      answers.set(pathname, { how: typeof how === 'function' ? how : () => how, count: 0 });
    },
    text: (selector = 'body') => inPage(seen, selector),

    async go(url) {
      const before = loads;
      const { loaderId, errorText } = await tell('Page.navigate', { url });
      if (errorText) throw new Error(`${url} did not load: ${errorText}`);
      // Without one the page stayed, and only its address changed.
      if (!loaderId) return;
      await loadedSince(before, url);
    },

    /** Brings the tab to the front, as a person does who looks at it. */
    front,

    /** Time passes for the pages of this tab: their clock of the day is `ms` further on, also after a reload. */
    async later(ms) {
      const source = `{ const day = Date.now.bind(Date); Date.now = () => day() + ${Number(ms)}; }`;
      await tell('Page.addScriptToEvaluateOnNewDocument', { source });
      await evaluate(source);
    },

    async reload() {
      const before = loads;
      await tell('Page.reload');
      await loadedSince(before, 'the page');
    },

    /** Presses Back, and waits until the page before is there, loaded or as it was kept. False where there is none. */
    async back() {
      await front();
      const { currentIndex, entries } = await tell('Page.getNavigationHistory');
      if (currentIndex === 0) return false;
      const before = moves;
      await tell('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
      for (const end = Date.now() + PATIENCE; moves === before; await delay(10)) {
        if (Date.now() > end) throw new Error(`Back led nowhere in ${PATIENCE} ms`);
      }
      await tab.wait("document.readyState === 'complete'");
      return true;
    },

    /** The window is this large from here on. */
    async resize(width, height) {
      await tell('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    },

    /**
     * Presses there with the mouse. `selector` is an element, or a point `{ x, y }` of the window, where whatever
     * is on top there gets the press. `during` runs while its button is down. `button` is which one, and `upOn`
     * where the pointer is dragged before it is let go. With `twice` it presses again at once: a double click.
     */
    async click(selector, during, { button = 'left', upOn, twice = false } = {}) {
      await front();
      const place = async (of) => {
        if (typeof of !== 'string') return of;
        const { why, x, y } = await inPage(aim, of);
        if (why) throw new Error(`cannot click ${of}: ${why}`);
        return { x, y };
      };
      let where = await place(selector);
      const mouse = (type, clickCount = 1) => tell('Input.dispatchMouseEvent', { type, ...where, button, clickCount });
      await mouse('mouseMoved');
      await mouse('mousePressed');
      await during?.();
      if (upOn) {
        where = await place(upOn);
        await mouse('mouseMoved');
      }
      const up = mouse('mouseReleased');
      // All sent before the first of them is answered, so that nothing is waited for between the two presses.
      let answered = false;
      const all = Promise.all(twice ? [up, mouse('mousePressed', 2), mouse('mouseReleased', 2)] : [up])
        .finally(() => { answered = true; });
      // A press that closes its own tab is not always answered.
      all.catch(() => {});
      const gone = async () => { while (!answered && heard.has(sessionId)) await delay(10); };
      await Promise.race([all, gone()]);
    },

    /** Touches there with a finger, for `ms` where it is held. */
    async tap(selector, { ms } = {}) {
      await front();
      const { why, x, y } = typeof selector === 'string' ? await inPage(aim, selector) : selector;
      if (why) throw new Error(`cannot tap ${selector}: ${why}`);
      if (ms) {
        await tell('Input.synthesizeTapGesture', { x, y, duration: ms, gestureSourceType: 'touch' });
        return;
      }
      // On Linux the touch of that gesture is never followed by a click. This one is, everywhere.
      await tell('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      let answered = false;
      const end = tell('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        .finally(() => { answered = true; });
      // A press that closes its own tab is not always answered.
      end.catch(() => {});
      const gone = async () => { while (!answered && heard.has(sessionId)) await delay(10); };
      await Promise.race([end, gone()]);
    },

    /** Presses a key. `during` runs while it is down, and is given what repeats it, as a key does that is held. */
    async press(name, during) {
      if (!Object.hasOwn(KEYS, name)) throw new RangeError(`no such key: ${name}`);
      const key = (type, more) => tell('Input.dispatchKeyEvent', { type, ...KEYS[name], ...more });
      await front();
      await key('keyDown');
      await during?.(() => key('keyDown', { autoRepeat: true }));
      await key('keyUp', { text: undefined });
    },

    /** Types small letters, one key each. */
    async type(text) {
      if (!/^[a-z]+$/.test(text)) throw new RangeError(`no keys for: ${text}`);
      await front();
      for (const letter of text) {
        const capital = letter.toUpperCase();
        const key = { key: letter, code: `Key${capital}`, windowsVirtualKeyCode: capital.charCodeAt(0) };
        await tell('Input.dispatchKeyEvent', { type: 'keyDown', ...key, text: letter });
        await tell('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      }
    },

    async wait(expression, ms = PATIENCE) {
      const end = Date.now() + ms;
      let threw = null;
      for (;;) {
        try {
          const late = delay(Math.max(end - Date.now(), 0), null, { ref: false });
          const got = await Promise.race([evaluate(expression).then((value) => ({ value })), late]);
          if (got?.value) return;
          if (got) threw = null;
        } catch (error) {
          // A page on its way to another one has nowhere to run it for a moment.
          threw = error;
        }
        if (Date.now() >= end) {
          const said = await tab.text().catch(() => '(nothing that can be read)');
          throw new Error(`waited ${ms} ms for: ${expression}\n${threw ? `It threw: ${threw.message}\n` : ''}`
            + `The page says: ${said}`);
        }
        await delay(20);
      }
    },

    async shot(file) {
      await front();
      // The whole page, not only what fits on the screen.
      const { cssContentSize: { width, height } } = await tell('Page.getLayoutMetrics');
      const { data } = await tell('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      writeFileSync(file, Buffer.from(data, 'base64'));
    },

    /** The browser asks for the light or the dark theme from here on. */
    async scheme(name) {
      await tell('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: name }] });
    },

    /** Clears away from memory what nothing in the page holds any more. */
    async collect() {
      await tell('HeapProfiler.collectGarbage');
    },

    async cookies() {
      return (await send('Storage.getCookies', { browserContextId: context })).cookies;
    },

    async setCookies(cookies) {
      await send('Storage.setCookies', { cookies, browserContextId: context });
    },

    /** What the tab downloads from here on goes into `folder`. */
    async downloads(folder) {
      await send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId: context, downloadPath: folder });
    },

    async close() {
      closed = true;
      // A page can have closed its tab itself.
      if (!heard.has(sessionId)) return;
      await send('Target.closeTarget', { targetId });
      while (heard.has(sessionId)) await delay(10);
    },
  };
  return tab;
}

/**
 * `places` are where Chrome is looked for. With `attach` false nothing is attached to any page, as Chrome builds no
 * page ahead for one that something is attached to: a test then opens a page with its cookies and reads them back.
 */
export async function launch(places = PLACES, { attach = true } = {}) {
  const program = places.find((place) => existsSync(place));
  if (!program) throw new Error(`Google Chrome is not on this computer. Looked for it at:\n${places.join('\n')}`);
  const profile = mkdtempSync(path.join(tmpdir(), 'accounts-chrome-'));
  // In a process group of its own, so that the processes it starts can be ended with it.
  const child = spawn(program, [...FLAGS, `--user-data-dir=${profile}`, 'about:blank'], {
    stdio: ['ignore', 'ignore', 'pipe'], detached: true,
  });
  const exited = once(child, 'exit');

  // For an end without close() too: a failed test must not leave a Chrome behind.
  const kill = () => {
    // Some of what Chrome starts leaves its group and lives on, with the other end of this in its hands.
    child.stderr.destroy();
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // All of them have ended.
    }
    // One that is still ending can write into the profile while it is removed.
    for (let left = 50; ; left -= 1) {
      try {
        rmSync(profile, { recursive: true, force: true });
        return;
      } catch (error) {
        if (!left) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      }
    }
  };
  // Listened to until the profile is gone: the same signal can come again while it is being removed.
  const signalled = (signal) => {
    kill();
    forget();
    process.kill(process.pid, signal);
  };
  const SIGNALS = ['SIGHUP', 'SIGINT', 'SIGTERM'];
  process.on('exit', kill);
  for (const signal of SIGNALS) process.on(signal, signalled);
  const forget = () => {
    process.off('exit', kill);
    for (const signal of SIGNALS) process.off(signal, signalled);
  };

  try {
    let said = '';
    const address = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Chrome did not start in ${LONGEST / 1000} s:\n${said.slice(-2000)}`)), LONGEST,
      );
      child.stderr.setEncoding('utf8').on('data', (chunk) => {
        said = `${said}${chunk}`.slice(-10_000);
        const found = /DevTools listening on (ws:\S+)/.exec(said);
        if (!found) return;
        clearTimeout(timer);
        resolve(found[1]);
      });
      exited.then(() => {
        reject(new Error(`Chrome ended as it started:\n${said.slice(-2000)}`));
      }, reject).finally(() => clearTimeout(timer));
    });
    const socket = new WebSocket(address);
    await once(socket, 'open');
    const protocol = connect(socket);
    const { send, heard } = protocol;

    const agent = (await send('Browser.getVersion')).userAgent.replace('HeadlessChrome', 'Chrome');
    const contexts = new Map(); // the options of each, by its id
    const tabs = new Map(); // by target, in the order they were opened
    const arrivals = new Map();
    // A tab can be asked for before the browser has told of it, and the other way round.
    const arrival = (targetId) => {
      if (!arrivals.has(targetId)) arrivals.set(targetId, Promise.withResolvers());
      return arrivals.get(targetId);
    };
    const contextOf = new WeakMap();

    heard.set(undefined, (method, params) => {
      if (method === 'Target.attachedToTarget') {
        const { sessionId, targetInfo: { targetId, browserContextId: context } } = params;
        // The tab that Chrome starts with is nobody's.
        if (!contexts.has(context)) return;
        const entry = { context, sessionId };
        tabs.set(targetId, entry);
        const { resolve, reject } = arrival(targetId);
        createTab(protocol, { sessionId, targetId, context }, contexts.get(context)).then((tab) => {
          entry.tab = tab;
          contextOf.set(tab, context);
          resolve(tab);
        }, reject);
      } else if (method === 'Target.detachedFromTarget') {
        for (const [targetId, { sessionId }] of tabs) {
          if (sessionId !== params.sessionId) continue;
          tabs.delete(targetId);
          arrivals.delete(targetId);
        }
        heard.delete(params.sessionId);
      }
    });

    let closing = null;
    const close = () => {
      closing ??= (async () => {
        send('Browser.close').catch(() => {});
        const stopped = await Promise.race([exited.then(() => true), delay(5000, false, { ref: false })]);
        if (!stopped) child.kill('SIGKILL');
        await exited;
        socket.close();
        forget();
        kill();
      })();
      return closing;
    };

    if (!attach) {
      return {
        pid: child.pid,
        profile,
        close,
        async open(url, cookies) {
          await send('Storage.setCookies', { cookies });
          await send('Target.createTarget', { url });
        },
        async cookies() {
          return (await send('Storage.getCookies')).cookies;
        },
      };
    }

    // Every tab, one that a page opens too, waits until it is set up.
    await send('Target.setAutoAttach', {
      autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }],
    });

    return {
      pid: child.pid,
      profile,

      async open(url, { beside, ...options } = {}) {
        const context = beside
          ? contextOf.get(beside)
          : (await send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
        const inherited = beside ? contexts.get(context) : { ...DEFAULTS, userAgent: agent };
        contexts.set(context, { ...inherited, ...options });
        // A window of its own, so that no tab is held back for being behind another.
        const { targetId } = await send('Target.createTarget', {
          url: 'about:blank', browserContextId: context, newWindow: true,
        });
        const tab = await arrival(targetId).promise;
        await tab.go(url);
        return tab;
      },

      async tabs(tab) {
        const context = contextOf.get(tab);
        const { targetInfos } = await send('Target.getTargets');
        await Promise.all(targetInfos
          .filter((each) => each.type === 'page' && each.browserContextId === context)
          .map((each) => arrival(each.targetId).promise));
        // One that was opened since that was asked may not be set up yet.
        return [...tabs.values()].filter((entry) => entry.context === context && entry.tab).map((entry) => entry.tab);
      },

      close,
    };
  } catch (error) {
    forget();
    child.kill('SIGKILL');
    // One that could not be run has no end to wait for, only the error that is on its way out.
    await exited.catch(() => {});
    kill();
    throw error;
  }
}
