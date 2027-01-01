// Mardi Gras: beads thrown over everything that has an edge, and confetti coming down.
import { calm, loop, nearY } from '../kit.js';

const COLOURS = ['#a366da', '#3cb371', '#edbc3f'];

// A strand of beads hung from a to b, `sag` deep in the middle.
function strand(s, colour, x1, y1, x2, y2, sag, r) {
  const { ctx } = s;
  const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1 + (x1 === x2 ? 0 : sag * 1.6)) / (r * 2.1)));
  ctx.fillStyle = colour;
  ctx.beginPath();
  const shine = [];
  for (let i = 0; i <= n; i++) {
    const q = i / n;
    const x = x1 + (x2 - x1) * q;
    const y = y1 + (y2 - y1) * q + sag * 4 * q * (1 - q);
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, 7);
    shine.push([x - r * 0.3, y - r * 0.35]);
    if (i % 11 === 5) s.marks.beads.push([x, y]);
  }
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.globalAlpha = 0.45;
  for (const [x, y] of shine) ctx.fillRect(x - r * 0.25, y - r * 0.25, r * 0.6, r * 0.6);
  ctx.globalAlpha = 1;
}

// Three strands, one of each colour, one below another.
function swag(s, x1, y1, x2, y2, sag, r, turn = 0) {
  COLOURS.forEach((c, i) => strand(s, COLOURS[(i + turn) % 3], x1, y1 + i * r * 0.4, x2, y2 + i * r * 0.4, sag * (1 + i * 0.42), r));
}

// Loops of beads hanging straight down from a knot.
function bunch(s, x, y, long, r) {
  [[-2.2, 0.72, 0], [0, 1, 1], [2.2, 0.6, 2]].forEach(([dx, k, i]) => strand(s, COLOURS[i], x, y, x + dx * r, y + long * k, 0, r));
}

// A length of iron balcony rail in front of it all.
function balcony(s, from, top, r) {
  const { ctx, w, h, U } = s;
  const iron = s.obj;
  ctx.strokeStyle = iron;
  ctx.fillStyle = iron;
  ctx.fillRect(from, top, w - from, 5);
  ctx.fillRect(from, top + U * 0.017, w - from, 2);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = from + 2; x < w; x += 13) {
    ctx.moveTo(x, top);
    ctx.lineTo(x, h);
  }
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = from + 8.5; x < w; x += 26) {
    ctx.moveTo(x + 5.5, top + U * 0.042);
    ctx.ellipse(x, top + U * 0.042, 5.5, U * 0.017, 0, 0, 7);
  }
  ctx.stroke();
  const step = 104;
  for (let i = 0, x = from + 2; x < w; i++, x += step) {
    swag(s, x, top + 3, x + step, top + 3, U * 0.018, r, i);
    ctx.fillStyle = iron;
    ctx.fillRect(x - 3, top - 7, 6, h - top + 7);
    ctx.beginPath();
    ctx.arc(x, top - 8, 5, 0, 7);
    ctx.fill();
    if (i % 2) bunch(s, x, top, U * 0.06, r);
  }
}

// A porch on the front of the cabin.
function porch(s, r) {
  const { ctx, h, H, marks } = s;
  const [left, eaves, , , right] = marks.houses[0];
  const base = H + h * 0.11;
  const out = (right - left) * 0.14;
  ctx.fillStyle = s.obj;
  ctx.fillRect(left - out, eaves - 3, right - left + out * 2, 6);
  ctx.fillRect(left - out, base - h * 0.028, right - left + out * 2, 3);
  ctx.fillRect(left - out - 3, base, right - left + out * 2 + 6, 5);
  const posts = [left - out + 2, left + (right - left) * 0.5, right + out - 2];
  for (const x of posts) ctx.fillRect(x - 2, eaves, 4, base - eaves);
  for (let x = left - out + 8; x < right + out; x += 9) ctx.fillRect(x, base - h * 0.028, 1.5, h * 0.028);
  for (let i = 0; i < 2; i++) {
    swag(s, posts[i], eaves + 3, posts[i + 1], eaves + 3, h * 0.013, r, i);
    strand(s, COLOURS[(i + 1) % 3], posts[i], base - h * 0.027, posts[i + 1], base - h * 0.027, h * 0.017, r);
  }
  bunch(s, posts[0], eaves, h * 0.085, r);
  bunch(s, posts[2], eaves, h * 0.085, r);
}

