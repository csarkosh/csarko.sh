// Talk Like a Pirate Day: a ghost ship that does not care to be looked at.
import { calm, loop, rng } from '../kit.js';

// Where she lies: x, her waterline, half her length.
function berth({ w, h, H, x0, W, small, name, box }) {
  if (small) {
    // Inland she comes down to the treetops; at the drive-in she is small enough to lie left of the screen.
    const [k, deep, size] = { city: [0.4, 0.075, 0.2], harbor: [0.6, 0.085, 0.2], drivein: [0.185, 0.012, 0.125], cabin: [0.42, -0.044, 0.18] }[name];
    return [w * k, Math.max(H + h * deep, (box ? box[3] : 0) + w * 0.4), w * size];
  }
  const at = { city: [0.22, 0.085], harbor: [0.61, 0.14], drivein: [0.19, 0.105], cabin: [0.18, 0.13] }[name];
  return [x0 + W * at[0], H + h * at[1], h * 0.165];
}

// A square sail that the wind has had its way with, bellied toward the bow.
function sail(ctx, u, x, top, bottom, half, seed, swell) {
  const r = rng(seed);
  const b = half * 1.16;
  ctx.beginPath();
  ctx.moveTo((x - half) * u, top * u);
  ctx.lineTo((x + half) * u, top * u);
  ctx.quadraticCurveTo((x + half - 0.08 - swell) * u, (top + bottom) / 2 * u, (x + b) * u, (bottom - 0.02) * u);
  for (let i = 1; i < 9; i++) {
    const deep = i % 2 ? -0.03 - r() * 0.13 : r() * 0.035;
    ctx.lineTo((x + b - b * 2 * i / 9) * u, (bottom + deep - 0.03 * Math.sin(i / 9 * 3.14)) * u);
  }
  ctx.lineTo((x - b) * u, bottom * u);
  ctx.quadraticCurveTo((x - half - 0.13 - swell) * u, (top + bottom) / 2 * u, (x - half) * u, top * u);
  // A hole or two, torn through.
  for (let k = 0; k < 2; k++) {
    const hx = x + (r() - 0.65) * half;
    const hy = top + (bottom - top) * (0.25 + r() * 0.4);
    const s = 0.025 + r() * 0.035;
    ctx.moveTo((hx - s) * u, hy * u);
    ctx.lineTo((hx - s * 0.1) * u, (hy - s * 0.9) * u);
    ctx.lineTo((hx + s * 0.4) * u, (hy - s * 0.2) * u);
    ctx.lineTo((hx + s * 1.1) * u, (hy + s * 0.2) * u);
    ctx.lineTo((hx + s * 0.1) * u, (hy + s) * u);
    ctx.closePath();
  }
  ctx.fill('evenodd');
}

function hull(ctx, u) {
  ctx.beginPath();
  ctx.moveTo(-0.95 * u, -0.34 * u);
  ctx.quadraticCurveTo(-0.5 * u, -0.17 * u, 0.4 * u, -0.22 * u);
  ctx.lineTo(0.48 * u, -0.34 * u);
  ctx.lineTo(0.7 * u, -0.34 * u);
  ctx.lineTo(0.74 * u, -0.44 * u);
  ctx.lineTo(1.04 * u, -0.5 * u);
  ctx.quadraticCurveTo(0.92 * u, -0.24 * u, 0.96 * u, -0.14 * u);
  ctx.lineTo(0.76 * u, 0.02 * u);
  ctx.lineTo(-0.52 * u, 0.02 * u);
  ctx.quadraticCurveTo(-0.84 * u, -0.08 * u, -0.95 * u, -0.34 * u);
  ctx.fill();
}

