/**
 * flow.mjs: a whole sign-in: the start, the way back from Google or Apple, and the finish. A
 * session goes only to the browser that holds both the value it kept and the value the way back was
 * given. Whatever does not check out changes nothing.
 */

import { TERMS_VERSION } from '../../copies.mjs';
import { allCountries, mayHaveAccount, recordStart } from '../../countries.mjs';
import { chapterOk, titleOf } from '../../titles.mjs';
import { SESSION_COOKIE, hintCookie, readCookies, sessionCookie } from '../cookies.mjs';
import { Refusal } from '../http.mjs';
import { accountNumber, letterOf } from '../people.mjs';
import { createAttempts, hashOf, isValue } from './attempts.mjs';
import { SignInError } from './token.mjs';

const COUNTRIES = new Set(allCountries());

// Goals that act on an account the browser is signed in to already.
const NEEDS_SESSION = new Set(['delete', 'download']);

// Where each provider puts its answer, what it says after Cancel, and what proves who it is.
const WAYS_BACK = {
  google: { sent: 'query', cancelled: 'access_denied', proof: 'code', asked: (code, { verifier, nonce }) => ({ code, verifier, nonce }) },
  apple: { sent: 'form', cancelled: 'user_cancelled_authorize', proof: 'id_token', asked: (idToken, { nonce }) => ({ idToken, nonce }) },
};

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
function newPerson(who, form, headers, switches) {
  const { country, agreed, terms, record, gpc, place } = form;
  if (agreed !== true || !COUNTRIES.has(country)) throw new Refusal(400, 'form');
  if (!mayHaveAccount(country, switches)) throw new Refusal(403, 'closed');
  if (terms !== TERMS_VERSION) throw new Refusal(409, 'terms');
  const start = recordStart(country, { place: placeFrom(place), gpc: gpc === true || headers['sec-gpc'] === '1', switches });
  return { ...who, country, terms, record: start === 'on' ? record !== false : start === 'ask' && record === true };
}

export function createFlow({ copy, store, providers, sessions, people, switches, log, now = Date.now }) {
  const attempts = createAttempts({ store, now });

  // Goal to (attempt, person) => the address the page goes on to.
  const afterFinish = new Map([
    ['profile', backHome],
    ['delete', () => '/?then=delete'],
    ['download', () => '/?then=download'],
  ]);

  const done = (attempt, person) => ({ body: { done: true, next: afterFinish.get(attempt.goal)(attempt, person) } });

  // A used attempt says "done" again only to a browser signed in to the account it was used for.
  function again(attempt, person) {
    if (!attempt?.usedAt || person?.number !== attempt.person) throw late();
    return done(attempt, person);
  }

  // Marks the attempt used, once, in one transaction with whatever `write` does, and gives the
  // person `write` gave. Null when another call was first.
  function spend(id, write) {
    return store.run(async (t) => {
      const attempt = await attempts.read(id, t);
      if (!attempt || attempt.usedAt) return null;
      const person = await write(t);
      attempts.use(t, id, attempt, person.number);
      return person;
    });
  }

  // A sign-in notes when it was, and Google's address, which can change. One made to delete or to
  // download does not: it leaves the account as it is.
  async function noteSignIn(number, { email }) {
    const person = await people.touch(number, { seenAt: new Date(now()), email });
    if (!person) throw late(); // the account was deleted meanwhile
    return person;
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
  const comeBack = (name) => async (call) => {
    const way = WAYS_BACK[name];
    const sent = call[way.sent];
    const about = { provider: name };
    let attempt = null;

    function toSignIn(why, failure) {
      log.line('return', { ...about, result: why, ...failure });
      // A late return says nothing about the attempt it named.
      const query = new URLSearchParams({ why, ...(why !== 'late' && attempt && titleAndChapter(attempt)) });
      return leadTo('/signin', query);
    }

    try {
      const state = sent.get('state');
      attempt = await attempts.awaiting(state, name);
      if (!attempt) return toSignIn('late');
      about.goal = attempt.goal;
      if (sent.has('error')) return toSignIn(sent.get('error') === way.cancelled ? 'cancelled' : 'refused');
      const proof = sent.get(way.proof);
      if (!providers[name]) return toSignIn('down');
      if (!proof) return toSignIn('refused');
      // Or made-up answers would have us ask the provider without end. The attempt stays as it was.
      if (!attempts.mayTry(state, attempt)) return toSignIn('late');

      const who = await providers[name].finish(way.asked(proof, attempt));
      const v = await attempts.answer(state, name, who);
      if (!v) return toSignIn('late');
      log.line('return', { ...about, result: 'ok' });
      return leadTo('/finish', new URLSearchParams({ a: state, v }));
    } catch (error) {
      if (error instanceof SignInError) return toSignIn(error.why, { step: error.step, detail: error.detail });
      log.line('crash', { severity: 'ERROR', route: call.path, name: error?.name });
      return toSignIn('down');
    }
  };

  async function finish({ body, person, session, headers }, about) {
    const { id, v, kept, form } = body;
    const attempt = await attempts.proven(id, v, kept);
    if (!attempt) throw late();
    about.goal = attempt.goal;
    if (attempt.usedAt) return again(attempt, person);

    const { who } = attempt;
    about.provider = who.provider;
    const number = accountNumber(who.provider, who.sub);
    const rules = await switches.read();
    if (copy.listedOnly && !rules.people.includes(number)) throw new Refusal(403, 'not-listed', { extra: { number } });

    if (NEEDS_SESSION.has(attempt.goal)) {
      if (!person) throw new Refusal(401, 'signed-out');
      if (number !== attempt.whose || person.number !== attempt.whose) throw new Refusal(409, 'other-account');
      if (!await spend(id, async () => person)) return again(await attempts.read(id), person);
      await sessions.freshen(session);
      return done(attempt, person);
    }

    const known = await people.find(who.provider, who.sub);
    if (!known && (form === undefined || form === null)) {
      return { body: { new: true, provider: who.provider, email: who.email } };
    }
    const fields = known ? null : newPerson(who, form, headers, rules);
    const spent = await spend(id, async (t) => known ?? people.create(fields, t));
    if (!spent) return again(await attempts.read(id), person);

    const signedIn = await noteSignIn(spent.number, who);
    for (const token of readCookies(headers.cookie, SESSION_COOKIE)) await sessions.end(token);
    const { keep } = attempt;
    const { token } = await sessions.start(signedIn.number, { keep });
    const hint = { letter: letterOf(signedIn), record: signedIn.record, n: signedIn.n, keep };
    return { ...done(attempt, signedIn), cookies: [sessionCookie(token, { keep }), hintCookie(copy, hint)] };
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
      { method: 'GET', path: '/auth/google', who: 'provider', run: comeBack('google') },
      { method: 'POST', path: '/auth/apple', who: 'provider', run: comeBack('apple') },
      { method: 'POST', path: '/api/finish', who: 'page', run: logged('finish', finish) },
    ],
    afterFinish,
  };
}
