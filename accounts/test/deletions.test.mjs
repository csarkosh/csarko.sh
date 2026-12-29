// Deleting an account, stopped and overtaken at every call to the database: nothing of it is left, nothing
// of it wakes up, and an account made again since then is untouched.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { startLocal } from '../dev.mjs';
import { createActivity } from '../src/activity.mjs';
import { createDeletions } from '../src/deletions.mjs';
import { createLog } from '../src/log.mjs';
import { accountNumber } from '../src/people.mjs';
import { idOf } from '../src/sessions.mjs';
import {
  STOP, SUBS, atCall, createBrowser, freePort, goAndReturn, leave, lookInto, newKept, signIn,
} from './helpers.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ADA = accountNumber('google', SUBS.Ada);
const BEN = accountNumber('google', SUBS.Ben);
const CLEO = accountNumber('address', 'cleo@gmail.com'); // Google runs her mailbox, so she goes by it
const SECOND_ID = '100000000000000000009'; // another ID at Google, with Cleo's address

let clock = Date.now();
const now = () => clock;
// A real clock moves between one call to the database and the next.
const tick = () => { clock += 3; };
let local;
let logged;
let deletions;
const log = createLog((line) => logged.push(JSON.parse(line)));
/** The deletions of the local copy, with `changes` to what they are made of. */
// The record is removed through the same store, also where `changes` give another one.
const deletionsWith = (changes) => {
  const parts = { store: local.store, now, log, ...changes };
  return createDeletions({ activity: createActivity(parts), ...parts });
};

before(async () => { local = await startLocal({ port: await freePort(), now }); });
after(() => local?.close());

const { rows, rowsFor, record, everything, empty, assertGone, member } = lookInto(() => local, now);

async function anew() {
  // Past the hour the limits count, and the half minute the switches are kept.
  clock += 61 * MINUTE;
  local.fakes.google.spoil = null;
  await empty();
  logged = [];
  deletions = deletionsWith();
}
beforeEach(anew);

// A second ID at Google whose address is Cleo's.
async function secondId(claims = {}) {
  local.fakes.google.spoil = { claims: (good) => ({ ...good, sub: SECOND_ID, ...claims }) };
}

// 200 while a value of the session cookie is good, 401 once it has ended.
async function opens(value) {
  const number = (await local.store.get('sessions', idOf(value)))?.person;
  const body = { provider: 'google', keptHash: newKept().keptHash, goal: 'delete', number };
  const headers = { cookie: `__session=${value}` };
  return (await createBrowser(local.origin).call('/api/start', body, { headers })).status;
}

const stopsAfterSessions = (number, asks) => assert.rejects(
  deletionsWith({ steps: [{ name: 'stop', run: STOP }] }).ask(number, asks), TypeError,
);
// A deletion that was asked for and has removed nothing yet.
const stopsAtOnce = (number, asks) => assert.rejects(
  deletionsWith({ store: { ...local.store, removeWhere: STOP } }).ask(number, asks), TypeError,
);

test('delete leaves no person, identity, session or activity row, and one deletions row with done true', async () => {
  const laptop = await member('Cleo', CLEO);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo', keep: true });
  await secondId();
  await signIn(createBrowser(local.origin), { person: 'Cleo' });
  local.fakes.google.spoil = null;
  const ada = await member('Ada', ADA);
  const adas = async () => Promise.all([
    local.store.get('people', ADA), ...['identities', 'sessions', 'activity'].map((name) => rowsFor(name, ADA)),
  ]);
  const others = await adas();
  assert.deepEqual([(await rowsFor('identities', CLEO)).length, (await rowsFor('sessions', CLEO)).length], [3, 3]);

  assert.equal(await deletions.ask(CLEO, laptop.asks), true);
  await assertGone(CLEO);
  assert.deepEqual(await rows('deletions'), [
    { id: CLEO, askedAt: new Date(clock), by: laptop.asks.by, done: true, endsAt: new Date(clock + 30 * DAY) },
  ]);
  assert.deepEqual(await adas(), others);
  assert.equal(await opens(laptop.session), 401);
  assert.equal(await opens(phone.cookie('__session')), 401);
  assert.equal(await opens(ada.session), 200);
});

