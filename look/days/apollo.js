import { calm, dot, loop, mix, poly } from '../kit.js';

// The moon landing: a full moon with someone's flag on it, and a rocket on its way up.

// [x, y, radius] of the moon, clear of the words.
function place(s) {
  const { w, h, small, box } = s;
  if (!small) return [Math.max(w * 0.7, box ? box[2] + h * 0.17 : 0), h * 0.27, h * 0.09];
  // On a phone the land leaves no room, so it is small and high, beside the title.
  return [w * 0.82, 50, 20];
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

// Every eleven seconds one leaves the land for the moon, drawing its smoke behind it.
function live(s) {
  const { ctx, w, h, t, H, small, dark, name, box } = s;
  const [mx, my, R] = place(s);
  // A phone's rocket climbs the margin, outside the words.
  let from = [w - 15, H - h * 0.01];
  let end = [mx + R * 1.2, my + R * 0.9];
  let bend = [w - 8, my + 100];
  if (!small) {
    from = [name === 'drivein' ? mx - w * 0.14 : Math.min(w * 0.88, mx + w * 0.17), H - h * (name === 'city' ? 0.12 : 0.09)];
    end = [mx + (from[0] > mx ? 1 : -1) * R * 1.25, my + R * 0.45];
    bend = [from[0], my + h * 0.05];
  }
  const at = (u) => [0, 1].map((i) => (1 - u) ** 2 * from[i] + 2 * u * (1 - u) * bend[i] + u * u * end[i]);
  const q = loop(t + 5, 11) / 9;
  const u = Math.min(1, q) ** 1.35;
  const fade = Math.max(0, Math.min(1, 1 - (q - 1) / 0.18, q * 12));
  if (!fade || u < 0.01) return;
  // The smoke, one shape all the way back to where it began, narrowing towards there.
  const sides = [[], []];
  for (let i = 0; i <= 24; i++) {
    const a = u * i / 24;
    const [x, y] = at(a);
    const [nx, ny] = at(a + 0.01);
    const long = Math.hypot(nx - x, ny - y) || 1;
    const half = (0.5 + 2.6 * (i / 24) ** 1.3) * (small ? 0.85 : 1.1);
    for (const j of [0, 1]) sides[j].push([x + (j ? half : -half) * (ny - y) / long, y - (j ? half : -half) * (nx - x) / long]);
  }
  const [x, y] = at(u);
  const smoke = dark ? '#f3dcc0' : '#ffffff';
  const g = ctx.createLinearGradient(from[0], from[1], x, y);
  g.addColorStop(0, smoke + '40');
  g.addColorStop(1, smoke + 'e6');
  ctx.globalAlpha = fade;
  poly(s, g, [...sides[0], ...sides[1].reverse()]);
  // A low cloud left at the foot of it.
  for (let i = -2; i <= 2; i++) dot(ctx, from[0] + i * 6, from[1] + Math.abs(i) * 1.5, 7 - Math.abs(i) * 1.5, smoke, fade * 0.35);
  ctx.globalAlpha = 1;
  if (q >= 1) return;
  const [nx, ny] = at(u + 0.01);
  const k = (small ? 1.35 : 1.8) * (1 - u * 0.35);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(ny - y, nx - x));
  ctx.scale(k, k);
  ctx.globalAlpha = Math.min(1, q * 12, (1 - q) * 6) * (small ? 1 : calm(box, x, y, 8));
  poly(s, '#ffb25c', [[-5, -2.8], [-15 - Math.sin(t * 2.5) * 2, 0], [-5, 2.8]]);
  poly(s, dark ? '#f4f1ea' : '#37525c', [[14, 0], [8, -3.4], [-3, -3.6], [-8, -8], [-6, -3], [-6, 3], [-8, 8], [-3, 3.6], [8, 3.4]]);
  poly(s, '#c4493f', [[14, 0], [8, -3.4], [8, 3.4]]);
  ctx.restore();
}

export default { back, live, moon: false, stars: 150, sky: [['#0f1d2b', '#223a4d', '#6c6f80'], ['#a9c6d6', '#c9dae0', '#eeddd6']] };
