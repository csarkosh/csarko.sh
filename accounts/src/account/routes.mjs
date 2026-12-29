/**
 * routes.mjs: what somebody does with their account: see it, change two settings, sign out, take with them
 * what is kept about them, and delete it. A change of the settings is stored in one step, which also asks
 * for what has to be removed of the record. The removal follows. One that fails is done by the next call of
 * `settings` that leaves the record off, or when a copy of the service starts. It also takes what the
 * titles tell for the activity record, and the sign-out that their circle's menu offers.
 *
 * With money involved: the purchases and the refund button. A browser that only paid has no account to show,
 * and gets what it paid for, its own record and the way out.
 */

import { allCountries, mayHaveAccount } from '../../countries.mjs';
import { chapterOk, titleOf } from '../../titles.mjs';
import { SESSION_COOKIE, clearAll, markOf, readCookies } from '../cookies.mjs';
import { connectionsOf } from '../counts.mjs';
import { beingDeleted } from '../deletions.mjs';
import { Refusal } from '../http.mjs';
import { logged } from '../log.mjs';
import { isAccountNumber, waysTold } from '../people.mjs';
import { freshCookies, idOf, signedOut } from '../sessions.mjs';
import { checkForm } from '../signin/form.mjs';
import { switchOff } from '../typed.mjs';
import { createPurchases } from './purchases.mjs';

const COUNTRIES = new Set(allCountries());

// The fields `settings` takes one of, each with the values it knows.
const SETTINGS = new Map([
  ['country', (value) => COUNTRIES.has(value)],
  ['record', (value) => typeof value === 'boolean'],
  // 'browsers': only what browsers that only paid have recorded for the account.
  ['forget', (value) => value === true || value === 'browsers'],
]);

const oldestFirst = (a, b) => a.at - b.at;

const KINDS = new Set(['open', 'chapter', 'finished', 'minutes']);
const VISIT = /^[A-Za-z0-9_-]{22}$/; // 16 random bytes in base64url
const MOST_MINUTES = 24 * 60;

// What a title tells, checked. A field that is null counts as not given.
function eventOf({ title, kind, chapter = null, visit, minutes = null }, copy) {
  const known = titleOf(title, copy);
  const fits = known && KINDS.has(kind)
    && (kind === 'chapter' ? chapterOk(known, chapter) : chapter === null)
    && (kind === 'minutes' ? Number.isInteger(minutes) && minutes >= 1 && minutes <= MOST_MINUTES : minutes === null)
    && typeof visit === 'string' && VISIT.test(visit);
  if (!fits) throw new Refusal(400, 'bad-request');
  return { title, kind, chapter, visit, minutes };
}

