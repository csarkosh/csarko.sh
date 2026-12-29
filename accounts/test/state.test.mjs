// What Stripe's answer about a checkout means: the rows of the design's table (section 8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOf } from '../src/state.mjs';

const T = 1_800_000_000; // Stripe counts in seconds
const at = (seconds) => new Date(seconds * 1000);

const refund = (status, amount = 299, { created = T + 100, by } = {}) => (
  { object: 'refund', status, amount, created, metadata: by ? { by } : {} }
);
const dispute = (status, created = T + 200) => ({ object: 'dispute', status, created });
const warning = (created) => ({ object: 'radar.early_fraud_warning', created });

// What `read` gives: a finished, paid checkout with its payment and charge expanded, unless told otherwise.
function answer({
  status = 'complete', payment = 'paid', intent = 'succeeded', refunds = [], disputes = [], warnings = [], session = {}, charge = {},
} = {}) {
  const paid = status === 'complete';
  return {
    session: {
      id: 'cs_test_1', status, payment_status: payment, amount_total: 299, currency: 'usd', created: T, url: null,
      metadata: { sale: 'noisefloor', account: 'xrpk-wgnb-nd9m-vywd' },
      customer_details: paid ? { email: 'dora@example.org', address: { country: 'US' } } : null,
      payment_intent: paid ? {
        id: 'pi_1', status: intent,
        latest_charge: {
          id: 'ch_1', amount: 299, created: T + 10, billing_details: { address: { country: 'US' } },
          refunds: { object: 'list', data: refunds, has_more: false }, ...charge,
        },
      } : null,
      ...session,
    },
    disputes,
    warnings,
  };
}
const read = (options) => stateOf(answer(options));
const gives = (options, state, fields = {}) => {
  const got = read(options);
  assert.equal(got.state, state);
  for (const [name, value] of Object.entries(fields)) assert.deepEqual(got[name], value, name);
};

test('paid is owned, with everything a row needs', () => {
  assert.deepEqual(read(), {
    title: 'noisefloor', account: 'xrpk-wgnb-nd9m-vywd', state: 'owned', lost: false, lostAt: null,
    disputedAt: null, warnedAt: null, refund: null, refundBy: null, amount: 299, currency: 'usd', shown: null,
    country: 'US', created: at(T), chargedAt: at(T + 10), refundedAt: null, payment: 'pi_1', url: null,
    made: { buyer: 0, service: 0, all: 0 },
  });
});

test('the refunds are counted by who asked for them, the failed ones included', () => {
  const refunds = [refund('failed', 299, { by: 'buyer' }), refund('canceled', 299, { by: 'service' }), refund('succeeded', 100), refund('pending', 199, { by: 'buyer' })];
  assert.deepEqual(read({ refunds }).made, { buyer: 2, service: 1, all: 4 });
});

test('complete, unpaid, payment processing is processing', () => {
  gives({ payment: 'unpaid', intent: 'processing' }, 'processing');
});

test('paid, refunds [done full] is refunded, refund done', () => {
  gives({ refunds: [refund('succeeded', 299, { by: 'buyer' })] }, 'refunded', { refund: 'done', refundBy: 'buyer', refundedAt: at(T + 100) });
});

test('paid, refunds [done part] is owned, part', () => {
  gives({ refunds: [refund('succeeded', 100)] }, 'owned', { refund: 'part', refundBy: null, refundedAt: null });
});

test('paid, refunds [failed full] is owned, failed', () => {
  for (const status of ['failed', 'canceled']) gives({ refunds: [refund(status)] }, 'owned', { refund: 'failed', refundedAt: null });
});

test('paid, refunds [pending full] is refunded, pending', () => {
  for (const status of ['pending', 'requires_action']) gives({ refunds: [refund(status)] }, 'refunded', { refund: 'pending' });
});

test('paid, refunds [done part, done rest] is refunded, done, and the newest refund says by whom', () => {
  const refunds = [refund('succeeded', 199, { created: T + 150, by: 'support' }), refund('succeeded', 100, { by: 'buyer' })];
  gives({ refunds }, 'refunded', { refund: 'done', refundBy: 'support', refundedAt: at(T + 150) });
  gives({ refunds: [...refunds].reverse() }, 'refunded', { refundBy: 'support', refundedAt: at(T + 150) });
});

