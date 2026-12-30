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

// Where he dances, in the page's own pixels: on the baseline of the heading as if he were one more letter, or
// on top of the word where a narrow window has no room beside it. The dances were made for a logo at most some
// three and a half of his heights away, so beside a long way from the logo he has to be tall.
function stage(button, ctx) {
  const { scrollX, scrollY } = window;
  const heading = document.querySelector('h1');
  const range = document.createRange();
  range.selectNodeContents(heading);
  const word = range.getBoundingClientRect();
  // Part by part: the computed `font` is empty where the page sets the shape of its numbers.
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(heading);
  ctx.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  const letters = ctx.measureText('H');
  const em = parseFloat(fontSize);
  const width = document.documentElement.clientWidth;
  const bar = button.closest('header');
  const { top: roof, bottom: sky } = bar.getBoundingClientRect();
  const beside = word.right + 0.1 * em;
  // Beside the links of the bar he has its height too (it scrolls with the page). Under them his floor is low enough for him to stand.
  const links = Math.max(0, ...[...bar.querySelectorAll('a')].map((a) => a.getBoundingClientRect().right));
  const over = beside > links ? roof : sky;
  let floor = Math.max(word.bottom - letters.fontBoundingBoxDescent, sky + 1.12 * LEAST + 4);
  const size = (room, wide = Infinity) => Math.min(MOST, (room - 4) / 1.12, wide / (2 * BOX.half));
  let high = size(floor - over, width - beside);
  let x = beside + BOX.half * high;
  if (high < LEAST) {
    floor = word.bottom - letters.fontBoundingBoxDescent - letters.actualBoundingBoxAscent - 2;
    high = Math.max(LEAST, size(floor - sky));
    x = Math.max(BOX.half * high, Math.min(width - BOX.half * high, (word.left + word.right) / 2));
  }
  const box = button.getBoundingClientRect();
  const logo = { x: box.left + box.width / 2, y: box.top + box.height / 2, half: button.firstElementChild.offsetWidth / 2 };
  const left = Math.max(-scrollX, Math.min(logo.x, x) - 0.95 * high);
  const top = Math.max(-scrollY, logo.y - 0.6 * high);
  return {
    // The canvas: from the logo to the far side of his floor, and never wider than the page.
    left: left + scrollX, top: top + scrollY,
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
  canvas.style.cssText = 'position: absolute; z-index: 5; pointer-events: none; color: var(--dancer)';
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
  let before = null;
  let way = [0, 0];

  function end() {
    canvas.remove();
    picture.removeAttribute('style');
    show = null;
  }

  function draw() {
    const { left, top, width, height, view, logo, way: there } = stage(button, ctx);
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
