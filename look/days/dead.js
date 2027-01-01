// Day of the Dead: an altar under its arch of marigolds, cut paper overhead, candles and falling petals.
import { calm, loop, nearY, rng } from '../kit.js';

// Marigolds, each [x, y, radius]: ruffled heads in two oranges.
function blooms(ctx, list) {
  for (const [colour, size, ruffle] of [['#d9640f', 1, 0.34], ['#f5901c', 0.76, 0.28], ['#ffbc35', 0.38, 0.22]]) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (const [x, y, r] of list) {
      ctx.moveTo(x + r * size, y);
      ctx.arc(x, y, r * size * 0.82, 0, 7);
      for (let i = 0; i < 7; i++) {
        const a = i * 0.898 + x;
        const px = x + Math.cos(a) * r * size * 0.74;
        const py = y + Math.sin(a) * r * size * 0.74;
        ctx.moveTo(px + r * ruffle, py);
        ctx.arc(px, py, r * ruffle, 0, 7);
      }
    }
    ctx.fill();
  }
}

function swag(out, x1, y1, x2, y2, r, sag) {
  const n = Math.max(3, Math.round(Math.hypot(x2 - x1, y2 - y1) / (r * 1.65)));
  for (let i = 0; i <= n; i++) {
    const q = i / n;
    out.push([x1 + (x2 - x1) * q, y1 + (y2 - y1) * q + sag * 4 * q * (1 - q), r * (i % 2 ? 0.85 : 1)]);
  }
}

function heap(out, x, y, r, n, seed) {
  const q = rng(seed);
  for (let i = 0; i < n; i++) {
    const a = (q() - 0.5) * 2;
    out.push([x + a * r * n * 0.34, y - q() * r * (1 - Math.abs(a)) * 2.4, r * (0.75 + q() * 0.4)]);
  }
}

// Where the altar stands: its middle, its foot and its height.
function altar(s) {
  const { w, h, x0, W, small, name } = s;
  const x = small ? w * (name === 'cabin' ? 0.34 : 0.5) : x0 + W * { city: 0.4, harbor: 0.42, drivein: 0.2, cabin: 0.22 }[name];
  return [x, nearY(s, x) - 3, small ? 114 : h * 0.23];
}

// Candles, each [x, foot, height].
function candles(s) {
  const { w, h, x0, W, small } = s;
  const [x, y, u] = altar(s);
  const out = [];
  for (const [dx, dy, k] of [[-0.46, 0.17, 0.17], [-0.38, 0.17, 0.1], [0.46, 0.17, 0.14], [0.37, 0.17, 0.2], [-0.24, 0.33, 0.15], [0.25, 0.33, 0.11]]) {
    out.push([x + dx * u, y - dy * u, k * u]);
  }
  const at = small ? [0.08, 0.13, 0.86] : [x0 / w + 0.03, x0 / w + 0.05, (x0 + W * 0.66) / w, (x0 + W * 0.69) / w, (x0 + W * 0.84) / w];
  for (const [i, q] of at.entries()) out.push([w * q, nearY(s, w * q) + 2, h * (0.022 + (i % 2) * 0.012)]);
  return out;
}

