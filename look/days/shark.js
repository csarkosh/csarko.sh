import { calm, dash, loop, mix, rng } from '../kit.js';

// Shark Awareness Day: one fin, going round. In the drive-in it is the film that is playing.

// A dorsal fin `k` tall with its waterline at y, facing `way` (-1..1, thin when it comes straight on).
function fin(s, x, y, k, way, sunk, alpha, colour, rim) {
  const { ctx } = s;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - k * 2, y - k * 2, k * 4, k * 2);
  ctx.clip();
  ctx.translate(x, y + sunk * k * 1.1);
  ctx.scale((way < 0 ? -1 : 1) * Math.max(0.35, Math.abs(way)) * k, k);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(0.66, 0.06);
  ctx.bezierCurveTo(0.34, -0.22, 0.22, -0.82, -0.34, -1.04);
  ctx.bezierCurveTo(-0.14, -0.74, -0.18, -0.4, -0.38, -0.17);
  ctx.quadraticCurveTo(-0.44, -0.06, -0.58, 0.06);
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.4 / k;
  ctx.globalAlpha = alpha * 0.55;
  ctx.beginPath();
  ctx.moveTo(0.66, 0.06);
  ctx.bezierCurveTo(0.34, -0.22, 0.22, -0.82, -0.34, -1.04);
  ctx.stroke();
  ctx.restore();
}

// Going round an ellipse, with the wake it leaves. Now and then it sinks, and comes up somewhere else.
function circling(s, cx, cy, rx, ry, k, colour, rim) {
  const { ctx, t, box, small } = s;
  const q = loop(t + 4, 24);
  const r = rng(Math.floor((t + 4) / 24) * 7 + 2);
  r();
  const ox = cx + (r() - 0.5) * rx * (small ? 0.5 : 1.4);
  const sunk = q < 2.5 ? 1 - q / 2.5 : Math.max(0, Math.min(1, (q - 19) / 2.5));
  const seen = q > 21.5 ? 0 : 1;
  const a = t * 0.3 + 0.2;
  const at = (v) => [ox + Math.cos(v) * rx, cy + Math.sin(v) * ry];
  const [x, y] = at(a);
  const size = k * (1 + Math.sin(a) * 0.16);
  const faint = seen * calm(box, x, y, k);
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.3;
  for (let i = 1; i < 26; i++) {
    const [x1, y1] = at(a - i * 0.07);
    const [x2, y2] = at(a - i * 0.07 - 0.05);
    const out = i * k * 0.018;
    const glow = faint * (1 - sunk) * 0.6 * (1 - i / 26);
    dash(ctx, box, glow, x1, y1 + out, x2, y2 + out);
    dash(ctx, box, glow, x1, y1 - out * 0.6, x2, y2 - out * 0.6);
  }
  const way = -Math.sin(a);
  fin(s, x, y, size, way, sunk, faint, colour, rim);
  ctx.save();
  ctx.translate(0, y * 2 + 1);
  ctx.scale(1, -1);
  fin(s, x, y, size * 0.8, way, sunk, faint * 0.22, colour, colour);
  ctx.restore();
  // Rings where it goes down or comes up, and the water it parts.
  ctx.strokeStyle = rim;
  const ring = sunk > 0 ? sunk : 0;
  for (const g of [1, 1.7]) {
    ctx.globalAlpha = faint * (0.55 - ring * 0.2) / g;
    ctx.beginPath();
    ctx.ellipse(x, y + 1, size * (0.7 + ring * 0.5) * g, size * 0.11 * g, 0, 0, 7);
    ctx.stroke();
  }
}

function live(s) {
  const { ctx, w, h, t, H, small, dark, name, marks, box } = s;
  const colour = dark ? '#0f1a1e' : '#29474d';
  const rim = dark ? '#f3d3b4' : '#ffffff';
  if (name === 'drivein') {
    const [, , sx, sy, sw, sh] = marks.beam;
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, sw, sh);
    ctx.clip();
    const q = loop(t / 16 + 0.08, 1);
    const x = sx + sw * (1.12 - q * 1.22);
    const y = sy + sh * 0.76;
    const k = sh * 0.46;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      for (const side of [-1, 1]) dash(ctx, null, 0.8 - i * 0.18, x + k * (0.6 + i * 0.5), y + side * (2 + i * 3), x + k * (1.05 + i * 0.5), y + side * (3 + i * 4));
    }
    fin(s, x, y, k, -1, 0, 1, '#1d333b', '#ffffff');
    ctx.restore();
    return;
  }
  if (name === 'cabin') {
    const y = h * 0.915;
    const cx = small ? w * 0.52 : w * 0.53;
    // Thin mist lying in the clearing, which the fin parts.
    ctx.fillStyle = dark ? '#d9c9c0' : '#ffffff';
    for (let i = 0; i < 5; i++) {
      const mx = cx + (i - 2) * w * 0.07 + Math.sin(t * 0.13 + i * 2) * 30;
      ctx.globalAlpha = (dark ? 0.1 : 0.22) * calm(box, mx, y);
      ctx.beginPath();
      ctx.ellipse(mx, y - 4 + (i % 3) * 6, w * (small ? 0.24 : 0.1), 7 + (i % 2) * 4, 0, 0, 7);
      ctx.fill();
    }
    circling(s, cx, y, w * (small ? 0.26 : 0.12), h * 0.016, h * (small ? 0.066 : 0.092), colour, rim);
    return;
  }
  const low = h * 0.945 - H;
  circling(s, small ? w * 0.52 : w * 0.66, H + low * 0.62, w * (small ? 0.25 : 0.095), low * 0.2, h * (small ? 0.064 : 0.09), colour, rim);
}

// The sea on the drive-in's screen.
function paint(s) {
  const { ctx, name, marks } = s;
  if (name !== 'drivein') return;
  const [, , sx, sy, sw, sh] = marks.beam;
  const sea = (y, colour) => {
    ctx.fillStyle = colour;
    ctx.fillRect(sx, sy + sh * y, sw, sh * (1 - y));
  };
  sea(0, mix(s.hor, '#fbf6ec', 0.7));
  sea(0.5, '#8fb4b4');
  sea(0.64, '#6a979c');
  sea(0.8, '#4c7a83');
  ctx.strokeStyle = '#eef6f2';
  ctx.lineWidth = 1.2;
  const r = rng(5);
  for (let i = 0; i < 26; i++) {
    const y = r() ** 1.4;
    const x = sx + r() * sw * 0.9;
    dash(ctx, null, 0.55, x, sy + sh * (0.53 + y * 0.45), x + sw * (0.02 + y * 0.07), sy + sh * (0.53 + y * 0.45));
  }
  ctx.globalAlpha = 1;
}

export default { paint, live };
