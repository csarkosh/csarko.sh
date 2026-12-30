// The account's mark in the bar, drawn by the account site's own script (accounts/CONTRACT.md). The page is
// whole without it: where the script does not come, the mark's place stays empty and nothing is said.
const slot = document.getElementById('mark');

// The cards of titles that are sold, where the page has any: each shows its price as this browser is shown it, and
// an owned one says in its place what the page holds for that. No words are written here, so that the page has
// them all in its own language.
async function cards(account) {
  const paid = [...document.querySelectorAll('li[data-paid]')];
  if (!paid.length) return;
  const lines = new Map();
  for (const card of paid) {
    const amount = card.querySelector('.price .amount');
    const price = account.price(card.dataset.paid);
    if (price && amount) amount.textContent = price;
    lines.set(card, [...card.querySelector('.price').childNodes]);
  }
  let asked = 0;
  const draw = async () => {
    const turn = ++asked;
    const owned = await account.owned();
    if (turn !== asked) return;
    for (const card of paid) {
      const line = card.querySelector('.price');
      if (!owned.includes(card.dataset.paid)) line.replaceChildren(...lines.get(card));
      else line.replaceChildren(document.getElementById('yours').content.cloneNode(true));
    }
  };
  // A sign-out or a sign-in, from the mark or in another tab, tells this page nothing but what its cookies say.
  let seen = document.cookie;
  setInterval(() => {
    if (document.cookie === seen) return;
    seen = document.cookie;
    draw().catch(() => {});
  }, 1000);
  await draw();
}

import('__ACCOUNT_JS__').then((account) => {
  account.mark(slot.dataset.title, slot);
  return cards(account);
}).catch(() => {});

// The dancer in the logo comes once somebody points at it. Where he does not, the next press asks again.
const logo = document.querySelector('.app-name');
let dance = null;
const fetched = () => (dance ??= import('./dance/show.js').catch(() => { dance = null; }));
logo.addEventListener('pointerenter', fetched);
logo.addEventListener('focus', fetched);
logo.addEventListener('click', () => fetched().then((show) => show?.press(logo)));