// Never a part of the ways in, and never a person gone while the deletion is still open.
async function wholeOrGone(number, ways) {
  const person = await local.store.get('people', number);
  const left = (await rowsFor('identities', number)).length;
  assert.equal(left, person ? ways : 0);
  if (!person) assert.equal((await local.store.get('deletions', number)).done, true);
}

test('a delete that stops at any step is finished by resume(), '
  + 'and an account made again since then is untouched', async () => {
  let stops = 0;
  for (const way of ['resume', 'the same session']) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${way}, ${side} call ${n}`;
        await anew();
        const cleo = await member('Cleo', CLEO);
        const spy = atCall(local.store, { at: n, side, tick, act: STOP });
        const stopped = await deletions.ask(CLEO, cleo.asks).then(() => false, () => true).finally(spy.undo);
        assert.equal(stopped, n <= spy.calls(), at);
        if (!stopped) break;
        stops += 1;
        await wholeOrGone(CLEO, 2);

        if (way === 'resume') {
          const asked = await local.store.get('deletions', CLEO);
          await local.resume();
          if (!asked) {
            // Nothing was asked for yet, so there is nothing to finish.
            assert.ok(await local.store.get('people', CLEO), at);
            assert.equal(await deletions.ask(CLEO, cleo.asks), true);
          }
        } else {
          assert.equal(await deletions.ask(CLEO, cleo.asks), true, at);
        }
        await assertGone(CLEO);
        assert.deepEqual((await rows('deletions')).map((row) => [row.id, row.done]), [[CLEO, true]], at);

        const again = await member('Cleo', CLEO);
        const stored = await everything();
        await local.resume();
        assert.deepEqual(await everything(), stored, at);
        assert.equal(await opens(again.session), 200, at);
        assert.equal((await rowsFor('identities', CLEO)).length, 2, at);
      }
    }
  }
  assert.equal(stops, 4 * 12);
});

test('signing in while the deletion of that account is unfinished finishes it first; '
  + 'when that fails: 303 why=down', async () => {
  let stops = 0;
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `${side} call ${n}`;
      await anew();
      const cleo = await member('Cleo', CLEO);
      const spy = atCall(local.store, { at: n, side, tick, act: STOP });
      await deletions.ask(CLEO, cleo.asks).catch(() => {}).finally(spy.undo);
      if (n > spy.calls()) break;
      stops += 1;
      const row = await local.store.get('deletions', CLEO);

      const visitor = createBrowser(local.origin);
      const gone = await leave(visitor, { person: 'Cleo' });
      if (row && !row.done) {
        const { removeWhere } = local.store;
        local.store.removeWhere = async () => STOP();
        const failed = await visitor.press(gone.page, 'Cleo').finally(() => { local.store.removeWhere = removeWhere; });
        assert.deepEqual([failed.status, failed.location], [303, `${local.origin}/signin?why=down#_`], at);
        assert.equal((await local.store.get('attempts', gone.id)).who, undefined, 'the attempt is not answered');
        assert.equal((await local.store.get('deletions', CLEO)).done, false, at);
      }
      // Google's page opened anew, which gives a new code.
      const back = await visitor.press(await visitor.request(gone.start.body.url), 'Cleo');
      const v = new URL(back.location).searchParams.get('v');
      const done = await visitor.call('/api/finish', { id: gone.id, v, kept: gone.kept });
      if (row) {
        // The account is gone, so this is somebody new.
        assert.equal(done.body.new, true, `${at} ${done.text}`);
        await assertGone(CLEO);
        assert.equal((await local.store.get('deletions', CLEO)).done, true, at);
      } else {
        assert.equal(done.body.done, true, `${at} ${done.text}`);
        assert.ok(await local.store.get('people', CLEO), at);
      }
    }
  }
  assert.equal(stops, 2 * 12);
});

