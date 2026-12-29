/**
 * limits.mjs: how much can be paid without Google, how many codes are sent, and how many payment pages an
 * account that pays with Google may open. The design's section 15 says what each one stops. Cyrus changes a
 * number with: node accounts/tools/switch.mjs <copy> limit <name> <number>
 */

export const LIMITS = Object.freeze({
  // One internet connection.
  'pages-hour': 10, 'pages-day': 30, 'sales-day': 5, 'sales-day-lowered': 2, 'refunds-day': 3,
  // Everybody together.
  'all-pages-hour': 200, 'all-pages-alert': 30, 'all-sales-day': 50, 'all-sales-alert': 10, 'all-sales-lowered': 10, 'all-refunds-alert': 15,
  // Fraud warnings and disputes: more than `trouble` in `trouble-days`, and more than one in `trouble-share` sales.
  'trouble': 2, 'trouble-days': 30, 'trouble-share': 100,
  // Code mails, and the requests for them.
  'mails-minute': 1, 'mails-hour': 3, 'mails-day': 5, 'mails-purchase': 10, 'asks-hour': 20, 'asks-day': 50, 'all-mails-day': 1000, 'all-mails-alert': 100,
  // Signed in with Google, for that same account.
  'account-pages-hour': 10, 'account-pages-day': 30,
});
