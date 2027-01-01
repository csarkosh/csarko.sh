// Krampus Night: a horned shadow with switch and chains passes a lamp, and red eyes look over a roof.
import { calm, loop, mix, poly } from '../kit.js';

const HAT = '<path d="M13 11C5 9 0 2 1-10c3 8 9 10 17 11ZM22 5C20-4 24-11 35-13c-7 5-8 11-5 18Z" fill="#e4d3ab" stroke="#6b4a32" stroke-width="1.5" stroke-linejoin="round"/><path d="M4 26C6 10 16 0 28 3c6 2 9 8 10 13l-5-2-2 12Z" fill="#d9463d"/><rect x="1" y="23" width="33" height="7" rx="3.5" fill="#fff"/><circle cx="38" cy="17" r="4" fill="#fff"/>';

function shape(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.fill();
}

// The warm wash of a lamp that stands at the foot of a wall.
function wash(s, x, y, reach, points) {
  const g = s.ctx.createLinearGradient(x, y, x + reach * 0.3, y - reach * 0.75);
  g.addColorStop(0, s.dark ? '#f6cd8c' : '#fff0cc');
  g.addColorStop(0.65, mix('#c9935f', s.obj, s.dark ? 0.12 : 0));
  g.addColorStop(1, mix('#c9935f', s.obj, s.dark ? 0.4 : 0.15));
  poly(s, g, points);
}

function lamp(s, x, y) {
  const { ctx } = s;
  ctx.fillStyle = s.obj;
  ctx.fillRect(x - 5, y - 5, 10, 6);
  ctx.fillStyle = '#ffe7b0';
  ctx.fillRect(x - 3, y - 7, 6, 3);
}

function snowOn(s, points) {
  const { ctx } = s;
  ctx.strokeStyle = s.snowColour;
  ctx.globalAlpha = s.dark ? 0.75 : 1;
  ctx.lineWidth = 3;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// A tenement's front: a ledge between its two floors, windows with their bars, and a door.
function front_(s, x, y, bw, foot) {
  const { ctx } = s;
  const bh = foot - y;
  const wall = s.L(0.9);
  const ww = bw * 0.11;
  const wh = bh * 0.25;
  const pane = (px, py, high) => {
    ctx.fillStyle = wall;
    ctx.globalAlpha = 0.62;
    ctx.fillRect(px, py, ww, high);
    ctx.globalAlpha = 1;
    ctx.fillRect(px - 2, py - 3, ww + 4, 3);
    ctx.fillRect(px - 3, py + high, ww + 6, 3);
    ctx.fillRect(px + ww / 2 - 1, py, 2, high);
    ctx.fillRect(px, py + high * 0.46, ww, 2);
    ctx.strokeStyle = wall;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px, py, ww, high);
  };
  for (let i = 0; i < 4; i++) pane(x + bw * (0.08 + i * 0.243), y + bh * 0.13, wh);
  for (let i = 0; i < 3; i++) pane(x + bw * (0.08 + i * 0.243), y + bh * 0.6, wh);
  ctx.fillStyle = wall;
  ctx.fillRect(x + bw * 0.81, y + bh * 0.6, ww, bh * 0.4);
  ctx.fillRect(x + bw * 0.79, y + bh * 0.57, ww + bw * 0.04, 3);
  // The ledge, and the cornice under the roof.
  ctx.fillRect(x - 7, y + bh * 0.47, bw + 14, 5);
  ctx.fillRect(x - 11, y - 7, bw + 22, 6);
  for (let i = 0; i <= 12; i++) ctx.fillRect(x + (bw - 4) * i / 12, y - 1, 4, 4);
}

