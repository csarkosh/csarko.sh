// The Chrome for tests, against the local copy with a page of the test's own, and against a small server
// that says what a browser asked it with.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startLocal } from '../../dev.mjs';
import { FORM, freePort, newKept } from '../helpers.mjs';
import { PATIENCE, PLACES, launch } from './chrome.mjs';

// The local copy sends the live policy with its pages, which allows no script in the page itself.
const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>probe</title>
<style>#under { position: absolute; top: 300px; width: 100px; height: 40px; }
#over { position: absolute; top: 290px; width: 200px; height: 80px; }</style>
<p id="words">Seen. <span hidden>Not seen.</span></p>
<noscript><p>No scripts here.</p></noscript>
<input id="box" type="checkbox">
<button id="count" type="button">0</button>
<button id="off" type="button" disabled>off</button>
<button id="hidden" type="button" hidden>hidden</button>
<a id="opens" href="/probe?opened" target="_blank" rel="noopener">open</a>
<button id="under" type="button">under</button>
<div id="over"></div>
<script src="/probe.js"></script>
`;
const SCRIPT = `window.ran = window.early ?? 'late';
document.querySelector('#count').addEventListener('click', (event) => {
  event.target.textContent = Number(event.target.textContent) + 1;
});
`;

const folder = mkdtempSync(path.join(tmpdir(), 'accounts-chrome-test-'));
let chrome;
let local;
let echo;
let probe;
let echoed;

before(async () => {
  mkdirSync(path.join(folder, 'public', 'local'), { recursive: true });
  // Chrome asks for an icon by itself, whenever it likes: a missing one would be a problem of any tab.
  const files = [['probe.html', PAGE], ['finish.html', PAGE], ['probe.js', SCRIPT], ['favicon.ico', '']];
  for (const [name, content] of files) {
    writeFileSync(path.join(folder, 'public', 'local', name), content);
  }
  // Says what it was asked with, and sets a cookie with every answer.
  echo = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'seen=1; Path=/' })
      .end(`<pre>${JSON.stringify(req.headers)}</pre>`);
  });
  await once(echo.listen(0, '127.0.0.1'), 'listening');
  echoed = `http://echo.localhost:${echo.address().port}/`;
  local = await startLocal({ port: await freePort(), folder });
  probe = `${local.origin}/probe`;
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  await local?.close();
  echo?.closeAllConnections();
  echo?.close();
  rmSync(folder, { recursive: true, force: true });
});

// For a program that starts a Chrome of its own: longer than launch() waits for that.
const PROGRAM = { encoding: 'utf8', timeout: 90_000 };

const asked = async (tab) => JSON.parse(await tab.text('pre'));
/** Until something that the test itself can see holds. */
async function until(holds) {
  for (const end = Date.now() + PATIENCE; !(await holds()) && Date.now() < end;) await delay(10);
  assert.ok(await holds(), String(holds));
}
// A call of the page's own, as its status, or "no answer".
const call = (pathname, body = {}) => `fetch('${pathname}', { method: 'POST', body: '${JSON.stringify(body)}' })
  .then((answer) => answer.status, () => 'no answer')`;

/** Signs Ada up as far as the last call, which a test makes and answers as it likes. */
async function signUp(tab) {
  const { kept, keptHash } = newKept();
  const { url, id } = await tab.eval(`fetch('/api/start', { method: 'POST',
    body: '${JSON.stringify({ provider: 'google', keptHash, goal: 'profile' })}' }).then((answer) => answer.json())`);
  await tab.go(url);
  await tab.click('button'); // the first person on the stand-in's page is Ada
  await tab.wait("location.pathname === '/finish' && window.ran");
  const v = await tab.eval("new URLSearchParams(location.search).get('v')");
  return call('/api/finish', { id, v, kept, form: FORM });
}