function paint(s) {
  const { ctx, w, h, H, U, small, x0, W, marks, name } = s;
  const r = small ? 2.3 : 2.7;
  marks.beads = [];
  ctx.globalAlpha = 1;
  if (name === 'city') {
    const [x, y, u] = marks.crown;
    swag(s, x - u * 1.5, y, x + u * 1.5, y, u * 2, r * 0.75);
    swag(s, x - u * 2.8, y + u * 3, x + u * 2.8, y + u * 3, u * 2.8, r * 0.75, 1);
    swag(s, x - u * 4, y + u * 8, x + u * 4, y + u * 8, u * 3.2, r * 0.75, 2);
    balcony(s, small ? -8 : x0 + W * 0.22, nearY(s, w * 0.75) - U * 0.11, r);
  }
  if (name === 'harbor') {
    const [x, y, width] = marks.pier;
    for (let i = 0; i < 4; i++) swag(s, x + width * i / 4, y + 2, x + width * (i + 1) / 4, y + 2, h * 0.018, r, i);
    bunch(s, x + W * 0.31 + 1.5, H - h * 0.02, h * 0.05, r);
    marks.houses.forEach(([left, eaves, , , right], i) => swag(s, left - 2, eaves, right + 2, eaves, h * 0.012, r * 0.85, i));
  }
  if (name === 'drivein') {
    const [, , x, y, width] = marks.beam;
    const n = small ? 3 : 4;
    const step = (width + 12) / n;
    for (let i = 0; i < n; i++) swag(s, x - 6 + i * step, y - 5, x - 6 + (i + 1) * step, y - 5, h * 0.022, r * 1.15, i);
    for (let i = 0; i <= n; i++) if (i % n === 0 || i === 2) bunch(s, x - 6 + i * step, y - 5, h * (i % n ? 0.05 : 0.14), r);
  }
  if (name === 'cabin') porch(s, r * 0.8);
}

function live(s, marks) {
  const { ctx, w, h, t, dark, many, box, flock } = s;
  // A bead catches the light, now and then.
  ctx.fillStyle = '#fff';
  marks.beads.forEach(([x, y], i) => {
    const b = Math.max(0, Math.sin(t * 0.7 + i * 2.4)) ** 8;
    ctx.globalAlpha = b * 0.8;
    ctx.beginPath();
    ctx.arc(x, y, 1.7, 0, 7);
    ctx.fill();
  });
  flock(Math.round(70 * many), (i, p, q, z, u) => {
    const x = loop(p * w + Math.sin(t * 0.5 + i) * 22, w);
    const y = loop(q * h + t * (9 + z * 9), h);
    const flip = Math.cos(t * (0.8 + u) + i);
    ctx.fillStyle = COLOURS[i % 3];
    ctx.globalAlpha = (dark ? 0.75 : 0.85) * (1 - (y / h) ** 8) * calm(box, x, y);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.3 * (i % 2 ? 1 : -1) + i);
    ctx.fillRect(-2.5 - z, -2 * flip, 5 + z * 2, 4 * flip + 0.6);
    ctx.restore();
  });
}

// Beads over the logo, on the hat's own small board.
function hat() {
  let out = '';
  [6, 9, 12].forEach((sag, n) => {
    for (let i = 0; i <= 19; i++) {
      const q = i / 19;
      out += '<circle cx="' + (-13 + 61 * q).toFixed(1) + '" cy="' + (25 - 8 * q + sag * 4 * q * (1 - q) * 0.8).toFixed(1) + '" r="1.7" fill="' + COLOURS[n] + '"/>';
    }
  });
  for (let i = 1; i < 9; i++) out += '<circle cx="-13" cy="' + (25 + i * 2.8).toFixed(1) + '" r="1.7" fill="' + COLOURS[i % 3] + '"/>';
  return out;
}

export default { paint, live, hat, crown: () => ['#a366da', '#edbc3f'] };