// A sign-in of Cleo's on its way back from Google: to the profile in a new browser, to delete or download
// in the one that is signed in.
async function onTheWay(goal) {
  await anew();
  const cleo = await member('Cleo', CLEO);
  const browser = goal === 'profile' ? createBrowser(local.origin) : cleo.browser;
  const went = await goAndReturn(browser, { person: 'Cleo', goal });
  return { cleo, went, finish: () => browser.call('/api/finish', went.what) };
}
const DONE = '200 {"done":true';
const LATE = '410 {"error":"late"}';
const SIGNED_OUT = '401 {"error":"signed-out"}';
const NEW = '200 {"new":true';
const starts = (answer, expected, at) => assert.ok(`${answer.status} ${answer.text}`.startsWith(expected),
  `${at}: ${answer.status} ${answer.text}, expected ${expected}`);

test('a finish that runs through the middle of a deletion is late, for profile, delete and download: '
  + 'afterwards no session and no way in is left', async () => {
  // A whole finish at every call of a deletion.
  let finishes = 0;
  for (const goal of ['profile', 'delete', 'download']) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${goal}, a finish ${side} call ${n} of a deletion`;
        const { cleo, finish } = await onTheWay(goal);
        let answer;
        let expected;
        const spy = atCall(local.store, {
          at: n, side, tick,
          act: async () => {
            const row = await local.store.get('deletions', CLEO);
            const signedIn = (await rowsFor('sessions', CLEO)).length > 0;
            // The one that is stored before the deletion was asked for is done, and is removed by it.
            if (!row) expected = DONE;
            else if (goal === 'profile') expected = row.done ? NEW : LATE;
            else expected = signedIn ? LATE : SIGNED_OUT;
            answer = await finish();
          },
        });
        await deletions.ask(CLEO, cleo.asks).finally(spy.undo);
        if (n > spy.calls()) break;
        finishes += 1;
        starts(answer, expected, at);
        await assertGone(CLEO);
      }
    }
  }
  assert.equal(finishes, 3 * 2 * 12);

  // A whole deletion at every call of a finish.
  let asked = 0;
  for (const goal of ['profile', 'delete', 'download']) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${goal}, a deletion ${side} call ${n} of a finish`;
        const { cleo, went, finish } = await onTheWay(goal);
        let used;
        const spy = atCall(local.store, {
          at: n, side, tick,
          act: async () => {
            used = Boolean((await local.store.get('attempts', went.id)).usedAt);
            assert.equal(await deletions.ask(CLEO, cleo.asks), true, at);
          },
        });
        const answer = await finish().finally(spy.undo);
        if (n > spy.calls()) break;
        asked += 1;
        await assertGone(CLEO);
        if (used) {
          starts(answer, DONE, at);
          continue;
        }
        const refused = goal === 'profile' ? [LATE, NEW] : [LATE, SIGNED_OUT];
        assert.ok(refused.some((each) => `${answer.status} ${answer.text}`.startsWith(each)), `${at}: ${answer.text}`);
        assert.deepEqual(answer.cookies, [], at);
        assert.equal((await local.store.get('attempts', went.id)).usedAt, undefined, at);
      }
    }
  }
  assert.equal(asked, 64);
});