test('a tab is as its options say, and the same on every computer without them', async () => {
  const plain = await chrome.open(echoed);
  const look = `[innerWidth, innerHeight, matchMedia('(prefers-color-scheme: dark)').matches, navigator.language,
    Intl.DateTimeFormat().resolvedOptions().locale, Intl.DateTimeFormat().resolvedOptions().timeZone,
    navigator.globalPrivacyControl ?? null, navigator.cookieEnabled]`;
  assert.deepEqual(await plain.eval(look), [1280, 800, false, 'en-US', 'en-US', 'America/New_York', null, true]);
  const usual = await asked(plain);
  assert.match(usual['accept-language'], /^en-US/);
  assert.match(usual['user-agent'], /Chrome\//);
  assert.doesNotMatch(usual['user-agent'], /Headless/);
  assert.equal(usual['sec-gpc'], undefined);

  const other = await chrome.open(echoed, {
    width: 360, height: 640, dark: true, language: 'de-DE', zone: 'Europe/Berlin', userAgent: 'a made-up browser',
    gpc: true,
  });
  assert.deepEqual(await other.eval(look), [360, 640, true, 'de-DE', 'de-DE', 'Europe/Berlin', true, true]);
  const sent = await asked(other);
  assert.match(sent['accept-language'], /^de-DE/);
  assert.equal(sent['user-agent'], 'a made-up browser');
  assert.equal(sent['sec-gpc'], '1');
});

test('each tab is a browser of its own, unless it is opened beside another or by its page', async () => {
  const one = await chrome.open(probe, { width: 500 });
  await one.eval("localStorage.setItem('kept', 'yes'); document.cookie = 'mine=1'");
  const two = await chrome.open(probe);
  assert.deepEqual(await two.eval("[localStorage.getItem('kept'), document.cookie]"), [null, '']);
  assert.deepEqual(await two.cookies(), []);

  const beside = await chrome.open(probe, { beside: one });
  const shared = await beside.eval("[localStorage.getItem('kept'), document.cookie, innerWidth]");
  assert.deepEqual(shared, ['yes', 'mine=1', 500]);
  await one.click('#opens');
  await until(async () => (await chrome.tabs(one)).length === 3);
  const open = await chrome.tabs(one);
  assert.deepEqual(open.slice(0, 2), [one, beside]);
  const opened = open[2];
  await opened.wait("window.ran && location.search === '?opened'");
  assert.equal(await opened.eval('innerWidth'), 500);
  await opened.close();
  assert.deepEqual(await chrome.tabs(one), [one, beside]);
  assert.equal((await chrome.tabs(two)).length, 1);
});

test('every tab goes on being drawn, whichever was opened last', async () => {
  const tabs = [await chrome.open(probe), await chrome.open(probe), await chrome.open(probe)];
  // Left to itself, Chrome stops drawing a window about a second after another one has come.
  const drawn = `new Promise((done) => {
    let frames = 0;
    const next = () => {
      frames += 1;
      if (frames === 120) done('drawn');
      else requestAnimationFrame(next);
    };
    next();
    setTimeout(() => done(\`stopped after \${frames} frames\`), ${PATIENCE});
  })`;
  assert.deepEqual(await Promise.all(tabs.map((tab) => tab.eval(drawn))), ['drawn', 'drawn', 'drawn']);
});

test('without cookies the browser keeps none, whether a page or a call sets them', async () => {
  const loaded = await chrome.open(echoed, { cookies: false });
  await loaded.go(echoed);
  assert.equal((await asked(loaded)).cookie, undefined);
  const written = await loaded.eval("document.cookie = 'mine=1'; [document.cookie, navigator.cookieEnabled]");
  assert.deepEqual(written, ['', false]);
  assert.deepEqual(await loaded.cookies(), []);

  const tab = await chrome.open(probe, { cookies: false });
  assert.equal(await tab.eval(await signUp(tab)), 200);
  assert.deepEqual(await tab.cookies(), []);
  assert.equal(await tab.eval(call('/api/me')), 401);
});

test('without storage, reading either one throws; without scripts, none of the page runs', async () => {
  const blocked = await chrome.open(probe, { storage: false });
  for (const name of ['localStorage', 'sessionStorage']) {
    assert.equal(await blocked.eval(`try { ${name}; 'read' } catch (error) { error.name }`), 'SecurityError', name);
  }
  const bare = await chrome.open(probe, { scripts: false });
  assert.match(await bare.text(), /No scripts here\./);
  assert.equal(await bare.eval('window.ran ?? null'), null);

  const first = await chrome.open(probe, { first: "window.early = 'first'" });
  assert.equal(await first.eval('window.ran'), 'first');
});

test('the mouse and the keys are real ones, and a press that nobody could make says why', async () => {
  const tab = await chrome.open(probe, { height: 200 });
  await tab.eval("addEventListener('click', (event) => { window.trusted = event.isTrusted; })");
  await tab.click('#count');
  assert.deepEqual([await tab.text('#count'), await tab.eval('window.trusted')], ['1', true]);
  await tab.press('Enter');
  await tab.press('Space');
  assert.equal(await tab.text('#count'), '3');
  await tab.eval("document.querySelector('#box').focus()");
  await tab.press('Space');
  assert.equal(await tab.eval("document.querySelector('#box').checked"), true);
  await tab.press('Tab');
  assert.equal(await tab.eval('document.activeElement.id'), 'count');
  await assert.rejects(tab.press('F13'), /no such key: F13/);

  for (const [selector, why] of [
    ['#nothing', /cannot click #nothing: there is no such element/],
    ['#hidden', /it is not visible/],
    ['#off', /it is disabled/],
    ['#under', /it is covered by <div id="over">/],
  ]) {
    await assert.rejects(tab.click(selector), why);
  }

  // As good as not there while nothing of it shows, and pressed once it has faded in.
  await tab.eval("document.querySelector('#count').style.opacity = 0");
  await assert.rejects(tab.click('#count'), /it is not visible/);
  await tab.eval(`const button = document.querySelector('#count'); button.style.opacity = '';
    button.animate([{ opacity: 0 }, { opacity: 0, offset: 0.9 }, { opacity: 1 }], 300); null`);
  await tab.click('#count');
  assert.equal(await tab.text('#count'), '4');
  // One that takes for ever is not waited for.
  await tab.eval(`document.querySelector('#count')
    .animate([{ opacity: 0.5 }, { opacity: 1 }], 300).playbackRate = 1e-6; null`);
  await tab.click('#count');
  assert.equal(await tab.text('#count'), '5');

  // Something can happen while the key or the button of the mouse is down, and a key that is held repeats itself.
  await tab.eval(`window.heard = [];
    for (const kind of ['keydown', 'keyup', 'mousedown', 'mouseup', 'during']) {
      addEventListener(kind, (event) => { window.heard.push(event.repeat ? 'repeat' : kind); });
    }`);
  const during = () => tab.eval("dispatchEvent(new Event('during')); null");
  await tab.click('#count', during);
  await tab.press('Space', async (again) => {
    await during();
    await again();
  });
  assert.equal(await tab.eval('window.heard.join(" ")'), 'mousedown during mouseup keydown during repeat keyup');
});

test('the words that can be seen, waiting, a picture, and what went wrong on the page', async () => {
  const tab = await chrome.open(probe);
  assert.equal(await tab.text('#words'), 'Seen.');
  assert.equal(await tab.text('#hidden'), '');
  await assert.rejects(tab.text('#nothing'), /nothing matches #nothing/);
  await assert.rejects(tab.eval('(async () => { throw new Error("from the page"); })()'), /from the page/);
  await tab.wait('new Promise((done) => setTimeout(done, 50, true))');
  await assert.rejects(tab.wait('window.never', 100), /waited 100 ms for: window\.never\nThe page says: Seen\./);
  await assert.rejects(tab.wait('window.no.such', 50), /It threw: TypeError/);

  // The whole page: its button lies lower than the screen is high.
  const low = await chrome.open(probe, { width: 400, height: 200 });
  const file = path.join(folder, 'shot.png');
  await low.shot(file);
  const png = readFileSync(file);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20) > 300], [400, true]);

  assert.deepEqual(tab.problems, []);
  await tab.eval("console.error('written', 7); setTimeout(() => { throw new Error('thrown'); })");
  await tab.wait('new Promise((done) => setTimeout(done, 50, true))');
  assert.equal(tab.problems.length, 2);
  assert.equal(tab.problems[0], 'written 7');
  assert.match(tab.problems[1], /thrown/);
});

