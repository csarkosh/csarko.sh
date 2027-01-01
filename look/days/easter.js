// Easter: painted eggs hidden about the place. Press one and it hatches.
import { nearY } from '../kit.js';

const PASTEL = [['#f4b9c8', '#fdf3e1'], ['#aedbe8', '#f7e08f'], ['#f9e29a', '#e59ab8'], ['#c9b8ec', '#fdf3e1'], ['#b9e3b4', '#8fb9e0']];

// Where the eggs lie, as [x, the egg's foot, whether grass grows before it, its lean].
function eggs(s) {
  const { w, h, H, U, x0, W, small, marks, name } = s;
  const out = [];
  // On the near ground, by a share of the width.
  const ground = (a, b) => out.push([w * a, nearY(s, w * a) + 5, 1, b]);
  if (name === 'city') {
    const [tx, ty, u] = marks.tank;
    ground(small ? 0.17 : 0.45, -0.25);
    ground(small ? 0.38 : 0.61, 0.1);
    ground(small ? 0.58 : 0.74, 0.3);
    out.push([tx - u * 3.4, ty - u * 28.6, 0, -0.35], [tx + u * 3, ty - u * 14.8 - u * 13.4, 0, 0.35], [tx - u * 3.2, ty, 1, 0.2]);
  }
  if (name === 'harbor') {
    const [x, y, width] = marks.pier;
    out.push([x + width * 0.22, y + 1, 0, -0.12], [x + width * 0.63, y + 1, 0, 0.18]);
    const roof = marks.houses[small ? 2 : 3];
    out.push([roof[0] + (roof[2] - roof[0]) * 0.55, roof[1] + (roof[3] - roof[1]) * 0.55 + 3, 0, -0.5]);
    ground(small ? 0.22 : 0.52, 0.25);
    ground(small ? 0.72 : 0.81, -0.2);
  }
  if (name === 'drivein') {
    const [bx, , sx, sy, sw] = marks.beam;
    const size = small ? w * 0.085 : W * 0.052;
    let cars = 0;
    for (let i = 0; i < (small ? 4 : 6); i++) {
      const x = (small ? w * 0.22 : x0 + W * 0.14) + i * (small ? w * 0.24 : W * 0.16);
      if (Math.abs(x - bx) > (small ? w * 0.11 : W * 0.075) && x < w * 0.88 && cars++ < 2) out.push([x + size * 0.05, h * 0.925 + (i % 2) * h * 0.012 - size * 0.86 + 1, 0, 0.15]);
    }
    out.push([sx + sw * 0.8, sy - (s.m.snow ? 9 : 6), 0, -0.1]);
    ground(small ? 0.2 : 0.5, -0.3);
    ground(small ? 0.5 : 0.66, 0.2);
  }
  if (name === 'cabin') {
    const [left, eave, rx, ry] = marks.houses[0];
    out.push([left + (rx - left) * 0.4, eave + (ry - eave) * 0.4 + 2, 0, -0.55]);
    ground(small ? 0.17 : 0.47, -0.2);
    ground(small ? 0.36 : 0.57, 0.3);
    ground(small ? 0.64 : 0.74, -0.3);
    out.push([small ? w * 0.78 : x0 + W * 0.52, H + U * 0.125, 1, 0.15]);
  }
  return out;
}

function hide(s) {
  s.marks.eggs = eggs(s);
  s.marks.egg = s.small ? 13 : Math.max(14, s.h * 0.028);
}

// The shell's outline, `k` wide, its foot at 0.
function shell(ctx, k) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(k * 0.44, 0, k * 0.5, -k * 0.3, k * 0.5, -k * 0.5);
  ctx.bezierCurveTo(k * 0.5, -k * 0.9, k * 0.27, -k * 1.32, 0, -k * 1.32);
  ctx.bezierCurveTo(-k * 0.27, -k * 1.32, -k * 0.5, -k * 0.9, -k * 0.5, -k * 0.5);
  ctx.bezierCurveTo(-k * 0.5, -k * 0.3, -k * 0.44, 0, 0, 0);
}

