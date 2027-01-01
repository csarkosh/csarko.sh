// The New York City Marathon: a great bridge full of tiny runners, and a course through every other place.
import { calm, loop, nearY, poly, rng } from '../kit.js';

const SHIRTS = ['#ff6b5c', '#ffc23d', '#46b8f0', '#6fcf7a', '#c98af0', '#f5f0e6'];

function span({ w, h, H, U, x0, W, small }) {
  const deck = H + h * (small ? 0.04 : 0.056);
  const from = small ? -6 : x0 + W * 0.02;
  const towers = small ? [w * 0.24, w * 0.68] : [x0 + W * 0.3, x0 + W * 0.73];
  return { deck, from, to: w + 6, towers, top: deck - U * (small ? 0.22 : 0.27), u: U * 0.011 };
}

function bridge(s) {
  const { ctx, h, dark } = s;
  const { deck, from, to, towers, top, u } = span(s);
  const colour = s.L(dark ? 0.9 : 0.86);
  const [a, b] = towers;
  ctx.strokeStyle = colour;
  // The cables: up from the shore, hanging between the towers, and down again.
  const cable = (x) => {
    if (x >= a && x <= b) {
      const q = (x - a) / (b - a);
      return top + (deck - top - u) * 4 * q * (1 - q);
    }
    const [end, tower] = x < a ? [from, a] : [to + (to - b) * 0.2, b];
    const q = (x - end) / (tower - end);
    return deck + (top - deck) * q + (deck - top) * 0.6 * q * (1 - q);
  };
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = from; x <= to; x += 6) ctx.lineTo(x, cable(x));
  ctx.stroke();
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let x = from + 8; x < to; x += u * 1.7) {
    ctx.moveTo(x, cable(x));
    ctx.lineTo(x, deck);
  }
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.fillRect(from, deck, to - from, Math.max(3, u * 0.75));
  ctx.fillRect(from, deck + u * 1.3, to - from, 1);
  for (const x of towers) {
    const foot = deck + h * 0.045;
    ctx.beginPath();
    ctx.moveTo(x - u * 3.1, foot);
    ctx.lineTo(x - u * 2.5, top);
    ctx.lineTo(x + u * 2.5, top);
    ctx.lineTo(x + u * 3.1, foot);
    ctx.closePath();
    // Two pointed arches, open to what is behind.
    for (const side of [-1, 1]) {
      const m = x + side * u * 1.15;
      const spring = top + u * 7;
      ctx.moveTo(m - u * 0.75, deck);
      ctx.lineTo(m - u * 0.75, spring);
      ctx.quadraticCurveTo(m - u * 0.75, top + u * 4, m, top + u * 2.6);
      ctx.quadraticCurveTo(m + u * 0.75, top + u * 4, m + u * 0.75, spring);
      ctx.lineTo(m + u * 0.75, deck);
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.fillRect(x - u * 2.9, top - u * 0.6, u * 5.8, u);
    ctx.fillRect(x - u * 3.7, foot - u, u * 7.4, u * 1.4);
    ctx.globalAlpha = 0.25;
    ctx.fillRect(x - u * 2.7, foot + u, u * 5.4, u * 2.4);
    ctx.globalAlpha = 1;
  }
}

// Where people run: [from, to, y at x, height of a runner, how many].
function courses(s) {
  const { w, h, H, x0, W, small, name, marks } = s;
  const from = small ? 0 : x0;
  const end = small ? w : w * 0.91;
  const k = small ? 11 : h * 0.027;
  if (name === 'city') {
    const b = span(s);
    return [[b.from, w, () => b.deck, k, small ? 30 : 64]];
  }
  if (name === 'harbor') {
    const [px, py, width] = marks.pier;
    return [[from, end, () => H + h * 0.014, k * 0.9, small ? 24 : 52], [px, px + width, () => py, k, small ? 9 : 17]];
  }
  // At the drive-in they run the rise behind the cars and the projector's hut.
  const y = name === 'drivein' ? (x) => h * 0.822 + Math.sin(x / w * 11) * h * 0.004 : (x) => h * 0.9 + Math.sin(x / w * 8 + 1) * h * 0.013;
  return [[small ? 0 : x0 - W * 0.08, end, y, k * 1.08, small ? 26 : 54]];
}

// The people who came to watch: [x, foot, height, which coat].
function crowd(s) {
  const { w, h, x0, W, small } = s;
  const r = rng(53);
  const out = [];
  const groups = small ? [0.1, 0.46, 0.82] : [0.04, 0.3, 0.62, 0.8].map((q) => (x0 + W * q) / w);
  for (const q of groups) {
    for (let i = 0; i < 4; i++) {
      const x = w * q + i * (small ? 11 : h * 0.021) + r() * 4;
      out.push([x, nearY(s, x) + 3, (small ? 17 : h * 0.038) * (0.8 + r() * 0.35), Math.floor(r() * 6)]);
    }
  }
  return out;
}

function paint(s) {
  const { ctx, h, name, dark } = s;
  if (name === 'city') bridge(s);
  if (name === 'city') return;
  // The road, paler than the ground it crosses.
  for (const [i, [from, to, y]] of courses(s).entries()) {
    if (name === 'harbor' && i) continue;
    ctx.strokeStyle = s.L(dark && name !== 'drivein' ? 0.5 : 0.3);
    ctx.lineWidth = name === 'harbor' ? 4 : h * 0.014;
    ctx.beginPath();
    for (let x = from; x <= to + 12; x += 12) ctx.lineTo(x, y(x) + ctx.lineWidth * 0.3);
    ctx.stroke();
  }
}

