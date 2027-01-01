// What moves over the still picture, `t` seconds in. The same `t` draws the same thing.
import { calm, rng } from './draw.js';
import { dash, loop } from './kit.js';

const LIGHTS = { december: ['#ff7466', '#ffd27a', '#8fd6c2', '#f6efe4'], newyear: ['#ffd27a', '#f6efe4'] };

/** Draws one picture of the life of `place`. `mouse` is [x, y] in the scene, or null. */
export function live(place, ctx, w, h, t, m, dark, marks, mouse, box) {
  const r = rng(11);
  // What drifts goes by the season a day lies in; `day` is what the day itself brings (days/).
  const { id, under, day } = m;
  // How much of everything a narrow scene gets.
  const many = Math.min(1, w / 1100) * 0.7 + 0.3;
  const flock = (n, draw) => {
    for (let i = 0; i < n; i++) draw(i, r(), r(), r(), r());
  };
  const s = { ...marks.still, ctx, w, h, t, m, id, under, dark, many, flock, box, state: m.state, name: place.name };
  ctx.clearRect(0, 0, w, h);
  place.glow?.(ctx, h, t, m, dark, marks);
  if (m.lights) strings(s, marks.string);
  if (m.snow) snow(s);
  if (!day?.quiet) {
    if (under === 'spring' || under === 'fall' || under === 'thanks') leaves(s);
    if (under === 'summer' || under === 'henge') fireflies(s);
  }
  // What drifted before leaves its own alpha behind.
  ctx.globalAlpha = 1;
  day?.live?.(s, marks, mouse);
  if (under === 'thanks' || under === 'winter' || under === 'december' || under === 'fall') place.chimneys?.(s, marks.smoke);
  ctx.globalAlpha = 1;
}

function strings({ ctx, t, m, under, dark }, spans) {
  const colours = m.day?.lights ?? LIGHTS[under];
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
function leaves({ ctx, w, h, t, under, dark, many, flock, box }) {
  flock(Math.round((under === 'thanks' ? 14 : 30) * many), (i, p, q, s, u) => {
    const z = 0.7 + s * 0.8;
    const x = loop(p * w + t * 16 * z + Math.sin(t * 0.7 + i) * 26, w + 40) - 20;
    const y = loop(q * h + t * 13 * z, h);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.5 * (i % 2 ? 1 : -1) + i);
    ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(t * 0.8 + i)));
    ctx.globalAlpha = 0.85 * (1 - (y / h) ** 6) * calm(box, x, y);
    ctx.fillStyle = under === 'spring' ? (dark ? '#f7bccb' : '#e58fa6') : ['#e2713a', '#d9a13b', '#b5482f'][i % 3];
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