// The shell below or above the crack, painted.
function half(ctx, k, i, over) {
  const [base, trim] = PASTEL[i % PASTEL.length];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-k, over ? -k * 2 : k);
  ctx.lineTo(-k, -k * 0.7);
  for (let n = 0; n <= 6; n++) ctx.lineTo(-k * 0.5 + k * n / 6, -k * (n % 2 ? 0.84 : 0.62));
  ctx.lineTo(k, -k * 0.7);
  ctx.lineTo(k, over ? -k * 2 : k);
  ctx.clip();
  shell(ctx, k);
  ctx.fillStyle = base;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = trim;
  ctx.strokeStyle = trim;
  ctx.lineWidth = k * 0.13;
  ctx.beginPath();
  if (i % 3 === 0) {
    ctx.fillRect(-k, -k * 0.56, k * 2, k * 0.2);
    for (const x of [-0.24, 0.04, 0.3]) ctx.fillRect(k * x, -k * 1.02, k * 0.13, k * 0.13);
    ctx.fillRect(-k, -k * 0.24, k * 2, k * 0.08);
  } else if (i % 3 === 1) {
    for (let n = 0; n <= 8; n++) ctx.lineTo(-k * 0.6 + k * n * 0.15, -k * (n % 2 ? 0.52 : 0.34));
    ctx.stroke();
    ctx.fillRect(-k, -k * 1.05, k * 2, k * 0.12);
  } else {
    for (const [x, y] of [[-0.26, 0.35], [0.14, 0.22], [0.27, 0.62], [-0.08, 0.72], [-0.26, 1.02], [0.14, 1.06]]) {
      ctx.moveTo(k * x + k * 0.09, -k * y);
      ctx.arc(k * x, -k * y, k * 0.09, 0, 7);
    }
    ctx.fill();
  }
  // Shade on the side away from the light.
  ctx.fillStyle = '#23303a';
  ctx.globalAlpha = 0.2;
  ctx.beginPath();
  ctx.ellipse(k * 0.42, -k * 0.45, k * 0.28, k * 0.8, 0.15, 0, 7);
  ctx.fill();
  ctx.restore();
}

function round(ctx, colour, x, y, a, b = a, tilt = 0) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.ellipse(x, y, a, b, tilt, 0, 7);
  ctx.fill();
}

function chick(ctx, k, t, p) {
  const y = -k * (0.35 + 0.55 * p);
  const look = Math.sin(t * 0.8) * k * 0.07;
  round(ctx, '#ffd84d', 0, y, k * 0.38);
  round(ctx, '#ffe37a', look * 0.5, y - k * 0.42, k * 0.3);
  round(ctx, '#2a1a10', look - k * 0.11, y - k * 0.47, k * 0.055);
  round(ctx, '#2a1a10', look + k * 0.11, y - k * 0.47, k * 0.055);
  ctx.fillStyle = '#f08c2e';
  ctx.beginPath();
  ctx.moveTo(look - k * 0.09, y - k * 0.38);
  ctx.lineTo(look + k * 0.09, y - k * 0.38);
  ctx.lineTo(look * 1.4, y - k * 0.25);
  ctx.fill();
}

function butterfly(ctx, k, i, t, p) {
  const x = Math.sin(t * 0.7 + i) * k * 0.7 * p;
  const y = -k * (0.6 + 1.5 * p) + Math.sin(t * 1.4 + i) * k * 0.15;
  const beat = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.6 + i));
  const colour = i % 4 ? '#f6a85c' : '#8fc7ee';
  for (const side of [-1, 1]) {
    round(ctx, colour, x + side * k * 0.3 * beat, y - k * 0.14, k * 0.3 * beat, k * 0.24, side * -0.5);
    round(ctx, colour, x + side * k * 0.2 * beat, y + k * 0.14, k * 0.19 * beat, k * 0.16, side * 0.5);
  }
  round(ctx, '#33251f', x, y, k * 0.06, k * 0.27);
}

