/**
 * flow.mjs: a whole sign-in: the start, the way back from Google, and the finish. A session goes only
 * to the browser that holds both the value it kept and the value the way back was given. Whatever
 * does not check out changes nothing. The finish stores everything in one transaction.
 */

import { TERMS_VERSION } from '../../copies.mjs';
import { allCountries, mayHaveAccount, recordStart } from '../../countries.mjs';
import { chapterOk, titleOf } from '../../titles.mjs';
import { hintCookie, sessionCookie } from '../cookies.mjs';
import { Refusal } from '../http.mjs';
import { letterOf } from '../people.mjs';
import { createAttempts, hashOf, isValue } from './attempts.mjs';
import { SignInError } from './token.mjs';

const COUNTRIES = new Set(allCountries());

// Goals that act on an account the browser is signed in to already.
const NEEDS_SESSION = new Set(['delete', 'download']);

const titleAndChapter = ({ title, chapter }) => ({ ...(title && { title }), ...(chapter && { chapter }) });

function backHome({ title, chapter }) {
  return title ? `/?${new URLSearchParams({ back: title, ...(chapter && { chapter }) })}` : '/';
}

const late = () => new Refusal(410, 'late');

// What the browser said about where it is. Anything else is nowhere, which is never a US browser.
function placeFrom(place) {
  const short = (text) => typeof text === 'string' && text.length <= 64;
  return short(place?.region) && short(place?.zone)
    ? { region: place.region, zone: place.zone }
    : { region: null, zone: null };
}

// What a new account is made of, from the sign-up form. Throws where the form does not pass.
function newPerson(form, headers, switches) {
  const { country, agreed, terms, record, gpc, place } = form;
  if (agreed !== true || !COUNTRIES.has(country)) throw new Refusal(400, 'form');
  if (!mayHaveAccount(country, switches)) throw new Refusal(403, 'closed');
  if (terms !== TERMS_VERSION) throw new Refusal(409, 'terms');
  const start = recordStart(country, { place: placeFrom(place), gpc: gpc === true || headers['sec-gpc'] === '1', switches });
  return { country, terms, record: start === 'on' ? record !== false : start === 'ask' && record === true };
}

