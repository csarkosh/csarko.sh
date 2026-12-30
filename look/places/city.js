// Home: New York across the water, with the sun between the towers at Manhattanhenge.
import { RED, lit, nearY, openWater, poly } from '../draw.js';

function blocks(s, gap, gapWidth) {
  const { ctx, w, h, m, dark, r, small, x0, W, U, H } = s;
  for (const [colour, lowest, highest, step] of [[s.L(0.46), 0.08, 0.25, 0.026], [s.L(0.62), 0.05, 0.18, 0.03]]) {
    for (let x = x0 - (small ? 0 : W * 0.06); x < w; ) {
      const width = Math.max(13, w * step * (0.6 + r() * 0.8));
      let height = U * (lowest + r() * (highest - lowest)) * (small ? 0.85 : 1);
      if (!small && x < x0 + W * 0.12) height *= 0.5;
      if (x + width > gap - gapWidth / 2 && x < gap + gapWidth / 2) {
        x = gap + gapWidth / 2;
        continue;
      }
      ctx.fillStyle = colour;
      ctx.fillRect(x, H - height, width + 0.6, height + 2);
      if (m.snow) {
        ctx.fillStyle = s.snowColour;
        ctx.globalAlpha = dark ? 0.5 : 0.95;
        ctx.fillRect(x, H - height, width, 2);
        ctx.globalAlpha = 1;
      }
      if (r() < 0.3) {
        ctx.fillStyle = colour;
        ctx.fillRect(x + width * 0.3, H - height - h * 0.012, width * 0.3, h * 0.012 + 1);
      }
      for (let y = H - height + 7; y < H - 6; y += 8) {
        for (let q = x + 4; q < x + width - 4; q += 6) if (r() < (dark ? 0.17 : 0.1)) lit(s, q, y, 2, 3, s.warm);
      }
      x += width + (r() < 0.2 ? 3 : 0);
    }
  }
}

function tower(s) {
  const { ctx, w, dark, r, small, U, H } = s;
  const x = small ? w * 0.74 : w * 0.8;
  const colour = s.L(0.74);
  const u = U * (small ? 0.0085 : 0.01);
  for (const [k, y] of [[5.2, 20], [4, 29], [2.8, 34], [1.5, 37]]) {
    ctx.fillStyle = colour;
    ctx.fillRect(x - k * u, H - y * u, k * u * 2, y * u + 2);
  }
  poly(s, colour, [[x - u * 0.5, H - 37 * u], [x, H - 45 * u], [x + u * 0.5, H - 37 * u]]);
  s.marks.crown = [x, H - 37 * u, u];
  for (let y = H - 27 * u; y < H - 4; y += 8) {
    for (let q = x - 3.4 * u; q < x + 3.4 * u; q += 6) if (r() < (dark ? 0.3 : 0.16)) lit(s, q, y, 2, 3, s.warm);
  }
  // The one that burns on Friday the 13th, large enough to be found.
  if (s.m.id === 'friday') s.marks.win = [[x - u, H - 10 * u, 6, 8, RED]];
}

function middle(s) {
  const { w, m, small, H } = s;
  const gap = small ? w * 0.5 : w * 0.665;
  const gapWidth = Math.max(16, w * 0.024);
  if (m.base === 'henge') s.marks.sun = [gap, gapWidth, H];
  blocks(s, gap, gapWidth);
  tower(s);
}

