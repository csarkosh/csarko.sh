/**
 * call.js: the calls to the service. One goes out at a time. One without an answer is tried again, and the two
 * answers that ask for the same call once more get it.
 */

import { showMark } from './bar.js';
import { copy, rest } from './page.js';

// Every call that a page makes.
const CALLS = ['/api/me', '/api/settings', '/api/signout', '/api/delete', '/api/download', '/api/start', '/api/finish',
  '/api/offer', '/api/checkout', '/api/bought', '/api/pay', '/api/address', '/api/keep', '/api/code', '/api/mail', '/api/answers',
  '/api/refund'];

// Another site of the domain may have set a session cookie for the whole domain, where neither a page nor the
// service can see it. A browser keeps one set as "Partitioned" apart, so each place is cleared both ways.
function clearStraySessions() {
  for (const path of ['/', '/api', '/api/', ...CALLS]) {
    for (const kind of ['SameSite=Lax', 'SameSite=None; Partitioned']) {
      document.cookie = `__session=; Domain=${copy.cookieDomain}; Path=${path}; Max-Age=0; Secure; ${kind}`;
    }
  }
}

/** One try. No answer, or one that is not JSON, is status 0. `spent` says that it took all the time it had. */
async function tried(path, body) {
  // Not AbortSignal.timeout, which Safari has only from 16 on.
  const time = new AbortController();
  const timer = setTimeout(() => time.abort(), 30_000);
  try {
    const answer = await fetch(path, { method: 'POST', body: JSON.stringify(body), signal: time.signal });
    return { status: answer.status, body: await answer.json() };
  } catch {
    return { status: 0, body: {}, spent: time.signal.aborted };
  } finally {
    clearTimeout(timer);
  }
}

async function send(path, body, patient, wake) {
  let sent = body;
  let spare = patient ? 3 : 1; // how many tries may go without an answer
  let lost = false;
  let again = false;
  for (;;) {
    const { status, body: answered, spent } = await tried(path, sent);
    if (!status && spare && (patient || !spent)) {
      spare -= 1;
      lost = true;
      await rest(1_000);
    } else if (status === 409 && answered.error === 'again' && !again) {
      again = true;
    } else if (status === 401 && !sent.again && !wake) {
      // The cookie may have changed while this was on its way. Only the answer to this clears it.
      sent = { ...body, again: true };
    } else {
      return { status, body: answered, lost };
    }
  }
}

let last = null; // the newest call, which the next one waits for
let waiting = 0;
let answeredAt = -Infinity;

/** For how long no call has been under way, in milliseconds. */
export const quietFor = () => (waiting ? 0 : performance.now() - answeredAt);

/** One call to the service, after every one before it. `wake` is one whose answer nobody reads. */
export function call(path, body = {}, { patient = false, wake = false } = {}) {
  if (!last) clearStraySessions();
  waiting += 1;
  const turn = Promise.resolve(last).then(() => send(path, body, patient, wake));
  last = turn.then(() => {
    waiting -= 1;
    answeredAt = performance.now();
    // An answer may have changed the cookie of the mark.
    showMark();
  });
  return turn;
}