// Where the shadow walks (`face`), how tall it is, and over which roof somebody looks.
function paint(s) {
  const { w, h, H, x0, W, small, marks } = s;
  let face;
  let foot;
  let tall;
  let roof;
  if (s.name === 'city') {
    const x = small ? w * 0.08 : x0 + W * 0.25;
    const bw = small ? w * 0.52 : W * 0.28;
    const bh = small ? 136 : h * 0.25;
    const y = H - bh;
    foot = H + 2;
    tall = bh * 0.96;
    poly(s, s.L(0.9), [[x - 7, foot], [x - 7, y - 7], [x + bw + 7, y - 7], [x + bw + 7, foot]]);
    poly(s, s.L(0.9), [[x + bw * 0.14, y], [x + bw * 0.14, y - 24], [x + bw * 0.22, y - 24], [x + bw * 0.22, y]]);
    face = [[x, foot - 3], [x, y], [x + bw, y], [x + bw, foot - 3]];
    wash(s, x + bw * 0.3, foot, bw, face);
    front_(s, x, y, bw, foot - 3);
    snowOn(s, [[x - 11, y - 8], [x + bw + 11, y - 8]]);
    lamp(s, x + bw * 0.3, foot);
    roof = [x + bw * 0.74, y - 7, x - 7, y - 7, x + bw + 7, y - 7];
  } else if (s.name === 'harbor') {
    const x = small ? w * 0.46 : x0 + W * 0.6;
    const bw = small ? w * 0.46 : W * 0.27;
    const wall = small ? 74 : h * 0.13;
    foot = H + h * 0.028;
    tall = wall + bw * 0.17;
    face = [[x, foot], [x, foot - wall], [x + bw / 2, foot - wall - bw * 0.27], [x + bw, foot - wall], [x + bw, foot]];
    wash(s, x + bw * 0.35, foot, bw * 0.9, face);
    snowOn(s, [[x - 8, foot - wall + 3], [x + bw / 2, foot - wall - bw * 0.27 - 1], [x + bw + 8, foot - wall + 3]]);
    lamp(s, x + bw * 0.35, foot);
    const q = marks.houses[1];
    roof = [q[2], q[3] + 3, q[0], q[1], q[4], q[1]];
  } else if (s.name === 'drivein') {
    const [, , x, y, bw, bh] = marks.beam;
    foot = y + bh;
    tall = bh * 0.95;
    face = [[x, foot], [x, y], [x + bw, y], [x + bw, foot]];
    roof = [x + bw * 0.8, y - 6, x - 6, y - 6, x + bw + 6, y - 6];
  } else {
    const q = marks.houses[0];
    const bw = q[4] - q[0];
    foot = H + h * 0.11;
    tall = (foot - q[3]) * 0.92;
    face = [[q[0], foot], [q[0], q[1]], [q[2], q[3]], [q[4], q[1]], [q[4], foot]];
    wash(s, q[0] + bw * 0.3, foot, bw * 0.95, face);
    snowOn(s, [[q[0] - 8, q[1] + 4], [q[2], q[3] - 1], [q[4] + 8, q[1] + 4]]);
    lamp(s, q[0] + bw * 0.3, foot + 4);
    roof = [q[2] - bw * 0.17, q[3] + bw * 0.14, q[0], q[1], q[4], q[1], q[2], q[3]];
  }
  marks.krampus = { face, foot, tall, roof };
}

// The shadow, 100 high, feet at 0, walking to the right.
function devil(ctx, t, weight) {
  const step = Math.sin(t * 1.3) * 4;
  // Goat legs.
  shape(ctx, [[-14, -44], [2, -30 + step * 0.3], [-9 - step, -15], [-5 - step, -5], [-2 - step, 0], [-15 - step, 0], [-13 - step, -6], [-18 - step, -16], [-8, -29], [-21, -38]]);
  shape(ctx, [[-4, -46], [17, -31 - step * 0.3], [9 + step, -16], [15 + step, -5], [19 + step, 0], [6 + step, 0], [8 + step, -6], [1 + step, -16], [7, -29], [-10, -37]]);
  // A shaggy hunched body, its head and beard.
  shape(ctx, [[-14, -36], [-22, -40], [-20, -45], [-27, -50], [-22, -54], [-28, -61], [-21, -63], [-23, -72], [-13, -71], [-10, -78], [-3, -74], [1, -83], [8, -87], [14, -84], [24, -77], [23, -73], [17, -72], [19, -63], [14, -68], [13, -58], [9, -69], [6, -62], [9, -55], [6, -47], [9, -42], [2, -41], [1, -35], [-5, -40]]);
  // Two curled horns and an ear.
  ctx.beginPath();
  ctx.moveTo(4, -83);
  ctx.bezierCurveTo(0, -103, -20, -108, -27, -90);
  ctx.bezierCurveTo(-17, -99, -5, -96, -2, -79);
  ctx.moveTo(8, -85);
  ctx.bezierCurveTo(9, -106, -4, -118, -17, -110);
  ctx.bezierCurveTo(-5, -110, 2, -100, 2, -84);
  ctx.moveTo(2, -80);
  ctx.lineTo(-10, -83);
  ctx.lineTo(0, -75);
  ctx.fill();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // The tail.
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-17, -40);
  ctx.quadraticCurveTo(-40, -36, -36 + step * 0.4, -18);
  ctx.stroke();
  shape(ctx, [[-36 + step * 0.4, -21], [-42 + step * 0.4, -10], [-33 + step * 0.4, -14]]);
  // The arm that raises the switch.
  const lift = Math.sin(t * 0.8) * 3;
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(-2, -65);
  ctx.lineTo(17, -54);
  ctx.lineTo(30, -63 - lift);
  ctx.stroke();
  ctx.lineWidth = 1.5 * weight;
  ctx.beginPath();
  for (const [x, y] of [[36, -98], [42, -97], [48, -93], [52, -87], [39, -91], [47, -83]]) {
    ctx.moveTo(27, -57 - lift);
    ctx.lineTo(33, -68 - lift);
    ctx.quadraticCurveTo(x - 6, y + 10 - lift, x, y - lift);
  }
  ctx.stroke();
  // The other arm, and its chain trailing on the ground.
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(-14, -64);
  ctx.lineTo(-29, -52);
  ctx.lineTo(-32, -45);
  ctx.stroke();
  ctx.lineWidth = 1.6 * weight;
  const swing = Math.sin(t * 1.3 + 1) * 3;
  for (let i = 0; i < 10; i++) {
    const q = i / 9;
    const x = (1 - q) * (1 - q) * -32 + 2 * q * (1 - q) * (-36 + swing) - q * q * 62;
    const y = (1 - q) * (1 - q) * -43 - q * q * 3 + 2 * q * (1 - q) * -4;
    ctx.beginPath();
    ctx.ellipse(x, y, i % 2 ? 1.2 : 3.4, i % 2 ? 3.4 : 2, 0.5, 0, 7);
    ctx.stroke();
  }
}