test('the calls of a page are listed, and each can be answered in another way', async () => {
  const tab = await chrome.open(probe);
  const before = Date.now();
  assert.equal(await tab.eval(call('/api/me', { n: 1 })), 401);
  const [first] = tab.calls;
  await until(() => first.to !== null);
  assert.deepEqual([first.path, first.body, first.status], ['/api/me', { n: 1 }, 401]);
  assert.ok(first.from >= before && first.to >= first.from && first.to <= Date.now(), `${first.from} ${first.to}`);

  const seenBy = [];
  let release;
  const held = new Promise((done) => { release = done; });
  tab.answer('/api/me', (made, nth) => {
    seenBy.push([made.body.n, nth]);
    const later = held.then(() => ({ after: 300 }));
    return [undefined, { status: 418, body: { error: 'made-up' } }, later, 'cut'][nth - 1];
  });
  assert.equal(await tab.eval(call('/api/me', { n: 2 })), 401);
  assert.equal(await tab.eval(`fetch('/api/me', { method: 'POST', body: '{"n":3}' })
    .then(async (answer) => answer.status + (await answer.json()).error)`), '418made-up');
  await tab.eval(`window.held = ${call('/api/me', { n: 4 })}; null`);
  await until(() => tab.calls.length === 4);
  assert.equal(tab.calls[3].to, null);
  const released = Date.now();
  release();
  assert.equal(await tab.eval('window.held'), 401);
  assert.equal(await tab.eval(call('/api/me', { n: 5 })), 'no answer');
  await until(() => tab.calls.every((each) => each.to !== null));
  await tab.go(probe);
  assert.deepEqual(seenBy, [[2, 1], [3, 2], [4, 3], [5, 4]]);
  const listed = tab.calls.map((each) => [each.body.n, each.status]);
  assert.deepEqual(listed, [[1, 401], [2, 401], [3, 418], [4, 401], [5, 0]]);
  assert.ok(tab.calls[3].to - released >= 300);
  assert.deepEqual(tab.problems, []);

  // Each call says which document sent it, so that the calls of two are not taken for calls of one.
  const sent = [...new Set(tab.calls.slice(0, 5).map((each) => each.document))];
  assert.equal(await tab.eval(call('/api/me', { n: 6 })), 401);
  await until(() => tab.calls[5]?.document !== undefined);
  assert.equal(sent.length, 1);
  assert.ok(sent[0]);
  assert.notEqual(tab.calls[5].document, sent[0]);
});

