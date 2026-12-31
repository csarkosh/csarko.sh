/**
 * routes.mjs: the calls of the buy page and of "It's yours": what is offered, the way to the payment, signed in
 * with Google or with a typed address, what has become of it, and a change of that address. Whether a title is
 * owned is for orders.mjs alone to say.
 */

import { randomBytes } from 'node:crypto';
import { TERMS_VERSION } from '../../copies.mjs';
import { START_ENDS_REFUND, mayHaveAccount } from '../../countries.mjs';
import { isOnSale, titleOf } from '../../titles.mjs';
import { readAddress } from '../address.mjs';
import { SESSION_COOKIE, readCookies, sessionCookie, markFor } from '../cookies.mjs';
import { connectionsOf } from '../counts.mjs';
import { Refusal } from '../http.mjs';
import { logged } from '../log.mjs';
import { takesMail } from '../mail/domain.mjs';
import { accountNumber } from '../people.mjs';
import { freshCookies, holdsOrder, signedOut } from '../sessions.mjs';
import { isGift, toldState } from '../orders.mjs';
import { checkForm } from '../signin/form.mjs';

const DAY = 24 * 60 * 60 * 1000;
const MOST_CHANGES = 3;

const elsewhere = () => new Refusal(404, 'elsewhere');

export function createSell({
  copy, sessions, store, switches, orders, totals, log, sells, resolver, activity, now = Date.now,
}) {
  const date = () => new Date(now());

  function known(title) {
    const found = titleOf(title, copy.name);
    if (!found) throw new Refusal(404, 'not-found');
    return found;
  }

  // What Stripe was asked may have changed the session, and moved the counter of the mark on, so both are read
  // anew. `person` is who is signed in now, or null.
  async function fresh(call) {
    const [token] = readCookies(call.headers.cookie, SESSION_COOKIE);
    const session = call.session && await sessions.read(token);
    if (!session) return { session: null, person: null, cookies: [] };
    const row = session.person && await store.get('people', session.person);
    const person = row ? { ...row, number: session.person } : null;
    if (session.person && !person) return { session: null, person: null, cookies: [] };
    const cookies = await freshCookies({ copy, sessions }, person, { ...call, session });
    return { session, person, cookies };
  }

  // The first answer to a page that says `owned` for a purchase records it, where the record is on.
  async function seen(order, { session, person }, call) {
    const theirs = person ? order.person === person.number : holdsOrder(session, order.id);
    if (!theirs || order.state !== 'owned' || isGift(order.id)) return;
    await activity.purchase(person ? { person } : { own: session.own, session: session.id },
      { order: order.id, title: order.title, kind: 'purchase' }, call.headers['user-agent']);
  }

  // The newest purchase that this browser made with a typed address, paid and not paid back.
  async function paidHere(viewer, session) {
    for (const order of await orders.listOf(viewer)) {
      if (order.state !== 'owned' || !holdsOrder(session, order.id)) continue;
      const typed = await store.get('typed', order.id);
      // Without its answers there is nothing to buy the next title with.
      if (typed?.address && typed.form) return { order: order.id, address: typed.address };
    }
    return null;
  }

  async function offer(call) {
    const { body, session, viewer } = call;
    const item = known(body.title);
    await totals.bump(date(), 'opened');
    const state = await orders.standingOf(viewer, item.id);
    const { sales, email } = await switches.read();
    const paid = session ? await paidHere(viewer, session) : null;
    const after = await fresh(call);
    const { person, cookies } = after;
    // Read only where something may be recorded of it.
    if (state === 'owned' && (person?.record || (!person && after.session?.own.record))) {
      const owned = (await orders.titlesOf(viewer)).get(item.id);
      if (owned) await seen(owned, after, call);
    }
    return {
      body: {
        selling: sells && sales && isOnSale(item, copy),
        email,
        // An account with no answers yet asks for the form before anything else.
        person: person && { number: person.number, email: person.email, ...(person.country === null && { form: true }) },
        paid,
        state,
      },
      cookies,
    };
  }

  // The address and the answers of a purchase that this browser made, with the record as it is here now.
  async function sameAs(order, { session }, rules) {
    const typed = holdsOrder(session, order) && await store.get('typed', order);
    if (!typed?.address || !typed.form) throw new Refusal(404, 'not-found');
    const { country, terms } = typed.form;
    if (!mayHaveAccount(country, rules)) throw new Refusal(403, 'closed');
    if (terms !== TERMS_VERSION) throw new Refusal(409, 'terms');
    const record = !typed.recordOff && (session.own.letter ? session.own.record : typed.form.record);
    return { ...readAddress(typed.address), form: { country, terms, record }, keep: session.keep };
  }

  async function typedAsFresh(text) {
    const read = readAddress(text);
    if (!read) throw new Refusal(400, 'address');
    if (await takesMail(read.address.split('@')[1], resolver && { resolver }) === false) throw new Refusal(400, 'no-mail');
    return read;
  }

  function listed(number, rules) {
    if (copy.listedOnly && !rules.people.includes(number)) throw new Refusal(403, 'not-listed', { extra: { number } });
  }

  // The checkout of somebody who typed an address. The refusals are looked at in this order.
  async function typedCheckout(call) {
    const { body, person, session, viewer, headers } = call;
    const rules = await switches.read();
    if (!sells || !rules.sales) throw new Refusal(503, 'sales-off');
    const item = known(body.title);
    if (!isOnSale(item, copy)) throw new Refusal(404, 'not-found');
    if (!rules.email) throw new Refusal(403, 'resting');

    let buying;
    if (body.same !== undefined) buying = await sameAs(body.same, call, rules);
    else {
      const read = await typedAsFresh(body.address);
      buying = { ...read, form: checkForm(body.form, { headers, switches: rules }), keep: body.keep === true };
    }
    const { address, key, form, keep } = buying;
    const number = accountNumber('address', key);
    listed(number, rules);

    const chapter = body.chapter ?? null;
    const how = person?.number === number ? session.how : null;
    // The deletion of this account as it stood before the page was made.
    const stood = await store.get('deletions', number);
    const answer = await orders.start({
      viewer,
      buyer: { number, how, address, email: address },
      title: item.id,
      chapter,
      connections: connectionsOf({ headers }),
    });
    if (!answer.url) return { body: answer, cookies: (await fresh(call)).cookies };

    const own = { ...form, id: session?.own?.id ?? randomBytes(16).toString('hex') };
    const waiting = await store.run(async (t) => {
      // Nothing is stored for an account that is being deleted, or was deleted since.
      const found = await t.get('deletions', number);
      if (found && (!found.done || +found.askedAt !== +(stood?.askedAt ?? 0))) throw new Refusal(503, 'sales-off');
      const held = await t.get('typed', answer.id);
      // The payment has come since its page was taken up again: what the row holds by now stands.
      if (held && held.endsAt === null) return false;
      t.set('typed', answer.id, {
        ...held,
        person: number,
        address,
        form,
        keep,
        own: own.id,
        session: held?.session ?? null,
        moves: held?.moves ?? [],
        changes: held?.changes ?? 0,
        mails: held?.mails ?? 0,
        at: date(),
        endsAt: new Date(now() + DAY),
      });
      return true;
    });
    if (!waiting) return { body: { id: answer.id, state: 'owned' }, cookies: (await fresh(call)).cookies };
    const made = await sessions.hold(
      session,
      { order: answer.id, title: item.id, out: Boolean(person) && person.number !== number },
      { own, keep },
    );
    await totals.bump(date(), 'email');
    const stays = made.session.person === person?.number ? person : null;
    return {
      body: { id: answer.id },
      cookies: [sessionCookie(made.token, made.session), markFor(copy, stays, made.session)],
    };
  }

  async function checkout(call) {
    const { body, person, session, viewer, headers, path } = call;
    if (body.address !== undefined || body.same !== undefined) return typedCheckout(call);
    const { title, chapter = null, number } = body;
    if (!person) throw session ? new Refusal(401, 'signed-out') : signedOut(copy, path, body.again === true);
    // A page can still show the account of before: the one it shows is the one that pays.
    if (number !== person.number) throw new Refusal(409, 'other-account');
    const answer = await orders.start({
      viewer,
      buyer: { number: person.number, how: session.how, address: null, email: person.email },
      title,
      chapter,
      connections: connectionsOf({ headers }),
    });
    if (answer.url) await totals.bump(date(), 'sent');
    return { body: answer };
  }

  // The address of the payment page, for the browser whose session holds the checkout.
  async function pay(call) {
    const { body, session, viewer } = call;
    if (typeof body.id !== 'string') throw new Refusal(400, 'bad-request');
    if (!session) throw new Refusal(403, 'cookies');
    if (!holdsOrder(session, body.id)) {
      await orders.abandon(body.id);
      throw new Refusal(409, 'again');
    }
    const order = await store.get('orders', body.id);
    if (order?.state === 'owned' || order?.state === 'processing') return { body: { id: body.id, state: order.state } };
    if (order?.state !== 'open-page' || !order.url) throw new Refusal(409, 'again');
    await orders.given(body.id);
    await totals.bump(date(), 'sent');
    return { body: { url: order.url }, cookies: (await fresh(call)).cookies };
  }

  async function address(call) {
    const { body, session, viewer } = call;
    if (!holdsOrder(session, body.order)) throw elsewhere();
    const read = await typedAsFresh(body.address);
    const rules = await switches.read();
    const number = accountNumber('address', read.key);
    listed(number, rules);
    // As it stands at Stripe, so that a purchase that has gone back is not moved.
    await orders.settle(body.order);
    const before = (await store.get('typed', body.order))?.changes ?? 0;
    await orders.move(body.order, { number, address: read.address }, { by: 'browser' });
    const typed = await store.get('typed', body.order);
    // Its mark says that something has changed.
    if (typed.changes !== before) await sessions.count(session);
    return {
      body: { address: typed.address, changes: MOST_CHANGES - typed.changes },
      cookies: (await fresh(call)).cookies,
    };
  }

  // "Remember me here": both cookies, for 180 days from now on.
  async function keep(call) {
    const session = await sessions.keepOn(call.session);
    if (!session) throw signedOut(copy, call.path, call.body.again === true);
    const [token] = readCookies(call.headers.cookie, SESSION_COOKIE);
    return { body: {}, cookies: [sessionCookie(token, session), markFor(copy, call.person, session)] };
  }

  // The order that an id names, or the one of a title, for this viewer.
  async function found(viewer, { id, title }) {
    if (id !== undefined) return orders.look(viewer, id);
    const item = known(title);
    return (await orders.titlesOf(viewer)).get(item.id)
      ?? (await orders.listOf(viewer)).find((row) => row.title === item.id && row.state === 'processing')
      ?? null;
  }

  // Until when the button can still be used, as the page says it.
  async function daysOf(order) {
    if (order.state !== 'owned') return null;
    const { down } = await switches.read();
    const until = orders.refundableUntil(order, { down });
    if (!until || now() > until.getTime()) return null;
    return START_ENDS_REFUND.has(order.country) ? 'until-start' : 'all';
  }

  // What "It's yours" says besides, of a purchase that this browser made with a typed address.
  async function typedOf(order, session) {
    if (!order.typed || !holdsOrder(session, order.id)) return null;
    const typed = await store.get('typed', order.id);
    if (!typed?.address) return null;
    return {
      order: order.id,
      address: typed.address,
      changes: MOST_CHANGES - (typed.changes ?? 0),
      confirmed: Boolean(order.confirmedAt),
      keep: typed.session ? typed.keep : session.keep,
    };
  }

  async function bought(call) {
    const { body, viewer } = call;
    if (typeof (body.id ?? body.title) !== 'string') throw new Refusal(400, 'bad-request');
    const order = await found(viewer, body);
    if (!order) throw elsewhere();
    const { session, person, cookies } = await fresh(call);
    if (session) await seen(order, { session, person }, call);
    return {
      body: {
        state: toldState(order),
        days: await daysOf(order),
        ...await typedOf(order, session ?? call.session),
        ...(person?.country === null && { form: true }),
      },
      cookies,
    };
  }

  const route = (name, run, more = {}) => ({ method: 'POST', path: `/api/${name}`, who: 'page', run, ...more });
  return {
    routes: [
      route('offer', offer, { limit: 'offer' }),
      route('checkout', logged(log, 'checkout', checkout), { strict: true, limit: 'checkout' }),
      route('pay', logged(log, 'checkout', pay), { strict: true }),
      route('bought', bought, { limit: 'bought' }),
      route('address', logged(log, 'checkout', address), { strict: true, limit: 'address' }),
      route('keep', logged(log, 'settings', keep), { signedIn: 'either' }),
    ],
  };
}
