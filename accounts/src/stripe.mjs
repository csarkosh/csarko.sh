/**
 * stripe.mjs: the calls to Stripe. What an answer means is state.mjs's.
 *
 * No call carries an Idempotency-Key: for a day Stripe would answer it with the old answer, a failed
 * one or a refund that later failed included.
 */

const VERSION = '2026-12-16.endive';
const PAGE_LIVES_SECONDS = 60 * 60;
const PRICE_KEPT_FOR = 10 * 60 * 1000;

// `why` is 'down' or 'refused'. `step`, `status` and `code` are for the log. Stripe's own message and
// the error of the connection are not kept: they can hold an address.
export class StripeError extends Error {
  constructor(why, { step, status = null, code = null } = {}) {
    super(`stripe ${why}: ${step}`);
    this.name = 'StripeError';
    this.why = why;
    this.step = step;
    this.status = status;
    this.code = code;
  }
}

/** The price at Stripe is not the one in the list of titles. `differs` names what is not. */
export class PriceDiffers extends Error {
  constructor(differs) {
    super(`the price at Stripe differs from the list: ${differs.join(', ')}`);
    this.name = 'PriceDiffers';
    this.differs = differs;
  }
}

function differencesOf(title, price) {
  if (!price) return ['missing'];
  const { product } = price;
  const taxCode = typeof product?.tax_code === 'string' ? product.tax_code : product?.tax_code?.id;
  return [
    price.unit_amount !== title.cents && 'amount',
    price.currency !== title.currency && 'currency',
    price.tax_behavior !== 'inclusive' && 'tax setting',
    taxCode !== title.taxCode && 'tax code',
    (price.active !== true || product?.active !== true) && 'active',
  ].filter(Boolean);
}