// The finds and removes of a run are apart in time, so a finish can be stored between two of them.
test('a deletion that is half way when a finish is stored removes what the finish stored', async () => {
  let runs = 0;
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `a deletion ${side} call ${n} of a finish, which waits once the sessions are gone`;
      const { cleo, finish } = await onTheWay('profile');
      let arrive;
      let goOn;
      const arrived = new Promise((resolve) => { arrive = resolve; });
      const gate = new Promise((resolve) => { goOn = resolve; });
      const waits = { name: 'wait', run: () => { arrive(); return gate; } };
      let asked;
      const spy = atCall(local.store, {
        at: n, side, tick,
        act: async () => {
          asked = deletionsWith({ steps: [waits] }).ask(CLEO, cleo.asks);
          await Promise.race([arrived, asked]);
        },
      });
      await finish().finally(spy.undo);
      if (n > spy.calls()) break;
      runs += 1;
      goOn();
      assert.equal(await asked, true, at);
      await assertGone(CLEO);
    }
  }
  assert.equal(runs, 2 * 10);
});

test('a finish of delete or download starts no session of an account that was made again while it ran', async () => {
  let runs = 0;
  for (const goal of ['delete', 'download']) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${goal}, deleted and made again ${side} call ${n} of a finish`;
        const { cleo, finish } = await onTheWay(goal);
        let again;
        const spy = atCall(local.store, {
          at: n, side, tick,
          act: async () => {
            assert.equal(await deletions.ask(CLEO, cleo.asks), true, at);
            clock += MINUTE;
            again = await member('Cleo', CLEO);
          },
        });
        await finish().finally(spy.undo);
        if (n > spy.calls()) break;
        runs += 1;
        assert.deepEqual((await rowsFor('sessions', CLEO)).map((row) => row.id), [again.asks.by], at);
      }
    }
  }
  assert.equal(runs, 2 * 2 * 11);
});

test('an account made again for the same address: neither a phone that was signed in before nor a second '
  + 'Google ID of before gets in without signing in', async () => {
  const laptop = await member('Cleo', CLEO);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo', keep: true });
  await secondId();
  await signIn(createBrowser(local.origin), { person: 'Cleo' });
  local.fakes.google.spoil = null;
  const before = { sessions: await rows('sessions'), identities: await rows('identities') };

  assert.equal(await deletions.ask(CLEO, laptop.asks), true);
  clock += MINUTE;
  await member('Cleo', CLEO);
  assert.equal((await rowsFor('identities', CLEO)).length, 2, 'the second ID is no way in any more');
  assert.equal(await opens(phone.cookie('__session')), 401);

  // Also where rows from before come back, as when a database is restored.
  for (const [name, stored] of Object.entries(before)) {
    for (const { id, ...row } of stored) {
      if (!await local.store.get(name, id)) await local.store.set(name, id, row);
    }
  }
  assert.equal(await opens(phone.cookie('__session')), 401);
  // The second ID, with an address Google does not vouch for, leads to nobody.
  await secondId({ email_verified: false });
  const other = createBrowser(local.origin);
  const { what } = await goAndReturn(other, { person: 'Cleo' });
  assert.equal((await other.call('/api/finish', what)).body.new, true);
  // With the address it gets in by signing in, and only then its row is the account's own.
  await secondId();
  clock += MINUTE;
  await signIn(other, { person: 'Cleo' });
  const way = createHash('sha256').update(`google:${SECOND_ID}`).digest('hex');
  assert.deepEqual((await local.store.get('identities', way)).at, new Date(clock));
});

test('a slow run of an older deletion leaves an account made again alone', async () => {
  let runs = 0;
  // The second time the new account is being deleted too, so that there is an open deletion to mistake.
  for (const askedAgain of [false, true]) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${askedAgain ? 'asked again, ' : ''}${side} call ${n}`;
        await anew();
        const first = await member('Cleo', CLEO);
        await stopsAtOnce(CLEO, first.asks);
        let stored;
        const spy = atCall(local.store, {
          at: n, side, tick,
          act: async () => {
            await deletions.finish(CLEO);
            const again = await member('Cleo', CLEO);
            if (askedAgain) await stopsAtOnce(CLEO, again.asks);
            stored = await everything();
          },
        });
        await deletions.finish(CLEO).finally(spy.undo);
        if (n > spy.calls()) break;
        runs += 1;
        // Before its first look the slow run knows nothing of the old one, and finishes what is open now.
        if (askedAgain && side === 'before' && n === 1) await assertGone(CLEO);
        else assert.deepEqual(await everything(), stored, at);
      }
    }
  }
  assert.equal(runs, 2 * 2 * 10);
});

