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
function circling(s, cx, cy, rx, ry, k, colour, rim, roam, spread) {
  const { ctx, t, box, small } = s;
  const q = loop(t + 4, 24);
  const r = rng(Math.floor((t + 4) / 24) * 7 + 2);
  r();
  const ox = cx + (r() - 0.5) * roam;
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
    const out = i * k * spread;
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
  const { ctx, w, h, t, H, small, dark, name, marks } = s;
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
    const [cx, cy, half] = pond(s);
    circling(s, cx, cy - h * 0.003, half * 0.5, h * 0.011, h * (small ? 0.056 : 0.078), colour, rim, half * 0.3, 0.007);
    return;
  }
  // The harbor's fin keeps to the water beside the pier, never across its posts.
  const low = h * 0.945 - H;
  const pier = name === 'harbor';
  // Wide, right of the pier: the left, under the words, stays calm.
  const cx = w * (pier ? (small ? 0.68 : 0.8) : small ? 0.52 : 0.66);
  const rx = w * (pier ? (small ? 0.1 : 0.062) : small ? 0.25 : 0.095);
  circling(s, cx, H + low * 0.62, rx, low * 0.2, h * (small ? 0.064 : 0.09), colour, rim, rx * (small ? 0.4 : pier ? 0.5 : 1.4), 0.018);
}

// The still pond in the cabin's clearing: its middle, half its width and half its depth.
function pond({ w, h, small, box }) {
  if (small) return [w * 0.5, h * 0.922, w * 0.44, h * 0.034];
  // Wide, it lies between the words and the cabin's far wall.
  const left = Math.max(w * 0.445, (box ? box[0] : w * 0.07) + 290);
  const half = Math.max(w * 0.08, (w * 0.655 - left) / 2);
  return [left + half, h * 0.92, half, h * 0.036];
}

function water(s) {
  const { ctx, dark, hor, top, obj, box } = s;
  const [x, y, a, b] = pond(s);
  const shape = (colour, grow) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(x - a - grow, y);
    ctx.bezierCurveTo(x - a * 0.8, y - b * 1.3 - grow, x - a * 0.2, y - b * 0.75 - grow, x + a * 0.15, y - b - grow);
    ctx.bezierCurveTo(x + a * 0.6, y - b * 1.25 - grow, x + a, y - b * 0.6, x + a + grow, y);
    ctx.bezierCurveTo(x + a * 0.85, y + b * 1.2 + grow, x + a * 0.2, y + b * 0.8 + grow, x - a * 0.2, y + b + grow);
    ctx.bezierCurveTo(x - a * 0.6, y + b * 1.2 + grow, x - a, y + b * 0.6, x - a - grow, y);
    ctx.fill();
  };
  ctx.globalAlpha = 1;
  // A dark bank, and the sky lying in the water.
  shape(mix(s.L(0.9), obj, 0.3), 3);
  shape(mix(mix(hor, top, dark ? 0.35 : 0.55), obj, dark ? 0.16 : 0.2), 0);
  ctx.strokeStyle = mix(hor, '#ffffff', 0.35);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 12; i++) {
    const lx = x + a * ((i * 0.37) % 1.3 - 0.7);
    const ly = y + b * ((i * 0.61) % 1.3 - 0.65);
    dash(ctx, box, 0.35, lx, ly, lx + a * 0.1, ly);
  }
  ctx.globalAlpha = 1;
}

// The sea on the drive-in's screen, and the pond by the cabin.
function paint(s) {
  const { ctx, name, marks } = s;
  if (name === 'cabin') water(s);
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
