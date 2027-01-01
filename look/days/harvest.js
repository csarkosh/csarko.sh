import { calm, dash, loop, mix, poly } from '../kit.js';

// The harvest moon: huge and low behind the town or the trees.

// [x, y, radius].
function place(s) {
  const { w, h, H, small, name, box } = s;
  const R = small ? w * 0.21 : h * 0.19;
  const at = { city: [0.36, 0.72, 0.15, 0.16], harbor: [0.7, 0.73, 0.14, 0.13], drivein: [0.2, 0.55, 0.1, 0.08], cabin: [0.68, 0.72, 0.15, 0.15] }[name];
  let y = H - h * at[small ? 2 : 3];
  if (small && box) y = Math.max(y, box[3] + R + 12);
  return [w * at[small ? 0 : 1], y, name === 'drivein' ? R * 0.85 : R];
}

function disc(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
}

function back(s) {
  const { ctx, w, h, H, dark, name } = s;
  const [x, y, R] = place(s);
  ctx.fillStyle = dark ? '#ff9c48' : '#ffc493';
  for (const [k, alpha] of [[1.42, 0.07], [1.22, 0.1], [1.08, 0.15]]) {
    ctx.globalAlpha = alpha;
    disc(ctx, x, y, R * k);
  }
  ctx.globalAlpha = 1;
  const g = ctx.createLinearGradient(x, y - R, x, y + R * 0.6);
  g.addColorStop(0, dark ? '#ffc469' : '#ffd9b2');
  g.addColorStop(1, dark ? '#ee7430' : '#f7b184');
  ctx.fillStyle = g;
  disc(ctx, x, y, R);
  // The seas.
  const sea = dark ? '#b9501f' : '#dd8a66';
  ctx.fillStyle = sea;
  ctx.globalAlpha = 0.2;
  const seas = [[-0.34, -0.4, 0.3, 0.24], [-0.52, -0.1, 0.2, 0.3], [-0.12, -0.54, 0.2, 0.14], [0.2, -0.34, 0.2, 0.18], [0.4, -0.1, 0.22, 0.17], [0.53, 0.2, 0.13, 0.2], [-0.2, 0.08, 0.15, 0.1], [0.66, -0.34, 0.08, 0.1], [-0.3, 0.42, 0.2, 0.14]];
  for (const [dx, dy, a, b] of seas) {
    ctx.beginPath();
    ctx.ellipse(x + dx * R, y + dy * R, a * R, b * R, dx * 2, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = dark ? '#ffd596' : '#fff0da';
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x + R * 0.08, y + R * 0.12, R * 0.07, 0, 7);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.35 - 0.3;
    ctx.moveTo(x + R * 0.08 + Math.cos(a) * R * 0.1, y + R * 0.12 + Math.sin(a) * R * 0.1);
    ctx.lineTo(x + R * 0.08 + Math.cos(a) * R * 0.28, y + R * 0.12 + Math.sin(a) * R * 0.28);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  // The nearer hill once more, so that the moon stands behind it: the same line as draw.js makes.
  const amp = h * (name === 'city' ? 0.035 : 0.1);
  const hill = [[0, h]];
  for (let q = 0; q <= w + 8; q += 8) {
    const wave = 0.5 + 0.32 * Math.sin(q / w * 5 + 3.9) + 0.2 * Math.sin(q / w * 13 + 11.7) + 0.1 * Math.sin(q / w * 31 + 27.3);
    hill.push([q, H - h * 0.005 - amp * wave]);
  }
  hill.push([w, h]);
  poly(s, s.L(0.34), hill);
}

// A bird, `k` from tip to body, wings `f` up or down.
function bird(ctx, x, y, k, f) {
  ctx.beginPath();
  ctx.moveTo(x - k, y - f * k * 0.5);
  ctx.quadraticCurveTo(x - k * 0.45, y - k * 0.42 - f * k * 0.2, x, y);
  ctx.quadraticCurveTo(x + k * 0.45, y - k * 0.42 - f * k * 0.2, x + k, y - f * k * 0.5);
  ctx.quadraticCurveTo(x + k * 0.45, y - k * 0.18 - f * k * 0.2, x, y + k * 0.2);
  ctx.quadraticCurveTo(x - k * 0.45, y - k * 0.18 - f * k * 0.2, x - k, y - f * k * 0.5);
  ctx.fill();
}

function live(s) {
  const { ctx, w, h, H, t, dark, box, name, small } = s;
  const [x, y, R] = place(s);
  ctx.save();
  // The drive-in's screen stands in front of all this.
  if (name === 'drivein') {
    const [, , sx, sy, sw, sh] = s.marks.beam;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(sx - 6, sy - 6, sw + 12, sh + 12);
    ctx.clip('evenodd');
  }
  // Thin strips of cloud, drawn out at both ends, crossing the moon's face.
  ctx.fillStyle = mix(s.hor, s.obj, dark ? 0.42 : 0.16);
  [[-0.48, 1.25, 0.055, 5, 0.34], [-0.12, 0.95, 0.04, 3.4, 0.74], [-0.72, 0.7, 0.028, 4.2, 0.05]].forEach(([dy, long, thick, speed, p]) => {
    const q = loop(p + t * speed / (R * 4), 1);
    const cx = x + (q - 0.5) * R * 4;
    const cy = y + dy * R;
    const a = long * R;
    const b = thick * R;
    ctx.globalAlpha = 0.85 * Math.min(1, q * 4, (1 - q) * 4) * calm(box, cx, cy, a * 0.7);
    ctx.beginPath();
    ctx.moveTo(cx - a, cy);
    ctx.bezierCurveTo(cx - a * 0.4, cy - b * 0.4, cx - a * 0.2, cy - b * 1.5, cx + a * 0.25, cy - b * 0.7);
    ctx.quadraticCurveTo(cx + a * 0.6, cy - b * 0.5, cx + a, cy + b * 0.2);
    ctx.bezierCurveTo(cx + a * 0.4, cy + b, cx - a * 0.3, cy + b * 0.5, cx - a, cy);
    ctx.fill();
  });
  // Every so often a small skein goes by.
  const q = loop(t + 3, 26) / 20;
  if (q < 1) {
    ctx.fillStyle = dark ? '#33211c' : '#4e4a4a';
    const lead = x + R * 2.1 - q * R * 4.2;
    for (let i = 0; i < 7; i++) {
      const row = Math.ceil(i / 2);
      const side = i % 2 ? -1 : 1;
      const bx = lead + row * R * 0.17 + (i % 3) * 2;
      const by = y - R * 0.3 - q * R * 0.3 + side * row * R * 0.075 + Math.sin(t * 0.7 + i) * 2;
      ctx.globalAlpha = Math.min(1, q * 6, (1 - q) * 6) * calm(box, bx, by, 12);
      bird(ctx, bx, by, R * 0.08, Math.sin(t * 4.2 - i * 0.9));
    }
  }
  ctx.restore();
  // Its road on the water.
  if (name === 'city' || name === 'harbor') {
    const top = H + h * (name === 'city' ? 0.008 : 0.022);
    const deep = h * 0.945 - top;
    ctx.strokeStyle = dark ? '#ffa552' : '#ffd0a6';
    for (let i = 0; i < 17; i++) {
      const v = i / 17;
      const wy = top + deep * v;
      const half = R * (0.62 - v * 0.25) * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.3)));
      const cx = x + Math.sin(t * 0.6 + i * 1.7) * R * 0.14;
      ctx.lineWidth = 1.4 + v * 1.6;
      const alpha = (dark ? 0.6 : 0.85) * (1 - v * 0.6);
      dash(ctx, box, alpha, cx - half, wy, cx - half * 0.15, wy);
      dash(ctx, box, alpha * 0.8, cx + half * (small ? 0.1 : 0.22), wy + 2, cx + half, wy + 2);
    }
  }
  ctx.globalAlpha = 1;
}

export default { back, live, moon: false, stars: 24, sky: [['#1f2c40', '#594d62', '#d98a62'], ['#b9ced9', '#efd9d0', '#fccdae']], warm: '#ffcf8a' };