test('only the session that asked goes on with a deletion: '
  + 'any other, or none, gets false and changes nothing', async () => {
  const laptop = await member('Cleo', CLEO);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo' });
  const other = idOf(phone.cookie('__session'));
  // Nothing was asked for yet: without the session of an account there is nothing to delete.
  let stored = await everything();
  for (const asks of [{ by: other }, { by: laptop.asks.by }, {}]) assert.equal(await deletions.ask(CLEO, asks), false);
  assert.deepEqual(await everything(), stored);

  await stopsAfterSessions(CLEO, laptop.asks);
  stored = await everything();
  for (const asks of [{ by: other }, { by: idOf('made up') }, {}]) assert.equal(await deletions.ask(CLEO, asks), false);
  assert.equal(await deletions.ask(BEN, { by: laptop.asks.by }), false);
  assert.deepEqual(await everything(), stored);

  // The browser that asked, whose session went with the first try.
  assert.equal(await deletions.ask(CLEO, { by: laptop.asks.by }), true);
  await assertGone(CLEO);
  stored = await everything();
  assert.equal(await deletions.ask(CLEO, { by: other }), false);
  assert.equal(await deletions.ask(CLEO, { by: laptop.asks.by }), true);
  assert.deepEqual(await everything(), stored);

  // Another browser of the account asks while a deletion is open: from then on it is the one that asked.
  await anew();
  const first = await member('Cleo', CLEO);
  const second = createBrowser(local.origin);
  await signIn(second, { person: 'Cleo' });
  const by = idOf(second.cookie('__session'));
  await stopsAtOnce(CLEO, first.asks);
  await stopsAfterSessions(CLEO, { ...first.asks, by });
  assert.equal(await deletions.ask(CLEO, { by: first.asks.by }), false);
  assert.equal(await deletions.ask(CLEO, { by }), true);
  await assertGone(CLEO);
});

test('ask leaves an account alone that was made again since its session was read', async () => {
  const first = await member('Cleo', CLEO);
  const phone = createBrowser(local.origin);
  await signIn(phone, { person: 'Cleo' });
  const phones = { by: idOf(phone.cookie('__session')), createdAt: first.asks.createdAt };
  assert.equal(await deletions.ask(CLEO, first.asks), true);
  clock += MINUTE;
  await member('Cleo', CLEO);
  const stored = await everything();
  assert.equal(await deletions.ask(CLEO, phones), false);
  // The one that asked is told it is done, which it is for the account it asked about.
  assert.equal(await deletions.ask(CLEO, first.asks), true);
  assert.deepEqual(await everything(), stored);
});

test('an ask leaves alone an account that was made again while it ran', async () => {
  let runs = 0;
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `deleted and made again ${side} call ${n} of an ask`;
      await anew();
      const cleo = await member('Cleo', CLEO);
      const phone = createBrowser(local.origin);
      await signIn(phone, { person: 'Cleo' });
      const phones = { by: idOf(phone.cookie('__session')), createdAt: cleo.asks.createdAt };
      let stored;
      const spy = atCall(local.store, {
        at: n, side, tick,
        act: async () => {
          // After the last call the other ask has deleted the account already, and this one gets false.
          await deletions.ask(CLEO, cleo.asks);
          clock += MINUTE;
          await member('Cleo', CLEO);
          stored = await everything();
        },
      });
      await deletions.ask(CLEO, phones).finally(spy.undo);
      if (n > spy.calls()) break;
      runs += 1;
      assert.deepEqual(await everything(), stored, at);
    }
  }
  assert.equal(runs, 2 * 12);
});