export function createStripe({ key, base = 'https://api.stripe.com', now = Date.now, timeout = 8000 }) {
  const prices = new Map(); // by lookup key: only a price that is as the list says

  async function call(step, method, path, params = [], signal = AbortSignal.timeout(timeout)) {
    const sent = new URLSearchParams(params).toString();
    let status;
    let answer;
    try {
      const response = await fetch(`${base}${path}${method === 'GET' && sent ? `?${sent}` : ''}`, {
        method,
        headers: {
          authorization: `Bearer ${key}`,
          'stripe-version': VERSION,
          ...(method === 'POST' && { 'content-type': 'application/x-www-form-urlencoded' }),
        },
        ...(method === 'POST' && { body: sent }),
        // The key is not sent on to another address.
        redirect: 'manual',
        signal,
      });
      status = response.status;
      answer = await response.json();
    } catch {
      // No answer, or one that cannot be read. A refusal is one all the same.
      if (status === undefined || status < 400) throw new StripeError('down', { step, status: status ?? null });
    }
    if (status >= 200 && status < 300) return answer;
    const word = answer?.error?.code ?? answer?.error?.type;
    const code = typeof word === 'string' && /^[a-z0-9_]{1,60}$/.test(word) ? word : null;
    // 409 and 429 ask for the call to be made again later.
    const refused = status >= 400 && status < 500 && status !== 409 && status !== 429;
    throw new StripeError(refused ? 'refused' : 'down', { step, status, code });
  }

  // An id can come from outside, and goes into a path only where it is one.
  function inPath(step, id) {
    if (typeof id === 'string' && /^[A-Za-z0-9_]+$/.test(id)) return id;
    throw new StripeError('refused', { step });
  }

  // A list from its first page to its last, handed on a page at a time.
  async function pages(step, path, params, signal, take) {
    let after = null;
    for (;;) {
      const list = await call(step, 'GET', path, [...params, ['limit', '100'], ...(after ? [['starting_after', after]] : [])], signal);
      await take(list.data);
      if (!list.has_more || !list.data.length) return;
      after = list.data.at(-1).id;
    }
  }

  async function all(step, path, params, signal) {
    const found = [];
    await pages(step, path, params, signal, (data) => found.push(...data));
    return found;
  }

  return {
    /** `title` and `copy` are the objects of titles.mjs and copies.mjs; `price` is what `price(title)` gave. */
    async createCheckout({ title, price, account, chapter, copy, email = null }) {
      const known = title.chapters.includes(chapter) ? `chapter=${chapter}` : null;
      const success = [`title=${title.id}`, known, 's={CHECKOUT_SESSION_ID}'].filter(Boolean).join('&');
      const cancel = [known, 'why=cancelled'].filter(Boolean).join('&');
      const { id, url } = await call('checkout', 'POST', '/v1/checkout/sessions', [
        ['mode', 'payment'],
        ['managed_payments[enabled]', 'true'],
        ['line_items[0][price]', price],
        ['line_items[0][quantity]', '1'],
        ['metadata[sale]', title.id],
        ...(account ? [['metadata[account]', account]] : []),
        ['payment_intent_data[metadata][sale]', title.id],
        ['success_url', `${copy.origin}/bought?${success}`],
        ['cancel_url', `${copy.origin}/buy/${title.id}?${cancel}`],
        ['expires_at', String(Math.floor(now() / 1000) + PAGE_LIVES_SECONDS)],
        ...(email ? [['customer_email', email]] : []),
      ]);
      return { id, url };
    },

    async price(title) {
      const kept = prices.get(title.lookup);
      if (kept && now() < kept.until) return kept.id;
      const { data } = await call('price', 'GET', '/v1/prices', [['lookup_keys[]', title.lookup], ['expand[]', 'data.product']]);
      const price = data.find((each) => each.lookup_key === title.lookup);
      const differs = differencesOf(title, price);
      if (differs.length) {
        prices.delete(title.lookup);
        throw new PriceDiffers(differs);
      }
      prices.set(title.lookup, { id: price.id, until: now() + PRICE_KEPT_FOR });
      return price.id;
    },

    /** `timeout` is for everything this asks, together. */
    async read(id, { timeout: within = timeout } = {}) {
      const signal = AbortSignal.timeout(within);
      const session = await call('read', 'GET', `/v1/checkout/sessions/${inPath('read', id)}`, [
        ['expand[]', 'payment_intent.latest_charge.refunds'],
        ['expand[]', 'line_items'],
      ], signal);
      const intent = session.payment_intent;
      if (!intent) return { session, disputes: [], warnings: [] };
      const of = [['payment_intent', intent.id]];
      const charge = intent.latest_charge;
      if (charge?.refunds?.has_more) {
        charge.refunds = { ...charge.refunds, data: await all('refunds', '/v1/refunds', of, signal), has_more: false };
      }
      const [disputes, warnings] = await Promise.all([
        all('disputes', '/v1/disputes', of, signal),
        all('warnings', '/v1/radar/early_fraud_warnings', of, signal),
      ]);
      return { session, disputes, warnings };
    },

    async byPayment(paymentId) {
      const { data } = await call('by-payment', 'GET', '/v1/checkout/sessions', [['payment_intent', paymentId], ['limit', '1']]);
      return data[0]?.id ?? null;
    },

    /** `fn` is given every checkout, newest first, and is waited for. */
    async each(fn) {
      await pages('each', '/v1/checkout/sessions', [], undefined, async (data) => {
        for (const session of data) await fn(session);
      });
    },

    /** A page that is not open is refused. */
    async expire(id) {
      await call('expire', 'POST', `/v1/checkout/sessions/${inPath('expire', id)}/expire`);
    },

    async refund(paymentId, { by }) {
      try {
        await call('refund', 'POST', '/v1/refunds', [['payment_intent', paymentId], ['metadata[by]', by]]);
      } catch (error) {
        if (error.code === 'charge_already_refunded') return 'already';
        if (error.code === 'charge_disputed') return 'disputed';
        throw error;
      }
      return 'done';
    },

    /** Writes the account number on the checkout, or takes it off with null. */
    async mark(id, account) {
      // An empty value is how Stripe is told to remove one.
      await call('mark', 'POST', `/v1/checkout/sessions/${inPath('mark', id)}`, [['metadata[account]', account ?? '']]);
    },
  };
}
