/**
 * code.mjs: signing in with a code by email. A code goes only to an account of an address that something was
 * paid for with, and every address gets the same answer after the same time: an attempt is made for all of them,
 * and one that no mail was sent for holds a value that no six digits can match. The answer does not wait for the
 * mail. Cloud Run gives no processor time between calls, so the page calls `/api/mail` a few times, which lets a
 * mail that is still on its way leave.
 */

import { randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { readAddress } from '../address.mjs';
import { connectionsOf } from '../counts.mjs';
import { beingDeleted } from '../deletions.mjs';
import { Refusal } from '../http.mjs';
import { kindOf, logged } from '../log.mjs';
import { codeMail } from '../mail/text.mjs';
import { isGift } from '../orders.mjs';
import { accountNumber } from '../people.mjs';

// The answer to a start takes this long, whatever was found and done.
const TO_START = 2000;
// And the answer to a look at the mail, so that it takes as long for every address.
const TO_LOOK = 1000;

const wait = (ms) => delay(ms);
const newestPaid = (a, b) => (b.paidAt ?? b.at) - (a.paidAt ?? a.at);

export function createCodes({ copy, store, people, deletions, switches, attempts, counts, sender, log, pause = wait }) {
  const sending = new Map(); // what an answer did not wait for: the mails on their way, a deletion taken up
  const failed = (error) => log.alert('mail', { error: error.name });

  // Whether the address `text` is that of the account `number`.
  const isOf = (text, number) => {
    const read = text && readAddress(text);
    return Boolean(read) && accountNumber('address', read.key) === number;
  };

  // The purchases that bring the account `number` codes: paid and not paid back, or, where somebody has signed in
  // to it before, ever paid.
  const paidOf = (rows, person) => rows.filter((row) => !isGift(row.id)
    && (row.state === 'owned' || (person && row.paidAt)));

  /**
   * Where a code for the account `number` goes, or null where it gets none. `typed` is the address that was
   * asked for, or null where the account is the one signed in. `purchase` is the checkout that the mail is
   * counted on: none once somebody has signed in with its address, or where the address is not that purchase's.
   */
  async function recipient(number, typed, rules) {
    if (copy.listedOnly && !rules.people.includes(number)) return null;
    if (await beingDeleted(number, store)) return null;
    const person = await store.get('people', number);
    const [newest] = paidOf(await store.list('orders', 'person', number), person).sort(newestPaid);
    if (!newest) return null;
    const row = newest.typed ? await store.get('typed', newest.id) : null;
    const theirs = [row?.address, person?.email].find((each) => isOf(each, number));
    const to = theirs ?? (isOf(typed, number) ? typed : null);
    if (!to) return null;
    return { to, known: Boolean(person), purchase: theirs && !person && !newest.confirmedAt ? newest.id : null };
  }

  function send(id, found, code) {
    const mail = sender.send({ to: found.to, mail: codeMail(code), known: found.known })
      .catch(failed)
      .finally(() => sending.delete(id));
    sending.set(id, mail);
  }

  // A deletion of this account that stopped halfway is taken up, as with a Google sign-in. Neither the answer
  // nor its time waits for it.
  function takeUp(key, number) {
    const task = people.find({ key })
      .then((known) => deletions.finish(known?.number ?? number))
      .catch((error) => log.line('crash', { severity: 'ERROR', route: 'start', ...kindOf(error) }))
      .finally(() => sending.delete(task));
    sending.set(task, task);
  }

  // Whether the request `was` asked for the same thing as one with this goal, for `whose` and the address `typed`.
  const askedAs = (goal, whose, typed) => (was) => was.goal === goal && was.whose === whose
    && (Boolean(whose) || readAddress(was.email)?.key === typed.key);

  /** `/api/start` for a code. `needs` throws where a delete or a download has nobody to be for. */
  async function start(call, { goal, keptHash, title, chapter, keep, needs }) {
    const began = performance.now();
    const rules = await switches.read();
    if (!rules.codes || !sender) throw new Refusal(503, 'codes-off');
    if (!await counts.ask(connectionsOf(call))) throw new Refusal(429, 'slow-down');
    needs?.();
    const typed = needs ? null : readAddress(call.body.address);
    if (!needs && !typed) throw new Refusal(400, 'address');
    const number = needs ? call.person.number : accountNumber('address', typed.key);

    if (!needs) takeUp(typed.key, number);

    // Only an address that something was bought with leads to most of these reads and writes, so one that fails
    // must not change the answer.
    let found = null;
    try {
      const to = await recipient(number, typed?.address ?? null, rules);
      if (to && await counts.mail({ key: number, purchase: to.purchase })) found = to;
    } catch (error) {
      failed(error);
    }
    const code = found ? String(randomInt(1_000_000)).padStart(6, '0') : null;
    const whose = needs ? number : null;
    const { earlier } = call.body;
    const { id } = await attempts.begin({
      provider: 'code', goal, keptHash, title, chapter, keep, whose,
      email: found?.to ?? typed?.address ?? call.person.email,
    }, code, earlier && { earlier, same: askedAs(goal, whose, typed) });
    if (found) send(id, found, code);
    await pause(Math.max(0, TO_START - (performance.now() - began)));
    return { body: { id } };
  }

  async function code({ body }) {
    const digits = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : '';
    if (!/^\d{6}$/.test(digits)) throw new Refusal(400, 'code');
    const tried = await attempts.tryCode(body.id, body.kept, digits);
    if (tried === 'late') throw new Refusal(410, 'late');
    if (tried === 'code') throw new Refusal(400, 'code');
    return { body: tried };
  }

  // Whether this browser has paid with the address of the account `number`.
  async function paidWith(session, number) {
    for (const hold of session?.holds ?? []) {
      const row = hold.paid && await store.get('typed', hold.order);
      if (row?.address && isOf(row.address, number)) return true;
    }
    return false;
  }

  // Whether mail to the address of this attempt came back, asked only for a browser that paid with it.
  async function cameBack(id, session) {
    const attempt = await attempts.read(id);
    const read = attempt?.provider === 'code' && attempt.email && readAddress(attempt.email);
    if (!read || !sender) return false;
    const number = accountNumber('address', read.key);
    if (!await paidWith(session, number)) return false;
    try {
      return await sender.cameBack(attempt.email, { known: Boolean(await store.get('people', number)) });
    } catch (error) {
      failed(error);
      return false;
    }
  }

  async function mail({ body, session }) {
    const [back] = await Promise.all([cameBack(body.id, session), pause(TO_LOOK)]);
    return { body: back ? { back: true } : {} };
  }

  const route = (name, run) => ({ method: 'POST', path: `/api/${name}`, who: 'page', run });
  return {
    start,
    routes: [route('code', logged(log, 'finish', code)), route('mail', mail)],

    /** Whether codes open the account `number`, whose ways in are of the kinds `kinds`. */
    async opens(number, kinds) {
      if (!sender || !kinds.includes('address')) return false;
      return paidOf(await store.list('orders', 'person', number), true).length > 0;
    },

    /** Waits until no mail is on its way, and no deletion that was taken up. */
    idle: () => Promise.all(sending.values()),
  };
}
