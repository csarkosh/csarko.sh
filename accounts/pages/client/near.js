/**
 * near.js: guesses that a mail domain is mistyped, and puts the question "Did you mean?" on the page. It asks only:
 * what was typed can always be kept.
 */

// The most used domains of mail.
const MUCH_USED = [
  'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'live.com', 'msn.com',
  'comcast.net', 'proton.me', 'protonmail.com', 'yahoo.co.uk', 'hotmail.co.uk', 'yahoo.fr', 'hotmail.fr',
  'gmx.de', 'web.de', 'mail.ru', 'yandex.ru', 'orange.fr',
];
// Real domains that are one slip away from a much used one.
const ALSO_RIGHT = ['mail.com', 'email.com', 'ymail.com', 'gmx.com', 'aim.com', 'mail.de', 'gmx.fr'];

// One letter too many, too few or other, or two that changed places.
function oneSlip(typed, meant) {
  let at = 0;
  while (at < typed.length && typed[at] === meant[at]) at += 1;
  const rest = (a, b) => typed.slice(at + a) === meant.slice(at + b);
  if (typed.length === meant.length + 1) return rest(1, 0);
  if (typed.length + 1 === meant.length) return rest(0, 1);
  if (typed.length !== meant.length || at === typed.length) return false;
  return rest(1, 1) || (typed[at] === meant[at + 1] && typed[at + 1] === meant[at] && rest(2, 2));
}

/** The address with the domain that was probably meant, or null. */
export function nearMiss(address) {
  const at = address.lastIndexOf('@');
  const domain = address.slice(at + 1).toLowerCase();
  if (at < 1 || address.indexOf('@') !== at || !domain || MUCH_USED.includes(domain) || ALSO_RIGHT.includes(domain)) return null;
  const meant = MUCH_USED.find((each) => oneSlip(domain, each));
  return meant ? `${address.slice(0, at + 1)}${meant}` : null;
}

/** Shows the question of the page for `typed`, with `meant` as the other answer. `at` gives a part of the page. */
export function question(at, typed, meant) {
  at('near-domain').textContent = meant.slice(meant.lastIndexOf('@') + 1);
  at('near-use').textContent = `Use ${meant}`;
  at('near-keep').textContent = `Keep ${typed}`;
  at('near').hidden = false;
  // It stands above the button that was pressed, which can be off the screen by now.
  at('near').scrollIntoView({ block: 'nearest' });
  at('near-use').focus({ preventScroll: true });
}
