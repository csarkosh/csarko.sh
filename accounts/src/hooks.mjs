/**
 * hooks.mjs: Stripe's messages. A message only says which checkout to read again: its amounts and states
 * are never used. An answer other than 200 has Stripe send the message again.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { Refusal } from './http.mjs';
import { logged } from './log.mjs';
import { StripeError } from './stripe.mjs';

const MAX_MESSAGE_BYTES = 262_144;
const TOLERANCE_SECONDS = 5 * 60;

// Their object is the checkout itself.
const OF_CHECKOUT = new Set([
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'checkout.session.expired',
]);
// Their object names a payment, and the checkout is found by it.
const OF_PAYMENT = new Set([
  'refund.created', 'refund.updated', 'refund.failed', 'charge.dispute.created', 'charge.dispute.updated',
  'charge.dispute.closed', 'radar.early_fraud_warning.created', 'radar.early_fraud_warning.updated',
]);

/** Whether `header` signs the bytes of `rawBody` with `secret`, at a time near `now` (milliseconds). */
export function signed(rawBody, header, secret, now) {
  const fields = String(header ?? '').split(',').map((field) => field.split('='));
  const at = fields.find(([name]) => name === 't')?.[1];
  if (!/^\d+$/.test(at ?? '') || Math.abs(Math.floor(now / 1000) - Number(at)) > TOLERANCE_SECONDS) return false;
  const wanted = createHmac('sha256', secret).update(`${at}.`).update(rawBody).digest();
  // Every signature is compared, also after one has fitted: there are two while a secret is changed.
  const fitting = fields.filter(([name, value]) => name === 'v1' && /^[0-9a-f]{64}$/.test(value)
    && timingSafeEqual(Buffer.from(value, 'hex'), wanted));
  return fitting.length > 0;
}

function messageIn(bytes) {
  let message = null;
  try {
    message = JSON.parse(bytes.toString('utf8'));
  } catch {
    // Refused below.
  }
  if (typeof message !== 'object' || message === null || Array.isArray(message)) throw new Refusal(400, 'bad-request');
  return message;
}

/** `stripe` and `secret` are null on a copy without Stripe's keys. */
export function createHooks({ orders, stripe, secret, log, now = Date.now }) {
  async function checkoutOf(type, object) {
    if (OF_CHECKOUT.has(type)) return object?.id;
    const payment = object?.payment_intent;
    return typeof payment === 'string' ? stripe.byPayment(payment) : null;
  }

  async function receive({ raw, headers }, about) {
    if (!stripe || !secret) throw new Refusal(503, 'off');
    if (!signed(raw, headers['stripe-signature'], secret, now())) throw new Refusal(400, 'bad-signature');
    const { type, data } = messageIn(raw);
    if (OF_CHECKOUT.has(type) || OF_PAYMENT.has(type)) {
      about.type = type;
      try {
        const id = await checkoutOf(type, data?.object);
        if (id) await orders.settle(id, { strict: true });
      } catch (error) {
        if (!(error instanceof StripeError)) throw error;
        throw new Refusal(500, 'trouble');
      }
    }
    return { body: { ok: true } };
  }

  return {
    routes: [{
      method: 'POST', path: '/hooks/stripe', who: 'provider', maxBytes: MAX_MESSAGE_BYTES,
      run: logged(log, 'hook', receive),
    }],
  };
}
