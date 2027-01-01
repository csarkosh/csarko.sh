// The longest night: curtains of northern lights, folding slowly.
import { calm } from '../kit.js';

// [from and to across the sky, its foot above the horizon, how tall, strips, colours from foot to head].
const CURTAINS = [
  [0.46, 1.03, 0.27, 0.36, 56, '#7dffb4', '#3fc9b0', '#8a6ae0'],
  [0.02, 0.6, 0.44, 0.24, 40, '#6ff0bd', '#5aa6d8', '#9a6ad8'],
  [0.66, 0.99, 0.43, 0.2, 24, '#a8f0d0', '#a684e8', '#c070c8'],
];

// How low the light may hang at `x`: the tower and the screen stand in front of the sky.
function floor_(s, x, marks) {
  if (s.name === 'city') {
    const [cx, cy, u] = marks.crown;
    const off = Math.abs(x - cx) / u;
    const H = cy + 37 * u;
    return off < 0.7 ? H - 45 * u : off < 1.6 ? H - 37 * u : off < 2.9 ? H - 34 * u : off < 4.1 ? H - 29 * u : off < 5.3 ? H - 20 * u : s.h;
  }
  if (s.name === 'drivein') {
    const [, , sx, sy, sw] = marks.beam;
    return x > sx - 8 && x < sx + sw + 8 ? sy - 7 : s.h;
  }
  return s.h;
}

function live(s, marks) {
  const { ctx, w, h, H, t, dark, small, box } = s;
  const water = s.name === 'city' || s.name === 'harbor';
  CURTAINS.forEach(([from, to, up, tall, n, low, mid, high], k) => {
    if (!dark && k === 2) return;
    const g = ctx.createLinearGradient(0, 0, 0, -1);
    g.addColorStop(0, (dark ? low : '#2fae98') + '00');
    g.addColorStop(0.13, dark ? low : '#2fae98');
    g.addColorStop(0.48, dark ? mid : '#6f9fd8');
    g.addColorStop(1, (dark ? high : '#a48ad8') + '00');
    ctx.fillStyle = g;
    const a = small ? 0 : from;
    const b = small ? 1 : to;
    const step = (b - a) * w / n;
    // On a phone they hang between the words and the hills, the third one high up behind the words.
    const base = small ? H - h * (k === 2 ? 0.34 : 0.09 + k * 0.07) : H - h * up;
    const reach = h * (small ? tall * 0.62 : tall);
    const foot = (q) => base + Math.sin(q * 7 + t * 0.11 + k * 2) * h * 0.035 + Math.sin(q * 17 - t * 0.17 + k) * h * 0.012 - q * h * 0.05 * (k ? -1 : 1);
    for (let i = 0; i < n; i++) {
      const q = i / n;
      const x = a * w + i * step;
      const y = foot(q);
      const next = foot((i + 1) / n);
      // Brighter where the curtain is folded toward us, and finely rayed.
      const fold = 0.62 + 0.38 * Math.sin(q * 15 + t * 0.19 + k * 3 + Math.sin(q * 6 - t * 0.09) * 2);
      const ray = 0.8 + 0.2 * Math.sin(i * 2.4 + t * 0.5 + Math.sin(i * 0.9) * 3);
      const ends = Math.min(1, q * 5, (1 - q) * 5);
      const alpha = fold * ray * ends * (dark ? [0.66, 0.46, 0.4][k] : 0.46);
      const high_ = reach * (0.55 + 0.3 * Math.sin(i * 1.7 + k + t * 0.23) * Math.sin(i * 0.53 + 1) + 0.25 * fold);
      const limit = Math.min(floor_(s, x, marks), floor_(s, x + step, marks));
      const cut = Math.max(0, y - limit) / high_;
      if (cut < 0.9) {
        ctx.save();
        ctx.globalAlpha = alpha * calm(box, x, y - high_ * 0.25);
        ctx.transform(1, (next - y) / step, 0, high_, x, y);
        ctx.fillRect(0, -1, step + 0.3, 1 - cut);
        ctx.restore();
      }
      if (water && dark && i % 2 === 0) {
        ctx.save();
        ctx.globalAlpha = alpha * 0.28 * calm(box, x, H + 20);
        ctx.transform(1, 0, 0, -h * (0.04 + 0.05 * fold), x + Math.sin(i + t * 0.6) * 3, H + h * 0.014);
        ctx.fillRect(0, -1, step * 0.9, 1);
        ctx.restore();
      }
    }
  });
  ctx.globalAlpha = 1;
}

export default { live, sky: [['#08111f', '#122b39', '#496570'], ['#a4c2df', '#cbdcea', '#f0e4e6']], stars: 200, crown: () => ['#8fe8c0', '#b49cf0'] };
