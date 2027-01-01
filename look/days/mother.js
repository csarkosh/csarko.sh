import { calm, loop, mix, nearY, rng } from '../kit.js';

// Mother's Day: a jug of peonies and tulips in front, window boxes in bloom, a few petals on the air.

const BLOOM = ['#f2a9bd', '#f7dfd6', '#ec8f8a', '#f4cd8b'];

function tone(s, colour, t) {
  return mix(colour, s.obj, s.dark ? t : t * 0.3);
}

// A petal or a leaf from (x, y), `a` radians from upright, `n` long and `k` wide.
function petal(ctx, x, y, a, n, k, colour) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-k, -n * 0.2, -k * 1.1, -n * 1.05, 0, -n * 0.9);
  ctx.bezierCurveTo(k * 1.1, -n * 1.05, k, -n * 0.2, 0, 0);
  ctx.fill();
  ctx.restore();
}

function peony(s, x, y, k, colour) {
  const { ctx } = s;
  for (const [count, size, dark, light] of [[9, 1, 0.3, 0], [8, 0.78, 0.16, 0.12], [6, 0.56, 0.1, 0.3], [5, 0.34, 0.2, 0.18]]) {
    for (let i = 0; i < count; i++) {
      const a = i / count * 6.283 + size * 5;
      const c = tone(s, mix(colour, '#fff6f0', light), dark + (i % 2) * 0.06);
      petal(ctx, x, y + k * (1 - size) * -0.15, a, k * size, k * size * 0.62, c);
    }
  }
  ctx.fillStyle = tone(s, '#f2c46a', 0.15);
  ctx.beginPath();
  ctx.arc(x, y - k * 0.12, k * 0.08, 0, 7);
  ctx.fill();
}

function tulip(s, x, y, k, a, colour) {
  const { ctx } = s;
  petal(ctx, x, y, a, k * 1.25, k * 0.46, tone(s, colour, 0.3));
  petal(ctx, x, y, a - 0.34, k * 1.16, k * 0.5, tone(s, colour, 0.12));
  petal(ctx, x, y, a + 0.34, k * 1.16, k * 0.5, tone(s, mix(colour, '#fff6f0', 0.18), 0.1));
}

function stem(s, x1, y1, x2, y2) {
  const { ctx } = s;
  ctx.strokeStyle = tone(s, '#6f9a6a', 0.35);
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(x1, (y1 + y2) / 2, x2, y2);
  ctx.stroke();
}

function bouquet(s) {
  const { ctx, w, h, small, box, name } = s;
  // Wide: right of the banner; at the drive-in also past the cars and the hut.
  const past = Math.max(w * 0.42, (box ? box[0] : w * 0.07) + 264) + h * 0.17;
  let x = small ? w * 0.3 : name === 'drivein' ? w * 0.86 : Math.max(w * 0.49, past);
  let u = small ? 1.31 : h * 0.0025;
  // Its top, 106 units up, keeps 30 px under the words: else it goes right of them, or shrinks.
  const room = box ? nearY(s, x) + h * 0.014 - box[3] - 30 : h;
  if (106 * u > room) {
    const beside = Math.max(x, box[2] + 45 * u);
    if (beside < w - 55 * u) x = beside;
    else u = Math.max(0.6, room / 106);
  }
  const y = nearY(s, x) + h * 0.014;
  const at = (a, b) => [x + a * u, y - b * u];
  const neck = at(0, 36);
  const leaf = tone(s, '#6f9a6a', 0.42);
  for (const [a, n] of [[-1.35, 34], [-0.95, 44], [-0.4, 48], [0.35, 50], [0.95, 45], [1.4, 32]]) {
    petal(ctx, ...neck, a, n * u, 7 * u, leaf);
  }
  // Sprigs of small white flowers.
  const rr = rng(41);
  for (const [a, b] of [[-33, 66], [-9, 91], [28, 82], [37, 55]]) {
    stem(s, ...neck, ...at(a, b));
    for (let i = 0; i < 16; i++) {
      const p = at(a + (rr() - 0.5) * 17, b + (rr() - 0.3) * 13);
      ctx.fillStyle = tone(s, '#f6efe4', 0.12 + rr() * 0.2);
      ctx.beginPath();
      ctx.arc(p[0], p[1], u * (0.8 + rr() * 0.6), 0, 7);
      ctx.fill();
    }
  }
  for (const [a, b, turn, i] of [[-27, 82, -0.4, 0], [10, 93, 0.12, 3], [36, 75, 0.6, 2], [-39, 55, -0.85, 2]]) {
    stem(s, ...neck, ...at(a, b));
    tulip(s, ...at(a, b - 2), 10 * u, turn, BLOOM[i]);
  }
  for (const [a, b, k, i] of [[-6, 69, 15, 1], [-17, 52, 16, 0], [17, 55, 17, 2], [1, 45, 13, 0]]) {
    stem(s, ...neck, ...at(a, b));
    peony(s, ...at(a, b), k * u, BLOOM[i]);
  }
  // The jug.
  const jug = tone(s, '#dfe6e2', 0.28);
  ctx.strokeStyle = jug;
  ctx.lineWidth = 3.4 * u;
  ctx.beginPath();
  ctx.moveTo(...at(11, 32));
  ctx.bezierCurveTo(...at(28, 34), ...at(28, 12), ...at(14, 10));
  ctx.stroke();
  for (const [colour, k] of [[jug, 1], [tone(s, '#dfe6e2', 0.42), 0.5]]) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(...at(-14 * k, 40));
    ctx.bezierCurveTo(...at(-9 * k, 33), ...at(-20 * k, 25), ...at(-18 * k, 14));
    ctx.quadraticCurveTo(...at(-16 * k, 3), ...at(-10 * k, 0));
    ctx.lineTo(...at(10 + 4 * (1 - k), 0));
    ctx.quadraticCurveTo(...at(16, 3), ...at(18, 14));
    ctx.bezierCurveTo(...at(20, 25), ...at(9, 33), ...at(12, 39));
    ctx.fill();
    if (k === 1) {
      ctx.save();
      ctx.clip();
    }
  }
  ctx.restore();
  // Ribbon, and a tag with a heart.
  const red = tone(s, '#d9667c', 0.1);
  ctx.fillStyle = red;
  ctx.fillRect(x - 12 * u, y - 31 * u, 23 * u, 3 * u);
  petal(ctx, ...at(0, 29.5), -1.9, 9 * u, 3.5 * u, red);
  petal(ctx, ...at(0, 29.5), 1.9, 9 * u, 3.5 * u, red);
  petal(ctx, ...at(0, 29.5), 2.9, 12 * u, 2 * u, red);
  ctx.fillStyle = tone(s, '#f6efe4', 0.08);
  ctx.save();
  ctx.translate(...at(1, 27));
  ctx.rotate(0.22);
  ctx.fillRect(-2 * u, 2 * u, 11 * u, 13 * u);
  ctx.fillStyle = red;
  petal(ctx, 3.5 * u, 11.5 * u, -0.6, 6 * u, 3.3 * u, red);
  petal(ctx, 3.5 * u, 11.5 * u, 0.6, 6 * u, 3.3 * u, red);
  ctx.restore();
}

