/**
 * routes.mjs: what somebody does with their account: see it, change two settings, sign out, take with them
 * what is kept about them, and delete it. A change of the settings is stored in one step, which also asks
 * for what has to be removed of the record. The removal follows. One that fails is done by the next call of
 * `settings` that leaves the record off, or when a copy of the service starts. It also takes what the
 * titles tell for the activity record, and the sign-out that their circle's menu offers.
 */

import { allCountries, mayHaveAccount } from '../../countries.mjs';
import { chapterOk, titleOf } from '../../titles.mjs';
import { SESSION_COOKIE, clearAll, markOf, readCookies, signedInCookies } from '../cookies.mjs';
import { beingDeleted } from '../deletions.mjs';
import { Refusal } from '../http.mjs';
import { logged } from '../log.mjs';
import { isAccountNumber, waysTold } from '../people.mjs';
import { idOf, signedOut } from '../sessions.mjs';

const COUNTRIES = new Set(allCountries());

// The fields `settings` takes one of, each with the values it knows.
const SETTINGS = new Map([
  ['country', (value) => COUNTRIES.has(value)],
  ['record', (value) => typeof value === 'boolean'],
  ['forget', (value) => value === true],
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
  copy, store, sessions, people, deletions, switches, activity, limits, log, now = Date.now,
}) {
  const refuseSignedOut = ({ body, path }) => signedOut(copy, path, body.again === true);

  // The value of the session cookie, if there is one. Two are refused before a route runs.
  const sessionValue = ({ headers }) => readCookies(headers.cookie, SESSION_COOKIE)[0];

  // A page can still show the account of before, after somebody else has signed in in the same browser. So
  // whatever acts on the account names the one it shows.
  function sameAccount({ body, person }) {
    if (body.number !== person.number) throw new Refusal(409, 'other-account');
  }

  async function answerFor(person, session) {
    const { number, email, country, record, createdAt: since } = person;
    const ways = waysTold(await people.waysOf(number));
    return {
      person: { number, email, country, record, since, ways },
      purchases: [],
      fresh: sessions.isFresh(session),
      signedInAt: session.at,
    };
  }

  async function me(call) {
    const { person, session } = call;
    const body = await answerFor(person, session);
    // Renewed last, so that nothing is waited for between the renewal and the answer with its cookie. The
    // mark goes out every time: another browser may have changed what it says.
    const token = sessionValue(call);
    const renewed = await sessions.renew(session, token);
    const cookies = renewed ? signedInCookies(copy, person, token, session) : [markOf(copy, person, session)];
    return { body, cookies };
  }

  async function settings(call) {
    const { body, person, session } = call;
    const [name, ...more] = Object.keys(body).filter((key) => key !== 'again' && key !== 'number');
    if (more.length || !SETTINGS.get(name)?.(body[name])) throw new Refusal(400, 'bad-request');
    sameAccount(call);
    const { country, record, forget } = body;
    const rules = country === undefined ? null : await switches.read();
    const { number } = person;

    const { changed, askedAt } = await store.run(async (t) => {
      const held = await people.readAgain(person, t);
      if (!held) throw refuseSignedOut(call);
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
      // An emptied record counts as a change while it is on: the mark then tells a title's page to begin anew.
      const after = Object.keys(changes).length || (forget && on) ? people.change(t, held, changes) : held;
      return { changed: after, askedAt: removes ? deletions.askRecord(t, number, { off: !on }) : null };
    });
    if (askedAt) await deletions.removeRecord(number, askedAt);
    return { body: await answerFor(changed, session), cookies: [markOf(copy, changed, session)] };
  }

  const signedOutBrowser = ({ path }) => ({ body: { done: true }, cookies: clearAll(copy, path) });

  // Ends this browser's session, where it has one. It reads nothing of the body, so it can end no other: it is
  // what titles may call.
  async function leave(call) {
    if (call.person) await sessions.end(sessionValue(call));
    return signedOutBrowser(call);
  }

  async function signout(call) {
    if (call.body.everywhere !== true) return leave(call);
    // Without a session nothing says whose the other sessions are.
    if (!call.person) throw refuseSignedOut(call);
    sameAccount(call);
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
    // It may be the browser that asked before, whose session went first: its cookie still says which it was.
    const value = sessionValue(call);
    return value && isAccountNumber(body.number) ? { by: idOf(value) } : null;
  }

  async function remove(call) {
    const asks = asking(call);
    if (!asks || !await deletions.ask(call.body.number, asks)) throw refuseSignedOut(call);
    return { body: { done: true }, cookies: clearAll(copy, call.path) };
  }

  async function download(call) {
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
        signIns: signIns.map(({ at, how, keep, renewedAt, endsAt }) => ({ at, how, keep, renewedAt, endsAt })),
        activity: recorded.map(({ id, person, ...row }) => row),
        orders: [],
      },
    };
  }

  // It sets no cookie and writes no log line: it comes often, while somebody plays or watches.
  async function note(call) {
    const event = eventOf(call.body, copy.name);
    if (!limits.allow('note', call.person.number)) throw new Refusal(429, 'slow-down');
    const result = await activity.note(call.person, event, call.headers['user-agent']);
    if (result === 'gone') throw refuseSignedOut(call);
    if (result === 'off') throw new Refusal(409, 'record-off');
    return { status: 204 };
  }

  const route = (name, run, { signedIn = false } = {}) => (
    { method: 'POST', path: `/api/${name}`, who: 'page', signedIn, run }
  );
  return {
    routes: [
      route('me', me, { signedIn: true }),
      route('settings', logged(log, 'settings', settings), { signedIn: true }),
      route('signout', logged(log, 'signout', signout)),
      route('delete', logged(log, 'delete', remove)),
      route('download', logged(log, 'download', download), { signedIn: true }),
      // Called by games. and films., not by the account pages.
      { method: 'POST', path: '/api/note', who: 'title', signedIn: true, run: note },
      { method: 'POST', path: '/api/out', who: 'title', signedIn: false, run: logged(log, 'signout', leave) },
    ],
  };
}
