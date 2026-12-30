/**
 * standin.js: a fake of the account script, so that a title can be built and tested before the real
 * one exists. It sends nothing anywhere and imports nothing, so a title can copy it or load it on its
 * own. localStorage steers it: cs.fake, cs.fake.started, cs.fake.us and cs.fake.buy (see CONTRACT.md).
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

function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is refused: this pass still knows, but the next open() cannot remember it.
  }
}

function passFor(state) {
  const url = (name) => (pass.started ? new URL(`paid/${name}`, document.baseURI).href : null);

  const failed = (name, status, why) => Object.assign(new Error(`paid/${name}: ${why}`), { status });

  // The whole file, as the real pass gives it. A failure has the status 0, as online, and says why in its message.
  async function ask(name, progress) {
    // The title's own mistake is not a file that did not come.
    const tell = (bytes) => {
      try {
        progress?.(bytes);
      } catch {
        // As the real pass, which says nothing of it.
      }
    };
    let response;
    const parts = [];
    try {
      response = await fetch(url(name));
      let total = 0;
      for (const reader = response.ok && response.body.getReader(); reader;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        total += value.length;
        tell(total);
      }
    } catch (error) {
      throw failed(name, 0, error.message);
    }
    if (!response.ok) throw failed(name, 0, response.status);
    return new Response(new Blob(parts), { headers: response.headers });
  }

  const pass = {
    state,
    started: state === 'owned' && stored('cs.fake.started') === '1',
    url,
    // The person goes into the paid part now. cs.fake may say something else by then, as the service may.
    async start() {
      // What was opened as not owned has nothing to start.
      if (state !== 'owned') return 'not-owned';
      if (pass.started) return pass.state;
      // Where storage is refused, the pass goes on knowing what it knew.
      let now = pass.state;
      try {
        now = localStorage.getItem('cs.fake');
      } catch {}
      pass.state = STATES.includes(now) ? now : 'not-owned';
      pass.started = pass.state === 'owned';
      if (pass.started) store('cs.fake.started', '1');
      return pass.state;
    },
    async fetch(name, { progress } = {}) {
      if (pass.state !== 'owned') throw failed(name, 0, `the pass is ${pass.state}`);
      if (!pass.started) throw failed(name, 0, 'pass.start() comes first');
      return ask(name, progress).catch(() => {
        try {
          progress?.(0);
        } catch {
          // The same.
        }
        return ask(name, progress);
      });
    },
  };
  return pass;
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
  return stored('cs.fake.us') === '0' ? 'US$2.99' : '$2.99';
}

function ownedSoon(changed, anew) {
  const answer = stored('cs.fake.buy');
  if (answer === 'blocked' || answer === 'here') return answer;
  setTimeout(() => {
    store('cs.fake', 'owned');
    if (anew) store('cs.fake.started', null);
    changed?.(passFor('owned'));
  }, 2000);
  return 'tab';
}

export function buy(title, { changed } = {}) {
  return ownedSoon(changed, true);
}

// The fake person who signs in turns out to own the title, and may have started it on another device. The real
// script signs them in in a window over the title, and answers "panel".
export function signIn(title, { changed } = {}) {
  const went = ownedSoon(changed, false);
  return went === 'tab' ? 'panel' : went;
}
