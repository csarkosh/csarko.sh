/**
 * text.mjs: the words of the two mails: the one with a code, and the one that confirms a refund. Both are
 * plain text.
 */

const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

// How many places Stripe's smallest unit has, where it is not two.
const PLACES = Object.fromEntries([
  ...['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']
    .map((currency) => [currency, 0]),
  ...['bhd', 'jod', 'kwd', 'omr', 'tnd'].map((currency) => [currency, 3]),
]);

// As the pages write it: a price in US dollars reads "US$" outside the US, and where the country is missing.
function money({ amount, currency }, country) {
  const places = PLACES[currency.toLowerCase()] ?? 2;
  const text = new Intl.NumberFormat('en-US', {
    style: 'currency', currency, minimumFractionDigits: places, maximumFractionDigits: places,
  }).format(amount / 10 ** places);
  return currency.toLowerCase() === 'usd' && country !== 'US' ? `US${text}` : text;
}

export function codeMail(code) {
  return {
    subject: `${code} is your csarko.sh code`,
    text: [
      code,
      '',
      'Type it on the csarko.sh page that asked for it. It works there for ten minutes.',
      '',
      'Nobody from csarko.sh, support included, will ever ask you for this code.',
      'If you did not ask for it, you can ignore this mail.',
    ].join('\n'),
  };
}

// `paid` is Stripe's { amount, currency }, in its smallest unit, and `country` the payment's billing country.
// The two moments are read in UTC.
export function refundMail({ name, paid, country, paidAt, withdrawnAt }) {
  const sent = new Date(withdrawnAt);
  return {
    subject: `Your refund for ${name}`,
    text: [
      'You cancelled this purchase on csarko.sh:',
      '',
      `${name}, ${money(paid, country)}, paid on ${DAY.format(new Date(paidAt))}`,
      `Sent with the button "Confirm cancellation and refund" on ${DAY.format(sent)} at ${sent.toISOString().slice(11, 16)} UTC`,
      '',
      'The whole price goes back to the card or account you paid with. Link emails you the refund notice. When you see',
      'the money there depends on your bank. The title is locked again, unless another payment for it is still there.',
      '',
      'If this was not you, or something is not right, answer this email.',
    ].join('\n'),
  };
}
