// Lunar New Year: paper lanterns strung over the place, and a dragon in the sky.
import { calm, dot, nearY, poly } from '../kit.js';

// Where the strings are tied, as [x, y] from left to right, one list a row.
function ties(s) {
  const { w, h, x0, W, H, U, small, marks, name } = s;
  const at = (a, b) => [small ? w * a : x0 + W * a, H - U * b];
  const low = [at(small ? -0.04 : 0.2, 0.09), at(0.56, small ? 0.11 : 0.1), at(1.03, 0.09)];
  // A phone has one string at most, across the city; elsewhere its lanterns hang at the houses.
  if (small) return [[], name === 'city' ? low : []];
  let high = [at(0.03, 0.24), at(0.52, 0.28), at(1.03, 0.23)];
  // The middle pole of the lower string stands beside a house, never before it.
  for (const p of marks.houses ?? []) if (low[1][0] > p[0] - 10 && low[1][0] < p[4] + 10) low[1][0] = p[4] + 11;
  if (name === 'city') high[1] = [marks.crown[0], marks.crown[1] + marks.crown[2] * 8];
  // On the harbor they stand on two of the roofs: a third number says where a pole ends.
  const mast = (q, up) => [q[2], q[3] - up, q[3] + 2];
  if (name === 'harbor') high = [high[0], mast(marks.houses[1], h * 0.09), mast(marks.houses.at(-2), h * 0.07), high[2]];
  if (name === 'drivein') {
    const [, , x, y, width] = marks.beam;
    high = [at(0.06, 0.2), [x - 6, y - 8], [x + width + 6, y - 8], high[2]];
  }
  if (name === 'cabin') high[1] = [marks.houses[0][2], marks.houses[0][3] - h * 0.05];
  return [high, low];
}

// Where a phone's lanterns hang, as [x, y, size].
function eaves(s) {
  const { h, marks, small, name } = s;
  if (!small || name === 'city') return [];
  if (name === 'drivein') {
    const [x, y] = marks.beam;
    return [-18, 18].map((q) => [x + q, y - 4, 5]);
  }
  return marks.houses.flatMap((q) => [0, 4].map((i) => [q[i], q[1], 5]));
}

// Slender poles for the ties that nothing else holds.
function poles(s) {
  const { ctx, w, name } = s;
  s.marks.rows = ties(s);
  s.marks.hung = eaves(s);
  s.marks.rows.forEach((row, n) => {
    row.forEach(([x, y, foot], i) => {
      const held = !n && i && i < row.length - 1 && name !== 'harbor';
      if (x < 0 || x > w || held) return;
      ctx.fillStyle = s.L(0.8);
      ctx.fillRect(x - 1.5, y - 4, 3, (foot ?? nearY(s, x) + 4) - y + 4);
    });
  });
}

// A lantern hanging from 0, 0.
function shape(ctx, k, alpha, dark) {
  const gold = dark ? '#f1c465' : '#b98420';
  const oval = (colour, strength, rx, ry) => {
    ctx.globalAlpha = alpha * strength;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(0, k * 1.35, k * rx, k * ry, 0, 0, 7);
    ctx.fill();
  };
  if (dark) oval('#ff9a55', 0.14, 1.9, 1.9);
  oval('#cf3f31', 1, 1, 0.86);
  oval('#ffb45c', dark ? 0.6 : 0.35, 0.45, 0.68);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = gold;
  // Cord, caps and tassel.
  for (const [y, x, deep] of [[0, 0.05, 0.5], [0.36, 0.46, 0.28], [2.08, 0.46, 0.28], [2.36, 0.08, 0.5], [2.75, 0.3, 0.95]]) ctx.fillRect(-k * x, k * y, k * x * 2, k * deep);
}

// Each kind is drawn once and then stamped, where there is a page to draw it on.
function lantern(s, x, y, k) {
  const { ctx, dark, w, state } = s;
  const alpha = calm(s.box, x, y, k * 2);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(s.t * 0.8 + x * 0.019) * 0.09);
  if (typeof document === 'undefined') shape(ctx, k, alpha, dark);
  else {
    const q = ctx.canvas?.width / w || 1;
    const key = [k, dark, q].join();
    let made = (state.cut ||= {})[key];
    if (!made) {
      made = state.cut[key] = document.createElement('canvas');
      made.width = made.height = k * 5 * q;
      const c = made.getContext('2d');
      c.setTransform(q, 0, 0, q, k * 2.5 * q, k * q);
      shape(c, k, 1, dark);
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(made, -k * 2.5, -k, k * 5, k * 5);
  }
  ctx.restore();
}