test('two that ask at once open one deletion, which keeps the time it was first asked for', async () => {
  let runs = 0;
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `the other ${side} call ${n} of one`;
      await anew();
      const cleo = await member('Cleo', CLEO);
      const phone = createBrowser(local.origin);
      await signIn(phone, { person: 'Cleo' });
      const phones = { ...cleo.asks, by: idOf(phone.cookie('__session')) };
      const row = () => local.store.get('deletions', CLEO);
      let first;
      const spy = atCall(local.store, {
        at: n, side, tick,
        act: async () => {
          const opened = await row();
          clock += MINUTE;
          await stopsAtOnce(CLEO, phones);
          first = (opened ?? await row()).askedAt;
          clock += MINUTE;
        },
      });
      await stopsAtOnce(CLEO, cleo.asks).finally(spy.undo);
      if (n > spy.calls()) break;
      runs += 1;
      assert.deepEqual((await row()).askedAt, first, at);
    }
  }
  assert.equal(runs, 2 * 3);
});

// A run knows its deletion by `askedAt`: a new one would leave a run under way with nothing to remove.
test('a second ask while a deletion is open keeps its date, and the run under way still removes all', async () => {
  const laptop = await member('Cleo', CLEO);
  await stopsAtOnce(CLEO, laptop.asks);
  const { askedAt } = await local.store.get('deletions', CLEO);
  clock += MINUTE;
  await stopsAtOnce(CLEO, laptop.asks);
  assert.deepEqual((await local.store.get('deletions', CLEO)).askedAt, askedAt);

  let runs = 0;
  for (const side of ['before', 'after']) {
    for (let n = 1; ; n += 1) {
      const at = `a second ask ${side} call ${n} of the first`;
      await anew();
      const cleo = await member('Cleo', CLEO);
      // It stops at once, unless there is nothing left for it to do.
      const broken = deletionsWith({ store: { ...local.store, removeWhere: STOP } });
      const spy = atCall(local.store, {
        at: n, side, tick,
        act: () => broken.ask(CLEO, cleo.asks).catch((error) => assert.equal(error.name, 'TypeError', at)),
      });
      assert.equal(await deletions.ask(CLEO, cleo.asks).finally(spy.undo), true, at);
      if (n > spy.calls()) break;
      runs += 1;
      await assertGone(CLEO);
    }
  }
  assert.equal(runs, 2 * 12);
});

test('two runs at once both end, and one row says done', async () => {
  const cleo = await member('Cleo', CLEO);
  assert.deepEqual(await Promise.all([1, 2].map(() => deletions.ask(CLEO, cleo.asks))), [true, true]);
  await assertGone(CLEO);
  assert.deepEqual((await rows('deletions')).map((row) => [row.id, row.done]), [[CLEO, true]]);

  const ada = await member('Ada', ADA);
  await stopsAtOnce(ADA, ada.asks);
  logged = []; // the stop above
  await Promise.all([deletions.finish(ADA), local.resume()]);
  await assertGone(ADA);
  assert.deepEqual((await rows('deletions')).map((row) => [row.id, row.done]), [[ADA, true], [CLEO, true]]);
  assert.deepEqual(logged, []);
});

test('steps from outside run after the sessions and before the activity, with the number and a way to ask '
  + 'whether the deletion is still open', async () => {
  const cleo = await member('Cleo', CLEO);
  const seen = [];
  let asks;
  const step = (name) => ({
    name,
    run: async (number, still) => {
      const left = [(await rows('sessions')).length, (await rows('activity')).length];
      const open = [(await still()).done, (await local.store.run((t) => still(t))).done];
      seen.push([name, number, ...left, ...open]);
      asks = still;
    },
  });
  assert.equal(await deletionsWith({ steps: [step('orders'), step('files')] }).ask(CLEO, cleo.asks), true);
  assert.deepEqual(seen, [['orders', CLEO, 0, 1, false, false], ['files', CLEO, 0, 1, false, false]]);
  assert.equal(await asks(), null);
});

