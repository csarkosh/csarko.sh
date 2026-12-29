/**
 * flow.mjs: a whole sign-in: the start, the way back from Google, and the finish. A session goes only
 * to the browser that holds both the value it kept and the value the way back was given. Whatever
 * does not check out changes nothing. The finish stores everything in one transaction, the line of the
 * activity record included.
 */

import { chapterOk, isOnSale, titleOf } from '../../titles.mjs';
import { SESSION_COOKIE, readCookies, signedInCookies } from '../cookies.mjs';
import { Refusal } from '../http.mjs';
import { kindOf, logged } from '../log.mjs';
import { signedOut } from '../sessions.mjs';
import { createAttempts, hashOf, isValue } from './attempts.mjs';
import { checkForm } from './form.mjs';
import { SignInError } from './token.mjs';

// Goals that are about a purchase of a title, which has to be one with a price. Buying it asks more: it is on sale.
// Seeing what was bought does not: a title that is no longer sold stays its owners'.
const OF_A_SALE = new Set(['buy', 'have']);

// Goals that act on an account the browser is signed in to already.
const NEEDS_SESSION = new Set(['delete', 'download']);

// The account has no answers yet, so the page asks for the form first.
const unanswered = (person) => person.country === null && { form: true };

const titleAndChapter = ({ title, chapter }) => ({ ...(title && { title }), ...(chapter && { chapter }) });

function backHome({ title, chapter }) {
  return title ? `/?${new URLSearchParams({ back: title, ...(chapter && { chapter }) })}` : '/';
}

const late = () => new Refusal(410, 'late');

const withQuery = (path, query) => {
  const text = String(new URLSearchParams(query));
  return text ? `${path}?${text}` : path;
};

