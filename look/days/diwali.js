// Diwali: rows of clay lamps wherever something can hold them, and a rangoli on the ground.
import { calm, loop, nearY, poly, rng } from '../kit.js';

// A row of lamps from (x1, y1) to (x2, y2), each [x, y, size].
function row(out, x1, y1, x2, y2, gap, size) {
  const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / gap));
  for (let i = 0; i <= n; i++) out.push([x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n, size]);
}

// Its middle, its radius and how flat it lies, so that all of it is on the near ground.
function rangoliAt(s) {
  const { w, h, small } = s;
  const x = w * (small ? 0.3 : 0.2);
  const R = small ? w * 0.176 : h * 0.136;
  let top = 0;
  for (let i = -4; i <= 4; i++) top = Math.max(top, nearY(s, x + R * i / 4));
  top -= R * 0.24;
  const half = (h - top) / 2;
  return [x, top + half, R, Math.min(0.32, (half - 2) / (R * 1.05))];
}

// Where the lamps stand: on the shore, the pier, the porch, under the screen.
function places(s, marks) {
  const { w, h, H, x0, W, small, name } = s;
  const out = [];
  const size = small ? 5 : h * 0.0115;
  const from = small ? 0 : x0;
  const [rx, ry, R, flat] = rangoliAt(s);
  for (let x = small ? 10 : w * 0.06; x < w; x += size * 5.6) {
    if (Math.abs(x - rx) > R * 1.25) out.push([x, nearY(s, x) + 1, size]);
  }
  for (const [dx, dy] of [[1.18, 0], [1.42, 0.5]]) {
    for (const side of [-1, 1]) out.push([rx + side * dx * R, ry + dy * R * flat, size * 0.85]);
  }
  if (name === 'city') row(out, from + (small ? 0 : W * 0.03), H + 2, w, H + 2, size * 3.2, size * 0.48);
  if (name === 'harbor') {
    const [px, py, width] = marks.pier;
    row(out, px + 4, py, px + width, py, size * 3.4, size * 0.75);
    for (const q of marks.houses) row(out, q[0] + 3, H + 3, q[4] - 3, H + 3, size * 2.6, size * 0.5);
  }
  if (name === 'drivein') {
    const [, , sx, sy, sw, sh] = marks.beam;
    row(out, sx, sy + sh + 6, sx + sw, sy + sh + 6, size * 3.4, size * 0.8);
    row(out, sx, sy - 6, sx + sw, sy - 6, size * 5, size * 0.6);
  }
  if (name === 'cabin') {
    const [left, eaves, mx, top, right] = marks.houses[0];
    const base = H + h * 0.11;
    // The roof's edges, the sill and the porch.
    row(out, left, eaves, mx, top, size * 3.6, size * 0.65);
    row(out, mx + size * 3, top + (eaves - top) * size * 3 / (right - mx), right, eaves, size * 3.6, size * 0.65);
    row(out, left - size * 5, base + 2, right + size * 5, base + 2, size * 3.4, size);
  }
  return out;
}

// A shallow bowl of clay with its lip.
function bowl(ctx, x, y, k, dark) {
  ctx.fillStyle = dark ? '#8c4330' : '#9d4a33';
  ctx.beginPath();
  ctx.moveTo(x - k * 1.35, y - k * 0.7);
  ctx.quadraticCurveTo(x - k, y + k * 0.25, x, y + k * 0.25);
  ctx.quadraticCurveTo(x + k, y + k * 0.25, x + k * 1.2, y - k * 0.6);
  ctx.lineTo(x + k * 1.75, y - k * 0.95);
  ctx.lineTo(x + k * 0.9, y - k * 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e59a5a';
  ctx.fillRect(x - k * 1.3, y - k * 0.82, k * 2.5, Math.max(1, k * 0.18));
}

function petal(ctx, a, from, to, wide) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const m = (from + to) / 2;
  ctx.moveTo(c * from, s * from);
  ctx.quadraticCurveTo(c * m - s * wide, s * m + c * wide, c * to, s * to);
  ctx.quadraticCurveTo(c * m + s * wide, s * m - c * wide, c * from, s * from);
}

function ring(ctx, n, R, dotSize, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283;
    ctx.moveTo(Math.cos(a) * R + dotSize, Math.sin(a) * R);
    ctx.arc(Math.cos(a) * R, Math.sin(a) * R, dotSize, 0, 7);
  }
  ctx.fill();
}

