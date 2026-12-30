// The account's mark in the bar, drawn by the account site's own script (accounts/CONTRACT.md). The page is
// whole without it: where the script does not come, the mark's place stays empty and nothing is said.
const slot = document.getElementById('mark');
const ACCOUNT = '__ACCOUNT_JS__';

// The window over the page that signs in and shows the account is drawn by window.js, beside account.js. Which of the
// two is open follows the address, #signin or #account, so that a link to either opens it, a reload keeps it and Back
// closes it. #finish is where a sign-in with Google comes back to: it ends on the account, and leaves the address.
const WINDOWS = ['#signin', '#account'];
let account;
let overlay;
let shown = ''; // the hash of the window that is open
let left = false; // whether what the address says is to be followed once it has closed
let finish = false;

function follow() {
  if (location.hash === '#finish') {
    finish = true;
    history.replaceState(history.state, '', '#account');
  }
  const wanted = WINDOWS.includes(location.hash) ? location.hash : '';
  if (shown && wanted !== shown) {
    left = true;
    overlay.shut();
  }
  if (shown || !wanted) return;
  const gone = overlay?.show(slot.dataset.title, { view: wanted === '#account', finish },
    () => account.mark(slot.dataset.title, slot));
  if (!gone) return;
  shown = wanted;
  finish = false;
  gone.then(() => {
    shown = '';
    // Where it was closed in the window the address lets go of it, and else the address is followed.
    if (left || location.hash !== wanted) {
      left = false;
      follow();
    } else if (history.state?.window) history.back();
    else history.replaceState(history.state, '', location.pathname + location.search);
  });
}
// The browser may bring back a page that it kept with its window, which then closes itself (script/window.js): the
// address is as it was, so what it says is open opens anew.
addEventListener('pageshow', (event) => { left ||= event.persisted && Boolean(shown); });
addEventListener('hashchange', follow);
addEventListener('popstate', follow);
follow();

// The menu of the mark asks here first. What it opens has an entry of its own in the history.
function opens(view) {
  if (!overlay?.fits()) return false;
  history.replaceState({ under: true }, '');
  history.pushState({ window: true }, '', view ? '#account' : '#signin');
  follow();
  return true;
}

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

import(ACCOUNT).then((found) => {
  account = found;
  account.mark(slot.dataset.title, slot, { window: opens });
  import(new URL('window.js', ACCOUNT)).then((module) => {
    overlay = module;
    follow();
  }).catch(() => {});
  return cards(account);
}).catch(() => {});

// The dancer in the logo comes once somebody points at it. Where he does not, the next press asks again.
const logo = document.querySelector('.app-name');
let dance = null;
const fetched = () => (dance ??= import('./dance/show.js').catch(() => { dance = null; }));
logo.addEventListener('pointerenter', fetched);
logo.addEventListener('focus', fetched);
logo.addEventListener('click', () => fetched().then((show) => show?.press(logo)));
