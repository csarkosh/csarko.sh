import { calm, mix, nearY, rng } from '../kit.js';

// Cinco de Mayo: papel picado, cut paper strung over the place.
const PAPER = ['#d9628c', '#3fa9a2', '#e0854a', '#dcb24c', '#8d70b5'];

// The lines as [x1, y1, x2, y2, sag, width of a banner].
function lines(s, marks) {
  const { w, h, small, box, name, H } = s;
  if (small) {
    // One string, close under the words, and where the land leaves no room there, across the sky above them.
    const land = marks.beam ? marks.beam[3] - 6 : marks.houses ? Math.min(...marks.houses.map((q) => q[3])) : H - s.U * 0.29;
    if (!box) return [[-12, h * 0.4, w + 12, h * 0.4 + 6, 10, 24]];
    if (land - box[3] >= 44) return [[-12, box[3] + 3, w + 12, box[3] + 7, 8, 24]];
    const y = box[1] > 120 ? box[1] * 0.45 : 1;
    return [[-12, y, w + 12, y + 5, 14, 26]];
  }
  const left = box ? box[2] + 20 : w * 0.43;
  const low = box ? box[3] + 14 : h * 0.55;
  const out = [[left, -10, w + 14, h * 0.17, h * 0.13, 42], [-14, low, w + 14, h * 0.3, h * 0.1, 36]];
  if (name === 'city') out.push([w * 0.62, H - h * 0.035, marks.tank[0] - 5 * marks.tank[2], marks.tank[1] - 22 * marks.tank[2], 22, 17]);
  else if (name === 'harbor') for (const [a, b, c, d] of marks.string.filter((v, i) => i % 2 === 0)) out.push([a, b, c, d, 8, 11]);
  else if (name === 'drivein') for (const [a, b, c, d] of marks.string) out.push([a, b, c, d, 16, 17]);
  else {
    const [a, b, , , c] = marks.houses[0];
    out.push([a - 130, b - 24, a, b - 2, 9, 17], [c, b - 2, c + 130, b - 24, 9, 17]);
  }
  return out;
}

// Poles for the ends that would hang from nothing.
function poles(s) {
  const { ctx, h, H, name, marks, small, w } = s;
  if (small) return;
  const ends = [];
  if (name === 'city') ends.push([w * 0.62, H - h * 0.035]);
  if (name === 'cabin') {
    const q = marks.houses[0];
    ends.push([q[0] - 130, q[1] - 24], [q[4] + 130, q[1] - 24]);
  }
  ctx.fillStyle = s.obj;
  for (const [x, y] of ends) ctx.fillRect(x - 1.5, y - 3, 3, nearY(s, x) - y + 6);
}

function hole(ctx, x, y, a, b) {
  ctx.moveTo(x, y - b);
  ctx.lineTo(x + a, y);
  ctx.lineTo(x, y + b);
  ctx.lineTo(x - a, y);
  ctx.closePath();
}

// Each banner's shape is cut once and kept, so that a banner costs one fill a picture.
const CUT = {};

function banner(ctx, k, kind) {
  // Where there is no Path2D (the tests) it is cut on the canvas itself.
  if (typeof Path2D !== 'function') {
    ctx.beginPath();
    cut(ctx, k, kind);
    ctx.fill('evenodd');
    return;
  }
  const key = k + ':' + kind;
  if (!CUT[key]) cut(CUT[key] = new Path2D(), k, kind);
  ctx.fill(CUT[key], 'evenodd');
}

// One banner, k wide, from its top edge's middle. The holes show the sky.
function cut(ctx, k, kind) {
  const u = k / 20;
  const deep = 16 * u;
  ctx.moveTo(-10 * u, 0);
  ctx.lineTo(10 * u, 0);
  ctx.lineTo(10 * u, deep);
  for (let i = 4; i >= 0; i--) {
    ctx.quadraticCurveTo((i * 4 - 8) * u, deep + 5 * u, (i * 4 - 10) * u, deep);
  }
  ctx.closePath();
  const y = 8.6 * u;
  if (k < 20) {
    hole(ctx, 0, y, 4 * u, 4.5 * u);
    hole(ctx, -6 * u, y, 2 * u, 2.5 * u);
    hole(ctx, 6 * u, y, 2 * u, 2.5 * u);
  } else {
    // A flower or a sun of eight cuts, and a row of small ones above and below.
    for (let i = 0; i < 8; i++) {
      const c = Math.cos(i * 0.785);
      const d = Math.sin(i * 0.785);
      const at = (far, side) => [(c * far - d * side) * u, y + (d * far + c * side) * u];
      ctx.moveTo(...at(1.7, 0));
      if (kind) {
        ctx.quadraticCurveTo(...at(4, 1.9), ...at(5.4, 0));
        ctx.quadraticCurveTo(...at(4, -1.9), ...at(1.7, 0));
      } else {
        ctx.lineTo(...at(5.6, 1));
        ctx.lineTo(...at(5.6, -1));
      }
      ctx.closePath();
    }
    for (const x of [-7.6, 7.6]) {
      for (const v of [3.4, 8.6, 13.8]) hole(ctx, x * u, v * u, 1.2 * u, 1.8 * u);
    }
    for (const x of [-3.6, 0, 3.6]) {
      hole(ctx, x * u, 1.8 * u, 1.2 * u, u);
      hole(ctx, x * u, 15.4 * u, 1.2 * u, u);
    }
  }
}

function strung(s, marks) {
  const { ctx, t, dark, box, w } = s;
  const r = rng(55);
  let n = 0;
  for (const [x1, y1, x2, y2, sag, k] of lines(s, marks)) {
    const at = (q) => [x1 + (x2 - x1) * q, y1 + (y2 - y1) * q + sag * 4 * q * (1 - q) + Math.sin(t * 0.8 + q * 5 + y1) * 1.5 * Math.sin(q * 3.14)];
    ctx.strokeStyle = dark ? '#cbbfae' : '#5d6f66';
    ctx.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const [a, b] = at(i / 16);
      const [c, d] = at((i + 1) / 16);
      ctx.globalAlpha = 0.5 * calm(box, (a + c) / 2, (b + d) / 2, 20);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, d);
      ctx.stroke();
    }
    const many = Math.max(1, Math.floor(Math.hypot(x2 - x1, y2 - y1) / (k * 1.16)));
    for (let i = 0; i < many; i++) {
      const q = (i + 0.5) / many;
      const [x, y] = at(q);
      const colour = n++;
      const phase = r() * 2 + n * 0.55;
      if (x < -k || x > w + k) continue;
      const [a, b] = at(q - 0.02);
      const [c, d] = at(q + 0.02);
      const wave = Math.sin(t * 1.3 - phase);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(d - b, c - a));
      ctx.transform(1, 0, wave * 0.16 + 0.07, 0.93 + 0.07 * Math.cos(t * 1.7 - phase), 0, 0);
      ctx.globalAlpha = (dark ? 0.86 : 0.92) * calm(box, x, y + k * 0.4, k * 0.6);
      ctx.fillStyle = mix(PAPER[colour % 5], dark ? s.obj : '#ffffff', (dark ? 0.14 : 0.05) + Math.max(0, wave) * 0.1);
      banner(ctx, k, colour % 2);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
}

export default { paint: poles, live: strung, crown: () => ['#e77fa0', '#52bdb4'] };