function ship(ctx, u, t, colour, lamp, a) {
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  ctx.globalAlpha = a;
  hull(ctx, u);
  ctx.lineWidth = Math.max(1, u * 0.016);
  ctx.beginPath();
  for (const [x, top] of [[-0.48, -1.34], [0.08, -1.62], [0.66, -1.16]]) {
    ctx.moveTo(x * u, -0.22 * u);
    ctx.lineTo(x * u, top * u);
  }
  // Bowsprit and the stays.
  ctx.moveTo(-0.85 * u, -0.3 * u);
  ctx.lineTo(-1.38 * u, -0.62 * u);
  ctx.stroke();
  ctx.lineWidth = 0.7;
  ctx.globalAlpha = a * 0.7;
  ctx.beginPath();
  ctx.moveTo(-1.38 * u, -0.62 * u);
  ctx.lineTo(-0.48 * u, -1.32 * u);
  ctx.lineTo(0.08 * u, -1.6 * u);
  ctx.lineTo(0.66 * u, -1.14 * u);
  ctx.lineTo(1.02 * u, -0.5 * u);
  ctx.moveTo(0.08 * u, -1.6 * u);
  ctx.lineTo(0.42 * u, -0.22 * u);
  ctx.moveTo(-0.48 * u, -1.32 * u);
  ctx.lineTo(-0.16 * u, -0.22 * u);
  ctx.stroke();
  const swell = 0.025 * Math.sin(t * 0.8);
  ctx.globalAlpha = a * 0.74;
  sail(ctx, u, -0.48, -1.22, -0.89, 0.2, 3, swell);
  sail(ctx, u, -0.48, -0.81, -0.38, 0.27, 5, swell);
  sail(ctx, u, 0.08, -1.48, -1.13, 0.2, 8, swell);
  sail(ctx, u, 0.08, -1.06, -0.74, 0.28, 13, swell);
  sail(ctx, u, 0.08, -0.66, -0.31, 0.31, 21, swell);
  sail(ctx, u, 0.66, -1.04, -0.73, 0.17, 34, swell);
  sail(ctx, u, 0.66, -0.67, -0.46, 0.22, 2, swell);
  const f = Math.sin(t * 1.6) * 0.035;
  ctx.globalAlpha = a;
  ctx.beginPath();
  ctx.moveTo(0.08 * u, -1.65 * u);
  ctx.quadraticCurveTo(0.28 * u, (-1.69 + f) * u, 0.52 * u, (-1.62 - f) * u);
  ctx.lineTo(0.38 * u, (-1.59 - f * 0.4) * u);
  ctx.lineTo(0.5 * u, (-1.53 - f) * u);
  ctx.quadraticCurveTo(0.28 * u, (-1.57 + f) * u, 0.08 * u, -1.54 * u);
  ctx.fill();
  // The lantern at her stern.
  const glow = 0.85 + 0.15 * Math.sin(t * 0.9);
  ctx.fillStyle = lamp;
  for (const [R, k] of [[0.2, 0.1], [0.1, 0.2], [0.042, 1]]) {
    ctx.globalAlpha = Math.min(1, a * 1.6) * k * glow;
    ctx.beginPath();
    ctx.arc(1.04 * u, -0.59 * u, R * u, 0, 7);
    ctx.fill();
  }
}

function live(s, marks, mouse) {
  const { ctx, t, dark, box, state, name, small } = s;
  const [x, y, u] = berth(s);
  // She goes when somebody comes near, and dares back a while after.
  if (mouse && Math.hypot(mouse[0] - x, mouse[1] - y + u * 0.7) < u * 2) state.until = t + 2.5;
  state.seen ??= 1;
  state.seen += ((t < (state.until ?? 0) ? 0 : 1) - state.seen) * 0.045;
  const seen = state.seen * calm(box, x - u, y - u, u * 0.4);
  const water = name === 'city' || name === 'harbor';
  const colour = dark ? '#cfeee0' : '#f2fffa';
  const lamp = dark ? '#7dffb0' : '#0f9d62';
  const bob = Math.sin(t * 0.7) * u * 0.025;
  if (water) {
    ctx.save();
    ctx.translate(x, y - bob * 0.5);
    ctx.scale(1, -0.28);
    ctx.fillStyle = colour;
    ctx.globalAlpha = seen * 0.22;
    hull(ctx, u);
    ctx.restore();
    ctx.fillStyle = lamp;
    for (let i = 0; i < 5; i++) {
      ctx.globalAlpha = seen * (0.4 - i * 0.07);
      ctx.fillRect(x + u * 0.98 + Math.sin(t * 1.3 + i * 2) * 3, y + 5 + i * 7, u * 0.12, 1.6);
    }
  }
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(Math.sin(t * 0.52) * 0.022);
  ship(ctx, u, t, colour, lamp, seen * (dark ? 0.62 : 0.8));
  ctx.restore();
  // Mist along her side; inland she rides on it.
  ctx.fillStyle = dark ? '#b9d6cc' : '#ffffff';
  // On a phone inland, a bank of it over the treetops carries her.
  const bank = small && !water;
  const reach = bank && name === 'drivein' ? 1.5 : 3;
  for (let i = 0; bank && i < 14; i++) {
    const q = (i % 7) / 6 - 0.5;
    ctx.globalAlpha = (dark ? 0.12 : 0.3) * (1 - Math.abs(q)) * (0.5 + 0.5 * state.seen);
    ctx.beginPath();
    ctx.ellipse(x + q * u * reach + Math.sin(t * 0.17 + i) * u * 0.08, y + u * (i < 7 ? 0.04 : 0.17), u * (reach > 2 ? 0.55 : 0.4), u * (i < 7 ? 0.12 : 0.17), 0, 0, 7);
    ctx.fill();
  }
  for (let i = 0; i < (water ? 5 : 11); i++) {
    const drift = loop(i * 0.37 + t * 0.008 * (i % 2 ? 1 : -1), 1) - 0.5;
    const edge = 1 - (drift * 2) ** 2;
    ctx.globalAlpha = (water ? 0.09 : dark ? 0.1 : 0.34) * edge * (0.4 + 0.6 * state.seen);
    ctx.beginPath();
    ctx.ellipse(x + drift * u * reach, y + (i % 4) * u * 0.055 - u * 0.03, u * (0.4 + (i % 3) * 0.2) * (reach / 3), u * (small ? 0.06 : 0.05), 0, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export default { live };