export function createFlow({ copy, store, providers, sessions, people, deletions, switches, log, now = Date.now }) {
  const attempts = createAttempts({ store, now });

  // Goal to (attempt, person) => the address the page goes on to.
  const afterFinish = new Map([
    ['profile', backHome],
    ['delete', () => '/?then=delete'],
    ['download', () => '/?then=download'],
  ]);

  const done = (attempt, person) => ({ body: { done: true, next: afterFinish.get(attempt.goal)(attempt, person) } });

  // A used attempt says "done" again only to a browser signed in to the account it was used for. It
  // gives no new value, even where the first answer never arrived: nothing limits how often this is
  // called, so it must not write.
  function again(attempt, person) {
    if (!attempt?.usedAt || person?.number !== attempt.person) throw late();
    return done(attempt, person);
  }

  // The finish, in one transaction, so that no deletion comes between its steps and each document is
  // written once: the attempt, the account that `settle` gives, the session and the used attempt. Null
  // when another call used the attempt first.
  function spend(id, settle, { keep, from }) {
    return store.run(async (t) => {
      const attempt = await attempts.read(id, t);
      if (!attempt || attempt.usedAt) return null;
      const person = await settle(t);
      // The account is being deleted, or is gone. Thrown in here, so that nothing is stored.
      if (!person) throw late();
      const { token } = await sessions.start(person.number, { how: 'google', keep, from }, t);
      attempts.use(t, id, attempt, person.number);
      return { person, token };
    });
  }

  async function start({ body, person }, about) {
    const { provider, keptHash, goal, keep } = body;
    const title = body.title ?? null;
    const chapter = body.chapter ?? null;
    const known = title === null ? null : titleOf(title, copy.name);
    if (copy.providers.includes(provider)) about.provider = provider;
    if (afterFinish.has(goal)) about.goal = goal;
    if (!about.provider || !about.goal || !isValue(keptHash) || (title !== null && !known)
      || (chapter !== null && !(known && chapterOk(known, chapter)))) throw new Refusal(400, 'bad-request');

    const needsSession = NEEDS_SESSION.has(goal);
    if (needsSession && !person) throw new Refusal(401, 'signed-out');
    if (!providers[provider]) throw new Refusal(503, 'off');

    const { id, nonce, verifier } = await attempts.begin({
      provider, goal, keptHash, title, chapter, keep: keep === true, whose: needsSession ? person.number : null,
    });
    const url = providers[provider].begin({ state: id, nonce, challenge: verifier && hashOf(verifier) });
    return { body: { url, id } };
  }

  // With a fragment of its own: a browser would carry over that of the address it came from, which a
  // crafted link can fill with a token.
  const leadTo = (page, query) => ({ goTo: `${copy.origin}${page}?${query}#_` });

  // A person is looking at the browser here, so whatever happens leads to a page.
  const comeBack = async (call) => {
    const sent = call.query;
    const about = { provider: 'google' };
    let attempt = null;

    function toSignIn(why, failure) {
      log.line('return', { ...about, result: why, ...failure });
      // A late return says nothing about the attempt it named.
      const query = new URLSearchParams({ why, ...(why !== 'late' && attempt && titleAndChapter(attempt)) });
      return leadTo('/signin', query);
    }

    try {
      const state = sent.get('state');
      attempt = await attempts.awaiting(state, 'google');
      if (!attempt) return toSignIn('late');
      about.goal = attempt.goal;
      if (sent.has('error')) return toSignIn(sent.get('error') === 'access_denied' ? 'cancelled' : 'refused');
      const code = sent.get('code');
      if (!providers.google) return toSignIn('down');
      if (!code) return toSignIn('refused');
      // Or made-up answers would have us ask the provider without end. The attempt stays as it was.
      if (!attempts.mayTry(state, attempt)) return toSignIn('late');

      const who = await providers.google.finish({ code, verifier: attempt.verifier, nonce: attempt.nonce });
      // An account that is being deleted goes first, so that this sign-in does not meet what is left of it.
      const known = await people.find(who);
      if (known) await deletions.finish(known.number);
      const v = await attempts.answer(state, 'google', who);
      if (!v) return toSignIn('late');
      log.line('return', { ...about, result: 'ok' });
      return leadTo('/finish', new URLSearchParams({ a: state, v }));
    } catch (error) {
      if (error instanceof SignInError) return toSignIn(error.why, { step: error.step, detail: error.detail });
      log.line('crash', { severity: 'ERROR', route: call.path, name: error?.name });
      return toSignIn('down');
    }
  };

  // Done, with the new value for the session, which every sign-in gives, and the mark that goes with it.
  function welcome(attempt, { person, token }, keep) {
    const hint = { letter: letterOf(person), record: person.record, n: person.n, keep };
    return { ...done(attempt, person), cookies: [sessionCookie(token, { keep }), hintCookie(copy, hint)] };
  }

  async function finish({ body, person, session, headers }, about) {
    const { id, v, kept, form } = body;
    const attempt = await attempts.proven(id, v, kept);
    if (!attempt) throw late();
    about.goal = attempt.goal;
    if (attempt.usedAt) return again(attempt, person);

    const { who } = attempt;
    about.provider = who.provider;
    const known = await people.find(who);
    const number = known?.number ?? people.numberOf(who);
    const rules = await switches.read();
    if (copy.listedOnly && !rules.people.includes(number)) throw new Refusal(403, 'not-listed', { extra: { number } });

    // Which account this is for, asked in the transaction, and how its session is kept.
    let settle;
    let keep = attempt.keep;
    if (NEEDS_SESSION.has(attempt.goal)) {
      if (!person) throw new Refusal(401, 'signed-out');
      if (number !== attempt.whose || person.number !== attempt.whose) throw new Refusal(409, 'other-account');
      // Nothing on the account changes. The session is kept as the one it replaces was. An account made again
      // while this call ran is not the one this browser was signed in to.
      settle = async (t) => {
        const held = await people.read(number, t);
        return held && +held.createdAt === +person.createdAt ? held : null;
      };
      keep = session.keep;
    } else if (known) {
      settle = (t) => people.join(number, who, t);
    } else {
      if (form === undefined || form === null) return { body: { new: true, provider: who.provider, email: who.email } };
      const fields = newPerson(form, headers, rules);
      settle = (t) => people.create(who, fields, t);
    }
    const signedIn = await spend(id, settle, { keep, from: session?.id ?? null });
    if (!signedIn) return again(await attempts.read(id), person);
    return welcome(attempt, signedIn, keep);
  }

  // One line for each call, with nothing of the person or the title in it.
  const logged = (event, run) => async (call) => {
    const about = {};
    try {
      const answer = await run(call, about);
      const { body } = answer;
      log.line(event, { ...about, result: body.done ? 'done' : body.new ? 'new' : 'ok' });
      return answer;
    } catch (error) {
      if (error instanceof Refusal) log.line(event, { ...about, result: error.code });
      throw error;
    }
  };

  return {
    routes: [
      { method: 'POST', path: '/api/start', who: 'page', limit: 'signin', run: logged('start', start) },
      { method: 'GET', path: '/auth/google', who: 'provider', run: comeBack },
      { method: 'POST', path: '/api/finish', who: 'page', run: logged('finish', finish) },
    ],
    afterFinish,
  };
}