// A water tower at the right, and in December a street lamp.
function front(s) {
  const { ctx, w, m, dark, small, U, obj, marks } = s;
  const u = U * 0.01;
  const tx = w * 0.925;
  const ty = nearY(s, tx);
  ctx.fillStyle = obj;
  for (const k of [-4.6, -1.6, 1.6, 4.6]) ctx.fillRect(tx + k * u - 1.5, ty - 15 * u, 3, 16 * u);
  ctx.fillRect(tx - 6 * u, ty - 15 * u, 12 * u, u);
  ctx.fillRect(tx - 5.4 * u, ty - 27 * u, 10.8 * u, 12 * u);
  poly(s, obj, [[tx - 6.2 * u, ty - 26.8 * u], [tx, ty - 32.5 * u], [tx + 6.2 * u, ty - 26.8 * u]]);
  if (m.snow) {
    ctx.globalAlpha = dark ? 0.75 : 1;
    poly(s, s.snowColour, [[tx - 6.2 * u, ty - 26.8 * u], [tx, ty - 32.5 * u], [tx + 6.2 * u, ty - 26.8 * u], [tx + 3 * u, ty - 28.4 * u], [tx, ty - 30 * u], [tx - 3 * u, ty - 28.4 * u]]);
    ctx.globalAlpha = 1;
  }
  const px = small ? w * 0.3 : w * 0.62;
  const py = nearY(s, px);
  ctx.fillStyle = obj;
  if (m.lights) {
    ctx.fillRect(px - 2, py - 15 * u, 4, 16 * u);
    ctx.fillRect(px - 2, py - 15 * u, u * 2.4, 3);
    ctx.fillRect(px + u * 1.3, py - 15 * u, u * 2, u);
    ctx.fillStyle = s.warm;
    ctx.fillRect(px + u * 1.5, py - 14 * u, u * 1.4, u * 0.8);
  }
  marks.string.push([px, py - 15 * u, tx - 5.4 * u, ty - 24 * u]);
  marks.spot = [small ? w * 0.55 : w * 0.75, nearY(s, w * 0.75) + 2];
}

const CROWN = {
  december: ['#ff7466', '#8fd6c2'],
  stpat: ['#7ee08a'],
  july: ['#ff6a5e', '#f6efe4'],
  halloween: ['#ff8a1f'],
  valentine: ['#ff8fab'],
  fall: ['#ffb066'],
  thanks: ['#ffb066', '#ff7a4a'],
  newyear: ['#ffd27a'],
};

// The lit crown of the tower, and at Manhattanhenge the sun in the street.
function glow(ctx, h, t, m, dark, marks) {
  if (m.id === 'friday') return;
  const [cx, cy, u] = marks.crown;
  const colours = CROWN[m.id] || ['#ffd9a0'];
  [[1.5, 0], [2.8, 3.4]].forEach(([k, dy], i) => {
    ctx.fillStyle = colours[i % colours.length];
    ctx.globalAlpha = dark ? 0.85 : 0.7;
    ctx.fillRect(cx - k * u + 1, cy + dy * u, k * u * 2 - 2, 2.4 * u);
  });
  ctx.globalAlpha = 1;
  if (!marks.sun) return;
  const [x, width, H] = marks.sun;
  const R = h * 0.075;
  const y = H - R * 0.7;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - width / 2, 0, width, H);
  ctx.clip();
  ctx.fillStyle = dark ? '#ffd59a' : '#fff1cf';
  ctx.beginPath();
  ctx.arc(x, y, R, 0, 7);
  ctx.fill();
  ctx.restore();
  const g = ctx.createLinearGradient(0, H, 0, h);
  g.addColorStop(0, 'rgba(255,214,150,.85)');
  g.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = g;
  const k = 1 + 0.02 * Math.sin(t * 0.8);
  ctx.beginPath();
  ctx.moveTo(x - width / 2, H);
  ctx.lineTo(x + width / 2, H);
  ctx.lineTo(x + width * 2.6 * k, h);
  ctx.lineTo(x - width * 2.6 * k, h);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,206,140,.13)';
  ctx.beginPath();
  ctx.moveTo(x - width / 2, H - R);
  ctx.lineTo(x + width / 2, H - R);
  ctx.lineTo(x + width * 5, 0);
  ctx.lineTo(x - width * 5, 0);
  ctx.fill();
}

export const PLACE = {
  // From the mock-up's name for the page, so that the chance falls as it did there.
  seed: 'home'.length * 97 + 5,
  // Where the horizon is: up from the bottom of a narrow scene, down from the top of a wide one.
  horizon: [0.24, 0.79],
  ridges: [[0, 0.05], [0.005, 0.035]],
  skyMiddle: 0.8,
  moonY: 128,
  water: (s) => openWater(s, { from: 0, reflects: 0.3 }),
  middle,
  front,
  glow,
};
