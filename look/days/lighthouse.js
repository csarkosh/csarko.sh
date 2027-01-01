import { calm, mix, poly } from '../kit.js';

// Lighthouse Day: a banded tower with its beam going round once in ten seconds.

// Where it stands: [x, foot, height] in each place.
function stance(s) {
  const { w, h, H, U, small, name } = s;
  if (name === 'city') return small ? [w * 0.54, H + h * 0.082, U * 0.25] : [w * 0.63, H + h * 0.09, h * 0.29];
  if (name === 'harbor') return small ? [w * 0.64, H + h * 0.088, U * 0.28] : [w * 0.815, H + h * 0.095, h * 0.31];
  if (name === 'drivein') return small ? [w * 0.17, H - h * 0.09, U * 0.23] : [w * 0.567, H - h * 0.1, h * 0.23];
  return small ? [w * 0.6, H - h * 0.11, U * 0.23] : [w * 0.73, H - h * 0.11, h * 0.24];
}

// A slice of the tower between two shares of its height, narrowing upwards.
function band(s, colour, from, to) {
  const [x, y, k] = stance(s);
  const half = (q) => k * (0.105 - q * 0.055);
  poly(s, colour, [[x - half(from), y - k * from], [x - half(to), y - k * to], [x + half(to), y - k * to], [x + half(from), y - k * from]]);
}

function tower(s) {
  const { ctx, dark, obj, hor, name } = s;
  const [x, y, k] = stance(s);
  const far = name === 'drivein' || name === 'cabin' ? 0.2 : 0;
  const tone = (colour) => mix(colour, hor, far);
  const white = tone(mix('#f4ecdf', obj, dark ? 0.2 : 0.02));
  const red = tone(mix('#c4534a', obj, dark ? 0.3 : 0.05));
  const iron = tone(mix(obj, hor, 0.05));
  for (let i = 0; i < 5; i++) band(s, i % 2 ? red : white, i * 0.148, (i + 1) * 0.148 + 0.003);
  // The side turned from the last light.
  ctx.globalAlpha = 0.2;
  poly(s, obj, [[x + k * 0.01, y], [x + k * 0.01, y - k * 0.74], [x + k * 0.064, y - k * 0.74], [x + k * 0.105, y]]);
  ctx.globalAlpha = 1;
  ctx.fillStyle = iron;
  ctx.fillRect(x - k * 0.022, y - k * 0.075, k * 0.044, k * 0.075);
  ctx.fillRect(x - k * 0.01, y - k * 0.38, k * 0.02, k * 0.04);
  ctx.fillRect(x - k * 0.01, y - k * 0.6, k * 0.02, k * 0.04);
  // The gallery, its rail, the lantern room and its cap.
  ctx.fillRect(x - k * 0.095, y - k * 0.765, k * 0.19, k * 0.028);
  for (let i = -4; i <= 4; i++) ctx.fillRect(x + i * k * 0.022 - 0.5, y - k * 0.81, 1, k * 0.05);
  ctx.fillRect(x - k * 0.095, y - k * 0.815, k * 0.19, 1.2);
  ctx.fillStyle = '#ffe9b4';
  ctx.fillRect(x - k * 0.047, y - k * 0.865, k * 0.094, k * 0.102);
  ctx.fillStyle = iron;
  for (const q of [-0.047, -0.008, 0.039]) ctx.fillRect(x + k * q, y - k * 0.865, k * 0.008, k * 0.1);
  poly(s, red, [[x - k * 0.068, y - k * 0.862], [x - k * 0.045, y - k * 0.915], [x, y - k * 0.945], [x + k * 0.045, y - k * 0.915], [x + k * 0.068, y - k * 0.862]]);
  ctx.fillStyle = iron;
  ctx.fillRect(x - 1, y - k, 2, k * 0.065);
}

// A mound of rock under it, `wide` and `high` in shares of the tower.
function rock(s, colour, wide, high) {
  const [x, y, k] = stance(s);
  const { ctx } = s;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x - k * wide, y + k * high);
  ctx.bezierCurveTo(x - k * wide * 0.6, y + k * high * 0.5, x - k * 0.3, y - k * 0.04, x - k * 0.13, y - k * 0.015);
  ctx.lineTo(x + k * 0.14, y - k * 0.01);
  ctx.bezierCurveTo(x + k * 0.28, y + k * 0.01, x + k * wide * 0.55, y + k * high * 0.4, x + k * wide, y + k * high);
  ctx.fill();
}

