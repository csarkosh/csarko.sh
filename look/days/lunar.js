// Lunar New Year: paper lanterns strung over the place, and a dragon in the sky.
import { calm, dash, mix, nearY, poly } from '../kit.js';

// Where the strings are tied, as [x, y] from left to right, one list a row.
function ties(s) {
  const { w, h, x0, W, H, U, small, marks, name } = s;
  const at = (a, b) => [small ? w * a : x0 + W * a, H - U * b];
  const low = [at(small ? -0.04 : 0.2, 0.09), at(0.56, small ? 0.11 : 0.1), at(1.03, 0.09)];
  let high = [at(small ? -0.04 : 0.03, 0.24), at(0.52, 0.28), at(1.03, 0.23)];
  // The middle pole of the lower string stands beside a house, never before it.
  const q = marks.houses?.find((p) => low[1][0] > p[0] - 10 && low[1][0] < p[4] + 10);
  if (q) low[1][0] = q[4] + 11;
  if (name === 'city') high[1] = [marks.crown[0], marks.crown[1] + marks.crown[2] * 8];
  // On the harbor they stand on two of the roofs: a third number says where a pole ends.
  const mast = (q, up) => [q[2], q[3] - up, q[3] + 2];
  if (name === 'harbor') high = [high[0], mast(marks.houses[1], h * 0.09), mast(marks.houses.at(-2), h * 0.07), high[2]];
  if (name === 'drivein') {
    const [, , x, y, width] = marks.beam;
    high = [at(small ? -0.04 : 0.06, 0.2), [x - 6, y - 8], [x + width + 6, y - 8], high[2]];
  }
  if (name === 'cabin') high[1] = [marks.houses[0][2], marks.houses[0][3] - h * 0.05];
  return [high, low];
}

// Slender poles for the ties that nothing else holds.
function poles(s) {
  const { ctx, w, name } = s;
  s.marks.rows = ties(s);
  ctx.fillStyle = s.L(0.8);
  s.marks.rows.forEach((row, n) => {
    row.forEach(([x, y, foot], i) => {
      const held = !n && i && i < row.length - 1 && name !== 'harbor' && (name !== 'drivein' || i < 3);
      if (x < 0 || x > w || held) return;
      ctx.fillRect(x - 1.5, y - 4, 3, (foot ?? nearY(s, x) + 4) - y + 4);
      ctx.beginPath();
      ctx.arc(x, y - 4, 3, 0, 7);
      ctx.fill();
    });
  });
}

function lantern(s, x, y, k, swing, far) {
  const { ctx, dark, t } = s;
  const alpha = calm(s.box, x, y, k * 2);
  const red = far ? mix('#cf3f31', s.hor, 0.18) : '#cf3f31';
  const gold = dark ? '#f1c465' : '#b98420';
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(swing);
  if (dark) {
    ctx.globalAlpha = alpha * (0.13 + 0.02 * Math.sin(t * 1.3 + x));
    ctx.fillStyle = '#ff9a55';
    ctx.beginPath();
    ctx.arc(0, k * 1.35, k * 1.9, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = gold;
  ctx.fillRect(-0.5, 0, 1, k * 0.5);
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.ellipse(0, k * 1.35, k, k * 0.86, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#ffb45c';
  ctx.globalAlpha = alpha * (dark ? 0.6 : 0.35);
  ctx.beginPath();
  ctx.ellipse(0, k * 1.35, k * 0.45, k * 0.68, 0, 0, 7);
  ctx.fill();
  // Ribs.
  ctx.globalAlpha = alpha * 0.5;
  ctx.strokeStyle = '#7e1f1a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(0, k * 1.35, k * 0.62, k * 0.86, 0, 0, 7);
  ctx.moveTo(0, k * 0.5);
  ctx.lineTo(0, k * 2.2);
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = gold;
  ctx.fillRect(-k * 0.46, k * 0.36, k * 0.92, k * 0.28);
  ctx.fillRect(-k * 0.46, k * 2.08, k * 0.92, k * 0.28);
  // The tassel lags behind the swing.
  ctx.translate(0, k * 2.36);
  ctx.rotate(swing * 0.8);
  ctx.fillRect(-0.6, 0, 1.2, k * 0.45);
  poly(s, gold, [[-k * 0.16, k * 0.4], [k * 0.16, k * 0.4], [k * 0.34, k * 1.35], [-k * 0.34, k * 1.35]]);
  ctx.restore();
}

function strings(s, rows) {
  const { ctx, w, t, small, dark } = s;
  const size = small ? 7.5 : s.h * 0.015;
  for (let n = rows.length - 1; n >= 0; n--) {
    const row = rows[n];
    for (let i = 1; i < row.length; i++) {
      const [x1, y1] = row[i - 1];
      const [x2, y2] = row[i];
      const sag = (x2 - x1) * 0.07 + 4;
      const y = (q) => y1 + (y2 - y1) * q + sag * 4 * q * (1 - q);
      ctx.strokeStyle = dark ? '#0d1c1d' : '#3c5249';
      ctx.lineWidth = 1;
      for (let q = 0; q < 0.99; q += 0.1) dash(ctx, s.box, 0.8, x1 + (x2 - x1) * q, y(q), x1 + (x2 - x1) * (q + 0.1), y(q + 0.1));
      const k = n ? size * 0.8 : size;
      const count = Math.max(1, Math.round((x2 - x1) / (k * 4.4)));
      for (let j = 0; j < count; j++) {
        const q = (j + 0.5) / count;
        const x = x1 + (x2 - x1) * q;
        if (x > -k && x < w + k) lantern(s, x, y(q), k, Math.sin(t * 0.8 + x * 0.019 + n * 2) * 0.09, n);
      }
    }
  }
}

function flame(ctx, colour, x, y, dx, dy, width) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x - width, y);
  ctx.quadraticCurveTo(x - width * 0.2 + dx * 0.3, y + dy, x + dx, y + dy * 0.8);
  ctx.quadraticCurveTo(x + width + dx * 0.25, y + dy * 0.35, x + width, y);
  ctx.fill();
}

function curve(ctx, colour, width, points) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  ctx.bezierCurveTo(...points[1], ...points[2], ...points[3]);
  ctx.stroke();
}