export function createAccount({
  copy, store, sessions, people, deletions, switches, activity, codes, limits, log, orders, notices, counts,
  now = Date.now,
}) {
  const purchases = createPurchases({ copy, store, switches, orders, notices, activity, now });
  const refuseSignedOut = ({ body, path }) => signedOut(copy, path, body.again === true);

  // The value of the session cookie, if there is one. Two are refused before a route runs.
  const sessionValue = ({ headers }) => readCookies(headers.cookie, SESSION_COOKIE)[0];

  // A page can still show the account of before, after somebody else has signed in in the same browser. So
  // whatever acts on the account names the one it shows.
  function sameAccount({ body, person }) {
    if (body.number !== person.number) throw new Refusal(409, 'other-account');
  }

  // Whether this browser has paid for something with a typed address, or has a payment on its way.
  const hasPaid = (session) => Boolean(session?.own && (session.own.letter || session.holds?.some((hold) => hold.paid)));

  const viewerOf = (person, session) => ({ number: person?.number ?? null, holds: session.holds ?? [] });

  const listFor = (person, session, call) => purchases.list({
    viewer: viewerOf(person, session), session, person, agent: call.headers['user-agent'],
  });

  async function answerFor(person, session, call, list = null) {
    const { number, email, country, record, createdAt: since } = person;
    const kinds = await people.waysOf(number);
    const ways = [...waysTold(kinds), ...await codes.opens(number, kinds) ? ['address'] : []];
    return {
      person: { number, email, country, record, since, ways },
      own: null,
      browsers: await purchases.browsers(number),
      purchases: list ?? await listFor(person, session, call),
      fresh: sessions.isFresh(session),
      signedInAt: session.at,
    };
  }

  // What Stripe was asked for the list may have changed the session and the account, and with them the mark.
  async function reread(call) {
    const [token] = readCookies(call.headers.cookie, SESSION_COOKIE);
    const session = await sessions.read(token);
    if (!session) throw refuseSignedOut(call);
    const row = session.person && await store.get('people', session.person);
    return { session, person: row ? { ...row, number: session.person } : null };
  }

  // The answer of `me`, with its cookies. A browser that only paid is told that nobody is signed in, and nothing
  // of any account.
  async function profile(call) {
    let { person, session } = call;
    const list = await listFor(person, session, call);
    if (list.length) ({ person, session } = await reread(call));
    const body = person
      ? await answerFor(person, session, call, list)
      : {
        person: null,
        own: hasPaid(session) ? { record: session.own.record } : null,
        browsers: 0,
        purchases: list,
        fresh: false,
      };
    return { body, cookies: await freshCookies({ copy, sessions }, person, { ...call, session }) };
  }

  // The browser's own switch, and the button that empties what it recorded.
  async function ownSettings(call) {
    const { body, session } = call;
    // A page of an account names it: this browser has none.
    if (body.number !== undefined) throw new Refusal(409, 'other-account');
    const [name, ...more] = Object.keys(body).filter((key) => key !== 'again');
    const fits = (name === 'record' && typeof body.record === 'boolean') || (name === 'forget' && body.forget === true);
    if (more.length || !fits) throw new Refusal(400, 'bad-request');
    const { record, forget } = body;
    const { own } = session;
    if (record === true) {
      // Of every checkout, one that reads as gone too.
      for (const { order } of (await store.get('sessions', session.id))?.holds ?? []) {
        await store.run(async (t) => {
          const row = await t.get('typed', order);
          if (!row?.recordOff) return;
          const { recordOff, ...rest } = row;
          t.set('typed', order, rest);
        });
      }
    }
    // The choice and the removal it asks for are stored in one step, and the rows go after it.
    let askedAt = null;
    const changed = await sessions.changeOwn(
      session,
      record === undefined ? {} : { record, recordAt: new Date(now()) },
      (record === false || forget) && ((t) => {
        askedAt = deletions.askRecord(t, own.id, { off: record === false || !own.record });
      }),
    );
    if (!changed) throw refuseSignedOut(call);
    if (askedAt) await deletions.removeRecord(own.id, askedAt);
    return profile({ ...call, session: changed });
  }

  async function settings(call) {
    const { body, person, session } = call;
    if (!person) {
      if (!hasPaid(session)) throw new Refusal(401, 'signed-out');
      return ownSettings(call);
    }
    const [name, ...more] = Object.keys(body).filter((key) => key !== 'again' && key !== 'number');
    if (more.length || !SETTINGS.get(name)?.(body[name])) throw new Refusal(400, 'bad-request');
    sameAccount(call);
    const { country, record, forget } = body;
    const rules = country === undefined ? null : await switches.read();
    const { number } = person;
    // The browsers that paid for this account, where the call can end what they record.
    const mayEnd = country !== undefined || record === false || forget === 'browsers';
    const paid = mayEnd ? await store.list('typed', 'person', number) : [];

    const { changed, askedAt, ended } = await store.run(async (t) => {
      const held = await people.readAgain(person, t);
      if (!held) throw refuseSignedOut(call);
      // Before the form is answered there is nothing to change.
      if (held.country === null) throw new Refusal(409, 'form');
      const changes = {};
      // The country it is already is never refused, also where it is closed now.
      if (country !== undefined && country !== held.country) {
        if (!mayHaveAccount(country, rules)) throw new Refusal(403, 'closed');
        changes.country = country;
      }
      // Only in the US may the record be on without a yes, so leaving it switches the record off.
      const leaves = held.record && held.country === 'US' && changes.country !== undefined;
      const on = leaves ? false : record ?? held.record;
      if (on !== held.record) Object.assign(changes, { record: on, recordAt: new Date(now()) });
      let removes = leaves || record === false || forget === true;
      // A removal that failed, or that another call is still at, is not done. This call says that the record
      // is off, so it asks anew and removes the rows itself. Read before anything is written.
      if (!removes && !on) removes = await beingDeleted(`${number}.record`, t);
      const ends = record === false || forget === 'browsers' || leaves;
      const rows = [];
      for (const { id } of ends ? paid : []) {
        const row = await t.get('typed', id);
        if (row?.person === number) rows.push([id, row]);
      }
      const switched = await switchOff(t, rows, now());
      // An emptied record counts as a change while it is on: the mark then tells a title's page to begin anew.
      const after = Object.keys(changes).length || (forget && on) ? people.change(t, held, changes) : held;
      // Their records end with this, and each stays off until its own switch is turned on.
      const ended = new Map();
      switched();
      for (const [, row] of rows) {
        if (!ended.has(row.own)) ended.set(row.own, deletions.askRecord(t, row.own, { off: true }));
      }
      return { changed: after, askedAt: removes ? deletions.askRecord(t, number, { off: !on }) : null, ended };
    });
    if (askedAt) await deletions.removeRecord(number, askedAt);
    for (const [own, at] of ended) await deletions.removeRecord(own, at);
    return { body: await answerFor(changed, session, call), cookies: [markOf(copy, changed, session)] };
  }

  // The form of an account that a payment made. One that has answers keeps them.
  async function answers(call) {
    const { body, person, session, headers } = call;
    sameAccount(call);
    let changed = person;
    if (person.country === null) {
      const form = checkForm(body.form, { headers, switches: await switches.read() });
      changed = await store.run(async (t) => {
        const held = await people.readAgain(person, t);
        if (!held) throw refuseSignedOut(call);
        return held.country === null ? people.change(t, held, people.answers(form)) : held;
      });
    }
    return { body: await answerFor(changed, session, call), cookies: [markOf(copy, changed, session)] };
  }

  async function refund(call) {
    const { body, person, viewer } = call;
    if (typeof body.order !== 'string') throw new Refusal(400, 'bad-request');
    const agent = call.headers['user-agent'];
    await orders.refund(viewer, body.order, {
      async pressed(order) {
        // It refuses none: a count that could not be made takes nothing back.
        if (order.how !== 'google') {
          await counts.refund(connectionsOf(call)).catch(() => log.line('refund', { severity: 'ERROR', step: 'count' }));
        }
        const who = purchases.recordedFor(order, call);
        if (who) await activity.purchase(who, { order: order.id, title: order.title, kind: 'refund' }, agent);
      },
    });
    // The mark of this browser says that something has changed, also where the purchase is another account's.
    const { person: owner } = await store.get('orders', body.order);
    if (!person) await sessions.count(call.session);
    else if (owner !== person.number) {
      await store.run(async (t) => {
        const held = await people.readAgain(person, t);
        if (held) people.change(t, held, {});
      });
    }
    // All the cookies of that answer: a session cookie that is owed is owed only once.
    return profile({ ...call, ...await reread(call) });
  }

  const signedOutBrowser = ({ path }) => ({ body: { done: true }, cookies: clearAll(copy, path) });

  // Ends what this browser's cookie stands for. It reads nothing of the body, so it can end no other: it is
  // what titles may call.
  async function leave(call) {
    // Also where the value reads as ended: it may have been replaced, or be waiting for a payment.
    const value = sessionValue(call);
    if (value) {
      await sessions.endReplaced(value);
      await sessions.end(value);
    }
    return signedOutBrowser(call);
  }

  // A title's menu has no room to ask about an address: it ends nothing where one is in doubt, and the account
  // pages ask.
  async function out(call) {
    if (call.session && await purchases.unconfirmed(call)) throw new Refusal(409, 'unconfirmed');
    return leave(call);
  }

  async function signout(call) {
    if (call.body.everywhere !== true) return leave(call);
    // Without a session nothing says whose the other sessions are.
    if (!call.person) throw call.session ? new Refusal(403, 'forbidden') : refuseSignedOut(call);
    sameAccount(call);
    // A browser that only paid is found by no search: its holds read as gone from now on.
    await orders.signOut(call.person.number);
    await sessions.endAll(call.person.number);
    return signedOutBrowser(call);
  }

  // Delete and download are only for somebody who has just signed in.
  function confirm(call) {
    sameAccount(call);
    if (!sessions.isFresh(call.session)) throw new Refusal(403, 'not-fresh');
  }

  // Who `deletions.ask` is told this browser is, or null when there is nothing to ask with.
  function asking(call) {
    const { body, person, session } = call;
    if (person) {
      // An account that is made anew gets the number of the one before it, so a delete also names since when.
      if (body.since !== person.createdAt.toISOString()) throw new Refusal(409, 'other-account');
      confirm(call);
      return { by: session.id, createdAt: person.createdAt };
    }
    // A browser that only paid has no account to delete, and keeps what it has.
    if (session) throw new Refusal(401, 'signed-out');
    // It may be the browser that asked before, whose session went first: its cookie still says which it was.
    const value = sessionValue(call);
    return value && isAccountNumber(body.number) ? { by: idOf(value) } : null;
  }

  async function remove(call) {
    const asks = asking(call);
    if (!asks || !await deletions.ask(call.body.number, asks)) throw refuseSignedOut(call);
    return { body: { done: true }, cookies: clearAll(copy, call.path) };
  }

  // What a browser that only paid keeps of its own, and nothing else.
  async function ownDownload(call) {
    const { body, session } = call;
    if (body.number !== undefined) throw new Refusal(409, 'other-account');
    const { own } = session;
    if (!limits.allow('download', own.id)) throw new Refusal(429, 'slow-down');
    const recorded = (await store.list('activity', 'person', own.id)).sort(oldestFirst);
    return {
      body: {
        record: own.record, recordAt: own.recordAt, activity: recorded.map(({ id, person, ...row }) => row),
      },
    };
  }

  async function download(call) {
    if (!call.person) {
      if (!hasPaid(call.session)) throw new Refusal(401, 'signed-out');
      return ownDownload(call);
    }
    confirm(call);
    // Counted before anything is read: it reads every row of the record.
    if (!limits.allow('download', call.person.number)) throw new Refusal(429, 'slow-down');
    const { number, email, country, terms, termsAt, record, recordAt, createdAt: since } = call.person;
    const rowsOf = async (name) => (await store.list(name, 'person', number)).sort(oldestFirst);
    const [ways, signIns, recorded] = await Promise.all([
      rowsOf('identities'), rowsOf('sessions'), activity.list(call.person),
    ]);
    // While they were read the account may have gone: some rows are missing then, or are a new account's.
    if (!await people.readAgain(call.person)) throw refuseSignedOut(call);
    // Field by field, except for the activity: the rows of ways in and of sessions are named by hashes,
    // and a session's may hold one.
    return {
      body: {
        account: {
          number, email, country, terms, termsAt, record, recordAt, since,
          ways: ways.map(({ kind, at }) => ({ kind, since: at })),
        },
        // Without what is left of a value that was replaced.
        signIns: signIns.filter((row) => !row.next).map(({ at, how, keep, renewedAt, endsAt }) => ({ at, how, keep, renewedAt, endsAt })),
        activity: recorded.map(({ id, person, ...row }) => row),
        orders: await purchases.everyOrder(number),
      },
    };
  }

  // It sets no cookie and writes no log line: it comes often, while somebody plays or watches. Where nobody is
  // signed in, it is the browser's own record.
  async function note(call) {
    const { person, session } = call;
    const event = eventOf(call.body, copy.name);
    if (!limits.allow('note', person?.number ?? session.own.id)) throw new Refusal(429, 'slow-down');
    const agent = call.headers['user-agent'];
    const result = person ? await activity.note(person, event, agent) : await activity.noteOwn(session.id, event, agent);
    if (result === 'gone') throw refuseSignedOut(call);
    if (result === 'off') throw new Refusal(409, 'record-off');
    return { status: 204 };
  }

  const route = (name, run, { signedIn = false } = {}) => (
    { method: 'POST', path: `/api/${name}`, who: 'page', signedIn, run }
  );
  return {
    routes: [
      route('me', profile, { signedIn: 'either' }),
      route('settings', logged(log, 'settings', settings), { signedIn: 'either' }),
      route('refund', logged(log, 'refund', refund), { signedIn: 'either' }),
      route('answers', logged(log, 'settings', answers), { signedIn: true }),
      route('signout', logged(log, 'signout', signout)),
      route('delete', logged(log, 'delete', remove)),
      route('download', logged(log, 'download', download), { signedIn: 'either' }),
      // Called by games. and films., not by the account pages.
      { method: 'POST', path: '/api/note', who: 'title', signedIn: 'either', run: note },
      { method: 'POST', path: '/api/out', who: 'title', signedIn: false, run: logged(log, 'signout', out) },
    ],
  };
}