function grass(s, x, y, k, i) {
  const { ctx, dark } = s;
  ctx.strokeStyle = dark ? '#3f6b48' : '#4f8a55';
  ctx.lineWidth = Math.max(1.4, k * 0.12);
  ctx.beginPath();
  for (let n = 0; n < 9; n++) {
    const dx = (n / 8 - 0.5) * k * 1.9;
    const tall = k * (0.3 + ((n * 7 + i * 3) % 5) * 0.11);
    ctx.moveTo(x + dx * 0.8, y + 4);
    ctx.quadraticCurveTo(x + dx * 0.9, y - tall * 0.5, x + dx * 1.15, y - tall);
  }
  ctx.stroke();
}

function live(s, marks) {
  const { ctx, t, name, dark } = s;
  const k = marks.egg;
  marks.eggs.forEach(([x, y, tuft, lean], i) => {
    const found = s.state[i];
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.translate(x, y);
    ctx.rotate(lean);
    if (!found) {
      half(ctx, k, i, 0);
      half(ctx, k, i, 1);
    } else {
      found.from ??= t;
      // A picture that does not move shows it open at once.
      const q = t === 9 ? 1 : Math.min(1, (t - found.from) / 1.4);
      const p = q * q * (3 - 2 * q);
      // The surprise: it swells to well over twice its size, with a hop.
      ctx.translate(0, -Math.sin(q * 3.1416) * k * 1.1);
      ctx.scale(1 + p * 1.2, 1 + p * 1.2);
      // Bits of shell and light fly out and are gone.
      if (q < 1) {
        for (let n = 0; n < 9; n++) {
          const a = n * 0.698 + i;
          const far = k * (0.5 + p * 1.1);
          ctx.globalAlpha = 1 - q * q;
          round(ctx, n % 2 ? '#fff3c4' : PASTEL[i % PASTEL.length][0], Math.cos(a) * far, -k * 0.7 + Math.sin(a) * far * 0.8, k * 0.08);
        }
        ctx.globalAlpha = 1;
      }
      // The top half tips back.
      ctx.save();
      ctx.translate(-k * (0.5 + 0.35 * p), -k * (0.62 + 0.2 * p) * (1 - p * p * 0.8));
      ctx.rotate(-p * 1.9);
      ctx.translate(k * 0.5, k * 0.62);
      half(ctx, k, i, 1);
      ctx.restore();
      round(ctx, '#3a2b2b', 0, -k * 0.69, k * 0.44, k * 0.13);
      const eyes = name === 'drivein' && i % 2 === 0;
      if (!eyes && i % 2 === 0) chick(ctx, k, t, p);
      half(ctx, k, i, 0);
      if (!eyes && i % 2) butterfly(ctx, k, i, t, p);
      if (eyes && p > 0.5) {
        round(ctx, '#1a1214', 0, -k * 0.82, k * 0.42, k * 0.24);
        const shut = t % 5 > 4.8 ? 0.15 : 1;
        for (const side of [-1, 1]) round(ctx, dark ? '#ffd75e' : '#f2b21f', side * k * 0.17, -k * 0.86, k * 0.11, k * 0.09 * shut);
      }
    }
    ctx.restore();
    if (tuft) grass(s, x, y, k, i);
  });
}

function click(x, y, state, marks) {
  const k = marks.egg;
  let best = -1;
  let near = Math.max(24, k * 1.8);
  marks.eggs.forEach(([ex, ey], i) => {
    const d = Math.hypot(x - ex, y - ey + k * 0.65);
    if (d < near) [best, near] = [i, d];
  });
  if (best >= 0) state[best] ??= {};
}

export default { front: hide, live, click };
