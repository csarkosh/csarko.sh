/**
 * standin.js: a fake of the account script, so that a title can be built and tested before the real
 * one exists. It sends nothing anywhere and imports nothing, so a title can copy it or load it on its
 * own. localStorage steers it: cs.fake, cs.fake.us and cs.fake.buy (see CONTRACT.md).
 */

const STATES = ['owned', 'not-owned', 'signed-out', 'down'];
const marked = new WeakMap();

function stored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function passFor(state) {
  const owned = state === 'owned';
  const url = (name) => (owned ? new URL(`paid/${name}`, document.baseURI).href : null);

  async function ask(name) {
    const response = await fetch(url(name));
    if (!response.ok) throw new Error(`paid/${name}: ${response.status}`);
    return response;
  }

  return {
    state,
    url,
    async fetch(name) {
      if (!owned) throw new Error(`paid/${name}: the pass is ${state}`);
      return ask(name).catch(() => ask(name));
    },
  };
}

export function mark(title, slot) {
  if (marked.get(slot)?.parentNode === slot) return;
  const circle = document.createElement('span');
  circle.style.cssText = 'display:block;box-sizing:border-box;width:28px;height:28px;margin:8px;border:2px solid currentColor;border-radius:50%';
  slot.append(circle);
  marked.set(slot, circle);
}

export function note(title, chapter) {}

export async function open(title) {
  const state = stored('cs.fake');
  return passFor(STATES.includes(state) ? state : 'not-owned');
}

export function price(title) {
  return stored('cs.fake.us') === '0' ? 'US$3.99' : '$3.99';
}

export function buy(title, { changed } = {}) {
  const answer = stored('cs.fake.buy');
  if (answer === 'blocked' || answer === 'here') return answer;
  setTimeout(() => {
    try {
      localStorage.setItem('cs.fake', 'owned');
    } catch {
      // Storage is refused: this pass is still owned, but the next open() cannot remember it.
    }
    changed?.(passFor('owned'));
  }, 2000);
  return 'tab';
}

// The fake person who signs in turns out to own the title.
export function signIn(title, options) {
  return buy(title, options);
}
