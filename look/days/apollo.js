import { calm, dash, dot, loop, mix, poly } from '../kit.js';

// The moon landing: a full moon with someone's flag on it, and a rocket on its way up.

// [x, y, radius] of the moon, clear of the words.
function place(s) {
  const { w, h, small, box, name } = s;
  if (!small) return [Math.max(w * 0.7, box ? box[2] + h * 0.17 : 0), h * 0.27, h * 0.09];
  return [w * (name === 'city' ? 0.28 : 0.7), (box ? box[3] : h * 0.4) + 58, 33];
}

// Stands something upright on the moon's rim, `a` round from its top, in units of a fiftieth of the radius.
function stand(s, a, draw) {
  const { ctx } = s;
  const [x, y, R] = place(s);
  ctx.save();
  ctx.translate(x + Math.sin(a) * R, y - Math.cos(a) * R);
  ctx.rotate(a);
  ctx.scale(R / 50, R / 50);
  draw();
  ctx.restore();
}

function line(ctx, width, points) {
  ctx.lineWidth = width;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function back(s) {
  const { ctx, dark, hor } = s;
  const [x, y, R] = place(s);
  const face = dark ? mix(hor, '#fff6e2', 0.86) : '#fdfbf4';
  dot(ctx, x, y, R * 1.35, face, 0.08);
  dot(ctx, x, y, R * 1.15, face, 0.12);
  dot(ctx, x, y, R, face);
  const sea = mix(face, '#7f93a0', 0.5);
  for (const [dx, dy, k] of [[-0.38, -0.25, 0.27], [-0.18, -0.42, 0.2], [-0.5, 0.05, 0.18], [0.22, -0.2, 0.22], [0.35, 0.05, 0.16], [-0.12, 0.38, 0.13]]) dot(ctx, x + dx * R, y + dy * R, k * R, sea, 0.32);
  ctx.strokeStyle = sea;
  for (const [dx, dy, k] of [[0.25, 0.55, 0.1], [0.6, 0.35, 0.07], [-0.5, 0.45, 0.06]]) {
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x + dx * R, y + dy * R, k * R, 0, 7);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const ink = dark ? '#e9eef0' : '#3c5560';
  // The flag, on its pole with the bar along its top.
  stand(s, -0.46, () => {
    ctx.strokeStyle = ink;
    line(ctx, 2.4, [[0, 2], [0, -40]]);
    poly(s, '#f4efe6', [[0, -40], [27, -40], [26, -31], [28, -22], [14, -23], [0, -22]]);
    ctx.fillStyle = '#c4493f';
    for (const q of [-40, -33, -26]) ctx.fillRect(0, q, 27, 3.6);
    ctx.fillStyle = '#33508a';
    ctx.fillRect(0, -40, 11, 10);
  });
  // The lander: splayed legs, the gold stage, the cabin on it.
  stand(s, 0.34, () => {
    ctx.strokeStyle = ink;
    for (const q of [-1, 1]) {
      line(ctx, 2.2, [[q * 9, -15], [q * 19, 0]]);
      line(ctx, 2.2, [[q * 23, 0], [q * 15, 0]]);
      line(ctx, 1.2, [[q * 10, -7], [q * 16, -5]]);
    }
    poly(s, '#d9a54a', [[-12, -8], [-12, -17], [12, -17], [12, -8]]);
    poly(s, dark ? '#b9c4c9' : '#6d828c', [[-10, -17], [-11, -25], [-5, -31], [6, -31], [10, -24], [8, -17]]);
    poly(s, '#27404b', [[-6, -26], [-2, -26], [-4, -22]]);
    line(ctx, 1.2, [[4, -31], [9, -39]]);
    dot(ctx, 9, -39, 2.4, ink);
  });
}

// Every fourteen seconds one goes up from behind the land and is lost towards the moon.
function live(s) {
  const { ctx, w, h, t, H, small, dark, name, box } = s;
  const [mx, my, R] = place(s);
  const from = small ? [w * (name === 'city' ? 0.92 : 0.2), H - h * 0.03] : [Math.min(w * 0.88, mx + w * 0.17), H - h * (name === 'city' ? 0.13 : 0.1)];
  const end = [mx + (from[0] > mx ? 1 : -1) * R * 1.25, my + R * 0.45];
  const bend = [from[0], small ? end[1] - 5 : my + h * 0.05];
  const at = (u) => [0, 1].map((i) => (1 - u) ** 2 * from[i] + 2 * u * (1 - u) * bend[i] + u * u * end[i]);
  const q = loop(t + 10.5, 14) / 9;
  const u = Math.min(1, q) ** 1.35;
  const fade = Math.max(0, Math.min(1, (1.5 - q) / 0.5));
  if (!fade) return;
  ctx.lineCap = 'butt';
  ctx.strokeStyle = dark ? '#ffe3bd' : '#ffffff';
  const tail = Math.max(0, u - 0.55);
  for (let i = 0; i < 22; i++) {
    const a = tail + (u - tail) * i / 22;
    const [x1, y1] = at(a);
    const [x2, y2] = at(tail + (u - tail) * (i + 1) / 22);
    ctx.lineWidth = 7 - i * 0.22;
    dash(ctx, box, fade * (i / 22) ** 1.5 * 0.5 * Math.min(1, a * 8), x1, y1, x2, y2);
    ctx.lineWidth = 1.5;
    dash(ctx, box, fade * (i / 22) * 0.85 * Math.min(1, a * 8), x1, y1, x2, y2);
  }
  if (q >= 1) return;
  const [x, y] = at(u);
  const [px, py] = at(Math.max(0, u - 0.01));
  const [nx, ny] = at(u + 0.01);
  const k = (small ? 1.15 : 1.6) * (1 - u * 0.5);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(ny - py, nx - px));
  ctx.scale(k, k);
  const alpha = Math.min(1, q * 7, (1 - q) * 4) * calm(box, x, y, 8);
  ctx.globalAlpha = alpha * 0.9;
  poly(s, '#ffb25c', [[-7, -2.6], [-19 - Math.sin(t * 5) * 2, 0], [-7, 2.6]]);
  poly(s, dark ? '#f4f1ea' : '#37525c', [[12, 0], [6, -3.2], [-5, -3.4], [-10, -7], [-8, -3], [-8, 3], [-10, 7], [-5, 3.4], [6, 3.2]]);
  poly(s, '#c4493f', [[12, 0], [6, -3.2], [6, 3.2]]);
  ctx.restore();
}

export default { back, live, moon: false, stars: 150, sky: [['#0f1d2b', '#223a4d', '#6c6f80'], ['#a9c6d6', '#c9dae0', '#eeddd6']] };