function strings(s, rows, hung) {
  const { ctx, w, small, dark, box } = s;
  const size = small ? 7.5 : s.h * 0.015;
  const lamps = [...hung];
  ctx.strokeStyle = s.obj;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  rows.forEach((row, n) => {
    for (let i = 1; i < row.length; i++) {
      const [x1, y1] = row[i - 1];
      const [x2, y2] = row[i];
      const at = (q) => [x1 + (x2 - x1) * q, y1 + (y2 - y1) * q + ((x2 - x1) * 0.07 + 4) * 4 * q * (1 - q)];
      // The cord stops short of the words.
      for (let q = 0; q < 0.99; q += 0.1) {
        if (calm(box, ...at(q + 0.05), 40) < 1) continue;
        ctx.moveTo(...at(q));
        ctx.lineTo(...at(q + 0.1));
      }
      const k = n ? size * 0.8 : size;
      const count = Math.max(1, Math.round((x2 - x1) / (k * 4.4)));
      for (let j = 0; j < count; j++) {
        const [x, y] = at((j + 0.5) / count);
        if (x > -k && x < w + k) lamps.push([x, y, k]);
      }
    }
  });
  ctx.stroke();
  for (const q of lamps) lantern(s, ...q);
}

function flame(ctx, colour, x, y, dx, dy, width) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x - width, y);
  ctx.quadraticCurveTo(x - width * 0.2 + dx * 0.3, y + dy, x + dx, y + dy * 0.8);
  ctx.quadraticCurveTo(x + width + dx * 0.25, y + dy * 0.35, x + width, y);
  ctx.fill();
}

// Bezier curves from x, y: a line `width` wide, or filled where that is 0.
function curve(ctx, colour, width, x, y, ...curves) {
  ctx.strokeStyle = ctx.fillStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (const c of curves) ctx.bezierCurveTo(...c);
  if (width) ctx.stroke();
  else ctx.fill();
}

// The head, looking left, 10 to half the neck.
function head(s, red, gold, deep) {
  const { ctx, t } = s;
  const wave = Math.sin(t * 1.2) * 3;
  // Mane, streaming back.
  for (const [x, y, dx, dy, colour] of [[4, -8, 30, -12, gold], [8, -2, 32, -2, deep], [6, 6, 30, 9, gold]]) flame(ctx, colour, x, y, dx + wave, dy, 7);
  // Antlers.
  curve(ctx, gold, 3, 0, -11, [6, -22, 14, -22, 25, -27]);
  // The lower jaw, open.
  curve(ctx, red, 0, 4, 4, [-6, 8, -14, 14, -23, 13], [-20, 19, -2, 22, 12, 9]);
  // Skull, brow and the long snout with its turned-up nose.
  curve(ctx, red, 0, 10, 8, [14, -6, 8, -15, -1, -15], [-8, -15, -9, -8, -14, -7], [-18, -7, -20, -13, -26, -11], [-31, -9, -30, -2, -27, 2], [-18, 0, -8, 0, -2, 4], [2, 9, 6, 10, 10, 8]);
  // Teeth.
  flame(ctx, '#f6efe4', -22, 1, 0, 5, 1.6);
  dot(ctx, -6, -7, 4, '#fff6e0');
  dot(ctx, -7, -7, 2, '#1a0f0c');
  // Whiskers and beard.
  curve(ctx, gold, 1.4, -26, -7, [-40, -18, -30, -26 + wave, -14, -30 + wave * 2]);
}

// A phone's dragon flies alone under the words, or where that is too tight, in the sky above them.
function perch(s, marks) {
  const { w, h, box } = s;
  // The highest thing on the land.
  const land = marks.beam ? marks.beam[3] - 6 : marks.houses ? Math.min(...marks.houses.map((q) => q[3])) : s.H - s.U * 0.29;
  const under = box && land - box[3] >= 52;
  const over = box?.[1] ?? h * 0.35;
  const k = under ? 5.3 : 6;
  const left = w * (under ? 0.1 : 0.34) + k * 8;
  const middle = under ? box[3] + 24 : over * (over > 120 ? 0.6 : 0.46);
  return { k, left, length: w * 0.95 - k * 5.4 - left, middle, swell: 5 };
}