test('paid, refunds [done part, pending rest] is refunded, pending', () => {
  gives({ refunds: [refund('pending', 199, { created: T + 150 }), refund('succeeded', 100)] }, 'refunded', { refund: 'pending' });
});

test('paid, refunds [done part, failed rest] is owned, failed', () => {
  gives({ refunds: [refund('failed', 199, { created: T + 150 }), refund('succeeded', 100)] }, 'owned', { refund: 'failed' });
});

test('a full refund after a failed one is done', () => {
  gives({ refunds: [refund('succeeded', 299, { created: T + 150 }), refund('failed')] }, 'refunded', { refund: 'done' });
});

test('paid, disputes [warning_needs_response], [won], [prevented] are owned', () => {
  for (const status of ['warning_needs_response', 'warning_under_review', 'warning_closed']) {
    gives({ disputes: [dispute(status)] }, 'owned', { disputedAt: null });
  }
  for (const status of ['won', 'prevented']) gives({ disputes: [dispute(status)] }, 'owned', { disputedAt: at(T + 200), lost: false });
});

test('[needs_response], [under_review], [appeal_under_review] are disputed, and so is a status not heard of', () => {
  for (const status of ['needs_response', 'under_review', 'appeal_under_review', 'something_new']) {
    gives({ disputes: [dispute(status)] }, 'disputed', { lost: false, lostAt: null });
  }
});

test('[lost] is disputed, lost, lostAt its created', () => {
  gives({ disputes: [dispute('lost', T + 300)] }, 'disputed', { lost: true, lostAt: at(T + 300), disputedAt: at(T + 300) });
  gives({ disputes: [dispute('lost', T + 300)], refunds: [refund('succeeded')] }, 'disputed', { refund: 'done' });
});

test('[won, needs_response] is disputed', () => {
  gives({ disputes: [dispute('needs_response', T + 400), dispute('won')] }, 'disputed', { disputedAt: at(T + 200) });
});

test('[won] with a full refund is refunded', () => {
  gives({ disputes: [dispute('won')], refunds: [refund('succeeded')] }, 'refunded');
});

test('disputedAt is the first dispute that is no question; warnedAt the first warning, which changes no state', () => {
  gives({ disputes: [dispute('needs_response', T + 500), dispute('warning_closed', T + 1), dispute('won', T + 300)] }, 'disputed', { disputedAt: at(T + 300) });
  gives({ warnings: [warning(T + 60), warning(T + 50)] }, 'owned', { warnedAt: at(T + 50), disputedAt: null });
});

test('status open is open-page with url', () => {
  gives({ status: 'open', payment: 'unpaid', session: { url: 'https://checkout.stripe.example/c/1' } }, 'open-page', {
    url: 'https://checkout.stripe.example/c/1', payment: null, chargedAt: null, country: null,
  });
});

test('expired is expired', () => {
  gives({ status: 'expired', payment: 'unpaid' }, 'expired', { url: null });
});

test('complete, unpaid, requires_payment_method is failed', () => {
  gives({ payment: 'unpaid', intent: 'requires_payment_method' }, 'failed');
  gives({ payment: 'unpaid', intent: 'canceled' }, 'failed');
});

test('a finished checkout that says anything but paid or unpaid opens nothing', () => {
  for (const payment of ['no_payment_required', 'something_new', undefined]) {
    gives({ session: { payment_status: payment } }, 'failed');
  }
});

test('no metadata.sale is title null', () => {
  gives({ session: { metadata: {} } }, 'owned', { title: null, account: null });
});

test('shown is the amount and currency the buyer saw, when Stripe sends them', () => {
  const presentment_details = { presentment_amount: 281, presentment_currency: 'eur' };
  gives({ session: { presentment_details } }, 'owned', { amount: 299, currency: 'usd', shown: { amount: 281, currency: 'eur' } });
});

test('the country is the billing country of the charge, else of the checkout, else none', () => {
  gives({ charge: { billing_details: { address: { country: 'DE' } } } }, 'owned', { country: 'DE' });
  gives({ charge: { billing_details: { address: null } } }, 'owned', { country: 'US' });
  gives({ charge: { billing_details: null }, session: { customer_details: null } }, 'owned', { country: null });
});