export function createFlow({
  copy, store, providers, sessions, people, deletions, switches, activity, orders, totals, codes, attempts, log,
  now = Date.now,
}) {
  // An owner goes on to what they own, anyone else to where it is sold, or home where it is not sold now.
  async function toTitle({ title, chapter }, person) {
    const owned = await orders.titlesOf({ number: person.number, holds: [] });
    if (owned.has(title)) return withQuery('/bought', { title, ...(chapter && { chapter }) });
    return isOnSale(titleOf(title, copy.name), copy)
      ? withQuery(`/buy/${title}`, { ...(chapter && { chapter }), have: '1' })
      : '/';
  }

  // Goal to (attempt, person) => the address the page goes on to.
  const afterFinish = new Map([
    ['profile', backHome],
    ['delete', backHome],
    ['download', backHome],
    ['buy', ({ title, chapter }) => withQuery(`/buy/${title}`, chapter ? { chapter } : {})],
    ['have', toTitle],
  ]);

  const done = async (attempt, person) => ({
    body: { done: true, next: await afterFinish.get(attempt.goal)(attempt, person), ...unanswered(person) },
  });

  // The answers that this browser gave for the newest paid checkout of the account `number` that it holds: the
  // record is on only if it is still on here too. Null where it holds none.
  async function answersHere(session, number) {
    const paid = (session?.holds ?? []).filter((hold) => hold.paid);
    const rows = await Promise.all(paid.map((hold) => store.get('typed', hold.order)));
    const mine = rows.filter((row) => row?.form && row.person === number).sort((a, b) => b.at - a.at)[0];
    if (!mine) return null;
    const { country, terms, record } = mine.form;
    return { country, terms, termsAt: mine.at, record: record && Boolean(session.own?.record) && !mine.recordOff };
  }

  // Whether a payment has made this account, or is about to.
  const paidFor = async (number) => (await store.list('orders', 'person', number))
    .some((row) => row.state === 'owned' || row.state === 'processing');

  // A used attempt says "done" again only to a browser signed in to the account it was used for. It
  // gives no new value, even where the first answer never arrived: nothing limits how often this is
  // called, so it must not write.
  function again(attempt, person) {
    if (!attempt?.usedAt || person?.number !== attempt.person) throw late();
    return done(attempt, person);
  }

  // The finish, in one transaction, so that no deletion comes between its steps and each document is
  // written once: the attempt, the account that `settle` gives, the session, the used attempt and the line
  // of the record. Null when another call used the attempt first.
  function spend(id, settle, { how, keep, from, agent, rules }) {
    // What the last run of the function gave. The database runs it again when its commit landed and only
    // the answer was lost: the attempt is used then, and the session of that run is stored.
    let last = null;
    return store.run(async (t) => {
      const attempt = await attempts.read(id, t);
      if (!attempt) return null;
      if (attempt.usedAt) return last && await t.get('sessions', last.session) ? last : null;
      // What the browser has paid for, or is paying for, moves over. Read before anything is written.
      const carried = await sessions.carry(from, t);
      const person = await settle(t);
      // The account is being deleted, or is gone. Thrown in here, so that nothing is stored.
      if (!person) throw late();
      const { token, session } = await sessions.start(person.number, { how, keep, from, carried }, t);
      attempts.use(t, id, attempt, person.number);
      activity.signedIn(t, person, { id, title: attempt.title, agent, rules });
      last = { person, token, session: session.id };
      return last;
    });
  }

  // Nobody is signed in where a sign-in needs somebody. A browser that only paid keeps its cookies.
  const unsigned = ({ body, path, session }) => (
    session ? new Refusal(401, 'signed-out') : signedOut(copy, path, body.again === true)
  );

  // Nobody is signed in where a delete or a download needs somebody, or the page shows another account.
  function mustBe(call, number) {
    if (!call.person) throw unsigned(call);
    // The page that leads here may still show the account of before: the one it shows is the one signed in.
    if (number !== call.person.number) throw new Refusal(409, 'other-account');
  }

  async function start(call, about) {
    const { body, person } = call;
    const { provider, keptHash, goal, keep, number } = body;
    const title = body.title ?? null;
    const chapter = body.chapter ?? null;
    const known = title === null ? null : titleOf(title, copy.name);
    if (copy.providers.includes(provider)) about.provider = provider;
    if (afterFinish.has(goal)) about.goal = goal;
    if (!about.provider || !about.goal || !isValue(keptHash) || (title !== null && !known)
      || (chapter !== null && !(known && chapterOk(known, chapter)))
      || (OF_A_SALE.has(goal) && !(known && known.cents !== null))
      || (goal === 'buy' && !isOnSale(known, copy))) throw new Refusal(400, 'bad-request');
    // A code has checks of its own: the switch, the limit of the connection and the address.
    if (provider === 'code') {
      const needs = NEEDS_SESSION.has(goal);
      return codes.start(call, {
        goal, keptHash, title, chapter, keep: keep === true, needs: needs ? () => mustBe(call, number) : null,
      });
    }

    const needsSession = NEEDS_SESSION.has(goal);
    if (needsSession) mustBe(call, number);
    if (!providers[provider]) throw new Refusal(503, 'off');

    const { id, nonce, verifier } = await attempts.begin({
      provider, goal, keptHash, title, chapter, keep: keep === true, whose: needsSession ? person.number : null,
    });
    const url = providers[provider].begin({ state: id, nonce, challenge: verifier && hashOf(verifier) });
    if (goal === 'buy') await totals.bump(new Date(now()), 'google');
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
      if (attempt?.goal === 'buy') {
        return leadTo(`/buy/${attempt.title}`, new URLSearchParams({ ...(attempt.chapter && { chapter: attempt.chapter }), why }));
      }
      // A late return says nothing about the attempt it named, save that it was to see a purchase.
      const have = attempt?.goal === 'have';
      const named = (why !== 'late' || have) && attempt && titleAndChapter(attempt);
      return leadTo('/signin', new URLSearchParams(have ? { ...named, have: '1', why } : { why, ...named }));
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
      log.line('crash', { severity: 'ERROR', route: call.path, ...kindOf(error) });
      return toSignIn('down');
    }
  };

  // Done, with the new value for the session, which every sign-in gives, and the mark that goes with it.
  async function welcome(attempt, { person, token }, keep) {
    return { ...await done(attempt, person), cookies: signedInCookies(copy, person, token, { keep }) };
  }

  async function finish(call, about) {
    const { body, person, session, headers } = call;
    const { id, v, kept, form } = body;
    const attempt = await attempts.proven(id, v, kept);
    if (!attempt) throw late();
    about.goal = attempt.goal;
    if (attempt.usedAt) return again(attempt, person);
    // An old value that somebody else has replaced is still here: what it led to ends with this sign-in.
    const [old] = readCookies(headers.cookie, SESSION_COOKIE);
    if (old && !session) await sessions.endReplaced(old);

    const { who } = attempt;
    about.provider = who.provider;
    const known = await people.find(who);
    const number = known?.number ?? people.numberOf(who);
    const rules = await switches.read();
    if (copy.listedOnly && !rules.people.includes(number)) throw new Refusal(403, 'not-listed', { extra: { number } });

    // Which account this is for, asked in the transaction, and how its session is kept.
    let settle;
    let keep = attempt.keep;
    const here = !known || known.country === null ? await answersHere(session, number) : null;
    if (NEEDS_SESSION.has(attempt.goal)) {
      if (!person) throw unsigned(call);
      if (number !== attempt.whose || person.number !== attempt.whose) throw new Refusal(409, 'other-account');
      // Nothing on the account changes. The session is kept as the one it replaces was.
      settle = (t) => people.readAgain(person, t);
      keep = session.keep;
    } else if (known) {
      settle = (t) => people.join(number, who, t, here);
    } else {
      const paid = await paidFor(number);
      // A code is sent for a purchase. Where that is gone by the time it is typed, no account is made for it.
      if (who.provider === 'code' && !paid) throw late();
      // The payment made this account: no form stands in the way of what was bought.
      if (paid || here) settle = (t) => people.create(who, here, t);
    }
    if (!settle) {
      if (form === undefined || form === null) {
        return { body: { new: true, provider: who.provider, email: who.email, goal: attempt.goal } };
      }
      const fields = checkForm(form, { headers, switches: rules });
      settle = (t) => people.create(who, fields, t);
    }
    // With this sign-in somebody has the address: what was paid with it cannot be moved any more.
    await orders.confirm(number);
    const signedIn = await spend(id, settle, {
      how: who.provider, keep, from: session?.id ?? null, agent: headers['user-agent'], rules,
    });
    if (!signedIn) return again(await attempts.read(id), person);
    const answer = await welcome(attempt, signedIn, keep);
    // The buy page asks about an account that this browser was not told of, and somebody new who came to buy goes
    // on to the payment.
    if (OF_A_SALE.has(attempt.goal)) answer.body.number = signedIn.person.number;
    if (attempt.goal === 'buy' && !known) answer.body.go = true;
    return answer;
  }

  return {
    routes: [
      { method: 'POST', path: '/api/start', who: 'page', limit: 'signin', run: logged(log, 'start', start) },
      { method: 'GET', path: '/auth/google', who: 'provider', run: comeBack },
      { method: 'POST', path: '/api/finish', who: 'page', run: logged(log, 'finish', finish) },
    ],
    afterFinish,
  };
}
