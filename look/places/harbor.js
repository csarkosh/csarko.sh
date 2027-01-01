// Games: a harbor town under a wooded hill, with its pier.
import { firRow, frontFirs, house, lit, openWater, ridge } from '../draw.js';
import { chimneySmoke } from '../life.js';

function middle(s) {
  const { w, h, dark, r, small, x0, W, H, marks } = s;
  const hill = ridge(s, H + h * 0.01, h * 0.15, 5.6, s.L(0.5));
  firRow(s, small ? 22 : 46, small ? 0 : w * 0.3, w, hill, h * 0.085, s.L(0.5));
  const houses = small ? 4 : 7;
  const u = small ? w * 0.13 : W * 0.085;
  let last;
  marks.houses = [];
  for (let i = 0; i < houses; i++) {
    const x = x0 + W * 0.1 + i * W * 0.8 / houses + r() * u * 0.2;
    const width = u * (0.72 + r() * 0.3);
    const height = h * (0.052 + r() * 0.03);
    const q = house(s, x, H + 2 - (i % 2) * h * 0.022, width, height, s.L(dark ? 0.76 : 0.98), 2 + (r() < 0.4));
    if (last) marks.string.push([last[2], last[3], q[2], q[3]]);
    last = q;
    marks.houses.push(q);
  }
  pier(s);
  lit(s, x0 + W * 0.47 - 2, H - h * 0.032, 7, 7, s.warm);
  marks.spot = [x0 + W * 0.36, H + h * 0.055];
}

// Drawn with the town, and again once the water lies over it.
function pier(s) {
  const { ctx, h, x0, W, H } = s;
  const px = x0 + W * 0.16;
  s.marks.pier = [px, H + h * 0.055, W * 0.34];
  ctx.fillStyle = s.L(0.86);
  ctx.fillRect(px, H + h * 0.055, W * 0.34, 4);
  for (let i = 0; i < 9; i++) ctx.fillRect(px + 5 + i * W * 0.038, H + h * 0.055, 3, h * 0.05);
  ctx.fillRect(px + W * 0.31, H - h * 0.02, 3, h * 0.08);
}

export const PLACE = {
  name: 'harbor',
  seed: 'games'.length * 97 + 5,
  horizon: [0.27, 0.75],
  ridges: [[0.03, 0.15], [0.005, 0.1]],
  skyMiddle: 0.66,
  moonY: 124,
  water: (s) => openWater(s, { from: 0.012, reflects: 1, after: pier }),
  middle,
  front: frontFirs,
  chimneys: chimneySmoke,
};
