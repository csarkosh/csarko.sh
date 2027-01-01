import { loop, mix, nearY, rng } from '../kit.js';

// Halfway to Halloween: one jack-o'-lantern that should not be there, and a little mist.
function body(s, x, y, R) {
  const { ctx, dark } = s;
  const orange = mix(dark ? '#a84e1c' : '#d9762c', s.obj, dark ? 0.3 : 0.08);
  for (const [dx, rx, shade] of [[-0.55, 0.55, 0.28], [0.55, 0.55, 0.28], [-0.28, 0.6, 0.12], [0.28, 0.6, 0.12], [0, 0.55, 0]]) {
    ctx.fillStyle = mix(orange, s.obj, shade);
    ctx.beginPath();
    ctx.ellipse(x + dx * R, y - R * 0.82, rx * R, R * (0.84 - Math.abs(dx) * 0.12), 0, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = mix('#5b6b34', s.obj, 0.4);
  ctx.beginPath();
  ctx.moveTo(x - R * 0.14, y - R * 1.6);
  ctx.quadraticCurveTo(x - R * 0.1, y - R * 2, x + R * 0.26, y - R * 2.06);
  ctx.lineTo(x + R * 0.32, y - R * 1.88);
  ctx.quadraticCurveTo(x + R * 0.1, y - R * 1.85, x + R * 0.14, y - R * 1.6);
  ctx.fill();
}

function set(s) {
  const { ctx, w, h, H, x0, W, small, name, marks, state } = s;
  const R = small ? 16 : h * 0.032;
  let x;
  let y;
  if (name === 'city') {
    const [tx, ty, u] = marks.tank;
    x = tx - 2.6 * u;
    y = ty - 15 * u + 1;
  } else if (name === 'harbor') {
    const [px, py] = marks.pier;
    x = px + R * 1.15;
    y = py + 1;
  } else if (name === 'drivein') {
    x = small ? w * 0.6 : x0 + W * 0.38;
    y = nearY(s, x) + 2;
  } else {
    const q = marks.houses[0];
    x = q[0] + (q[4] - q[0]) * 0.1;
    y = H + h * 0.11 + R * 1.2;
    ctx.fillStyle = s.L(0.98);
    ctx.fillRect(x - R * 1.7, y, R * 3.4, R * 0.45);
    ctx.fillRect(x - R * 2.1, y + R * 0.45, R * 4.2, R * 0.5);
  }
  body(s, x, y, R);
  state.at = [x, y, R];
}

function mist(s) {
  const { ctx, w, h, H, t, dark, small, name } = s;
  const r = rng(30);
  ctx.fillStyle = dark ? '#cdd8d6' : '#ffffff';
  for (let i = 0; i < 6; i++) {
    const long = (small ? 150 : 280) * (0.7 + r() * 0.8);
    const x = loop(r() * w + t * (2 + r() * 3), w + long * 2) - long;
    const y = H + h * ((name === 'city' ? -0.005 : 0.055) + r() * 0.11);
    for (const k of [1, 0.75, 0.5]) {
      ctx.globalAlpha = dark ? 0.03 : 0.13;
      ctx.beginPath();
      ctx.ellipse(x, y, long * k, h * 0.011 * k, 0, 0, 7);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function shape(ctx, x, y, R, points) {
  ctx.beginPath();
  for (const [a, b] of points) ctx.lineTo(x + a * R, y + b * R);
  ctx.fill();
}

function flicker(s, marks, mouse) {
  const { ctx, t, dark, state } = s;
  mist(s);
  if (!state.at) return;
  const [x, y, R] = state.at;
  const f = 0.88 + 0.07 * Math.sin(t * 2.3) * Math.sin(t * 1.3 + 1) + 0.05 * Math.sin(t * 3.7);
  const cy = y - R * 0.8;
  // A halo in soft rings.
  ctx.fillStyle = '#ff9a3c';
  ctx.globalAlpha = f * (dark ? 0.032 : 0.022);
  for (const k of [1.3, 1.65, 2.05, 2.5, 3.05, 3.7]) {
    ctx.beginPath();
    ctx.arc(x, cy, R * k, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 0.82 + f * 0.18;
  ctx.fillStyle = '#ffd268';
  // Now and then it blinks; its eyes go after the pointer, or glance aside by themselves.
  const open = Math.max(0.12, Math.min(1, Math.abs(loop(t + 3.5, 8.3) - 4) * 6));
  let lookX = Math.sin(t * 0.23) > 0.7 ? -0.09 : 0;
  let lookY = 0;
  if (mouse) {
    const dx = mouse[0] - x;
    const dy = mouse[1] - cy;
    const far = Math.hypot(dx, dy) + 30;
    lookX = dx / far * 0.14;
    lookY = dy / far * 0.1;
  }
  for (const side of [-1, 1]) {
    const ex = x + (side * 0.4 + lookX) * R;
    const ey = y + (-1.02 + lookY) * R;
    shape(ctx, ex, ey, R, [[-0.24, 0.13 * open], [side * 0.06, -0.24 * open], [0.24, 0.13 * open]]);
  }
  shape(ctx, x, cy, R, [[-0.08, 0.06], [0, -0.1], [0.08, 0.06]]);
  shape(ctx, x, y, R, [[-0.68, -0.64], [-0.42, -0.5], [-0.3, -0.6], [-0.16, -0.48], [0.14, -0.48], [0.27, -0.6], [0.42, -0.5], [0.68, -0.64], [0.48, -0.3], [0.24, -0.18], [0.12, -0.3], [-0.02, -0.16], [-0.46, -0.28]]);
  ctx.globalAlpha = 1;
}

export default { front: set, live: flicker };