function front(s) {
  const { ctx } = s;
  for (const [i, [x, y, tall, coat]] of crowd(s).entries()) {
    ctx.fillStyle = i % 3 === 0 ? SHIRTS[coat] : i % 3 === 1 ? s.L(0.72) : s.L(0.55);
    ctx.beginPath();
    ctx.arc(x, y - tall * 0.87, tall * 0.115, 0, 7);
    ctx.fill();
    // Shoulders, coat, and two legs apart.
    poly(s, ctx.fillStyle, [[x - tall * 0.07, y - tall * 0.74], [x + tall * 0.07, y - tall * 0.74], [x + tall * 0.17, y - tall * 0.66], [x + tall * 0.13, y - tall * 0.34], [x + tall * 0.12, y], [x + tall * 0.04, y], [x, y - tall * 0.3], [x - tall * 0.04, y], [x - tall * 0.12, y], [x - tall * 0.13, y - tall * 0.34], [x - tall * 0.17, y - tall * 0.66]]);
  }
}

function run(s, [from, to, y, k, n], seed) {
  const { ctx, t, dark, box, many } = s;
  const r = rng(seed);
  const length = to - from;
  const all = [];
  for (let i = 0; i < n; i++) {
    const pace = 13 + r() * 13;
    const x = from + loop((i + r() * 0.9) * length / n + t * pace, length);
    const lane = r() * k * 0.12;
    const size = k * (0.85 + r() * 0.3);
    const p = t * (7 + pace * 0.22) + r() * 7;
    const foot = y(x) + lane - Math.abs(Math.cos(p)) * size * 0.05;
    const a = Math.min(1, (x - from) / 40, (to - x) / 30 + 0.2) * calm(box, x, foot - size / 2, size);
    // A crowd that fades at the ends of its road, and behind the words.
    if (a > 0.25) all.push([x, foot, size, p, i % SHIRTS.length]);
  }
  ctx.lineCap = 'round';
  ctx.globalAlpha = many < 0.6 ? 0.95 : 1;
  // Legs first, then a shirt colour at a time.
  ctx.strokeStyle = dark ? '#e3c3a4' : '#2e1f1a';
  ctx.lineWidth = Math.max(1, k * 0.1);
  ctx.beginPath();
  for (const [x, y0, size, p] of all) {
    for (const q of [p, p + 3.14]) {
      const swing = Math.sin(q);
      const lift = Math.max(0, Math.cos(q));
      const hip = y0 - size * 0.42;
      const kx = x + swing * size * 0.2;
      const ky = hip + size * (0.22 - lift * 0.05);
      ctx.moveTo(x, hip);
      ctx.lineTo(kx, ky);
      ctx.lineTo(kx + swing * size * 0.1 - lift * size * 0.2, y0 - lift * size * 0.15);
    }
  }
  ctx.stroke();
  for (const [c, colour] of SHIRTS.entries()) {
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.lineWidth = k * 0.22;
    ctx.beginPath();
    for (const [x, y0, size, p, own] of all) {
      if (own !== c) continue;
      ctx.moveTo(x, y0 - size * 0.43);
      ctx.lineTo(x + size * 0.07, y0 - size * 0.69);
    }
    ctx.stroke();
    ctx.lineWidth = Math.max(0.8, k * 0.08);
    ctx.beginPath();
    for (const [x, y0, size, p, own] of all) {
      if (own !== c) continue;
      const swing = Math.sin(p) * size * 0.2;
      for (const way of [-1, 1]) {
        ctx.moveTo(x + size * 0.06, y0 - size * 0.67);
        ctx.lineTo(x + way * swing * 0.6, y0 - size * 0.52);
        ctx.lineTo(x + way * swing + size * 0.12, y0 - size * 0.57);
      }
    }
    ctx.stroke();
  }
  ctx.fillStyle = dark ? '#e3c3a4' : '#2e1f1a';
  ctx.beginPath();
  for (const [x, y0, size] of all) {
    ctx.moveTo(x + size * 0.23, y0 - size * 0.86);
    ctx.arc(x + size * 0.11, y0 - size * 0.86, size * 0.12, 0, 7);
  }
  ctx.fill();
  ctx.lineCap = 'butt';
}

function live(s) {
  const { ctx, t } = s;
  for (const [i, course] of courses(s).entries()) run(s, course, 61 + i * 7);
  // Little flags, waved at whoever goes by.
  for (const [i, [x, y, tall, coat]] of crowd(s).entries()) {
    if (i % 2) continue;
    const lean = Math.sin(t * 2.2 + i * 1.7) * 0.35;
    const hx = x + tall * 0.16;
    const hy = y - tall * 0.55;
    const tx = hx + Math.sin(lean) * tall * 0.75 + tall * 0.08;
    const ty = hy - Math.cos(lean) * tall * 0.75;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = s.obj;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x + tall * 0.08, y - tall * 0.62);
    ctx.lineTo(hx, hy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    const wave = Math.sin(t * 3 + i) * tall * 0.06;
    poly(s, SHIRTS[(coat + 2) % 5], [[tx, ty], [tx + tall * 0.42, ty + tall * 0.08 + wave], [tx + tall * 0.02, ty + tall * 0.26]]);
  }
  ctx.globalAlpha = 1;
}

export default { paint, front, live, crown: () => ['#ff8a2a', '#3f8fe0'] };
