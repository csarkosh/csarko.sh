/**
 * code.js: signing in with a code by email, on the pages that offer it: asks for one, shows the field for it, and
 * leads on to /finish with the right one. What it asked for is kept in this tab, so that a page that the phone has
 * thrown away while its owner looked for the mail comes back with the field.
 */

import { call } from './call.js';
import { at, here, onPress, rest, say } from './page.js';
import { CODE, keepTrip, keeps, newKept, signedInSince } from './start.js';

const LASTS = 10 * 60_000;
// The service gets no time of its own for a mail that is still on its way, so these calls give it some: after 5,
// 15, 30 and 60 seconds, for every address alike.
const LOOKS = [5_000, 10_000, 15_000, 30_000];

/**
 * Wires the block of the page. `show` puts it in place of what asked for a code, and `hide` brings that back.
 * `changed(way)` goes on to the change of the address that `way` asked for, after "Change the address".
 * Gives `ask(way)`, `resume()` and `close()`.
 */
export function codeWay({ show, hide, changed }) {
  let held = null; // what was asked, while its field stands there
  let turn = 0; // each code asked for is looked after by itself

  async function watch(mine) {
    for (const ms of LOOKS) {
      await rest(ms);
      if (mine !== turn) return;
      const { body } = await call('/api/mail', { id: held.id });
      if (mine !== turn) return;
      if (body.back) {
        say('mail-says', 'back');
        return;
      }
    }
    say('mail-says', 'nothing');
  }

  function open(state) {
    held = state;
    turn += 1;
    at('code-address').textContent = state.shown ?? '';
    at('code-change').hidden = !state.address;
    at('code').value = '';
    say('code-says');
    say('mail-says');
    at('code-block').hidden = false;
    show();
    watch(turn);
  }

  function forget() {
    turn += 1;
    try {
      sessionStorage.removeItem(CODE);
    } catch {
      // Storage is refused, so nothing was kept.
    }
  }

  /**
   * Asks for a code. `way` is goal, keep, title and chapter, with the address that was typed or the number of
   * the account, `shown` for the address to show, and `before` as in start.js. Gives what stands in the way, or
   * null once the field is there.
   */
  async function ask(way) {
    if (!keeps()) return 'cookies';
    const since = await signedInSince(way.before);
    if (since === false) return 'trouble';
    const { kept, keptHash } = await newKept();
    const { goal, keep, title, chapter, address, number } = way;
    // Where no new mail goes, the code in the one before is to fit what is asked now.
    const earlier = held ? { id: held.id, kept: held.kept } : undefined;
    const sent = { provider: 'code', keptHash, goal, keep, title, chapter, address, number, earlier };
    const { status, body } = await call('/api/start', sent);
    if (status === 429) return 'slow-down';
    if (status === 401) return 'signed-out';
    if (body.error === 'address') return 'bad-address';
    if (body.error === 'codes-off' || body.error === 'other-account') return body.error;
    if (status !== 200) return 'trouble';
    const state = { ...way, before: since, kept, id: body.id, at: Date.now(), page: location.pathname };
    sessionStorage.setItem(CODE, JSON.stringify(state));
    open(state);
    at('code').focus();
    return null;
  }

  onPress(at('code-form'), async () => {
    say('code-says');
    const code = at('code').value.replace(/\D/g, '');
    const { status, body } = await call('/api/code', { id: held.id, kept: held.kept, code });
    if (status === 200) {
      const { kept, goal, keep, title, chapter, number, before, tab, id } = held;
      keepTrip({ kept, goal, keep, title, chapter, number, before, tab, a: id, v: body.v, answeredAt: Date.now() });
      forget();
      location.assign(here('/finish'));
      await rest(10_000);
      return;
    }
    const why = ['code', 'late'].includes(body.error) ? body.error : null;
    await say('code-says', why ?? (status === 429 ? 'slow-down' : 'trouble'));
  }, 'code-says');

  onPress(at('code-again'), async () => {
    say('code-says');
    const why = await ask(held);
    // Who was to be asked for is not signed in here any more: the first page shows who is.
    if (why === 'signed-out' || why === 'other-account') location.replace(here('/'));
    else if (why) await say('code-says', why);
  }, 'code-says');

  function close() {
    forget();
    at('code-block').hidden = true;
    hide();
  }
  onPress(at('code-change'), () => {
    const way = held;
    close();
    return changed(way);
  });

  return {
    ask,
    close,
    resume() {
      try {
        const state = JSON.parse(sessionStorage.getItem(CODE));
        if (state?.page === location.pathname && Date.now() - state.at < LASTS) open(state);
      } catch {
        // Storage is refused: it is asked for again.
      }
    },
  };
}