// Inland it stands on a hill behind everything.
function back(s) {
  if (s.name !== 'drivein' && s.name !== 'cabin') return;
  rock(s, s.L(0.42), 1.1, 0.75);
  tower(s);
}

// By the water, on a rock of its own.
function paint(s) {
  const { ctx, name, hor } = s;
  if (name !== 'city' && name !== 'harbor') return;
  const [x, y, k] = stance(s);
  rock(s, s.L(0.88), 0.55, 0.07);
  ctx.fillStyle = mix(hor, '#ffffff', 0.35);
  for (let i = 0; i < 6; i++) {
    ctx.globalAlpha = 0.5 - i * 0.07;
    const half = k * (0.5 - i * 0.06);
    ctx.fillRect(x - half + (i % 2) * 6, y + k * 0.085 + i * 4, half * 2, 1.2);
  }
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = '#ffe9b4';
  for (let i = 0; i < 5; i++) ctx.fillRect(x - k * 0.035 + (i % 2) * 3, y + k * 0.12 + i * 5, k * 0.07, 1.6);
  ctx.globalAlpha = 1;
  tower(s);
}

function live(s) {
  const { ctx, w, h, t, dark, small, box } = s;
  const [x, y, k] = stance(s);
  const ly = y - k * 0.815;
  const light = dark ? '#fff0c4' : '#fffdf2';
  // Mist lying in thin layers, which the beam lights where it crosses.
  const mist = (alpha) => {
    ctx.fillStyle = light;
    for (let i = 0; i < 4; i++) {
      const mx = x + Math.sin(t * 0.09 + i * 2.4) * k * 0.7 + (i % 2 ? 1 : -1) * k * 0.6;
      const my = ly + (i - 1.4) * k * 0.14;
      ctx.globalAlpha = alpha * calm(box, mx, my, 40);
      ctx.beginPath();
      ctx.ellipse(mx, my, k * (1.2 + (i % 3) * 0.4), k * 0.016 + 1, 0, 0, 7);
      ctx.fill();
    }
  };
  mist(dark ? 0.06 : 0.22);
  const turn = t * 0.6283;
  const long = small ? w * 0.75 : h * 0.62;
  for (const a of [turn, turn + Math.PI]) {
    const side = Math.cos(a);
    const near = Math.sin(a);
    // Longest seen from the side, widest and brightest coming towards us.
    const reach = long * (0.12 + 0.88 * Math.abs(side));
    const wide = k * (0.09 + 0.12 * (1 + near));
    const way = side < 0 ? -1 : 1;
    const strong = (dark ? 0.4 : 0.75) * (0.65 + 0.35 * near);
    const edge = (q, part) => [x + way * (k * 0.045 + reach * q), ly + near * reach * q * 0.07 + part * (1.5 + wide * q)];
    ctx.fillStyle = light;
    for (const [thick, share] of [[1, 0.65], [0.45, 0.6]]) {
      for (let i = 0; i < 7; i++) {
        const q = i / 7;
        const [mx, my] = edge(q + 0.07, 0);
        ctx.globalAlpha = strong * share * (1 - q) ** 0.8 * calm(box, mx, my, wide);
        ctx.beginPath();
        ctx.moveTo(...edge(q, -thick));
        ctx.lineTo(...edge(q + 1 / 7, -thick));
        ctx.lineTo(...edge(q + 1 / 7, thick));
        ctx.lineTo(...edge(q, thick));
        ctx.fill();
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...edge(0, -1));
    ctx.lineTo(...edge(0.85, -1));
    ctx.lineTo(...edge(0.85, 1));
    ctx.lineTo(...edge(0, 1));
    ctx.clip();
    mist(strong * 0.7);
    ctx.restore();
  }
  // The lamp itself.
  ctx.fillStyle = light;
  for (const [r, alpha] of [[0.14, 0.1], [0.075, 0.22], [0.032, 0.95]]) {
    ctx.globalAlpha = alpha * (0.75 + 0.25 * Math.sin(turn));
    ctx.beginPath();
    ctx.arc(x, ly, k * r, 0, 7);
    ctx.fill();
  }
}

export default { back, paint, live };
