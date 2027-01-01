import { calm, dash, fir, loop, mix, nearY, poly } from '../kit.js';

// Labor Day weekend: the last sails of the summer, and kites where there is no shore.

// Where the day's things begin on a wide page: the lower left, under the words, stays calm.
function left({ w, box }) {
  return Math.max(w * 0.42, (box ? box[0] : w * 0.07) + 264) + 14;
}

// A boat `k` long on its waterline at y, going `way` (1 or -1), with its reflection.
function boat(s, x, y, k, way, cloth, seen = 1) {
  const { ctx, t, dark, obj, box } = s;
  const alpha = seen * calm(box, x, y - k * 0.6, k * 0.6);
  const px = (v) => x + v * k * way;
  const sail = (colour, points) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(px(points[0]), y - points[1] * k);
    ctx.quadraticCurveTo(px(points[2]), y - points[3] * k, px(points[4]), y - points[5] * k);
    ctx.quadraticCurveTo(px(points[6]), y - points[7] * k, px(points[0]), y - points[1] * k);
    ctx.fill();
  };
  ctx.globalAlpha = alpha;
  // The mainsail behind the mast, full of wind, and the jib before it.
  sail(cloth, [0, 1.38, -0.42, 1, -0.56, 0.2, -0.24, 0.24]);
  sail(mix(cloth, obj, 0.2), [0.05, 1.22, 0.4, 0.7, 0.6, 0.19, 0.22, 0.27]);
  ctx.fillStyle = dark ? '#101a1c' : '#28443f';
  ctx.fillRect(px(0.02) - 0.6, y - k * 1.42, 1.2, k * 1.34);
  poly(s, dark ? '#101a1c' : '#28443f', [[px(-0.6), y - k * 0.15], [px(0.72), y - k * 0.18], [px(0.46), y + 1], [px(-0.46), y + 1]]);
  ctx.fillStyle = cloth;
  for (let i = 0; i < 7; i++) {
    const half = k * (0.42 - i * 0.05);
    ctx.globalAlpha = alpha * (0.34 - i * 0.04);
    ctx.fillRect(px(-0.12) - half + Math.sin(t * 0.8 + i * 1.9) * 2.5, y + 3 + i * k * 0.13, half * 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
}

// Whoever holds a string, standing at (x, y), one hand up. Returns where the hand is.
function holder(s, x, y) {
  const { ctx, h, small, obj } = s;
  const p = h * (small ? 0.028 : 0.048);
  const hand = [x + p * 0.22, y - p * 0.86];
  ctx.globalAlpha = 1;
  ctx.fillStyle = obj;
  ctx.beginPath();
  ctx.arc(x, y - p * 0.86, p * 0.13, 0, 7);
  ctx.fill();
  poly(s, obj, [[x - p * 0.13, y - p * 0.7], [x + p * 0.11, y - p * 0.7], [x + p * 0.2, y], [x + p * 0.07, y], [x, y - p * 0.3], [x - p * 0.09, y], [x - p * 0.22, y]]);
  ctx.strokeStyle = obj;
  ctx.lineWidth = p * 0.09;
  ctx.beginPath();
  ctx.moveTo(x, y - p * 0.63);
  ctx.lineTo(...hand);
  ctx.stroke();
  return hand;
}

// A kite held by somebody at (px, py), swaying about (x, y).
function kite(s, x, y, px, py, k, colour, i) {
  const { ctx, t, box } = s;
  const [gx, gy] = holder(s, px, py);
  const cx = x + Math.sin(t * 0.37 + i * 2) * k * 1.2;
  const cy = y + Math.sin(t * 0.61 + i) * k * 0.5;
  const alpha = calm(box, cx, cy, k * 2);
  const a = 0.25 + Math.sin(t * 0.37 + i * 2 + 1) * 0.16;
  ctx.strokeStyle = s.obj;
  ctx.lineWidth = 0.8;
  ctx.globalAlpha = alpha * 0.45;
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.quadraticCurveTo((gx + cx) / 2 + k * 2, (gy + cy) / 2 + k * 2, cx, cy);
  ctx.stroke();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(a);
  ctx.globalAlpha = alpha;
  poly(s, colour, [[0, -k], [k * 0.7, -k * 0.25], [0, k * 1.15], [-k * 0.7, -k * 0.25]]);
  poly(s, mix(colour, '#3a2530', 0.25), [[0, -k], [k * 0.7, -k * 0.25], [0, k * 1.15]]);
  ctx.strokeStyle = colour;
  ctx.beginPath();
  const tail = (q) => [Math.sin(q * 7 - t * 2 + i) * k * 0.3 * q, k * (1.15 + q * 2.4)];
  for (let q = 0; q <= 1.001; q += 0.1) ctx.lineTo(...tail(q));
  ctx.stroke();
  for (const q of [0.35, 0.65, 0.95]) {
    const [bx, by] = tail(q);
    poly(s, colour, [[bx - k * 0.22, by - k * 0.12], [bx + k * 0.22, by + k * 0.12], [bx + k * 0.22, by - k * 0.12], [bx - k * 0.22, by + k * 0.12]]);
  }
  ctx.restore();
}

// The lake of the two places inland: [left, right, far shore, near shore].
function shore(s) {
  const { w, h, small, name } = s;
  if (small) return [-20, w + 20, h * 0.912, h * 0.965];
  // Right of the words: before the cabin, or at the drive-in beyond the last car, under the hut.
  if (name === 'drivein') return [w * 0.715, w * 0.9, h * 0.905, h * 0.958];
  const a = Math.max(w * 0.445, left(s));
  return [a, Math.max(a + w * 0.18, w * 0.67), h * 0.884, h * 0.954];
}

function lake(s) {
  const { ctx, dark, hor, top, obj } = s;
  const [a, b, y0, y1] = shore(s);
  const mid = (y0 + y1) / 2;
  const span = b - a;
  const water = mix(mix(hor, top, dark ? 0.2 : 0.55), obj, dark ? 0.12 : 0.2);
  ctx.fillStyle = water;
  ctx.beginPath();
  ctx.moveTo(a, mid);
  ctx.bezierCurveTo(a + span * 0.1, y0 - 3, a + span * 0.35, y0 + 4, a + span * 0.55, y0);
  ctx.bezierCurveTo(a + span * 0.75, y0 - 3, b - span * 0.04, y0 + 2, b, mid);
  ctx.bezierCurveTo(b - span * 0.12, y1 + 2, a + span * 0.6, y1 - 3, a + span * 0.4, y1);
  ctx.bezierCurveTo(a + span * 0.2, y1 + 3, a, mid + 6, a, mid);
  ctx.fill();
  // The far bank's trees, upside down in it.
  ctx.save();
  ctx.clip();
  const trees = [[a, y0 - 6]];
  for (let x = a; x < b; x += 11) trees.push([x, y0 + 5], [x + 5.5, y0 + 9 + ((x - a) * 7 % 13)]);
  trees.push([b, y0 - 6]);
  ctx.globalAlpha = 0.28;
  poly(s, obj, trees);
  ctx.restore();
  ctx.strokeStyle = mix(hor, '#ffffff', 0.35);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 16; i++) {
    const x = a + span * (0.08 + (i * 0.37) % 0.8);
    const y = y0 + 5 + (y1 - y0 - 10) * ((i * 0.61) % 1);
    dash(ctx, s.box, 0.4, x, y, x + span * 0.05, y);
  }
  ctx.globalAlpha = 1;
}

