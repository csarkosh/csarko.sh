/**
 * words.mjs: what the script for titles says, in English. The build puts the words of each language into its
 * copy of the script, so a title downloads one language only. A name here is the `__NAME__` of script/account.js.
 */

export const SCRIPT_WORDS = {
  FAILED: "That didn't work. Try again in a moment.",
  ASK: 'Sign out in your profile.',
  SIGN_IN: 'Sign in',
  YOUR_ACCOUNT: 'Your account',
  ACCOUNT: 'Account',
  SIGN_OUT: 'Sign out',
  VIEW_PROFILE: 'View profile',
  SIGNED_IN: "You're signed in.",
  SIGNED_OUT: "You're not signed in.",
  // The % is the words of the button: Sign in, or View profile.
  AWAY: '%, opens in a new tab',
};

/** What script/window.js says of its own, beside the words of the button that opened it. */
export const WINDOW_WORDS = {
  CLOSE: 'Close',
  WAIT: 'One moment.',
  SLOW: 'This is taking too long.',
  WHOLE: 'Open it in a new tab',
};

/** What script/pad.js says: a press of a controller opens no new tab. */
export const PAD_WORDS = {
  NEEDS: 'Your browser needs a click, a tap or a key for this.',
};