// A trough of flowers, its top at (x, y) and `k` wide.
function trough(s, x, y, k, seed) {
  const { ctx } = s;
  const rr = rng(seed);
  const n = Math.round(k / 2.6) + 3;
  for (let i = 0; i < n * 2; i++) {
    const a = x + k * (i % n + rr()) / n;
    const b = y - rr() * (i < n ? 3 : Math.min(8, k * 0.3));
    ctx.fillStyle = i < n ? tone(s, '#6f9a6a', 0.2) : tone(s, BLOOM[i % 3], 0.05);
    ctx.beginPath();
    ctx.arc(a, b, Math.min(3.6, 1.6 + k * 0.05) * (0.7 + rr() * 0.5), 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = tone(s, '#a4664a', 0.45);
  ctx.fillRect(x - 1, y, k + 2, Math.min(7, 2 + k * 0.08));
}

function boxes(s) {
  const { ctx, marks, name, H } = s;
  marks.win.filter(([, , k]) => k > 5).forEach(([x, y, k, n, colour], i) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, k, n);
    trough(s, x - k * 0.3, y + n, k * 1.6, i + 3);
  });
  if (name === 'harbor') {
    const [x, y, k] = marks.pier;
    for (const q of [0.06, 0.4, 0.7]) trough(s, x + k * q, y - 6, k * 0.14, q * 100);
  }
  if (name === 'drivein') {
    const [, , x, y, k, n] = marks.beam;
    trough(s, x + k * 0.04, y + n + 2, k * 0.24, 5);
    trough(s, x + k * 0.72, y + n + 2, k * 0.24, 6);
  }
  if (name === 'city') {
    const [x, y, u] = marks.crown;
    for (const [a, b, k] of [[-5.2, 20, 1.6], [3.6, 20, 1.6], [-4, 29, 1.4], [2.6, 29, 1.4]]) trough(s, x + a * u, H - b * u - 2, k * u, b + k * 10 + a);
  }
}

function front(s) {
  if (s.name === 'city') {
    const [x, y, u] = s.marks.tank;
    trough(s, x - 7 * u, y - 15 * u, 14 * u, 8);
  }
  bouquet(s);
}

function petals({ ctx, w, h, t, dark, many, box, flock }) {
  flock(Math.round(16 * many), (i, p, q, s, u) => {
    const x = loop(p * w + t * (9 + s * 8) + Math.sin(t * 0.5 + i) * 24, w + 40) - 20;
    const y = loop(q * h + t * (7 + u * 7), h);
    ctx.globalAlpha = 0.85 * (1 - (y / h) ** 6) * calm(box, x, y, 8);
    petal(ctx, x, y, t * 0.35 * (i % 2 ? 1 : -1) + i, 7 + u * 4, 3 + Math.abs(Math.sin(t * 0.6 + i)) * 2.5, mix(BLOOM[i % 3], dark ? '#ffffff' : '#b0506a', 0.1));
  });
}

export default { paint: boxes, front, live: petals, quiet: 1, crown: () => ['#ffb3c4'] };
