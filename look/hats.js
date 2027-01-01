// The hat the logo wears on some days, drawn on 40 by 30.
const HATS = {
  santa: '<path d="M4 26C6 10 16 0 28 3c6 2 9 8 10 13l-5-2-2 12Z" fill="#d9463d"/><rect x="1" y="23" width="33" height="7" rx="3.5" fill="#fff"/><circle cx="38" cy="17" r="4" fill="#fff"/>',
};

/** Puts the day's hat, its own (days/) or its season's, on the page's logo, or takes the old one off. None on a day of remembrance. */
export function wear(m) {
  const logo = document.querySelector('.logo');
  if (!logo) return;
  logo.querySelector('.hat')?.remove();
  const hat = m.day?.hat?.(m) ?? HATS[m.hat];
  if (hat && !m.rest) logo.insertAdjacentHTML('beforeend', `<svg class="hat" viewBox="0 0 40 30" aria-hidden="true">${hat}</svg>`);
}