// A wide scene's keeps beside the words, and where there is no room there it flies as a phone's does.
function course(s, marks) {
  const { w, h, t, x0, W, box } = s;
  const k = h * 0.021;
  let left = x0 + W * 0.17 + Math.sin(t * 0.11) * W * 0.05;
  let length = W * 0.5;
  if (box) {
    left = Math.max(left, box[2] + k * 8);
    length = Math.min(length, w - left - k * 3);
    if (length < k * 16) return perch(s, marks);
  }
  return { k, left, length, middle: h * 0.235, swell: h * 0.055 };
}

function dragon(s, marks) {
  const { ctx, t, small, dark, box } = s;
  const { k, left, length, middle, swell } = (small ? perch : course)(s, marks);
  const red = '#c63c31';
  const gold = dark ? '#eab653' : '#c4891f';
  const deep = '#dc7230';
  const N = 36;
  const spine = [];
  for (let i = 0; i <= N; i++) {
    const q = i / N;
    spine.push([left + q * length, middle + Math.sin(q * 11 - t * 0.9) * swell * (0.35 + q * 0.65) + q * swell * 0.4, k * (1 - q ** 2 * 0.75)]);
  }
  const side = (i, by) => {
    const [x, y, r] = spine[i];
    const a = spine[Math.max(0, i - 1)];
    const b = spine[Math.min(N, i + 1)];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [x + (b[1] - a[1]) / d * r * by, y - (b[0] - a[0]) / d * r * by];
  };
  ctx.globalAlpha = 1;
  // The crest along its back, and the tail's plume.
  for (let i = 2; i < N; i += 2) {
    const [x, y] = side(i, 0.8);
    const r = spine[i][2];
    flame(ctx, gold, x, y, r * 1.5, -r * 1.25, r * 0.65);
  }
  const [tx, ty] = spine[N];
  for (const [dx, dy, colour] of [[4.6, -2.4, gold], [5.4, 0.2, red]]) flame(ctx, colour, tx - k * 0.4, ty, k * dx, k * dy, k * 0.5);
  // Two pairs of legs with five claws, the Chinese kind.
  for (const i of [7, 25]) {
    for (const way of [1, -1]) {
      const [x, y] = side(i + way, -0.7);
      const r = spine[i][2];
      const fx = x - r * (0.4 + way * 0.5);
      const fy = y + r * 1.6;
      curve(ctx, way > 0 ? red : '#93302a', r * 0.45, x, y, [x + r * 0.7, y + r * 0.7, x + r * 0.5, y + r * 1.4, fx, fy]);
      ctx.strokeStyle = gold;
      ctx.lineWidth = Math.max(0.8, k * 0.09);
      ctx.beginPath();
      for (let c = -0.9; c < 1; c += 0.45) {
        ctx.moveTo(fx, fy);
        ctx.quadraticCurveTo(fx - r * 0.5, fy + c * r * 0.5, fx - r * 0.7, fy + r * 0.3 + c * r * 0.7);
      }
      ctx.stroke();
    }
  }
  const along = (by) => spine.map((p, i) => side(i, by));
  const belly = along(-1).reverse();
  poly(s, red, [...along(1), ...belly]);
  poly(s, gold, [...along(-0.35), ...belly]);
  // The gold hoop where one segment meets the next.
  ctx.strokeStyle = gold;
  ctx.lineWidth = 1.6;
  for (let i = 3; i < N; i += 3) {
    ctx.beginPath();
    ctx.moveTo(...side(i, 0.9));
    ctx.quadraticCurveTo(...side(i + 1, 0.3), ...side(i, -1));
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(spine[0][0], spine[0][1]);
  ctx.rotate(Math.atan2(spine[1][1] - spine[0][1], spine[1][0] - spine[0][0]) * 0.6);
  ctx.scale(k / 10, k / 10);
  head(s, red, gold, deep);
  ctx.restore();
  // The pearl it is after.
  const px = spine[0][0] - k * 6.4;
  const py = middle;
  const a = calm(box, px, py, k * 2);
  ctx.globalAlpha = a;
  flame(ctx, deep, px, py - k * 0.4, k * 0.9, -k * 1.2, k * 0.4);
  dot(ctx, px, py, k * 0.65, '#fff0cc', a);
}

function live(s, marks) {
  dragon(s, marks);
  strings(s, marks.rows, marks.hung);
}

export default { paint: poles, live, moon: false, crown: () => ['#ff6a4d', '#f1c465'] };