test('a call under way when the page changes still gets its end, whatever answers it', async () => {
  const gone = async (answered, { keepalive, ...options }, leave) => {
    const tab = await chrome.open(probe, options);
    // Held until the page has gone.
    tab.answer('/api/me', async () => {
      await delay(300);
      return answered;
    });
    await tab.eval(`fetch('/api/me', { method: 'POST', keepalive: ${keepalive} }); null`);
    await until(() => tab.calls.length === 1);
    await leave(tab);
    await until(() => tab.calls[0].to !== null);
    return tab.calls[0].status;
  };
  const byTest = (tab) => tab.go(`${probe}?next`);
  const byPage = async (tab) => {
    await tab.eval("location.assign('/probe?next'); null");
    await tab.wait("location.search === '?next' && window.ran");
  };
  const toOtherHost = async (tab) => {
    await tab.eval(`location.assign('${echoed}'); null`);
    await tab.wait("location.hostname === 'echo.localhost'");
  };
  const answers = [[undefined, 401], [{ status: 418 }, 418], ['cut', 0], ['lost', 0]];
  for (const keepalive of [false, true]) {
    for (const leave of [byTest, byPage, toOtherHost]) {
      const got = await Promise.all(answers.map(([answered]) => gone(answered, { keepalive }, leave)));
      assert.deepEqual(got, answers.map(([, status]) => status), `keepalive ${keepalive}, ${leave.name}`);
    }
  }
  assert.equal(await gone(undefined, { keepalive: true, cookies: false }, byPage), 401);

  // One that the page makes as it is left, and that nothing holds.
  const last = await chrome.open(probe);
  await last.eval("addEventListener('pagehide', () => fetch('/api/me', { method: 'POST', keepalive: true })); null");
  await last.go(`${probe}?next`);
  await until(() => last.calls.length === 1 && last.calls[0].to !== null);
  assert.equal(last.calls[0].status, 401);
});

test('an answer that the browser keeps from the page counts as none', async () => {
  // Another origin than the page's, and the answer does not allow it.
  const tab = await chrome.open(echoed);
  assert.equal(await tab.eval(call(`http://127.0.0.1:${echo.address().port}/api/me`)), 'no answer');
  await until(() => tab.calls.length === 1 && tab.calls[0].to !== null);
  assert.equal(tab.calls[0].status, 0);
});

