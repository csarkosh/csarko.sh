import { calm, nearY, rng } from '../kit.js';

// April Fools: the landscape hangs upside down until somebody touches it.
// A crescent, turned by `a`.
function moon(c, x, y, R, dark, a) {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.fillStyle = dark ? '#e9e2d8' : '#fff6ea';
  c.beginPath();
  if (dark) {
    c.arc(0, 0, R, Math.PI / 2, -Math.PI / 2);
    c.ellipse(0, 0, R * 0.45, R, 0, -Math.PI / 2, Math.PI / 2, true);
  } else {
    c.arc(0, 0, R, 0, 7);
  }
  c.fill();
  c.restore();
}

function hang(s) {
  const { ctx, w, h, box, small, dark, state, ground } = s;
  if (!ctx.canvas || typeof document === 'undefined') return;
  const k = ctx.canvas.width / w;
  const up = document.createElement('canvas');
  const down = document.createElement('canvas');
  up.width = down.width = ctx.canvas.width;
  up.height = down.height = ctx.canvas.height;
  const u = up.getContext('2d');
  u.drawImage(ctx.canvas, 0, 0);
  u.setTransform(k, 0, 0, k, 0, 0);
  const top = small ? (box ? box[3] + 40 : h * 0.55) : 0;
  const d = down.getContext('2d');
  d.setTransform(k, 0, 0, -k, 0, (top + h) * k);
  d.drawImage(up, 0, 0, w, h);
  d.setTransform(k, 0, 0, k, 0, 0);
  // Turned upright, the moon is high again.
  moon(u, w * (small ? 0.82 : 0.57), h * (small ? 0.1 : 0.24), small ? 15 : h * 0.032, dark, -0.45);
  // The ground overhead, in the land's colour, with a clean edge.
  const edge = (x) => top + h - nearY(s, x) + (small ? 6 : 8);
  d.fillStyle = dark ? ground : s.L(0.9);
  d.beginPath();
  for (let x = 0; x <= w + 8; x += 8) d.lineTo(x, edge(x));
  for (let x = w + 8; x >= 0; x -= 8) d.lineTo(x, small ? top - 5 + 4 * Math.sin(x / 47) : 0);
  d.fill();
  moon(d, w * (small ? (s.name === 'city' ? 0.24 : 0.76) : 0.66), h - (small ? 84 : h * 0.22), small ? 15 : h * 0.032, dark, 2.7);
  const fade = (c, x1, y1, x2, y2, stops) => {
    const g = c.createLinearGradient(x1, y1, x2, y2);
    stops.forEach(([q, colour]) => g.addColorStop(q, colour));
    c.fillStyle = g;
  };
  // It thins away into plain sky before it comes to the words.
  if (!small) {
    const from = box ? box[2] - 10 : w * 0.3;
    d.globalCompositeOperation = 'destination-in';
    fade(d, from, 0, from + w * 0.24, 0, [[0, '#0000'], [0.25, '#0002'], [0.5, '#0007'], [0.75, '#000d'], [1, '#000']]);
    d.fillRect(0, 0, w, h);
  }
  ctx.save();
  // The quiet sky in place of the land that stood.
  fade(ctx, 0, 0, 0, h, [[0, s.top], [0.55, s.middle], [1, s.top]]);
  ctx.fillRect(0, 0, w, h);
  if (dark) {
    const r = rng(41);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 40; i++) {
      const x = r() * w;
      const y = r() * h * 0.5;
      ctx.globalAlpha = (0.15 + r() * 0.4) * (calm(box, x, y) < 1 ? 0 : 1);
      ctx.fillRect(x, y, 1.3, 1.3);
    }
    ctx.globalAlpha = 1;
  }
  ctx.drawImage(down, 0, 0, w, h);
  fade(ctx, 0, h * 0.84, 0, h, [[0, ground + '00'], [1, ground]]);
  ctx.fillRect(0, h * 0.84, w, h * 0.16);
  ctx.restore();
  state.up = up;
  state.reach = small ? top - 12 : h * 0.2;
}

function turn(s, marks, mouse) {
  const { ctx, w, h, t, state, box } = s;
  // A clock that stands means less motion: turn at once.
  const stands = state.seen === t;
  state.seen = t;
  if (!state.up) return;
  if (mouse && mouse[1] > state.reach && !(box && mouse[0] < box[2] && mouse[1] < box[3])) state.go = true;
  if (state.go && state.at === undefined) state.at = stands ? t - 9 : t;
  const q = state.at === undefined ? 0 : Math.max(0, Math.min(1, (t - state.at) / 1.2));
  // The tower's crown and the beam would stand upright, so they wait.
  if (q < 1) ctx.clearRect(0, 0, w, h);
  if (!q) return;
  ctx.save();
  if (q === 1) ctx.globalCompositeOperation = 'destination-over';
  ctx.globalAlpha = q * q * (3 - 2 * q);
  ctx.drawImage(state.up, 0, 0, w, h);
  ctx.restore();
}

function press(x, y, state) {
  state.go = true;
}

export default { front: hang, live: turn, click: press, moon: false, quiet: 1 };
