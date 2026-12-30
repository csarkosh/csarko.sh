// The dancer on the page: he comes out of the bar's logo, dances beside the heading and goes back in. front.js
// fetches this module once somebody points at the logo. It keeps nothing and asks for nothing.
import { ACROSS, drawBody, drawShadow, drawTrail } from './figure.js';
import { BACK, BOX, DANCES, OUT, bodyAt, homeward, shuffled } from './moves.js';

const BEAT = 60 / 110;
const CLOSING = 0.3; // seconds the logo takes to settle once he is in
const STILL = 2; // seconds of a pose where the visitor wants no motion
const TRAIL = 0.01;
// His height in pixels: with less room than the least beside the word, he stands on it.
const [LEAST, MOST] = [52, 104];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const next = { out: shuffled(OUT), dance: shuffled(DANCES), back: shuffled(BACK) };
let show = null;
calm.addEventListener('change', () => { if (calm.matches) show?.end(); });

// The first heading of the page that stood whole below the bar, near enough to it for him to be seen beside it
// from the logo: where its word was when he came out, `since` being how far the page was scrolled then.
function wordThen(sky, since) {
  const moved = window.scrollY - since;
  for (const heading of document.querySelectorAll('.hero :is(h1, h2)')) {
    const range = document.createRange();
    range.selectNodeContents(heading);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    if (top + moved >= sky && bottom + moved <= sky + 3 * MOST) {
      return { heading, left, right, top: top + moved, bottom: bottom + moved };
    }
  }
  return null;
}

// Where he dances, in the window's own pixels, since the bar he comes out of stays at its top: on the baseline of
// a heading as if he were one more letter, or on top of the word where a narrow window has no room beside it, or
// under the bar beside the logo where no heading is in sight. The dances were made for a logo at most some three
// and a half of his heights away, so beside a long way from the logo he has to be tall.
function stage(button, ctx, since) {
  const width = document.documentElement.clientWidth;
  const bar = button.closest('header');
  const { top: roof, bottom: sky } = bar.getBoundingClientRect();
  const box = button.getBoundingClientRect();
  const logo = { x: box.left + box.width / 2, y: box.top + box.height / 2, half: button.firstElementChild.offsetWidth / 2 };
  const size = (room, wide = Infinity) => Math.min(MOST, (room - 4) / 1.12, wide / (2 * BOX.half));
  const word = wordThen(sky, since);
  let high = 64;
  let floor = sky + 4 + 1.12 * high;
  let x = logo.x + BOX.half * high;
  if (word) {
    // Part by part: the computed `font` is empty where the page sets the shape of its numbers.
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(word.heading);
    ctx.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    const letters = ctx.measureText('H');
    const beside = word.right + 0.1 * parseFloat(fontSize);
    // Beside the links of the bar he has its height too. Under them his floor is low enough for him to stand.
    const links = Math.max(0, ...[...bar.querySelectorAll('a')].map((a) => a.getBoundingClientRect().right));
    const over = beside > links ? roof : sky;
    floor = Math.max(word.bottom - letters.fontBoundingBoxDescent, sky + 1.12 * LEAST + 4);
    high = size(floor - over, width - beside);
    x = beside + BOX.half * high;
    if (high < LEAST) {
      floor = word.bottom - letters.fontBoundingBoxDescent - letters.actualBoundingBoxAscent - 2;
      high = Math.max(LEAST, size(floor - sky));
      x = Math.max(BOX.half * high, Math.min(width - BOX.half * high, (word.left + word.right) / 2));
    }
  }
  const left = Math.max(0, Math.min(logo.x, x) - 0.95 * high);
  const top = Math.max(0, logo.y - 0.6 * high);
  return {
    // The canvas: from the logo to the far side of his floor, and never wider than the page.
    left, top,
    width: Math.floor(Math.min(width, x + 0.95 * high) - left), height: Math.ceil(floor + 0.4 * high - top),
    view: { x: x - left, y: floor - top, size: high },
    logo: { x: logo.x - left, y: logo.y - top, half: logo.half },
    // From his floor to the logo's middle, in his height.
    way: [(logo.x - x) / high, (floor - logo.y) / high / ACROSS],
  };
}

