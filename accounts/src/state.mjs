/**
 * state.mjs: what Stripe's answer about a checkout means. The table is in section 8 of the design.
 */

// Stripe counts in seconds; rows hold dates.
const date = (seconds) => (typeof seconds === 'number' ? new Date(seconds * 1000) : null);
const earliest = (list) => (list.length ? date(Math.min(...list.map((each) => each.created))) : null);

const QUESTION = /^warning_/; // the bank only asks about the payment
const LEAVES_OPEN = new Set(['won', 'prevented']);
const MONEY_GOES_BACK = new Set(['succeeded', 'pending', 'requires_action']);

// The refunds' own statuses decide, never the charge's totals: a refund can show as done and fail later.
function refundsOf(list, total) {
  // The newest first, as Stripe lists them.
  const refunds = [...list].sort((a, b) => b.created - a.created);
  // How many each asker has made, failed ones included, and how many there are in all.
  const made = Object.fromEntries(['buyer', 'service']
    .map((by) => [by, refunds.filter((each) => each.metadata?.by === by).length]));
  made.all = refunds.length;
  if (!refunds.length) return { full: false, refund: null, refundBy: null, refundedAt: null, made };
  const counted = refunds.filter((each) => MONEY_GOES_BACK.has(each.status));
  const full = counted.reduce((sum, each) => sum + each.amount, 0) >= total;
  let refund;
  if (full) refund = counted.every((each) => each.status === 'succeeded') ? 'done' : 'pending';
  else refund = MONEY_GOES_BACK.has(refunds[0].status) ? 'part' : 'failed';
  return {
    full, refund, refundBy: refunds[0].metadata?.by ?? null, refundedAt: full ? date(counted[0].created) : null, made,
  };
}

function stateWithin(session, locked, full) {
  if (session.status === 'open') return 'open-page';
  if (session.status === 'expired') return 'expired';
  // Only 'paid' opens a title. Every price here is above zero, so no other word means that money came in.
  if (session.payment_status !== 'paid') {
    const onItsWay = session.payment_status === 'unpaid' && !['requires_payment_method', 'canceled'].includes(session.payment_intent?.status);
    return onItsWay ? 'processing' : 'failed';
  }
  if (locked) return 'disputed';
  return full ? 'refunded' : 'owned';
}

/** `session` comes with its payment intent, charge and refunds expanded, as `read` asks for it. */
export function stateOf({ session, disputes, warnings }) {
  const intent = session.payment_intent ?? null;
  const charge = intent?.latest_charge ?? null;
  const { full, ...refunded } = refundsOf(charge?.refunds?.data ?? [], charge?.amount ?? session.amount_total);
  const real = disputes.filter((each) => !QUESTION.test(each.status));
  const lost = real.filter((each) => each.status === 'lost');
  const state = stateWithin(session, real.some((each) => !LEAVES_OPEN.has(each.status)), full);
  const seen = session.presentment_details ?? intent?.presentment_details;
  return {
    title: session.metadata?.sale || null,
    account: session.metadata?.account || null,
    state,
    lost: lost.length > 0,
    lostAt: earliest(lost),
    disputedAt: earliest(real),
    warnedAt: earliest(warnings),
    ...refunded,
    amount: session.amount_total,
    currency: session.currency,
    shown: seen ? { amount: seen.presentment_amount, currency: seen.presentment_currency } : null,
    country: charge?.billing_details?.address?.country ?? session.customer_details?.address?.country ?? null,
    created: date(session.created),
    chargedAt: date(charge?.created),
    payment: intent?.id ?? null,
    url: state === 'open-page' ? session.url : null,
  };
}