function skull(ctx, x, y, k) {
  ctx.fillStyle = '#fbefda';
  ctx.beginPath();
  ctx.moveTo(x - k * 0.55, y + k * 0.62);
  ctx.bezierCurveTo(x - k * 1.45, y + k * 0.25, x - k * 1.15, y - k * 1.15, x, y - k * 1.1);
  ctx.bezierCurveTo(x + k * 1.15, y - k * 1.15, x + k * 1.45, y + k * 0.25, x + k * 0.55, y + k * 0.62);
  ctx.lineTo(x + k * 0.5, y + k * 1.05);
  ctx.quadraticCurveTo(x, y + k * 1.35, x - k * 0.5, y + k * 1.05);
  ctx.fill();
  for (const side of [-1, 1]) {
    const ex = x + side * k * 0.46;
    ctx.fillStyle = '#ee8420';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const px = ex + Math.cos(i * 0.785) * k * 0.34;
      const py = y - k * 0.08 + Math.sin(i * 0.785) * k * 0.34;
      ctx.moveTo(px + k * 0.11, py);
      ctx.arc(px, py, k * 0.11, 0, 7);
    }
    ctx.fill();
    ctx.fillStyle = '#4a2466';
    ctx.beginPath();
    ctx.arc(ex, y - k * 0.08, k * 0.29, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = '#4a2466';
  ctx.beginPath();
  ctx.moveTo(x, y + k * 0.22);
  ctx.bezierCurveTo(x + k * 0.24, y + k * 0.34, x + k * 0.1, y + k * 0.56, x, y + k * 0.42);
  ctx.bezierCurveTo(x - k * 0.1, y + k * 0.56, x - k * 0.24, y + k * 0.34, x, y + k * 0.22);
  ctx.fill();
  ctx.strokeStyle = '#4a2466';
  ctx.lineWidth = Math.max(1, k * 0.07);
  ctx.beginPath();
  ctx.moveTo(x - k * 0.52, y + k * 0.66);
  ctx.quadraticCurveTo(x, y + k, x + k * 0.52, y + k * 0.66);
  for (let i = -2; i <= 2; i++) {
    const m = y + k * (0.83 - i * i * 0.035);
    ctx.moveTo(x + i * k * 0.18, m - k * 0.11);
    ctx.lineTo(x + i * k * 0.18, m + k * 0.11);
  }
  ctx.stroke();
  // A flower on the brow.
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = '#d4487a';
    ctx.beginPath();
    ctx.arc(x + Math.cos(i * 1.047) * k * 0.17, y - k * 0.68 + Math.sin(i * 1.047) * k * 0.17, k * 0.12, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = '#ffc23c';
  ctx.beginPath();
  ctx.arc(x, y - k * 0.68, k * 0.11, 0, 7);
  ctx.fill();
}

// A step of the altar under its cloth, with a scalloped hem.
function step(ctx, x, y, half, high, cloth, hem) {
  ctx.fillStyle = cloth;
  ctx.fillRect(x - half, y - high, half * 2, high);
  ctx.fillStyle = hem;
  ctx.beginPath();
  const n = Math.round(half * 2 / 9);
  for (let i = 0; i < n; i++) ctx.arc(x - half + (i + 0.5) * half * 2 / n, y - high, half / n, 0, 3.15);
  ctx.fill();
}

function paint(s) {
  const { ctx, h, marks, name, small } = s;
  const r = small ? 3.4 : h * 0.0075;
  const list = [];
  if (name === 'drivein') {
    const [, , sx, sy, sw] = marks.beam;
    for (let i = 0; i < 3; i++) swag(list, sx - 4 + i * (sw + 8) / 3, sy - 6, sx - 4 + (i + 1) * (sw + 8) / 3, sy - 6, r, sw * 0.055);
  }
  if (name === 'harbor') {
    const [px, py, width] = marks.pier;
    for (let i = 0; i < 4; i++) swag(list, px + i * width / 4, py + 1, px + (i + 1) * width / 4, py + 1, r * 0.75, h * 0.018);
    for (const q of marks.houses) swag(list, q[0], q[1] + 2, q[4], q[1] + 2, r * 0.6, h * 0.008);
  }
  if (name === 'cabin') {
    const [left, eaves, mx, top, right] = marks.houses[0];
    swag(list, left - 4, eaves + 2, mx, top, r * 0.9, h * 0.012);
    swag(list, mx, top, right + 4, eaves + 2, r * 0.9, h * 0.012);
    swag(list, left, eaves + 4, right, eaves + 4, r, h * 0.022);
  }
  if (marks.tank) {
    const [tx, ty, u] = marks.tank;
    for (const k of [-6, 0]) swag(list, tx + k * u, ty - 14.5 * u, tx + (k + 6) * u, ty - 14.5 * u, r * 0.8, u * 1.6);
  }
  blooms(ctx, list);
}

function front(s) {
  const { ctx, w, x0, W, small, name } = s;
  // The city's tank is only there now.
  if (name === 'city') paint(s);
  const [x, y, u] = altar(s);
  // A warm air about the altar, then the steps.
  ctx.globalAlpha = 0.11;
  ctx.fillStyle = '#ff9a3d';
  ctx.beginPath();
  // Cut off flat at the altar's foot.
  ctx.arc(x, y - u * 0.42, u * 0.7, 2.5, .65);
  ctx.fill();
  ctx.globalAlpha = 1;
  step(ctx, x, y, u * 0.56, u * 0.17, '#7c3f9e', '#ee8420');
  step(ctx, x, y - u * 0.17, u * 0.34, u * 0.16, '#c23f72', '#ffd9a0');
  const list = [];
  for (let i = 0; i <= 26; i++) {
    const a = i / 26 * 3.15;
    list.push([x - Math.cos(a) * u * 0.56, y - u * 0.36 - Math.sin(a) * u * 0.58, u * (i % 2 ? 0.052 : 0.064)]);
  }
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) list.push([x + side * u * 0.56, y - u * (0.06 + i * 0.1), u * 0.055]);
  blooms(ctx, list);
  skull(ctx, x, y - u * 0.53, u * 0.165);
  const foot = [];
  for (const k of [-1, 1]) heap(foot, x + k * u * 0.72, y + 2, u * 0.05, 14, k + 5);
  for (const [i, q] of (small ? [0.07, 0.9] : [(x0 + W * 0.01) / w, (x0 + W * 0.675) / w, (x0 + W * 0.86) / w]).entries()) {
    heap(foot, w * q, nearY(s, w * q) + 4, u * 0.048, 13, i + 12);
  }
  blooms(ctx, foot);
  ctx.fillStyle = '#fbefda';
  for (const [cx, cy, tall] of candles(s)) ctx.fillRect(cx - tall * 0.13 - 0.5, cy - tall, tall * 0.26 + 1, tall);
}

// One sheet of cut paper, hung from (x, y).
function flag(ctx, x, y, k, lean, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x - k / 2, y);
  ctx.lineTo(x + k / 2, y);
  ctx.lineTo(x + k / 2 + lean, y + k * 0.76);
  for (let i = 3; i >= 0; i--) {
    ctx.quadraticCurveTo(x - k / 2 + (i + 0.5) * k / 4 + lean, y + k * 0.98, x - k / 2 + i * k / 4 + lean, y + k * 0.76);
  }
  ctx.closePath();
  // What the chisel took out: a flower in the middle, and little windows round it.
  const mx = x + lean / 2;
  const my = y + k * 0.4;
  for (let i = 0; i < 6; i++) {
    const px = mx + Math.cos(i * 1.047) * k * 0.16;
    const py = my + Math.sin(i * 1.047) * k * 0.16;
    ctx.moveTo(px + k * 0.055, py);
    ctx.arc(px, py, k * 0.055, 0, 7);
  }
  for (const [dx, dy] of [[-0.33, -0.22], [0.33, -0.22], [-0.33, 0.22], [0.33, 0.22]]) {
    ctx.moveTo(mx + dx * k, my + (dy - 0.08) * k);
    ctx.lineTo(mx + (dx + 0.07) * k, my + dy * k);
    ctx.lineTo(mx + dx * k, my + (dy + 0.08) * k);
    ctx.lineTo(mx + (dx - 0.07) * k, my + dy * k);
    ctx.closePath();
  }
  ctx.fill('evenodd');
}