// How flat the logo is, from 0: it ducks before he leaps out, and gives when he is back in.
function flat(act, t) {
  if (act.closes) return 0.34 * Math.exp(-12 * t) * Math.sin(26 * t);
  if (!act.opens) return 0;
  return t < 0.22 ? 0.26 * Math.sin(Math.PI * t / 0.22) : -0.22 * Math.exp(-9 * (t - 0.22)) * Math.sin(24 * (t - 0.22));
}

function begin(button, choose) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  // In front of the bar as of the page.
  canvas.style.cssText = 'position: fixed; z-index: 11; pointer-events: none; color: var(--dancer)';
  const ctx = canvas.getContext('2d');
  const look = getComputedStyle(canvas);
  const picture = button.firstElementChild;
  const act = (part, more) => ({ part, length: part.length, at: (t, way) => bodyAt(part, t, way), ...more });
  let unseen = null; // the dance he was sent home before
  const program = () => {
    const dance = unseen ?? choose.dance();
    unseen = null;
    return calm.matches
      ? [{ length: STILL, still: true, at: (t, way) => bodyAt(dance, dance.hold, way) }]
      : [act(choose.out(), { opens: true }), act(dance), act(choose.back(), { inward: true }), { length: CLOSING, closes: true }];
  };
  let acts = program();
  let t = 0;
  let again = false;
  let since = window.scrollY;
  let before = null;
  let way = [0, 0];

  function end() {
    canvas.remove();
    picture.removeAttribute('style');
    show = null;
  }

  function draw() {
    const { left, top, width, height, view, logo, way: there } = stage(button, ctx, since);
    way = there;
    const scale = window.devicePixelRatio || 1;
    const [wide, high] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
    Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const [now] = acts;
    const low = flat(now, t);
    const bob = now.opens || now.closes || now.inward || now.still ? 0 : 1.5 * Math.sin(Math.PI * t / BEAT) ** 2;
    picture.style.transformOrigin = '50% 100%';
    picture.style.transform = now.still ? '' : `translateY(${-bob}px) scale(${1 + low * 0.6}, ${1 - low})`;
    if (now.closes) return;
    ctx.strokeStyle = ctx.fillStyle = look.color;
    const body = now.at(t, way);
    drawShadow(ctx, body, view);
    if (!now.still) {
      const last = [body];
      while (last.length < 9 && t > last.length * TRAIL) last.push(now.at(t - last.length * TRAIL, way));
      drawTrail(ctx, last, TRAIL, view);
    }
    drawBody(ctx, body, view);
    if (now.opens || now.inward) {
      // What of him is still in the logo is not to be seen.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      const box = [logo.x - logo.half, logo.y - logo.half, 2 * logo.half, 2 * logo.half];
      if (ctx.roundRect) ctx.roundRect(...box, 9);
      else ctx.rect(...box);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function frame(time) {
    if (show?.frame !== frame) return;
    try {
      // A tab that was hidden goes on where it stopped.
      if (before !== null) t += Math.min(50, Math.max(0, time - before)) / 1000;
      before = time;
      while (acts.length > 0 && t >= acts[0].length) {
        t -= acts.shift().length;
        if (acts.length === 0 && again) {
          acts = program();
          since = window.scrollY;
          again = false;
        }
      }
      if (acts.length === 0) return end();
      draw();
      requestAnimationFrame(frame);
    } catch {
      end();
    }
    return undefined;
  }

  document.body.append(canvas);
  return {
    frame,
    end,
    press() {
      // Pressed again before the first frame.
      if (before === null) return;
      if (acts[0].still) {
        acts = program();
        since = window.scrollY;
        t = 0;
        return;
      }
      again = true;
      if (acts[0].inward || acts[0].closes) return;
      if (acts[0].opens) unseen = acts[1].part;
      acts = [{ ...homeward(acts[0].part, t, way), inward: true }, acts.at(-1)];
      t = 0;
    },
  };
}

/**
 * A press of the logo, `button`. While he is out it sends him home, and one more dance follows. `choose` gives
 * the parts of the next one, each by a function: `out`, `dance` and `back`.
 */
export function press(button, choose = next) {
  try {
    if (show) return show.press();
    show = begin(button, choose);
    requestAnimationFrame(show.frame);
  } catch {
    show?.end();
  }
  return undefined;
}