test('a step that fails is one alert with its name and the error\'s name, '
  + 'and nothing else of it is in the log', async () => {
  const ada = await member('Ada', ADA);
  const orders = async (number) => {
    throw Object.assign(new TypeError(`no orders of ${number}, ada@example.com`), { code: 7 });
  };
  const failing = deletionsWith({ steps: [{ name: 'orders', run: orders }] });
  const alert = (step) => ({ severity: 'ERROR', alert: 'deletion', step, name: 'TypeError' });
  const refused = { ...alert('orders'), code: 7 };
  await assert.rejects(failing.ask(ADA, ada.asks), TypeError);
  assert.deepEqual(logged, [refused]);
  await assert.rejects(failing.finish(ADA), TypeError);
  await failing.resume();
  assert.deepEqual(logged, [refused, refused, refused]);

  // The steps of its own, each by its name.
  const activity = (name, ...rest) => (name === 'activity' ? STOP() : local.store.removeWhere(name, ...rest));
  for (const [step, changes] of [
    ['sessions', { removeWhere: STOP }],
    ['activity', { removeWhere: activity }],
    ['browsers', { list: async () => STOP() }],
    ['person', { list: (name, ...rest) => (name === 'identities' ? STOP() : local.store.list(name, ...rest)) }],
  ]) {
    logged = [];
    await assert.rejects(deletionsWith({ store: { ...local.store, ...changes } }).finish(ADA), TypeError);
    assert.deepEqual(logged, [alert(step)]);
  }
});

test('resume finishes the others when one fails, and never rejects, also when the list fails', async () => {
  for (const [person, number] of [['Ada', ADA], ['Ben', BEN], ['Cleo', CLEO]]) {
    await stopsAtOnce(number, (await member(person, number)).asks);
  }
  // Ben's is the first in the order of the rows.
  assert.equal((await rows('deletions'))[0].id, BEN);
  const notForBen = (name, field, value, options) => (
    value === BEN ? STOP() : local.store.removeWhere(name, field, value, options)
  );
  const failsForBen = deletionsWith({ store: { ...local.store, removeWhere: notForBen } });
  logged = []; // the stops above
  await failsForBen.resume();
  const done = (await rows('deletions')).map((row) => [row.id, row.done]);
  assert.deepEqual(done, [[BEN, false], [ADA, true], [CLEO, true]]);
  assert.deepEqual(logged, [{ severity: 'ERROR', alert: 'deletion', step: 'sessions', name: 'TypeError' }]);

  logged = [];
  const list = async () => { throw Object.assign(new Error('refused'), { code: 14 }); };
  await deletionsWith({ store: { ...local.store, list } }).resume();
  assert.deepEqual(logged, [{ severity: 'ERROR', event: 'crash', route: 'resume', name: 'Error', code: 14 }]);
});

