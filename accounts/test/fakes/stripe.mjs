/**
 * stripe.mjs: a stand-in for Stripe on this computer, for the tests and the local copy: the calls of
 * src/stripe.mjs over HTTP, answered in Stripe's shapes, a payment page, and its signed messages. It
 * refuses the fields that Managed Payments refuses and every field it does not know. Its prices are
 * those of the list of titles; a test may change `prices`.
 *
 * `mood` is 'ok', 'slow' (answers after `delay`), 'down' or 'lost' (the call is done and its answer
 * never arrives). `country` is the billing country of the next payment, `refundStatus` the status of
 * the next refund, `buyerEmail` the address that Stripe has of a buyer who gave none, `fixedWhenDone` refuses to change a finished checkout, and `auto` sends the
 * message of each change to `hook` by itself. `calls` holds what was asked.
 */

import { createHmac, randomBytes } from 'node:crypto';
import { TITLES } from '../../titles.mjs';
import { choices, json, refusal } from './shared.mjs';

const VERSION = '2026-12-16.endive';
const NOT_ALLOWED = /^(automatic_tax|payment_method_types|payment_method_configuration|invoice_creation|shipping_|payment_intent_data\[(receipt_email|statement_descriptor))/;
const CREATE = [
  'mode', 'managed_payments[enabled]', 'line_items[0][price]', 'line_items[0][quantity]', 'success_url', 'cancel_url',
  'expires_at', 'customer_email',
];
const METADATA = /^metadata\[[^\]]+\]$/;
const INTENT_METADATA = /^payment_intent_data\[metadata\]\[[^\]]+\]$/;
const EXPANDS = new Set([
  'payment_intent', 'payment_intent.latest_charge', 'payment_intent.latest_charge.refunds', 'line_items',
]);
const PAGED = ['limit', 'starting_after', 'payment_intent'];
const MONEY_GOES_BACK = new Set(['succeeded', 'pending', 'requires_action']);

class Refused extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const invalid = (code, message) => new Refused(400, code, message);
const missing = (what) => new Refused(404, 'resource_missing', `No such ${what}`);

const metadataOf = (params, start) => Object.fromEntries(Object.entries(params)
  .filter(([name, value]) => name.startsWith(`${start}[`) && value !== '')
  .map(([name, value]) => [name.slice(start.length + 1, -1), value]));

// Only the fields named in `known`, as names or patterns.
function onlyKnown(params, known) {
  for (const name of Object.keys(params)) {
    if (NOT_ALLOWED.test(name)) throw invalid('parameter_unknown', `${name} is not allowed with Managed Payments`);
    if (!known.some((each) => (each instanceof RegExp ? each.test(name) : each === name))) {
      throw invalid('parameter_unknown', `Received unknown parameter: ${name}`);
    }
  }
}

// `newest` is the list with the newest first.
function listOf(url, newest, params, most = 10) {
  const limit = Number(params.limit ?? most);
  if (!(limit >= 1 && limit <= 100)) throw invalid('parameter_invalid_integer', 'limit is 1 to 100');
  let from = 0;
  if (params.starting_after !== undefined) {
    from = newest.findIndex((each) => each.id === params.starting_after) + 1;
    if (!from) throw missing('object to start after');
  }
  return { object: 'list', url, data: newest.slice(from, from + limit), has_more: from + limit < newest.length };
}

