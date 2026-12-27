// The account's mark in the bar, drawn by the account site's own script (accounts/CONTRACT.md). The page is
// whole without it: where the script does not come, the mark's place stays empty and nothing is said.
const slot = document.getElementById('mark');
import('__ACCOUNT_JS__').then((account) => account.mark(slot.dataset.title, slot)).catch(() => {});

// The dancer in the logo comes once somebody points at it. Where he does not, the next press asks again.
const logo = document.querySelector('.app-name');
let dance = null;
const fetched = () => (dance ??= import('./dance/show.js').catch(() => { dance = null; }));
logo.addEventListener('pointerenter', fetched);
logo.addEventListener('focus', fetched);
logo.addEventListener('click', () => fetched().then((show) => show?.press(logo)));
