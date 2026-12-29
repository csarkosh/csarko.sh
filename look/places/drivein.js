// Films: a drive-in in a clearing, the screen lit by the projector and cars before it.
import { RED, fir, firRow, frontFirs, lit, mix, poly, ridge } from '../draw.js';
import { firEyes } from '../life.js';

// What plays: a wood, and someone standing in it.
function picture(s, sx, sy, sw, sh) {
  const { ctx, dark, ground, r, hor, obj } = s;
  ctx.save();
  ctx.beginPath();
  ctx.rect(sx, sy, sw, sh);
  ctx.clip();
  const colour = mix(hor, obj, 0.5);
  for (let i = 0; i < 11; i++) {
    const x = sx + sw * (i + 0.2 + r() * 0.5) / 10.6;
    fir(s, x, sy + sh * 1.02, sh * (0.45 + r() * 0.45), i % 3 ? mix(colour, '#ffffff', 0.35) : colour, 0);
  }
  const x = sx + sw * 0.47;
  const size = sh * 0.5;
  const y = sy + sh;
  const dress = dark ? ground : '#16302a';
  ctx.fillStyle = dress;
  ctx.beginPath();
  ctx.ellipse(x, y - size * 0.92, size * 0.06, size * 0.08, 0, 0, 7);
  ctx.fill();
  poly(s, dress, [[x - size * 0.03, y - size * 0.86], [x - size * 0.14, y - size * 0.76], [x - size * 0.16, y - size * 0.2], [x - size * 0.09, y], [x + size * 0.09, y], [x + size * 0.16, y - size * 0.2], [x + size * 0.14, y - size * 0.76], [x + size * 0.03, y - size * 0.86]]);
  ctx.restore();
}

function car(s, x, y, size) {
  const { ctx } = s;
  ctx.fillStyle = s.obj;
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x - size, y - size * 0.34);
  ctx.quadraticCurveTo(x - size * 0.9, y - size * 0.48, x - size * 0.6, y - size * 0.5);
  ctx.quadraticCurveTo(x - size * 0.4, y - size * 0.86, x - size * 0.1, y - size * 0.86);
  ctx.lineTo(x + size * 0.2, y - size * 0.86);
  ctx.quadraticCurveTo(x + size * 0.45, y - size * 0.84, x + size * 0.62, y - size * 0.5);
  ctx.quadraticCurveTo(x + size, y - size * 0.48, x + size, y - size * 0.3);
  ctx.lineTo(x + size, y);
  ctx.fill();
  lit(s, x - size * 0.97, y - size * 0.36, size * 0.1, size * 0.1, RED);
}

function middle(s) {
  const { ctx, w, h, m, small, x0, W, H, hor, marks } = s;
  const hill = ridge(s, H + h * 0.02, h * 0.1, 2.2, s.L(0.5));
  firRow(s, small ? 24 : 54, 0, w, hill, h * 0.1, s.L(0.52));
  ridge(s, H + h * 0.1, h * 0.05, 4, s.L(0.7));
  const sw = small ? w * 0.56 : W * 0.5;
  const sh = sw * 0.46;
  const sx = small ? w * 0.37 : x0 + W * 0.36;
  const sy = H - sh - h * 0.015;
  const bx = sx + sw * 0.5;
  const by = H + h * 0.105;
  marks.beam = [bx, by, sx, sy, sw, sh];
  ctx.fillStyle = s.L(0.86);
  for (const k of [0.12, 0.5, 0.88]) ctx.fillRect(sx + sw * k - 3, sy + sh, 6, h * 0.12);
  ctx.fillRect(sx - 6, sy - 6, sw + 12, sh + 12);
  if (m.snow) {
    ctx.fillStyle = s.snowColour;
    ctx.fillRect(sx - 6, sy - 9, sw + 12, 4);
  }
  ctx.fillStyle = mix(hor, '#ffffff', 0.72);
  ctx.fillRect(sx, sy, sw, sh);
  picture(s, sx, sy, sw, sh);
  // The firs on the screen are not trees that anything looks out of.
  marks.tree = marks.tree.filter(([x, y]) => x < sx - 14 || x > sx + sw + 14 || y < sy - 14 || y > sy + sh + 14);
  marks.string.push([sx - 4, sy - 4, sx - sw * 0.32, H + h * 0.02], [sx + sw + 4, sy - 4, Math.min(w + 20, sx + sw * 1.36), H]);
  ctx.fillStyle = s.L(0.86);
  ctx.fillRect(sx - sw * 0.32 - 2, H + h * 0.02, 4, h * 0.12);
  // The projector's hut.
  const k = h * 0.03;
  poly(s, s.L(0.96), [[bx - k, by + k * 1.5], [bx - k, by - k * 0.2], [bx - k * 1.25, by - k * 0.2], [bx - k * 0.9, by - k * 0.75], [bx + k * 0.9, by - k * 0.75], [bx + k * 1.25, by - k * 0.2], [bx + k, by - k * 0.2], [bx + k, by + k * 1.5]]);
  lit(s, bx - k * 0.3, by + k * 0.25, k * 0.6, k * 0.4, s.warm);
  for (let i = 0; i < (small ? 4 : 6); i++) {
    const x = (small ? w * 0.22 : x0 + W * 0.14) + i * (small ? w * 0.24 : W * 0.16);
    if (Math.abs(x - bx) > (small ? w * 0.11 : W * 0.075)) car(s, x, h * 0.925 + (i % 2) * h * 0.012, small ? w * 0.085 : W * 0.052);
  }
  marks.spot = [sx - sw * 0.16, H + h * 0.1];
}

// The projector's beam.
function glow(ctx, h, t, m, dark, marks) {
  const [bx, by, sx, sy, sw, sh] = marks.beam;
  ctx.fillStyle = dark ? '#fff3df' : '#ffffff';
  ctx.globalAlpha = (dark ? 0.15 : 0.34) + 0.015 * Math.sin(t * 7) * Math.sin(t * 3.1);
  ctx.beginPath();
  ctx.moveTo(bx - 3, by - h * 0.0225);
  ctx.lineTo(sx, sy + sh);
  ctx.lineTo(sx, sy);
  ctx.lineTo(sx + sw, sy);
  ctx.lineTo(sx + sw, sy + sh);
  ctx.lineTo(bx + 3, by - h * 0.0225);
  ctx.fill();
  ctx.globalAlpha = 1;
}

export const PLACE = {
  seed: 'films'.length * 97 + 5,
  horizon: [0.27, 0.75],
  ridges: [[0.03, 0.15], [0.005, 0.1]],
  skyMiddle: 0.66,
  moonY: 124,
  middle,
  front: frontFirs,
  glow,
  eyes: firEyes,
};