test('the record: what was recorded goes, the row says when and whether it is off; where it is on again, resume '
  + 'leaves what was recorded after it was asked for', async () => {
  const ada = await member('Ada', ADA);
  await member('Ben', BEN);
  const account = () => Promise.all(['people', 'identities', 'sessions'].map(rows));
  const stored = await account();
  const askFor = (off) => local.store.run(async (t) => deletions.askRecord(t, ADA, { off }));
  const row = () => local.store.get('deletions', `${ADA}.record`);
  const adas = async () => (await rowsFor('activity', ADA)).map((each) => +each.at);

  let askedAt = await askFor(true);
  assert.deepEqual(askedAt, new Date(clock));
  assert.deepEqual(await row(), { askedAt, off: true, done: false, endsAt: null });
  clock += MINUTE;
  await record(ADA); // a removal that is asked for and runs at once takes what there is
  await deletions.removeRecord(ADA, askedAt);
  assert.deepEqual(await adas(), []);
  assert.equal((await rowsFor('activity', BEN)).length, 1);
  assert.deepEqual(await row(), { askedAt, off: true, done: true, endsAt: new Date(clock + 30 * DAY) });
  assert.deepEqual(await account(), stored);
  assert.equal(await local.store.get('deletions', ADA), null);

  // One that did not happen is done by resume. Where the record is on again, with what was there when it was asked
  // for.
  await local.store.set('people', ADA, { ...await local.store.get('people', ADA), record: true });
  await record(ADA, clock - 1);
  askedAt = await askFor(false);
  await record(ADA, +askedAt);
  await record(ADA, +askedAt + 1);
  clock += MINUTE;
  await deletions.resume();
  assert.deepEqual(await adas(), [+askedAt + 1]);
  assert.deepEqual([(await row()).done, (await row()).off], [true, false]);

  // One that a later one has replaced still removes what is there, and leaves the row to the later one.
  const older = await askFor(true);
  clock += 1;
  const newer = await askFor(false);
  await deletions.removeRecord(ADA, older);
  assert.deepEqual(await adas(), []);
  assert.deepEqual(await row(), { askedAt: newer, off: false, done: false, endsAt: null });

  const broken = deletionsWith({ store: { ...local.store, removeWhere: STOP } });
  await assert.rejects(broken.removeRecord(ADA, newer), TypeError);
  assert.deepEqual(logged, [{ severity: 'ERROR', alert: 'deletion', step: 'record', name: 'TypeError' }]);
  assert.equal((await row()).done, false);

  // resume reads the account for it, and a failure of that is told in the same way.
  logged = [];
  const noPeople = (name, id) => (name === 'people' ? STOP() : local.store.get(name, id));
  await deletionsWith({ store: { ...local.store, get: noPeople } }).resume();
  assert.deepEqual(logged, [{ severity: 'ERROR', alert: 'deletion', step: 'record', name: 'TypeError' }]);
  assert.equal((await row()).done, false);

  // An account that goes ends an unfinished removal, so that a late one takes nothing of an account made again.
  clock += MINUTE;
  assert.equal(await deletions.ask(ADA, ada.asks), true);
  assert.equal((await row()).done, true);
  clock += MINUTE;
  await member('Ada', ADA);
  const again = await everything();
  await deletions.removeRecord(ADA, newer);
  assert.deepEqual(await everything(), again);
});

test('two removals of the record at once: what was there is gone before either says so, '
  + 'also when the other one fails', async () => {
  const askFor = (off) => local.store.run(async (t) => deletions.askRecord(t, ADA, { off }));
  const broken = () => deletionsWith({ store: { ...local.store, removeWhere: STOP } });
  let runs = 0;
  // A second removal is asked for and runs at every call of the first.
  for (const fails of [false, true]) {
    for (const side of ['before', 'after']) {
      for (let n = 1; ; n += 1) {
        const at = `${fails ? 'the other fails, ' : ''}${side} call ${n}`;
        await anew();
        await member('Ada', ADA);
        const first = await askFor(true);
        let second;
        const spy = atCall(local.store, {
          at: n, side, tick,
          act: async () => {
            clock += 1;
            second = await askFor(false);
            if (fails) {
              await assert.rejects(broken().removeRecord(ADA, second), TypeError);
              return;
            }
            await deletions.removeRecord(ADA, second);
            assert.deepEqual(await rowsFor('activity', ADA), [], at);
          },
        });
        await deletions.removeRecord(ADA, first).finally(spy.undo);
        if (n > spy.calls()) break;
        runs += 1;
        assert.deepEqual(await rowsFor('activity', ADA), [], at);
        const row = await local.store.get('deletions', `${ADA}.record`);
        assert.deepEqual([row.askedAt, row.done], [second, !fails], at);
      }
    }
  }
  assert.equal(runs, 2 * 2 * 4);
});
