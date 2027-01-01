// Sign in: a cabin in a clearing.
import { fir, firRow, frontFirs, house, ridge, tall } from '../draw.js';
import { chimneySmoke } from '../life.js';

function middle(s) {
  const { w, h, small, x0, W, H, marks } = s;
  const hill = ridge(s, H + h * 0.03, h * 0.11, 2.9, s.L(0.5));
  firRow(s, small ? 20 : 44, 0, w, hill, tall(s) * 0.13, s.L(0.5));
  ridge(s, H + h * 0.13, h * 0.05, 1, s.L(0.78));
  const u = small ? w * 0.3 : W * 0.2;
  const q = house(s, small ? w * 0.4 : x0 + W * 0.42, H + h * 0.11, u, h * 0.1, s.L(0.9), 3);
  marks.smoke.reverse();
  marks.houses = [q];
  marks.string.push([q[0], q[1], q[4], q[1]]);
  for (const [k, size] of [[0.3, 0.3], [0.36, 0.2], [0.7, 0.26], [0.8, 0.36]]) {
    fir(s, small ? w * (k + 0.05) : x0 + W * k, H + h * 0.13, tall(s) * size, s.L(0.84));
  }
  marks.spot = [small ? w * 0.24 : x0 + W * 0.24, H + h * 0.13];
}

export const PLACE = {
  name: 'cabin',
  seed: 'account'.length * 97 + 5,
  horizon: [0.27, 0.75],
  ridges: [[0.03, 0.15], [0.005, 0.1]],
  skyMiddle: 0.66,
  moonY: 100,
  doorway: true,
  middle,
  front: frontFirs,
  chimneys: chimneySmoke,
};