export function createFakeStripe({ origin, hook = null, secret = 'local', key = null, now = Date.now }) {
  const sessions = new Map();
  const intents = new Map();
  const refunds = [];
  const disputes = [];
  const warnings = [];
  const waiting = new Set();
  let made = 0;

  const seconds = () => Math.floor(now() / 1000);
  // Numbered, so that a test can read them, and with a random end, so that no two runs share one.
  const newId = (start) => `${start}_${made += 1}${randomBytes(8).toString('hex')}`;

  const prices = TITLES.filter((title) => title.lookup).map((title) => ({
    id: `price_${title.id}`,
    object: 'price',
    active: true,
    currency: title.currency,
    unit_amount: title.cents,
    tax_behavior: 'inclusive',
    lookup_key: title.lookup,
    type: 'one_time',
    product: { id: `prod_${title.id}`, object: 'product', name: title.name, active: true, tax_code: title.taxCode },
  }));

  // A page whose hour is over has expired by the time anybody looks.
  function sessionOf(id) {
    const session = sessions.get(id);
    if (!session) throw missing(`checkout.session: ${id}`);
    if (session.status === 'open' && session.expires_at <= seconds()) Object.assign(session, { status: 'expired', url: null });
    return session;
  }

  const newestOf = (list, params) => list
    .filter((each) => params.payment_intent === undefined || each.payment_intent === params.payment_intent)
    .reverse();
  const paymentOf = (id) => sessionOf(id).payment_intent;
  const ofPayment = (list, payment) => newestOf(list, { payment_intent: payment });
  const chargeOf = (payment) => intents.get(payment)?.charge ?? null;

  function chargeShape(charge, withRefunds) {
    const all = ofPayment(refunds, charge.payment_intent);
    const back = all.filter((each) => MONEY_GOES_BACK.has(each.status)).reduce((sum, each) => sum + each.amount, 0);
    return {
      ...charge,
      amount_refunded: back,
      refunded: back >= charge.amount,
      disputed: ofPayment(disputes, charge.payment_intent).length > 0,
      ...(withRefunds && { refunds: listOf(`/v1/charges/${charge.id}/refunds`, all, {}) }),
    };
  }

  function sessionShape(session, expand = []) {
    const { price, intent_metadata: ignored, ...shape } = session;
    const wanted = (path) => expand.some((each) => each === path || each.startsWith(`${path}.`));
    if (session.payment_intent && wanted('payment_intent')) {
      const { charge, ...intent } = intents.get(session.payment_intent);
      intent.latest_charge = wanted('payment_intent.latest_charge')
        ? chargeShape(charge, wanted('payment_intent.latest_charge.refunds'))
        : charge.id;
      shape.payment_intent = intent;
    }
    if (wanted('line_items')) {
      shape.line_items = listOf(`/v1/checkout/sessions/${session.id}/line_items`, [{
        id: `li_${session.id.slice(8)}`, object: 'item', quantity: 1, amount_total: price.unit_amount, currency: price.currency,
        price: { ...price, product: price.product.id },
      }], {});
    }
    return structuredClone(shape);
  }

  function create(params) {
    onlyKnown(params, [...CREATE, METADATA, INTENT_METADATA]);
    if (params.mode !== 'payment') throw invalid('parameter_invalid', 'mode is payment');
    if (params['managed_payments[enabled]'] !== 'true') throw invalid('parameter_missing', 'managed_payments is not on');
    if (params['line_items[0][quantity]'] !== '1') throw invalid('parameter_invalid', 'quantity is 1');
    const price = prices.find((each) => each.id === params['line_items[0][price]'] && each.active);
    if (!price) throw invalid('resource_missing', 'No such price');
    if (!params.success_url) throw invalid('parameter_missing', 'success_url');
    const expiresAt = Number(params.expires_at ?? seconds() + 24 * 3600);
    if (!(expiresAt >= seconds() + 30 * 60 && expiresAt <= seconds() + 24 * 3600)) {
      throw invalid('parameter_invalid', 'expires_at is 30 minutes to 24 hours ahead');
    }
    const id = newId('cs_test');
    const session = {
      id,
      object: 'checkout.session',
      livemode: false,
      mode: 'payment',
      status: 'open',
      payment_status: 'unpaid',
      amount_total: price.unit_amount,
      currency: price.currency,
      created: seconds(),
      expires_at: expiresAt,
      url: `${origin}/pay/${id}`,
      metadata: metadataOf(params, 'metadata'),
      customer: null,
      customer_email: params.customer_email ?? null,
      customer_details: null,
      payment_intent: null,
      success_url: params.success_url,
      cancel_url: params.cancel_url ?? null,
      intent_metadata: metadataOf(params, 'payment_intent_data[metadata]'),
      price,
    };
    sessions.set(id, session);
    return session;
  }

  // What the buyer does on the payment page. `later` is a bank payment, on its way for days.
  function finish(id, { country = fake.country, later = false, shown = null } = {}) {
    const session = sessionOf(id);
    if (session.status !== 'open') throw new Error('the page is not open');
    const payment = newId('pi');
    const charge = {
      id: newId('ch'), object: 'charge', payment_intent: payment, amount: session.amount_total,
      currency: session.currency, created: seconds(), status: later ? 'pending' : 'succeeded',
      billing_details: { address: { country }, email: session.customer_email ?? fake.buyerEmail },
    };
    intents.set(payment, {
      id: payment, object: 'payment_intent', amount: session.amount_total, currency: session.currency,
      created: seconds(), status: later ? 'processing' : 'succeeded', metadata: { ...session.intent_metadata }, charge,
    });
    Object.assign(session, {
      status: 'complete', payment_status: later ? 'unpaid' : 'paid', url: null, payment_intent: payment,
      customer_details: { email: charge.billing_details.email, address: { country } },
      // What the buyer saw, where the page showed it in their own currency.
      ...(shown && { presentment_details: { presentment_amount: shown.amount, presentment_currency: shown.currency } }),
    });
    told('checkout.session.completed', id);
    return session;
  }

  // A bank payment arrives, or does not.
  function settle(id, ok) {
    const session = sessionOf(id);
    const intent = intents.get(session.payment_intent);
    intent.status = ok ? 'succeeded' : 'requires_payment_method';
    intent.charge.status = ok ? 'succeeded' : 'failed';
    if (ok) session.payment_status = 'paid';
    told(`checkout.session.async_payment_${ok ? 'succeeded' : 'failed'}`, id);
  }

  function refundOf(payment, { amount = null, status = fake.refundStatus, metadata = {} } = {}) {
    const charge = chargeOf(payment);
    if (!charge) throw missing(`payment_intent: ${payment}`);
    if (charge.status !== 'succeeded') throw invalid('charge_not_refundable', 'This charge cannot be refunded');
    if (ofPayment(disputes, payment).some((each) => !each.status.startsWith('warning_') && !['won', 'prevented'].includes(each.status))) {
      throw invalid('charge_disputed', 'This charge is disputed');
    }
    const left = charge.amount - chargeShape(charge).amount_refunded;
    if (left <= 0) throw invalid('charge_already_refunded', 'This charge has already been refunded');
    if (amount !== null && !(amount >= 1 && amount <= left)) throw invalid('amount_too_large', 'More than is left');
    const refund = {
      id: newId('re'), object: 'refund', amount: amount ?? left, currency: charge.currency, charge: charge.id,
      payment_intent: payment, created: seconds(), status, metadata,
    };
    refunds.push(refund);
    return refund;
  }

  function change(id, params) {
    onlyKnown(params, [METADATA]);
    const session = sessionOf(id);
    if (fake.fixedWhenDone && session.status !== 'open') throw invalid('checkout_session_not_open', 'This checkout is finished');
    for (const [name, value] of Object.entries(params)) {
      const field = name.slice('metadata['.length, -1);
      if (value === '') delete session.metadata[field];
      else session.metadata[field] = value;
    }
    return session;
  }

  function expire(id) {
    const session = sessionOf(id);
    if (session.status !== 'open') throw invalid('checkout_session_not_open', 'Only an open page can be expired');
    Object.assign(session, { status: 'expired', url: null });
    told('checkout.session.expired', id);
    return session;
  }

  // The answer to one call of the API, or a refusal.
  function answer(method, path, params, expand) {
    const one = /^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/.exec(path);
    if (method === 'POST') {
      if (path === '/v1/checkout/sessions') return sessionShape(create(params));
      if (one?.[2]) {
        onlyKnown(params, []);
        return sessionShape(expire(one[1]));
      }
      if (one) return sessionShape(change(one[1], params));
      if (path === '/v1/refunds') {
        onlyKnown(params, ['payment_intent', 'amount', 'reason', METADATA]);
        const amount = params.amount === undefined ? null : Number(params.amount);
        const refund = refundOf(params.payment_intent, { amount, metadata: metadataOf(params, 'metadata') });
        told('refund.created', refund.id);
        return refund;
      }
    }
    if (method === 'GET') {
      if (one && !one[2]) {
        onlyKnown(params, []);
        const unknown = expand.find((each) => !EXPANDS.has(each));
        if (unknown) throw invalid('parameter_unknown', `This property cannot be expanded: ${unknown}`);
        return sessionShape(sessionOf(one[1]), expand);
      }
      if (path === '/v1/checkout/sessions') {
        onlyKnown(params, PAGED);
        const list = listOf(path, newestOf([...sessions.values()], params), params);
        list.data = list.data.map((session) => sessionShape(sessionOf(session.id)));
        return list;
      }
      if (path === '/v1/prices') {
        onlyKnown(params, ['lookup_keys[]', 'limit']);
        const whole = expand.includes('data.product');
        const found = prices.filter((price) => price.lookup_key === params['lookup_keys[]']);
        return listOf(path, structuredClone(found).map((price) => (whole ? price : { ...price, product: price.product.id })), params);
      }
      const lists = { '/v1/disputes': disputes, '/v1/radar/early_fraud_warnings': warnings, '/v1/refunds': refunds };
      if (Object.hasOwn(lists, path)) {
        onlyKnown(params, PAGED);
        return listOf(path, structuredClone(newestOf(lists[path], params)), params);
      }
    }
    throw new Refused(404, 'unknown_url', `Unrecognized request URL (${method}: ${path})`);
  }

  async function api(req, res, url) {
    let text = '';
    for await (const chunk of req) text += chunk;
    const sent = [...new URLSearchParams(req.method === 'GET' ? url.search : text)];
    const expand = sent.filter(([name]) => name.startsWith('expand[')).map(([, value]) => value);
    const params = Object.fromEntries(sent.filter(([name]) => !name.startsWith('expand[')));
    const query = req.method === 'GET' ? decodeURIComponent(url.search) : '';
    fake.calls.push({ method: req.method, path: url.pathname, query, params, headers: req.headers });

    const reply = () => {
      let status = 200;
      let body;
      try {
        const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
        if (!given || (key !== null && given !== key)) throw new Refused(401, 'api_key_invalid', 'Invalid API Key provided');
        if (req.headers['stripe-version'] !== VERSION) throw invalid('version', `The stand-in speaks ${VERSION}`);
        if (req.headers['idempotency-key'] !== undefined) throw invalid('parameter_unknown', 'Idempotency-Key is not allowed here');
        body = answer(req.method, url.pathname, params, expand);
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        status = error.status;
        body = { error: { type: 'invalid_request_error', code: error.code, message: error.message } };
      }
      // Done, and nothing of it gets back.
      if (fake.mood === 'lost') res.destroy();
      else json(res, status, body);
    };

    if (fake.mood === 'down') return json(res, 503, { error: { type: 'api_error', message: 'Something went wrong' } });
    if (fake.mood !== 'slow') return reply();
    const timer = setTimeout(reply, fake.delay);
    res.on('close', () => clearTimeout(timer));
    return undefined;
  }

  // The payment page. The address on it is shown and cannot be changed.
  function page(res, id, chosen) {
    let session;
    try {
      session = sessionOf(id);
    } catch {
      return refusal(res, 'Stripe', 'there is no such page');
    }
    if (session.status !== 'open') return refusal(res, 'Stripe', 'this page is closed');
    if (chosen === null) {
      const price = `$${(session.amount_total / 100).toFixed(2)}`;
      const email = session.customer_email ? `, receipt to ${session.customer_email}` : '';
      return choices(res, 'Stripe', {
        says: `${session.price.product.name}, ${price}${email}`,
        action: `${origin}/pay/${id}`,
        list: [['Pay', 'pay'], ['Pay later', 'later'], ['Cancel', 'cancel']].map(([label, what]) => ({ label, fields: { do: what } })),
      });
    }
    if (!['pay', 'later', 'cancel'].includes(chosen)) return refusal(res, 'Stripe', 'no such button');
    if (chosen !== 'cancel') finish(id, { later: chosen === 'later' });
    const to = chosen === 'cancel' ? session.cancel_url : session.success_url.replace('{CHECKOUT_SESSION_ID}', id);
    return res.writeHead(303, { location: to, 'cache-control': 'no-store' }).end();
  }

  async function handle(req, res) {
    const url = new URL(req.url, origin);
    const payment = /^\/pay\/([^/]+)$/.exec(url.pathname);
    if (req.method === 'GET' && payment) return page(res, payment[1], url.searchParams.get('do'));
    if (url.pathname.startsWith('/v1/')) return api(req, res, url).catch(() => res.destroy());
    return json(res, 404, { error: { type: 'invalid_request_error' } });
  }

  // What a message of this kind is about. `id` is the object's own, or the checkout's, whose newest one is meant.
  function objectOf(type, id) {
    const lists = [['refund.', refunds], ['charge.dispute.', disputes], ['radar.early_fraud_warning.', warnings]];
    const list = lists.find(([start]) => type.startsWith(start))?.[1];
    if (list) {
      const payment = sessions.get(id)?.payment_intent;
      return list.find((each) => each.id === id) ?? (payment ? ofPayment(list, payment)[0] : undefined) ?? { id };
    }
    return sessions.has(id) ? sessionShape(sessionOf(id)) : { id };
  }

  async function post(body) {
    const at = seconds();
    const v1 = createHmac('sha256', secret).update(`${at}.${body}`).digest('hex');
    try {
      const response = await fetch(hook, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8', 'stripe-signature': `t=${at},v1=${v1}` },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      await response.arrayBuffer();
      return response.status;
    } catch {
      return null; // nobody there
    }
  }

  // A message as it was when the thing happened, `times` times, `after` so many milliseconds.
  function send(type, id, { times = 1, after = 0 } = {}) {
    if (!hook) return Promise.resolve([]);
    const body = JSON.stringify({
      id: newId('evt'), object: 'event', api_version: VERSION, created: seconds(), livemode: false, type,
      data: { object: structuredClone(objectOf(type, id)) },
    });
    const all = async () => {
      const statuses = [];
      for (let i = 0; i < times; i += 1) statuses.push(await post(body));
      return statuses;
    };
    if (!after) return all();
    return new Promise((resolve) => {
      const held = { timer: null, drop: () => resolve([]) };
      held.timer = setTimeout(() => {
        waiting.delete(held);
        resolve(all());
      }, after);
      waiting.add(held);
    });
  }

  const told = (type, id) => {
    if (fake.auto) send(type, id);
  };

  const fake = {
    origin,
    prices,
    calls: [],
    mood: 'ok',
    delay: 10_000,
    country: 'US',
    refundStatus: 'succeeded',
    fixedWhenDone: false,
    buyerEmail: 'buyer@example.com',
    auto: false,
    handle,
    send,

    /** A checkout as it stands, without anything expanded. */
    session: (id) => sessionShape(sessionOf(id)),
    count: () => sessions.size,
    refunds: (id) => structuredClone(ofPayment(refunds, paymentOf(id))),
    disputes: (id) => structuredClone(ofPayment(disputes, paymentOf(id))),

    pay: (id, options) => sessionShape(finish(id, options)),
    payLater: (id, options) => sessionShape(finish(id, { ...options, later: true })),
    succeed: (id) => settle(id, true),
    fail: (id) => settle(id, false),
    expire: (id) => sessionShape(expire(id)),

    /** A paid checkout that somebody else made, with no mark of a title. Gives its id. */
    tip() {
      const [price] = prices;
      const { id } = create({
        mode: 'payment', 'managed_payments[enabled]': 'true', 'line_items[0][price]': price.id,
        'line_items[0][quantity]': '1', success_url: origin,
      });
      finish(id);
      return id;
    },

    /** A refund made at Stripe itself, of a part or of what is left. */
    refund(id, { amount, status, by } = {}) {
      const refund = refundOf(paymentOf(id), { amount, status, metadata: by ? { by } : {} });
      told('refund.created', refund.id);
      return structuredClone(refund);
    },

    /** The newest refund of the checkout, or the one named, fails. */
    refundFails(id) {
      const refund = refunds.find((each) => each.id === id) ?? ofPayment(refunds, paymentOf(id))[0];
      refund.status = 'failed';
      told('refund.failed', refund.id);
    },

    /** A dispute of the checkout's payment, one more each time; given a dispute's id, its status changes. */
    dispute(id, status) {
      let dispute = disputes.find((each) => each.id === id);
      const old = Boolean(dispute);
      if (old) dispute.status = status;
      else {
        const charge = chargeOf(paymentOf(id));
        dispute = {
          id: newId('dp'), object: 'dispute', amount: charge.amount, currency: charge.currency, charge: charge.id,
          payment_intent: charge.payment_intent, created: seconds(), status, reason: 'fraudulent',
        };
        disputes.push(dispute);
      }
      told(`charge.dispute.${old ? 'updated' : 'created'}`, dispute.id);
      return structuredClone(dispute);
    },

    warn(id) {
      const charge = chargeOf(paymentOf(id));
      const warning = {
        id: newId('issfr'), object: 'radar.early_fraud_warning', actionable: true, charge: charge.id,
        payment_intent: charge.payment_intent, created: seconds(), fraud_type: 'made_with_stolen_card',
      };
      warnings.push(warning);
      told('radar.early_fraud_warning.created', warning.id);
      return structuredClone(warning);
    },

    /** Drops the messages that are still to be sent. */
    close() {
      for (const held of waiting) {
        clearTimeout(held.timer);
        held.drop();
      }
      waiting.clear();
    },
  };
  return fake;
}
