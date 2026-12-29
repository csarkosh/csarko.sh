// The hat the logo wears on some days, drawn on 40 by 30.
const HATS = {
  santa: '<path d="M4 26C6 10 16 0 28 3c6 2 9 8 10 13l-5-2-2 12Z" fill="#d9463d"/><rect x="1" y="23" width="33" height="7" rx="3.5" fill="#fff"/><circle cx="38" cy="17" r="4" fill="#fff"/>',
  party: '<path d="M8 28 19 0l11 28Z" fill="#f7c548"/><path d="m13 16 9-7m-12 15 17-12" stroke="#c2513f" stroke-width="3"/><circle cx="19" cy="1" r="4" fill="#c2513f"/>',
  top: '<path d="M9 4h20v20H9Z" fill="#2f8a4c"/><path d="M9 17h20v5H9Z" fill="#143d22"/><rect x="2" y="23" width="34" height="5" rx="2" fill="#2f8a4c"/><path d="M16 16h7v7h-7Z" fill="none" stroke="#f7c548" stroke-width="2.4"/>',
  sam: '<path d="M9 0h20v24H9Z" fill="#fff"/><path d="M12 0h4v18h-4Zm8 0h4v18h-4Zm7 0h2v18h-2Z" fill="#d9463d"/><path d="M9 16h20v7H9Z" fill="#27488f"/><rect x="2" y="23" width="34" height="5" rx="2" fill="#27488f"/>',
  witch: '<path d="M8 26C15 18 16 6 27 0c-3 5 0 8 1 13l4 13Z" fill="#4b2c60"/><path d="m11 21 19 0 1 4H8Z" fill="#ff8a1f"/><ellipse cx="20" cy="27" rx="19" ry="4" fill="#4b2c60"/>',
};

/** Puts the day's hat on the page's logo, or takes the old one off. None on a day of remembrance. */
export function wear(m) {
  const logo = document.querySelector('.logo');
  if (!logo) return;
  logo.querySelector('.hat')?.remove();
  if (m.hat && !m.rest) logo.insertAdjacentHTML('beforeend', `<svg class="hat" viewBox="0 0 40 30" aria-hidden="true">${HATS[m.hat]}</svg>`);
}