test('cut and made-up: the service hears nothing; lost: it works, but no answer or cookie comes', async () => {
  const sessions = async () => {
    let count = 0;
    await local.store.each('sessions', () => { count += 1; });
    return count;
  };
  const names = async (tab) => (await tab.cookies()).map((cookie) => cookie.name).sort();
  const tab = await chrome.open(probe);
  const before = await sessions();
  const finish = await signUp(tab);
  tab.answer('/api/finish', (made, nth) => (nth === 1 ? 'lost' : undefined));
  assert.equal(await tab.eval(finish), 'no answer');
  assert.equal(await sessions(), before + 1);
  assert.deepEqual(await names(tab), []);

  // Signed in for real, to have a cookie that no script can read and that signing out needs.
  const again = await chrome.open(probe);
  assert.equal(await again.eval(await signUp(again)), 200);
  const signedIn = await sessions();
  assert.deepEqual(await names(again), ['__session', 'cs_account_local']);
  assert.doesNotMatch(await again.eval('document.cookie'), /__session/);
  const answers = [['cut', 0, signedIn], [{ status: 200, body: {} }, 200, signedIn], ['lost', 0, signedIn - 1]];
  for (const [how, status, left] of answers) {
    again.answer('/api/signout', () => how);
    await again.eval(call('/api/signout'));
    assert.deepEqual([again.calls.at(-1).status, await sessions()], [status, left], JSON.stringify(how));
    assert.deepEqual(await names(again), ['__session', 'cs_account_local']);
  }
});

test('a Chrome that is not there is told of, and none is left behind when a test ends badly', async () => {
  await assert.rejects(launch(['/nowhere/chrome', '/nor/here']),
    /Google Chrome is not on this computer\. Looked for it at:\n\/nowhere\/chrome\n\/nor\/here/);

  // Another process, which ends without closing its Chrome.
  const tool = new URL('./chrome.mjs', import.meta.url).href;
  const { stdout, status } = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { launch } = await import('${tool}');
    const chrome = await launch();
    process.stdout.write(JSON.stringify([chrome.pid, chrome.profile]));
    process.exit(3);
  `], PROGRAM);
  assert.equal(status, 3);
  const [pid, profile] = JSON.parse(stdout);
  const running = () => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  await until(() => !running());
  assert.equal(existsSync(profile), false);
});

test('a test run ends though something that Chrome has started lives on', () => {
  // Chrome's own helpers sometimes do, in a group of their own, and hold the other end of what it writes to.
  const program = path.join(folder, 'chrome-and-company');
  const pid = path.join(folder, 'company.pid');
  writeFileSync(program, `#!/bin/sh
'${process.execPath}' -e "
  const { spawn } = require('node:child_process');
  const company = spawn('sleep', ['300'], { detached: true, stdio: ['ignore', 'ignore', 'inherit'] });
  require('node:fs').writeFileSync('${pid}', String(company.pid));
  company.unref();
"
exec '${PLACES.find((place) => existsSync(place))}' "$@"
`, { mode: 0o755 });
  const tool = new URL('./chrome.mjs', import.meta.url).href;
  const { status, signal } = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { launch } = await import('${tool}');
    await (await launch(['${program}'])).close();
  `], PROGRAM);
  process.kill(Number(readFileSync(pid, 'utf8')));
  assert.deepEqual([status, signal], [0, null]);
});

test('no profile is left behind when the signal to end comes again', async () => {
  const tool = new URL('./chrome.mjs', import.meta.url).href;
  const other = spawn(process.execPath, ['--input-type=module', '-e', `
    const { launch } = await import('${tool}');
    console.log((await launch()).profile);
    setInterval(() => {}, 1000);
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = once(other, 'exit');
  const [line] = await once(other.stdout, 'data');
  const profile = String(line).trim();
  const again = setInterval(() => other.kill('SIGTERM'), 1);
  const [, signal] = await ended;
  clearInterval(again);
  assert.equal(signal, 'SIGTERM');
  assert.equal(existsSync(profile), false);
});

test('no profile is left behind when Chrome cannot be run', () => {
  // A file that is there and that nobody may run, and a folder for temporary files that only this looks at.
  const temp = path.join(folder, 'temp');
  const program = path.join(folder, 'not-a-program');
  mkdirSync(temp);
  writeFileSync(program, '', { mode: 0o644 });
  const tool = new URL('./chrome.mjs', import.meta.url).href;
  // It ends at once, too: nothing of the try is left waiting.
  const { status, stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { launch } = await import('${tool}');
    await launch(['${program}']).catch((error) => process.stdout.write(error.code));
  `], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, TMPDIR: temp } });
  assert.deepEqual([status, stdout, readdirSync(temp)], [0, 'EACCES', []]);
});