function shapeOf(ctx, colour, start, curves) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(...start);
  for (const c of curves) ctx.bezierCurveTo(...c);
  ctx.fill();
}

// The head, looking left, 10 to half the neck.
function head(s, red, gold, deep) {
  const { ctx, t } = s;
  const wave = Math.sin(t * 1.2) * 3;
  ctx.lineCap = 'round';
  // Mane, streaming back.
  for (const [x, y, dx, dy, colour] of [[4, -8, 30, -12, gold], [8, -2, 32, -2, deep], [6, 6, 30, 9, gold], [0, 10, 22, 16, deep]]) flame(ctx, colour, x, y, dx + wave, dy, 7);
  // Antlers.
  curve(ctx, gold, 3, [[0, -11], [6, -22], [14, -22], [25, -27 + wave * 0.5]]);
  curve(ctx, gold, 2, [[9, -20], [10, -26], [13, -29], [17, -32]]);
  // The lower jaw, open.
  shapeOf(ctx, red, [4, 4], [[-6, 8, -14, 14, -23, 13], [-20, 19, -2, 22, 12, 9]]);
  shapeOf(ctx, '#5c1512', [2, 2], [[-8, 4, -16, 8, -24, 12], [-14, 12, -4, 10, 5, 5]]);
  // Skull, brow and the long snout with its turned-up nose.
  shapeOf(ctx, red, [10, 8], [[14, -6, 8, -15, -1, -15], [-8, -15, -9, -8, -14, -7], [-18, -7, -20, -13, -26, -11], [-31, -9, -30, -2, -27, 2], [-18, 0, -8, 0, -2, 4], [2, 9, 6, 10, 10, 8]]);
  curve(ctx, gold, 1.8, [[-27, 2], [-18, 0], [-8, 0], [-2, 4]]);
  curve(ctx, gold, 2.4, [[-11, -10], [-7, -16], [0, -15], [6, -11]]);
  // Teeth.
  for (const x of [-23, -16]) flame(ctx, '#f6efe4', x, 1, 0, 5, 1.6);
  flame(ctx, '#f6efe4', -19, 12, 0, -4, 1.5);
  ctx.fillStyle = '#fff6e0';
  ctx.beginPath();
  ctx.arc(-6, -7, 4, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#1a0f0c';
  ctx.beginPath();
  ctx.arc(-7, -7, 2, 0, 7);
  ctx.fill();
  // Whiskers and beard.
  curve(ctx, gold, 1.4, [[-26, -7], [-40, -18], [-30, -26 + wave], [-14, -30 + wave * 2]]);
  curve(ctx, gold, 1.4, [[-26, -3], [-42, 2], [-30, 16 + wave], [-42, 24 - wave]]);
  flame(ctx, gold, -8, 18, 12 + wave, 11, 4);
}

function dragon(s) {
  const { ctx, w, h, t, small, dark, x0, W, H, U, box } = s;
  const k = small ? 8 : h * 0.021;
  let left = (small ? w * 0.17 : x0 + W * 0.17) + Math.sin(t * 0.11) * (small ? 8 : W * 0.05);
  let length = small ? w * 0.64 : W * 0.5;
  // It keeps beside the words, and where there is no room there it flies below them.
  let low = small;
  if (!small && box) {
    left = Math.max(left, box[2] + k * 8);
    length = Math.min(length, w - left - k * 3);
    low = length < k * 16;
    if (low) [left, length] = [w * 0.17, Math.min(w * 0.64, k * 34)];
  }
  // Between the words and the lanterns on a phone, high up beside them on a wide screen.
  const top = low ? (box ? box[3] + k * 2 : h * 0.4) : h * 0.08;
  const room = Math.max(k * 8, H - U * 0.29 - top);
  const middle = low ? top + room * 0.5 : h * 0.235;
  const swell = low ? Math.min(20, room * 0.18) : h * 0.055;
  const red = dark ? '#c83f33' : '#c23a2e';
  const gold = dark ? '#eab653' : '#c4891f';
  const deep = dark ? '#e07a35' : '#d5682a';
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
    flame(ctx, i % 4 ? gold : deep, x, y, r * 1.5, -r * 1.25, r * 0.65);
  }
  const [tx, ty] = spine[N];
  for (const [dx, dy, colour] of [[4.6, -2.4, gold], [5.4, 0.2, red], [4, 2.2, deep]]) flame(ctx, colour, tx - k * 0.4, ty, k * dx, k * dy + Math.sin(t * 1.1 + dy) * k * 0.5, k * 0.5);
  // Two pairs of legs with three claws.
  ctx.lineCap = 'round';
  for (const i of [7, 25]) {
    for (const way of [1, -1]) {
      const [x, y] = side(i + way, -0.7);
      const r = spine[i][2];
      const fx = x - r * (0.4 + way * 0.5);
      const fy = y + r * 1.6;
      curve(ctx, way > 0 ? red : mix(red, '#000000', 0.25), r * 0.45, [[x, y], [x + r * 0.7, y + r * 0.7], [x + r * 0.5, y + r * 1.4], [fx, fy]]);
      for (const c of [-0.7, 0, 0.7]) curve(ctx, gold, 1.4, [[fx, fy], [fx - r * 0.4, fy + c * r * 0.2], [fx - r * 0.7, fy + c * r * 0.5], [fx - r * 0.7, fy + r * 0.4 + c * r * 0.5]]);
    }
  }
  const along = (by) => spine.map((p, i) => side(i, by));
  poly(s, red, [...along(1), ...along(-1).reverse()]);
  poly(s, gold, [...along(-0.35), ...along(-1).reverse()]);
  // Scales, and the gold hoop where one segment meets the next.
  ctx.strokeStyle = gold;
  for (let i = 2; i < N; i++) {
    const a = side(i, 0.9);
    const b = side(i, -0.3);
    const m = side(i + 1, 0.3);
    ctx.lineWidth = i % 4 ? 0.9 : 2.2;
    ctx.globalAlpha = i % 4 ? 0.65 : 1;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.quadraticCurveTo(...m, ...(i % 4 ? side(i, 0) : b));
    if (i % 4) ctx.quadraticCurveTo(...m, ...b);
    else ctx.lineTo(...side(i, -1));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.translate(spine[0][0], spine[0][1]);
  ctx.rotate(Math.atan2(spine[1][1] - spine[0][1], spine[1][0] - spine[0][0]) * 0.6);
  ctx.scale(k / 10, k / 10);
  head(s, red, gold, deep);
  ctx.restore();
  // The pearl it is after.
  const px = spine[0][0] - k * 6.4;
  const py = middle + Math.sin(-t * 0.9 + 1.4) * swell * 0.6;
  const a = calm(box, px, py, k * 2);
  ctx.globalAlpha = a * 0.16;
  ctx.fillStyle = '#ffe6b0';
  ctx.beginPath();
  ctx.arc(px, py, k * 1.5, 0, 7);
  ctx.fill();
  ctx.globalAlpha = a;
  flame(ctx, deep, px, py - k * 0.4, k * 0.9, -k * 1.2, k * 0.4);
  ctx.fillStyle = '#fff0cc';
  ctx.beginPath();
  ctx.arc(px, py, k * 0.65, 0, 7);
  ctx.fill();
  ctx.lineCap = 'butt';
}

function live(s, marks) {
  dragon(s);
  strings(s, marks.rows);
}

export default { paint: poles, live, moon: false, crown: () => ['#ff6a4d', '#f1c465'] };
