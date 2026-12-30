// What moves over the still picture, `t` seconds in. The same `t` draws the same thing.
import { calm, rng } from './draw.js';

const LIGHTS = { december: ['#ff7466', '#ffd27a', '#8fd6c2', '#f6efe4'], newyear: ['#ffd27a', '#f6efe4'] };
const loop = (v, n) => ((v % n) + n) % n;
// A line as strong as `alpha`, and as weak as its spot nearest to the middle of the words asks for.
function dash(ctx, box, alpha, x1, y1, x2, y2) {
  ctx.globalAlpha = alpha * Math.min(...[0, 0.3, 0.7, 1].map((q) => calm(box, x1 + (x2 - x1) * q, y1 + (y2 - y1) * q, 20)));
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** Draws one picture of the life of `place`. `mouse` is [x, y] in the scene, or null. */
export function live(place, ctx, w, h, t, m, dark, marks, mouse, box) {
  const r = rng(11);
  const { id } = m;
  // How much of everything a narrow scene gets.
  const many = Math.min(1, w / 1100) * 0.7 + 0.3;
  const flock = (n, draw) => {
    for (let i = 0; i < n; i++) draw(i, r(), r(), r(), r());
  };
  const s = { ctx, w, h, t, id, dark, many, flock, box };
  ctx.clearRect(0, 0, w, h);
  place.glow?.(ctx, h, t, m, dark, marks);
  if (m.lights) strings(s, marks.string);
  if (id === 'july' || id === 'newyear') fireworks(s);
  if (m.snow) snow(s);
  if (id === 'spring' || id === 'fall' || id === 'thanks') leaves(s);
  if (id === 'summer' || id === 'henge') fireflies(s);
  if (id === 'meteors') meteors(s);
  if (id === 'valentine') lanterns(s);
  if (id === 'halloween') {
    place.eyes?.(s, marks.tree);
    bats(s);
  }
  if (id === 'halloween' || id === 'friday') fog(s);
  if (id === 'friday') watcher(s, marks, mouse);
  if (id === 'thanks') geese(s);
  if (id === 'thanks' || id === 'winter' || id === 'december' || id === 'fall') place.chimneys?.(s, marks.smoke);
  ctx.globalAlpha = 1;
}

function strings({ ctx, t, id, dark }, spans) {
  const colours = LIGHTS[id];
  for (const [x1, y1, x2, y2] of spans) {
    const sag = Math.abs(x2 - x1) * 0.16 + 3;
    const at = (q) => [x1 + (x2 - x1) * q, y1 + (y2 - y1) * q + sag * 4 * q * (1 - q)];
    ctx.strokeStyle = dark ? 'rgba(10,20,18,.7)' : 'rgba(20,48,43,.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let q = 0; q <= 1.001; q += 0.1) ctx.lineTo(...at(q));
    ctx.stroke();
    const bulbs = Math.max(4, Math.round(Math.hypot(x2 - x1, y2 - y1) / 15));
    for (let i = 0; i <= bulbs; i++) {
      const [x, y] = at(i / bulbs);
      ctx.fillStyle = colours[i % colours.length];
      const b = 0.72 + 0.28 * Math.sin(t * 1.1 + i * 2.1);
      ctx.globalAlpha = b * 0.22;
      ctx.beginPath();
      ctx.arc(x, y + 3, 6, 0, 7);
      ctx.fill();
      ctx.globalAlpha = dark ? b : 1;
      ctx.beginPath();
      ctx.arc(x, y + 3, 2.3, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function fireworks({ ctx, w, h, t, id, dark, box }) {
  const sparks = id === 'july' ? ['#ff8a7d', '#f7f2ea', '#9fc0ff'] : ['#ffd98f', '#f7f2ea', '#9adcc9'];
  ctx.lineWidth = 1.6;
  for (let k = 0; k < 3; k++) {
    const life = 5.4;
    const q = t + 2.6 + k * 1.8;
    const n = Math.floor(q / life);
    const s = (q % life) / 3.6;
    const rr = rng(n * 31 + k * 7 + 3);
    const x = (w < 760 ? 0.15 + rr() * 0.7 : 0.6 + rr() * 0.34) * w;
    let y = (0.13 + rr() * 0.2) * h;
    let R = h * (0.085 + rr() * 0.075);
    // On a phone they burst below the words.
    if (w < 760 && box) {
      R = Math.max(30, (h - Math.min(h, 560) * 0.45 - box[3]) / 2);
      y = box[3] + R;
    }
    if (s > 1) continue;
    if (s < 0.18) {
      ctx.strokeStyle = sparks[k];
      const v = s / 0.18;
      const from = h * 0.7;
      dash(ctx, box, 0.6, x, from + (y - from) * v, x, from + (y - from) * (v - 0.12));
      continue;
    }
    const v = (s - 0.18) / 0.82;
    const out = 1 - (1 - v) ** 3;
    ctx.strokeStyle = dark ? sparks[(k + n) % 3] : ['#c4483f', '#3a5f8f', '#a4761d'][(k + n) % 3];
    const glow = Math.min(1, v * 6) ** 2 * (1 - v) ** 1.2 * 0.85;
    for (const [count, f] of [[22, 1], [12, 0.55]]) {
      for (let i = 0; i < count; i++) {
        const angle = i / count * 6.283 + n;
        const d = R * f * out;
        const e = Math.max(0, d - R * 0.3 * f * (1 - v * 0.6));
        const fall = R * 0.35 * v * v;
        dash(ctx, box, glow, x + Math.cos(angle) * e, y + Math.sin(angle) * e + fall * 0.7, x + Math.cos(angle) * d, y + Math.sin(angle) * d + fall);
      }
    }
  }
  ctx.globalAlpha = 1;
}

function snow({ ctx, w, h, t, dark, many, flock, box }) {
  flock(Math.round(110 * many), (i, p, q, s, u) => {
    const z = 0.4 + s * 1.1;
    const x = loop(p * w + t * 5 * z + Math.sin(t * 0.5 + i) * 14, w);
    const y = loop(q * h + t * 15 * z, h);
    ctx.fillStyle = dark ? '#f3f7f8' : '#ffffff';
    ctx.globalAlpha = (dark ? 0.22 + u * 0.5 : 0.5 + u * 0.5) * (1 - (y / h) ** 6) * calm(box, x, y);
    ctx.beginPath();
    ctx.arc(x, y, 0.9 + z * 1.05, 0, 7);
    ctx.fill();
  });
}

// Blossom in spring, leaves in the fall.
function leaves({ ctx, w, h, t, id, dark, many, flock, box }) {
  flock(Math.round((id === 'thanks' ? 14 : 30) * many), (i, p, q, s, u) => {
    const z = 0.7 + s * 0.8;
    const x = loop(p * w + t * 16 * z + Math.sin(t * 0.7 + i) * 26, w + 40) - 20;
    const y = loop(q * h + t * 13 * z, h);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.5 * (i % 2 ? 1 : -1) + i);
    ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(t * 0.8 + i)));
    ctx.globalAlpha = 0.85 * (1 - (y / h) ** 6) * calm(box, x, y);
    ctx.fillStyle = id === 'spring' ? (dark ? '#f7bccb' : '#e58fa6') : ['#e2713a', '#d9a13b', '#b5482f'][i % 3];
    const k = 3.2 + 2.6 * u;
    ctx.beginPath();
    ctx.moveTo(0, -k * 1.4);
    ctx.quadraticCurveTo(k * 1.3, -k * 0.2, 0, k * 1.4);
    ctx.quadraticCurveTo(-k * 1.3, -k * 0.2, 0, -k * 1.4);
    ctx.fill();
    ctx.restore();
  });
}

function fireflies({ ctx, w, h, t, dark, many, flock }) {
  flock(Math.round(34 * many), (i, p, q, s, u) => {
    const x = p * w + Math.sin(t * 0.3 + i * 2) * 30;
    const y = h * (0.68 + q * 0.28) + Math.cos(t * 0.4 + i) * 16;
    const b = Math.max(0, Math.sin(t * (0.5 + s * 0.5) + i * 1.7)) ** 2;
    ctx.fillStyle = dark ? '#ffe58a' : '#b98a12';
    ctx.globalAlpha = b * 0.22;
    ctx.beginPath();
    ctx.arc(x, y, 6 + u * 2, 0, 7);
    ctx.fill();
    ctx.globalAlpha = b;
    ctx.beginPath();
    ctx.arc(x, y, 1.9, 0, 7);
    ctx.fill();
  });
}

function meteors({ ctx, w, h, t, dark, box }) {
  for (let k = 0; k < 3; k++) {
    const life = 4.6;
    const q = t + 1 + k * 1.9;
    const n = Math.floor(q / life);
    const s = (q % life) / 1.3;
    if (s > 1) continue;
    const rr = rng(n * 17 + k * 5);
    const x = w * (0.3 + rr() * 0.75);
    const y = h * rr() * 0.28;
    const d = h * 0.55 * s;
    const length = h * 0.2 * Math.sin(s * Math.PI);
    const line = [x - d, y + d * 0.5, x - d + length, y + (d - length) * 0.5];
    const g = ctx.createLinearGradient(...line);
    g.addColorStop(0, dark ? 'rgba(255,255,255,.95)' : 'rgba(30,60,80,.8)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2;
    dash(ctx, box, 1, ...line);
  }
}

// Valentine's: paper lanterns in the shape of hearts, rising.
function lanterns({ ctx, w, h, t, dark, many, box, flock }) {
  flock(Math.round(20 * many), (i, p, q, s) => {
    const z = 0.5 + s;
    const x = (w < 760 ? p : 0.38 + p * 0.62) * w + Math.sin(t * 0.35 + i) * 12;
    const y = loop(q * h - t * 9 * z, h * 0.86);
    const k = 4 + z * 5;
    ctx.globalAlpha = Math.min(1, (h * 0.86 - y) / (h * 0.12)) * Math.max(0, Math.min(1, (y - h * 0.1) / (h * 0.08))) * calm(box, x, y, k);
    ctx.fillStyle = dark ? '#ffa9b8' : '#cf5871';
    ctx.beginPath();
    ctx.moveTo(x - k * 0.6, y + k * 1.1);
    ctx.bezierCurveTo(x - k * 1.1, y + k * 0.2, x - k * 1.15, y - k * 1.3, x, y - k * 1.35);
    ctx.bezierCurveTo(x + k * 1.15, y - k * 1.3, x + k * 1.1, y + k * 0.2, x + k * 0.6, y + k * 1.1);
    ctx.fill();
    ctx.fillStyle = '#ffe7b0';
    ctx.globalAlpha *= 0.7 + 0.2 * Math.sin(t * 3 + i);
    ctx.beginPath();
    ctx.ellipse(x, y + k * 0.5, k * 0.38, k * 0.55, 0, 0, 7);
    ctx.fill();
  });
}

// Pairs of eyes that open in some of the firs, and blink. For the places that have firs.
export function firEyes({ ctx, t }, trees) {
  for (const [i, tree] of trees.entries()) {
    if (i % 3) continue;
    const q = loop(t * 0.16 + i * 0.37, 1);
    if (q > 0.45) continue;
    const open = Math.min(1, q * 14, (0.45 - q) * 14) * (q > 0.2 && q < 0.213 ? 0 : 1);
    ctx.fillStyle = '#ffd27a';
    ctx.globalAlpha = open * 0.95;
    const e = Math.max(1.5, tree[2] * 0.013);
    ctx.beginPath();
    ctx.arc(tree[0] - e * 2.1, tree[1], e, 0, 7);
    ctx.arc(tree[0] + e * 2.1, tree[1], e, 0, 7);
    ctx.fill();
  }
}

function bats({ ctx, w, h, t, dark, many, box, flock }) {
  flock(Math.round(9 * many), (i, p, q, s) => {
    const from = w < 760 ? 0 : w * 0.42;
    const x = from + loop(p * w - t * (14 + s * 16), w - from + 80) - 40;
    const y = h * ((w < 760 ? 0.5 : 0.1) + q * (w < 760 ? 0.2 : 0.38)) + Math.sin(t * 0.9 + i) * 14;
    const k = 6 + s * 9;
    const f = Math.sin(t * 7 + i * 2) * k * 0.5;
    ctx.globalAlpha = Math.min(1, (x - from + 40) / 90) * calm(box, x, y, k * 1.5);
    ctx.fillStyle = dark ? '#0b0f10' : '#2c3a37';
    ctx.beginPath();
    ctx.moveTo(x, y + k * 0.3);
    ctx.quadraticCurveTo(x - k * 0.5, y - k * 0.1, x - k * 1.5, y - f);
    ctx.quadraticCurveTo(x - k * 0.8, y - k * 0.5 - f * 0.5, x - k * 0.2, y - k * 0.3);
    ctx.lineTo(x, y - k * 0.15);
    ctx.lineTo(x + k * 0.2, y - k * 0.3);
    ctx.quadraticCurveTo(x + k * 0.8, y - k * 0.5 - f * 0.5, x + k * 1.5, y - f);
    ctx.quadraticCurveTo(x + k * 0.5, y - k * 0.1, x, y + k * 0.3);
    ctx.fill();
  });
}

function fog({ ctx, w, h, t, dark }) {
  ctx.globalAlpha = 1;
  for (let i = 0; i < 4; i++) {
    const y = h * (0.79 + i * 0.042);
    const g = ctx.createLinearGradient(0, y - h * 0.035, 0, y + h * 0.035);
    const c = dark ? '205,190,180' : '255,255,255';
    g.addColorStop(0, `rgba(${c},0)`);
    g.addColorStop(0.5, `rgba(${c},${dark ? 0.13 : 0.4})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let x = 0; x <= w + 20; x += 20) ctx.lineTo(x, y - h * 0.03 * (0.6 + 0.4 * Math.sin(x / w * 7 + t * 0.16 * (i % 2 ? 1 : -1) + i * 2)));
    ctx.lineTo(w, y + h * 0.035);
    ctx.lineTo(0, y + h * 0.035);
    ctx.fill();
  }
}

// Friday the 13th: someone stands there until the pointer comes near.
function watcher({ ctx, h, dark }, marks, mouse) {
  const [x, y] = marks.spot;
  const s = h * 0.1;
  const near = mouse && Math.hypot(mouse[0] - x, mouse[1] - y + s / 2) < 170;
  marks.seen ??= 1;
  marks.seen += (!near - marks.seen) * 0.06;
  ctx.globalAlpha = marks.seen;
  ctx.fillStyle = dark ? '#0b1110' : '#1a2b27';
  ctx.beginPath();
  ctx.ellipse(x, y - s * 0.93, s * 0.058, s * 0.078, 0, 0, 7);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - s * 0.035, y - s * 0.88);
  ctx.quadraticCurveTo(x - s * 0.15, y - s * 0.82, x - s * 0.13, y - s * 0.3);
  ctx.lineTo(x - s * 0.08, y);
  ctx.lineTo(x + s * 0.08, y);
  ctx.lineTo(x + s * 0.13, y - s * 0.3);
  ctx.quadraticCurveTo(x + s * 0.15, y - s * 0.82, x + s * 0.035, y - s * 0.88);
  ctx.fill();
}

function geese({ ctx, w, h, t, dark, box }) {
  const x = loop(t * 20 + w * 0.62, w + 260) - 130;
  const y = h * (w < 760 ? 0.56 : 0.17) + Math.sin(t * 0.3) * 8;
  ctx.strokeStyle = dark ? '#14201e' : '#2c423d';
  ctx.lineWidth = 2;
  for (let i = -5; i <= 5; i++) {
    const k = Math.abs(i);
    const px = x - k * 19;
    const py = y + i * 9 + k * 1.5;
    const f = Math.sin(t * 5 + i * 0.8) * 4;
    ctx.globalAlpha = calm(box, px, py, 14);
    ctx.beginPath();
    ctx.moveTo(px - 8, py - 2 - f);
    ctx.quadraticCurveTo(px - 3, py - 3, px, py);
    ctx.quadraticCurveTo(px + 3, py - 3, px + 8, py - 2 - f);
    ctx.stroke();
  }
}

// Smoke from the chimneys, for the places that have houses.
export function chimneySmoke({ ctx, h, t, dark }, chimneys) {
  for (const [x, y] of chimneys.slice(0, 3)) {
    for (let i = 0; i < 9; i++) {
      const q = loop(i / 9 + t * 0.045, 1);
      ctx.globalAlpha = 0.3 * (1 - q) * Math.min(1, q * 6);
      ctx.fillStyle = dark ? '#e6dfd8' : '#ffffff';
      ctx.beginPath();
      ctx.arc(x + q * h * 0.07 + Math.sin(q * 6 + t * 0.4) * 4 * q, y - q * h * 0.16, 2 + q * h * 0.018, 0, 7);
      ctx.fill();
    }
  }
}