function picado(s, x1, y1, x2, y2, sag, k) {
  const { ctx, t, box, dark } = s;
  const at = (q) => [x1 + (x2 - x1) * q, y1 + (y2 - y1) * q + sag * 4 * q * (1 - q)];
  ctx.strokeStyle = dark ? '#1c1410' : '#4a3a30';
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  for (let i = 0; i <= 20; i++) ctx.lineTo(...at(i / 20));
  ctx.stroke();
  const n = Math.floor((x2 - x1) / (k * 1.22));
  for (let i = 0; i < n; i++) {
    const [x, y] = at((i + 0.5) / n);
    ctx.globalAlpha = 0.9 * calm(box, x, y + k / 2, k);
    flag(ctx, x, y, k, Math.sin(t * 1.1 + i * 0.9) * k * 0.09, ['#8a46b5', '#ee8420', '#5c3f9c', '#d4487a'][i % 4]);
  }
}

function live(s) {
  const { ctx, w, h, t, small, box, x0, W, many, flock } = s;
  if (small) {
    const y = (box ? box[3] : h * 0.4) + 26;
    picado(s, -12, y, w + 12, y + 22, 34, 30);
  } else {
    const from = Math.max(x0 + W * 0.04, box ? box[2] + 24 : 0);
    picado(s, from, h * 0.29, w + 14, h * 0.26, h * 0.085, h * 0.055);
  }
  for (const [i, [x, y, tall]] of candles(s).entries()) {
    const k = Math.max(2, tall * 0.2);
    const high = k * (2.3 + 0.25 * Math.sin(t * 2.1 + i * 4));
    const base = y - tall - 1;
    ctx.fillStyle = '#ffb03a';
    ctx.globalAlpha = 0.11;
    ctx.beginPath();
    ctx.arc(x, base - k, k * 2.8, 0, 7);
    ctx.fill();
    ctx.globalAlpha = 1;
    for (const [f, colour] of [[1, '#ffa42c'], [0.5, '#fbefda']]) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(x, base - high * f);
      ctx.quadraticCurveTo(x + k * 1.5 * f, base, x, base);
      ctx.quadraticCurveTo(x - k * 1.5 * f, base, x, base - high * f);
      ctx.fill();
    }
  }
  flock(Math.round(34 * many), (i, p, q, size, u) => {
    const x = loop(p * w + Math.sin(t * 0.5 + i) * 22 + t * 4, w);
    const y = loop(q * h + t * (9 + size * 8), h);
    const k = 2.6 + u * 2.2;
    ctx.fillStyle = i % 3 ? '#f5901c' : '#ffbc35';
    ctx.globalAlpha = 0.85 * (1 - (y / h) ** 8) * calm(box, x, y, k);
    ctx.beginPath();
    ctx.ellipse(x, y, k, k * (0.25 + 0.35 * Math.abs(Math.sin(t * 0.9 + i))), Math.sin(t * 0.4 + i) * 1.4, 0, 7);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
}

const HAT = '<g transform="translate(0-2.5)"><path d="M11 18c0-13 23-13 23 0 0 4-2 5-5 6v3c0 4-13 4-13 0v-3c-3-1-5-2-5-6Z" fill="#fbefda"/><circle cx="17.5" cy="18" r="3.6" fill="#4a2466" stroke="#ee8420" stroke-width="2"/><circle cx="27.5" cy="18" r="3.6" fill="#4a2466" stroke="#ee8420" stroke-width="2"/><path d="m22.5 20 2 3h-4Z" fill="#4a2466"/><path d="M17 25q5.5 3 11 0m-8 0v3m2.5-2v3m2.5-4v3" stroke="#4a2466" fill="none"/><path d="M13 10 6 11l5 4Zm21 1 6 2-6 3Z" fill="#3f8f63"/><circle cx="12" cy="11" r="4" fill="#d4487a"/><circle cx="34" cy="11" r="4" fill="#8a46b5"/><circle cx="17" cy="7" r="4.5" fill="#f5901c"/><circle cx="29" cy="7" r="4.5" fill="#f5901c"/><circle cx="23" cy="5" r="5" fill="#d4487a"/><path d="M23 5h0M17 7h0M29 7h0M12 11h0M34 11h0" stroke="#ffd04a" stroke-width="3.5" stroke-linecap="round"/></g>';

export default { paint, front, live, warm: '#ff9a3d', crown: () => ['#ee8420', '#8a46b5'], quiet: 1, hat: () => HAT };
