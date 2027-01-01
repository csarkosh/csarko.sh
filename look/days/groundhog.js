// Groundhog Day: it comes up out of the snow, looks about, and finds its shadow.
import { loop, mix, nearY } from '../kit.js';

const AT = { city: [0.73, 0.72], harbor: [0.72, 0.72], drivein: [0.65, 0.72], cabin: [0.57, 0.74] };

// [x, the burrow's y, its height]
function den(s) {
  const x = s.w * AT[s.name][s.small ? 1 : 0];
  const k = s.small ? 66 : s.h * 0.125;
  return [x, nearY(s, x) - k * 0.24, k];
}

// A bank of snow on the near ground, for the shadow to lie on.
function bank(s) {
  const { ctx, w, h, dark } = s;
  const [x, y, k] = den(s);
  ctx.fillStyle = mix(s.ground, '#e4eef0', dark ? 0.46 : 0.9);
  ctx.beginPath();
  ctx.moveTo(x - k * 13, h + 2);
  ctx.bezierCurveTo(x - k * 8.6, y - k * 0.08, x - k * 2.4, y - k * 0.1, x - k * 0.7, y - k * 0.08);
  ctx.bezierCurveTo(x + k * 0.8, y - k * 0.14, x + k * 1.2, y + k * 0.1, x + k * 2.2, h + 2);
  ctx.fill();
  ctx.fillStyle = mix(s.ground, '#1c1410', 0.5);
  ctx.beginPath();
  ctx.ellipse(x, y, k * 0.43, k * 0.11, 0, 0, 7);
  ctx.fill();
}

// Its outline, feet at 0, 100 high; `q` is where it looks, -1 to 1.
function shape(ctx, q) {
  ctx.beginPath();
  ctx.moveTo(-31, 8);
  ctx.bezierCurveTo(-36, -22, -24, -40, -21, -56);
  ctx.bezierCurveTo(-30, -66, -29 + q * 6, -86, -17 + q * 5, -91);
  // Ears.
  ctx.bezierCurveTo(-22 + q * 4, -104, -8 + q * 4, -104, -8 + q * 5, -95);
  ctx.quadraticCurveTo(q * 6, -98, 8 + q * 5, -95);
  ctx.bezierCurveTo(8 + q * 4, -104, 22 + q * 4, -104, 17 + q * 5, -91);
  ctx.bezierCurveTo(29 + q * 6, -86, 30, -66, 21, -56);
  ctx.bezierCurveTo(24, -40, 36, -22, 31, 8);
  ctx.closePath();
}

function oval(ctx, colour, x, y, a, b, tilt = 0) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.ellipse(x, y, a, b, tilt, 0, 7);
  ctx.fill();
}

// [how far along, half as wide]: paws, body, neck, head, and the two ears at the far end.
const SHADE = [[0, 0.3], [0.15, 0.31], [0.4, 0.22], [0.6, 0.12], [0.68, 0.09], [0.75, 0.19], [0.84, 0.21], [0.9, 0.17], [1, 0.16], [0.9, 0.03]];

// Long across the snow, away from the low sun, thinning as it goes; two of them for a soft edge.
function shadow(s, x, y, k, rise) {
  const { ctx, dark, small } = s;
  const long = k * (small ? 3.6 : 7) * rise;
  ctx.fillStyle = dark ? '#0f2029' : '#5b8091';
  for (const [wide, alpha] of [[1.35, 0.2], [1, 0.4]]) {
    const points = [...SHADE, ...SHADE.map(([q, half]) => [q, -half]).reverse()];
    ctx.globalAlpha = alpha * (dark ? 1.15 : 0.85);
    ctx.beginPath();
    for (const [q, half] of points) ctx.lineTo(x - k * 0.06 - q * long, y + k * 0.03 + q * k * 0.24 + half * k * 0.65 * wide);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function live(s) {
  const { ctx, dark, t } = s;
  const [x, y, k] = den(s);
  // Up for most of the time, then under for a little while.
  const c = loop(t, 17);
  const up = c < 12.5 ? 1 : c < 13.4 ? 1 - (c - 12.5) / 0.9 : c < 15 ? 0 : (c - 15) / 2;
  const rise = up * up * (3 - 2 * up);
  const q = Math.max(-1, Math.min(1, Math.sin(t * 0.55) * 1.8));
  const u = k / 100;
  const drop = (1 - rise) * 108;
  const fur = dark ? '#8a6446' : '#8d6240';
  ctx.globalAlpha = 1;
  if (rise > 0.02) {
    shadow(s, x, y, k, rise);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(u, u);
    ctx.beginPath();
    ctx.rect(-60, -130, 120, 130);
    ctx.ellipse(0, 0, 41, 9, 0, 0, Math.PI);
    ctx.clip();
    ctx.translate(0, drop);
    ctx.fillStyle = fur;
    shape(ctx, q);
    ctx.fill();
    // The light of the low sun down its right side.
    ctx.save();
    shape(ctx, q);
    ctx.clip();
    oval(ctx, '#d59c6c', 30, -52, 9, 56);
    ctx.restore();
    oval(ctx, '#bf9870', q * 3, -27, 18, 28);
    const dx = q * 11;
    oval(ctx, '#5e402c', -13 + q * 5, -96, 3.5, 4);
    oval(ctx, '#5e402c', 13 + q * 5, -96, 3.5, 4);
    oval(ctx, '#d3b28a', dx, -70, 15, 11);
    oval(ctx, '#f6f1e6', dx, -60.5, 3.6, 4);
    oval(ctx, '#2a1a12', dx, -76, 6, 4);
    oval(ctx, '#17100c', -11 + q * 9, -82, 3.4, 4);
    oval(ctx, '#17100c', 11 + q * 9, -82, 3.4, 4);
    oval(ctx, '#fff', -10 + q * 9, -83.5, 1.2, 1.2);
    oval(ctx, '#fff', 12 + q * 9, -83.5, 1.2, 1.2);
    // Paws held to its chest.
    oval(ctx, '#5e402c', -12 + q * 2, -35, 6, 10, -0.5);
    oval(ctx, '#5e402c', 12 + q * 2, -35, 6, 10, 0.5);
    ctx.restore();
  }
  // The lip of the burrow, with the earth it threw out.
  ctx.fillStyle = mix(s.ground, '#e4eef0', dark ? 0.56 : 0.98);
  ctx.beginPath();
  ctx.ellipse(x, y, k * 0.43, k * 0.11, 0, 0, Math.PI);
  ctx.bezierCurveTo(x - k * 0.75, y + k * 0.28, x + k * 0.75, y + k * 0.28, x + k * 0.43, y);
  ctx.fill();
  for (const [a, b, r] of [[-0.5, 0.05, 0.07], [0.5, 0.04, 0.09], [0.62, 0.09, 0.05]]) oval(ctx, mix(s.ground, '#6b4a33', 0.6), x + k * a, y + k * b, k * r, k * r * 0.6);
}

export default { front: bank, live };