function rangoli(s) {
  const { ctx, dark } = s;
  const [x, y, R, flat] = rangoliAt(s);
  // The near ground swells a little under it, from shoulder to shoulder.
  const crest = y - R * flat * 1.05 - 2;
  ctx.fillStyle = s.ground;
  ctx.beginPath();
  ctx.moveTo(x - R * 3.4, s.h + 1);
  ctx.lineTo(x - R * 3.4, nearY(s, x - R * 3.4) + 1);
  ctx.bezierCurveTo(x - R * 2.2, nearY(s, x - R * 2.2), x - R * 1.8, crest, x, crest);
  ctx.bezierCurveTo(x + R * 1.8, crest, x + R * 2.2, nearY(s, x + R * 2.2), x + R * 3.4, nearY(s, x + R * 3.4) + 1);
  ctx.lineTo(x + R * 3.4, s.h + 1);
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, flat);
  ctx.globalAlpha = dark ? 0.12 : 0.18;
  ctx.fillStyle = '#ff4fa0';
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.05, 0, 7);
  ctx.fill();
  ctx.globalAlpha = 1;
  for (const [n, from, to, wide, colour, turn] of [[12, 0.5, 0.94, 0.17, '#d8378a', 0], [12, 0.52, 0.8, 0.09, '#ffb23e', 0], [8, 0.1, 0.52, 0.17, '#ffc94d', 0.39], [8, 0.14, 0.38, 0.08, '#e0457f', 0.39]]) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (let i = 0; i < n; i++) petal(ctx, i / n * 6.283 + turn, R * from, R * to, R * wide);
    ctx.fill();
  }
  ring(ctx, 24, R, R * 0.035, dark ? '#ffe9b8' : '#b4326f');
  ring(ctx, 12, R * 0.87, R * 0.032, '#46c2a8');
  ring(ctx, 1, 0, R * 0.12, '#46c2a8');
  ring(ctx, 1, 0, R * 0.055, '#fff1cc');
  ctx.restore();
}

function paint(s) {
  const { ctx, dark, marks } = s;
  rangoli(s);
  for (const [x, y, k] of places(s, marks)) bowl(ctx, x, y, k, dark);
  ctx.globalAlpha = 1;
}

// The flame and its warmth, for a lamp of size `k` whose wick is at (x, base), leaning by `lean`.
function flame(ctx, x, base, k, tall, lean, dark) {
  const a = ctx.globalAlpha;
  ctx.fillStyle = '#ff9a2e';
  ctx.globalAlpha = a * (dark ? 0.085 : 0.15);
  ctx.beginPath();
  ctx.arc(x, base - k, k * 2.5, 0, 7);
  ctx.fill();
  ctx.globalAlpha = a;
  for (const [f, colour] of [[1, dark ? '#ffab33' : '#ee7d12'], [0.52, '#fff0b0']]) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(x + lean * f, base - tall * f);
    ctx.bezierCurveTo(x + k * 0.9 * f, base - tall * f * 0.4, x + k * 0.55 * f, base, x, base);
    ctx.bezierCurveTo(x - k * 0.55 * f, base, x - k * 0.9 * f, base - tall * f * 0.4, x + lean * f, base - tall * f);
    ctx.fill();
  }
}

// One flame drawn once, by night and by day, then only placed.
const DRAWN = [];

function sprite(dark) {
  const at = dark ? 0 : 1;
  if (!DRAWN[at] && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 100;
    flame(canvas.getContext('2d'), 50, 70, 20, 37, 0, dark);
    DRAWN[at] = canvas;
  }
  return DRAWN[at];
}

function live(s, marks) {
  const { ctx, w, h, H, t, dark, box, name, small, x0, many } = s;
  const lamps = places(s, marks);
  const water = name === 'city' || name === 'harbor';
  const y0 = name === 'city' ? H : H + h * 0.012;
  const drawn = sprite(dark);
  for (const [i, [x, y, k]] of lamps.entries()) {
    const a = calm(box, x, y, k * 3);
    const lean = Math.sin(t * 1.7 + i * 2.3) * k * 0.14;
    const tall = k * (1.75 + 0.2 * Math.sin(t * 2.2 + i * 5.1));
    const base = y - k * 0.85;
    ctx.globalAlpha = a;
    if (drawn) {
      const high = tall / (k * 1.85);
      ctx.drawImage(drawn, x - k * 2.5 + lean * 0.6, base - k * 3.5 * high, k * 5, k * 5 * high);
    } else flame(ctx, x, base, k, tall, lean, dark);
    // Over the water each flame has its long reflection.
    if (water && y <= H + h * 0.07 && y >= H) {
      ctx.fillStyle = '#ffb24a';
      for (let j = 0; j < 4; j++) {
        ctx.globalAlpha = a * (0.5 - j * 0.11);
        const wide = k * (1.7 - j * 0.2);
        ctx.fillRect(x - wide / 2 + Math.sin(t * 1.2 + i + j * 1.9) * k * 0.5, Math.max(y0, y) + 3 + j * k * 1.5, wide, 1.5);
      }
    }
  }
  // A few sparks going up from the rows.
  const r = rng(29);
  ctx.fillStyle = dark ? '#ffd98a' : '#d07a10';
  for (let i = 0; i < Math.round(22 * many); i++) {
    const q = loop(r() + t * (0.05 + r() * 0.05), 1);
    const x = (small ? 0 : x0) + r() * (w - (small ? 0 : x0)) + Math.sin(q * 7 + i) * 7;
    const from = nearY(s, x) - r() * h * 0.1;
    const y = from - q * h * 0.16;
    ctx.globalAlpha = Math.sin(q * 3.14) * 0.85 * calm(box, x, y);
    ctx.fillRect(x, y, 1.8, 2.6);
  }
  ctx.globalAlpha = 1;
}

// The rangoli lies over the near ground.
export default {
  front: paint,
  live,
  sky: [['#141a31', '#3b2b4a', '#9a5a62'], ['#c3ccdf', '#e8d8de', '#fbd8ae']],
  warm: '#ffc46b',
  lights: ['#ffc46b', '#ff5fa8'],
  crown: () => ['#ffc46b', '#e0569a'],
  quiet: 1,
};