// A low sun, and inland the water.
function back(s) {
  const { ctx, w, h, H, small, dark, name } = s;
  const x = small ? w * 0.3 : w * (name === 'drivein' ? 0.56 : 0.62);
  const y = H - h * (small ? 0.1 : 0.115);
  const R = h * (small ? 0.03 : 0.05);
  ctx.fillStyle = dark ? '#ffd28a' : '#fff0c8';
  for (const [k, alpha] of [[2.4, 0.08], [1.6, 0.14], [1, 0.95]]) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, R * k, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function paint(s) {
  const { w, h, H, small, name } = s;
  // A phone's drive-in has no open ground for a lake: only the kites fly there.
  if (name !== 'cabin' && (name !== 'drivein' || small)) return;
  lake(s);
  if (!small) return;
  // On a phone the water lies behind what stands in front, which is drawn once more.
  const tall = Math.min(h, 600);
  for (const [k, size] of [[0.35, 0.3], [0.41, 0.2], [0.75, 0.26], [0.85, 0.36]]) fir(s, w * k, H + h * 0.13, tall * size, s.L(0.84));
}

function live(s) {
  const { w, h, H, t, small, dark, name } = s;
  const cloth = dark ? '#f4d9bd' : '#fffaf0';
  const red = dark ? '#e0795f' : '#c9533f';
  if (name === 'city' || name === 'harbor') {
    const low = h * 0.945 - H;
    const from = small ? -40 : Math.max(w * 0.46, left(s) + h * 0.05);
    const span = w + 60 - from;
    const fleet = [[0.66, 0.34, 3.4, 0.066, cloth], [0.22, 0.62, -5, 0.092, red], [0.44, 0.2, 2.6, 0.044, cloth]];
    for (const [p, deep, speed, size, colour] of fleet) {
      const x = from + loop((small ? p * 1.25 : p) * span + t * speed, span);
      // Wide, a boat comes and goes by fading: its water does not reach under the words.
      boat(s, x, H + low * deep, h * size * (small ? 0.72 : 1.1), speed > 0 ? 1 : -1, colour, small ? 1 : Math.max(0, Math.min(1, (x - from) / 60)));
    }
    return;
  }
  if (name === 'cabin' || !small) {
    // Each boat keeps to its own end of the lake.
    const [a, b, y0, y1] = shore(s);
    const deep = y1 - y0;
    boat(s, a + (b - a) * (0.29 + 0.11 * Math.sin(t * 0.06)), y0 + deep * 0.38, h * (small ? 0.032 : 0.042), Math.cos(t * 0.06) < 0 ? -1 : 1, cloth);
    boat(s, a + (b - a) * (0.7 - 0.11 * Math.sin(t * 0.07 + 1)), y0 + deep * 0.68, h * (small ? 0.04 : 0.052), Math.cos(t * 0.07 + 1) > 0 ? -1 : 1, red);
  }
  // Each kite: where it flies (x, y) and where its holder stands, as shares of the width and height.
  const top = s.box ? s.box[3] / h : 0.4;
  let spots;
  if (name === 'drivein') spots = small ? [[0.14, top + 0.12, 0.13], [0.28, top + 0.05, 0.31]] : [[0.48, 0.44, 0.535], [0.555, 0.25, 0.628]];
  else spots = small ? [[0.2, top + 0.09, 0.28], [0.74, top + 0.05, 0.76]] : [[0.58, 0.42, 0.555], [0.92, 0.27, 0.775]];
  for (const [i, [x, y, g]] of spots.entries()) {
    kite(s, w * x, h * y, w * g, nearY(s, w * g) + 3, h * (small ? 0.016 - i * 0.003 : 0.028 - i * 0.006), i ? (dark ? '#f2c46d' : '#d79a2b') : red, i);
  }
}

export default { back, paint, live, sky: [['#2a3553', '#99647a', '#f5a563'], ['#aacfe0', '#f1ddcb', '#ffc696']], moon: false, stars: 30, warm: '#ffd08a' };
