/**
 * try.mjs: what the page for the first tries on phones asks the service. It tells the caller what
 * arrived of its own call, takes a note of how a try went, and can answer a sign-in late. The live
 * copy has none of it, and it goes away together with the page.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { SESSION_COOKIE, readCookies } from './cookies.mjs';
import { Refusal, edgeOf } from './http.mjs';

const LATE_MS = 8000;

// Short plain words, without digits, spaces and signs: no address, number or email gets into the log by mistake.
const isWord = (text) => typeof text === 'string' && text.length <= 24 && /^[a-z]+(-[a-z]+)*$/.test(text);

// The first that matches counts: most browsers also name the ones they are built on.
const BROWSERS = [
  ['Samsung Internet', /SamsungBrowser\/(\d{1,4})/],
  ['Edge', /(?:Edg|EdgA|EdgiOS)\/(\d{1,4})/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d{1,4})/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d{1,4})/],
  ['Safari', /Version\/(\d{1,4}\.\d{1,4})[.\d]* (?:Mobile\/\w+ )?Safari\//],
];

// Only names of our own and digits come out, so that no text of the caller's gets into the log.
function deviceOf(agent = '') {
  const phone = ['iPhone', 'Android'].find((each) => agent.includes(each)) ?? 'other';
  for (const [name, pattern] of BROWSERS) {
    const found = pattern.exec(agent);
    if (found) return { phone, browser: `${name} ${found[1]}` };
  }
  return { phone, browser: 'other' };
}

export function createTry({ copy, routes, log, wait = sleep }) {
  if (copy.name === 'live') return [];
  const finish = routes.find((route) => route.path === '/api/finish');

  function arrived({ headers, caller, person, session }) {
    return {
      body: {
        forwarded: headers['x-forwarded-for'] ?? '',
        caller,
        hosting: edgeOf({ headers, socket: {} }) === null,
        origin: headers.origin,
        sessions: readCookies(headers.cookie, SESSION_COOKIE).length,
        signedIn: person && { number: person.number, since: session.at, until: session.endsAt, keep: session.keep },
      },
    };
  }

  function note({ body: { row, result }, headers }) {
    if (!isWord(row) || !isWord(result)) throw new Refusal(400, 'bad-request');
    log.line('try', { row, result, ...deviceOf(headers['user-agent']) });
    return { body: { noted: true } };
  }

  // Everything is stored before the wait, as when an answer is slow to arrive or never does.
  async function finishLate(call) {
    const answer = await finish.run(call);
    if (answer.body.done) await wait(LATE_MS);
    return answer;
  }

  return [['/api/try', arrived], ['/api/try/note', note], ['/api/try/finish', finishLate]]
    .map(([path, run]) => ({ method: 'POST', path, who: 'page', run }));
}
