/**
 * routes.mjs: what somebody does with their account: see it, change two settings, sign out, take with them
 * what is kept about them, and delete it. A change of the settings is stored in one step, which also asks
 * for what has to be removed of the record. The removal follows. One that fails is done by the next call of
 * `settings` that leaves the record off, or when a copy of the service starts.
 */

import { allCountries, mayHaveAccount } from '../../countries.mjs';
import { SESSION_COOKIE, clearAll, markOf, readCookies, signedInCookies } from '../cookies.mjs';
import { beingDeleted } from '../deletions.mjs';
import { Refusal } from '../http.mjs';
import { logged } from '../log.mjs';
import { isAccountNumber } from '../people.mjs';
import { idOf, signedOut } from '../sessions.mjs';

const COUNTRIES = new Set(allCountries());

// The fields `settings` takes one of, each with the values it knows.
const SETTINGS = new Map([
  ['country', (value) => COUNTRIES.has(value)],
  ['record', (value) => typeof value === 'boolean'],
  ['forget', (value) => value === true],
]);

const oldestFirst = (a, b) => a.at - b.at;

export function createAccount({ copy, store, sessions, people, deletions, switches, log, now = Date.now }) {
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
    // The address opens nothing yet, so it is not told as a way in.
    const ways = (await people.waysOf(number)).filter((kind) => kind !== 'address');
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
      const after = Object.keys(changes).length ? people.change(t, held, changes) : held;
      return { changed: after, askedAt: removes ? deletions.askRecord(t, number, { off: !on }) : null };
    });
    if (askedAt) await deletions.removeRecord(number, askedAt);
    return { body: await answerFor(changed, session), cookies: [markOf(copy, changed, session)] };
  }

  async function signout(call) {
    const { body, person, path } = call;
    const everywhere = body.everywhere === true;
    // Without a session there is nothing to end here, and nothing says whose the other sessions are.
    if (!person && everywhere) throw refuseSignedOut(call);
    if (everywhere) sameAccount(call);
    if (person) await (everywhere ? sessions.endAll(person.number) : sessions.end(sessionValue(call)));
    return { body: { done: true }, cookies: clearAll(copy, path) };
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
    const { number, email, country, terms, termsAt, record, recordAt, createdAt: since } = call.person;
    const [ways, signIns, activity] = await Promise.all(['identities', 'sessions', 'activity']
      .map(async (name) => (await store.list(name, 'person', number)).sort(oldestFirst)));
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
        activity: activity.map(({ id, person, ...row }) => row),
        orders: [],
      },
    };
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
    ],
  };
}