function shadow(s, k) {
  const { ctx, t, dark } = s;
  const left = k.face[0][0];
  const right = k.face[k.face.length - 1][0];
  const size = k.tall / 112;
  // It is before the lamp at 9 seconds.
  const q = loop((t - 9) / 30 + 0.5, 1);
  const x = left - 55 * size + (right - left + 120 * size) * q;
  ctx.save();
  ctx.beginPath();
  k.face.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.clip();
  ctx.translate(x, k.foot - 2 - Math.abs(Math.sin(t * 1.3)) * 2);
  ctx.scale(size * (1 + 0.04 * Math.sin(t * 0.4)), size);
  ctx.fillStyle = dark ? '#0d0b10' : '#2a2030';
  ctx.strokeStyle = ctx.fillStyle;
  ctx.globalAlpha = dark ? 0.8 : 0.66;
  devil(ctx, t, Math.max(1, 0.9 / size));
  ctx.restore();
}

// Somebody behind the roof: up slowly, a long look, down again.
function looker(s, k) {
  const { ctx, w, t, dark, small, box } = s;
  const [x, y, l, ly, r, ry, mx, my] = k.roof;
  const q = loop(t - 2, 23);
  if (q > 13) return;
  const up = Math.min(1, q / 3.5, (13 - q) / 3.5);
  const e = small ? 0.85 : 1.1;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, ry);
  ctx.lineTo(r, ry);
  if (my !== undefined) ctx.lineTo(mx, my);
  ctx.lineTo(l, ly);
  ctx.lineTo(0, ly);
  ctx.closePath();
  ctx.clip();
  ctx.translate(x, y + (1 - up * up * (3 - 2 * up)) * 44 * e);
  ctx.scale(e, e);
  ctx.globalAlpha = calm(box, x, y - 30, 20);
  ctx.fillStyle = dark ? '#080d0e' : '#241b26';
  ctx.beginPath();
  ctx.moveTo(-13, 14);
  ctx.quadraticCurveTo(-17, -4, -12, -15);
  ctx.lineTo(-23, -21);
  ctx.lineTo(-9, -22);
  ctx.bezierCurveTo(-6, -26, 6, -26, 9, -22);
  ctx.lineTo(23, -21);
  ctx.lineTo(12, -15);
  ctx.quadraticCurveTo(17, -4, 13, 14);
  ctx.moveTo(-10, -20);
  ctx.bezierCurveTo(-24, -28, -24, -44, -12, -50);
  ctx.bezierCurveTo(-17, -40, -12, -33, -3, -24);
  ctx.moveTo(3, -24);
  ctx.bezierCurveTo(12, -33, 17, -40, 12, -50);
  ctx.bezierCurveTo(24, -44, 24, -28, 10, -20);
  ctx.fill();
  const glow = ctx.globalAlpha * Math.min(1, Math.max(0, up * 3 - 1.6));
  ctx.fillStyle = '#ff4a36';
  for (const side of [-1, 1]) {
    ctx.globalAlpha = glow * 0.22;
    ctx.beginPath();
    ctx.arc(side * 5.5, -13, 5.5, 0, 7);
    ctx.fill();
    ctx.globalAlpha = glow;
    ctx.beginPath();
    ctx.ellipse(side * 5.5, -13, 3, 1.7, side * 0.35, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

function live(s, marks) {
  shadow(s, marks.krampus);
  looker(s, marks.krampus);
}

export default { paint, live, hat: () => HAT };
