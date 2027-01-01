import { calm, dot, loop, rng } from '../kit.js';

// Earth Day: the lights go down and the Milky Way comes out; in the morning, birds and no lamps.
function band(s) {
  const { ctx, w, h, H, small, dark, box } = s;
  if (!dark) return;
  const r = rng(22);
  const [ax, ay, bx, by] = small ? [w * 1.15, h * 0.1, -w * 0.15, h * 0.72] : [w * 0.98, -h * 0.08, w * 0.47, H * 0.96];
  const length = Math.hypot(bx - ax, by - ay);
  const nx = (ay - by) / length;
  const ny = (bx - ax) / length;
  const half = small ? w * 0.17 : h * 0.12;
  // Gone before the hills.
  const end = H - h * 0.14;
  const at = (q, off) => [ax + (bx - ax) * q + nx * off, ay + (by - ay) * q + ny * off];
  const strip = (colour, wide, shift, seed, rough = 1) => {
    const g = ctx.createLinearGradient(0, end - h * 0.22, 0, end);
    g.addColorStop(0, 'rgba(' + colour + ')');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const q = i < 41 ? i / 40 : (80 - i) / 40;
      const side = i < 41 ? 1 : -1;
      const wave = 1 + rough * (0.12 * Math.sin(q * 9 + seed + side) + 0.07 * Math.sin(q * 23 + seed * 3 + side * 2));
      const wander = (rough - 1) * half * 0.06 * Math.sin(q * 17 + seed);
      ctx.lineTo(...at(q, shift + wander + side * half * wide * wave * (0.7 + 0.5 * Math.sin(q * 3))));
    }
    ctx.fill();
  };
  for (let k = 0; k < 14; k++) strip('165,188,230,.012', 1.8 - k * 0.12, 0, k * 2.3);
  strip('255,226,200,.035', 0.3, half * 0.3, 9);
  strip('7,16,28,.13', 0.12, -half * 0.08, 4, 5);
  strip('7,16,28,.1', 0.07, -half * 0.2, 6, 7);
  ctx.fillStyle = '#e8eeff';
  for (let i = 0; i < 1500; i++) {
    const [x, y] = at(r(), (r() + r() + r() - 1.5) * half * 1.3);
    const size = r() < 0.04 ? 1.7 : 0.8;
    ctx.globalAlpha = (0.12 + r() * 0.55) * Math.max(0, Math.min(1, (end - y) / (h * 0.12))) * calm(box, x, y);
    ctx.fillRect(x, y, size, size);
  }
  ctx.globalAlpha = 1;
}

function pane(s, win, colour, alpha) {
  const { ctx } = s;
  const [x, y, width, height] = win;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.fillRect(x, y, width, height);
}

function putOut(s) {
  const { ctx, w, h, H, marks, dark, name, m } = s;
  // The blossom goes as dim as the land: where it stands, nothing stays lighter than the far hills.
  if (dark && m.under === 'spring') {
    ctx.globalCompositeOperation = 'darken';
    ctx.fillStyle = s.L(0.3);
    ctx.fillRect(0, H - h * 0.11, w, h * 0.23);
    // The whole screen with it, or the strip's edge would show across it.
    if (name === 'drivein') {
      const [, , x, y, width, height] = marks.beam;
      ctx.fillRect(x, y, width, Math.max(0, Math.min(height, H - h * 0.11 - y)));
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // The cabin has nothing in front of its windows, so its red one can go out too.
  if (name === 'cabin') for (const win of marks.win) pane(s, win, s.warm, 1);
  // The picture show rests as well.
  if (name === 'drivein') {
    const [, , x, y, width, height] = marks.beam;
    ctx.globalAlpha = dark ? 0.6 : 0.25;
    ctx.fillStyle = s.L(0.85);
    ctx.fillRect(x, y, width, height);
  }
  ctx.globalAlpha = 1;
}

function night(s, marks) {
  const { ctx, w, h, H, t, small, dark, box, flock, many } = s;
  if (dark) {
    const r = rng(5);
    const u = rng(6);
    // The lamps that go out one after another. Lower down the blossom stands in front of them.
    for (const win of marks.win) {
      const v = r();
      const late = u();
      const q = Math.max(0, Math.min(1, (t - 5 - late * 14) / 3));
      if ((s.name === 'cabin' || win[1] < H - h * 0.1) && v < 0.6) pane(s, win, '#d6b478', v < 0.08 ? 0.8 : 0.9 * (1 - q));
    }
    flock(Math.round(34 * many), (i, p, q, z, v) => {
      const b = Math.sin(t * (0.5 + z * 0.6) + i * 2.4) ** 2;
      dot(ctx, p * w, q * (H - h * 0.2), 0.8 + v * 0.9, '#f2f5ff', 0.15 + 0.75 * b * b, box);
    });
    return;
  }
  const count = small ? 11 : 19;
  const lead = small ? loop(w * 0.5 + (t - 9) * 7, w + 160) - 40 : loop(w * 0.4 + (t - 9) * 9, w * 0.75) + w * 0.35;
  const base = small ? (box ? box[3] + 45 : h * 0.4) : h * 0.2;
  const r = rng(3);
  ctx.fillStyle = s.obj;
  for (let i = 0; i < count; i++) {
    const rank = Math.ceil(i / 2);
    const x = lead - rank * (small ? 17 : 30) + r() * 12;
    const y = base + rank * (small ? 6 : 10) * (i % 2 ? 1 : -0.5) + r() * 10 + Math.sin(t * 0.7 + i) * 3;
    const k = (small ? 7 : 11) * (0.75 + r() * 0.4);
    const lift = Math.sin(t * 3.2 + i * 1.3) * k * 0.55;
    ctx.globalAlpha = 0.7 * calm(box, x, y, k);
    ctx.beginPath();
    ctx.moveTo(x - k, y - lift);
    ctx.quadraticCurveTo(x - k * 0.45, y - k * 0.4 - lift * 0.3, x + 1, y);
    ctx.quadraticCurveTo(x + k * 0.55, y - k * 0.4 - lift * 0.3, x + k, y - lift);
    ctx.quadraticCurveTo(x + k * 0.45, y - k * 0.1, x, y + k * 0.28);
    ctx.quadraticCurveTo(x - k * 0.45, y - k * 0.1, x - k, y - lift);
    ctx.fill();
  }
}

export default {
  sky: [['#050c17', '#11263a', '#35505c'], ['#9fcde6', '#d2e9ee', '#fbe8d4']],
  stars: 380,
  moon: false,
  quiet: 1,
  warm: '#5a5c49',
  crown: () => ['#4f9e72', '#3c7a5c'],
  back: band,
  paint: putOut,
  live: night,
};
