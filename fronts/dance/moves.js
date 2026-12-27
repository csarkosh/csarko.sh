// The choreography: twelve dances, three ways out of the logo and three back in. A part is a list of keys,
// [beat, { what he does }], in the words of body.js; between two keys he moves on a curve. Every dance begins and
// ends in READY, so that any of them can follow any other. The moves that go round are written by a loop.
import { GROUND, between, poseAt, solve, tracks } from './body.js';

const BEAT = 60 / 110;
const FREE = 1; // the fourth number of a place in the room that is not planted

const READY = {
  x: 0, y: 0.455, z: 0, n: 0, a: 24, l: 0, p: 6, s: 0, b: 8, c: 0, w: 0, hy: -10, hp: 0, hu: 0.4,
  el: 0, er: 0, kl: 25, kr: 25, g: 1, q: 0,
  hl: [0.4, -0.6, 0.45], hr: [0.4, -0.65, 0.4], fl: [0.14, 0.06], fr: [-0.14, -0.05],
};

/** `hold` is the beat of its freeze; `start` and `end` are what differs from READY there. */
function part(name, beats, keys, { hold = 0, start = {}, end = {} } = {}) {
  const all = [[0, { ...READY, ...start }], ...keys, [beats, { ...READY, ...end }]];
  return { name, length: beats * BEAT, hold: hold * BEAT, tracks: tracks(all.map(([beat, set]) => [beat * BEAT, set])) };
}

const sin = (degrees) => Math.sin(degrees * Math.PI / 180);
const cos = (degrees) => Math.cos(degrees * Math.PI / 180);
const round = (count, key) => Array.from({ length: count }, (_, i) => key(i));
// The trunk of the moves that circle the hands: hips at `angle` round the shoulders (0 is towards the viewer),
// tipped by `tip` from upright, while the chest keeps to one side of the room.
const circling = (angle, tip, heading = 0) => ({ a: angle + 180, s: heading - angle - 180, p: tip });
const on = (angle, far) => [far * sin(angle), far * cos(angle)];

const toprock = part('toprock', 7.1, [
  [0.35, { y: 0.39, b: 18, fr: 0, hl: [0.3, -0.35, 0.6], hr: [0.3, -0.35, 0.6] }],
  [0.7, { x: 0.03, y: 0.49, a: 40, fr: [-0.1, -0.62, 0.72] }],
  [1, { x: 0.08, y: 0.46, a: 58, w: -30, b: 0, c: -10, hy: -40, fr: [0.27, 0.2], fl: 0, hl: [0.94, 0.3, 0], hr: [0.94, 0.15, 0.2] }],
  [1.35, { y: 0.42, fr: 0 }],
  [2, { x: 0, y: 0.49, a: 0, w: 0, b: 14, c: 0, hy: 0, fr: [-0.17, -0.02], hl: [-0.35, -0.2, 0.62], hr: [-0.35, -0.05, 0.6] }],
  [2.35, { y: 0.39, fl: 0 }],
  [2.7, { x: -0.03, y: 0.49, a: -40, fl: [-0.1, -0.62, 0.72] }],
  [3, { x: -0.08, y: 0.46, a: -58, w: 30, b: 0, c: 10, hy: 40, fl: [-0.27, 0.2], fr: 0, hr: [0.94, 0.3, 0], hl: [0.94, 0.15, 0.2] }],
  [3.35, { y: 0.42, fl: 0 }],
  [4, { x: 0, y: 0.47, a: 0, w: 0, b: 14, c: 0, hy: 0, fl: [0.15, 0], hl: [0.7, 0.2, 0.4], hr: [0.7, 0.1, 0.4] }],
  [4.35, { y: 0.36, a: -40, w: -25, fr: 0, fl: 0, hl: [0.8, 0, 0.3], hr: [0.8, 0, 0.3] }],
  [4.8, { y: 0.58, a: 170, p: 0, w: 0, fl: [0.12, -0.75, 0.2], fr: [0.05, -0.97, 0], hl: [-0.2, -0.1, 0.55], hr: [-0.2, 0, 0.55] }],
  [5.2, { y: 0.38, a: 366, p: 0, b: 6, fl: [0.21, 0.08], fr: [-0.21, -0.04], hl: [-0.42, -0.02, 0.62], hr: [-0.42, -0.12, 0.66] }],
  [5.55, { y: 0.455, a: 384, p: -13, b: -12, c: 9, hy: -14, hp: -16, hl: 0, hr: 0, kl: 38, kr: 38 }],
  [6.35, { y: 0.45, a: 385, p: -14, b: -12, c: 10, hl: 0, hr: 0, hy: -20, hp: -18, fl: 0, fr: 0 }],
], { hold: 5.95, end: { a: 384 } });

const SIX = 2.1; // beats for a round
const sixStep = part('six-step', 7.3, [
  [0.5, { y: 0.32, p: 30, hl: [0.4, -0.5, 0.75], hr: [0.4, -0.5, 0.75], fl: 0, fr: 0 }],
  ...round(25, (half) => {
    // From the squat round to the push-up and back. The feet step in turn, each in a bow round the hips.
    const angle = half * 30;
    const foot = (of) => {
      const phase = ((half - 2 * of) % 4 + 4) % 4;
      const far = 0.59 - 0.07 * cos(angle + 30);
      if (phase === 0) return on(angle + 32, far);
      // Wide where he is face down, so that the knee clears the floor.
      const wide = 0.6 + 0.15 * Math.min(1, 1 - cos(angle));
      if (phase === 3) return [wide * sin(angle), 0.07, wide * cos(angle), FREE];
      return phase === 2 ? 0 : null;
    };
    const steps = Object.fromEntries([['fl', half < 2 ? on(35, 0.4) : foot(1)], ['fr', foot(0)]].filter(([, place]) => place !== null));
    // A hand is off the floor while the legs pass its side.
    const hand = (side, from) => {
      const by = angle % 360 - from;
      if (by < 0 || by > 120) return [side * 0.13, -0.05];
      return by % 120 === 0 ? [0.85, -0.25, 0.45] : [0.7, 0.4, 0.4];
    };
    return [1.1 + half * SIX / 12, {
      n: 1, x: -0.05 * sin(angle), z: -0.04 - 0.02 * cos(angle), y: 0.34, ...circling(angle, 66 - 14 * cos(angle), 20), b: 10, hy: 0, kl: 30, kr: 30,
      hl: hand(1, 30), hr: hand(-1, 210), ...steps,
    }];
  }),
  // Leaning back on one hand, a leg kicked out.
  [5.8, { a: 975, s: -900, p: 48, b: -6, x: -0.1, y: 0.33, z: -0.02, hy: -30, hp: -10, fl: [0.12, 0.12], fr: [0, 0.1, 0.99], hl: [0.45, 0.8, 0.1], hr: [-0.18, -0.12] }],
  [6.4, { a: 976, s: -900, p: 50, b: -6, x: -0.1, y: 0.33, hy: -34, fl: 0, fr: [0, 0.14, 0.98], hl: [0.4, 0.84, 0.05], hr: 0 }],
], { hold: 6.1, end: { a: 1104, s: -1080 } });

const MILL = 1.45;
const windmill = part('windmill', 7.3, [
  [0.4, { y: 0.32, p: 0, b: 28, a: 0, s: 0, hl: [0.2, -0.4, 0.8], hr: [0.2, -0.7, -0.5], fl: [0.8, -0.55, 0.2], fr: [0.5, -0.65, 0.5] }],
  // Upright, a turn and a spin cancel out: from here he falls straight back.
  [0.44, { p: 0, a: 135, s: -135 }],
  ...round(26, (i) => {
    // On his back with the legs towards the viewer at 0, on his chest and hands at 180.
    const angle = -45 + i * 45;
    const prone = cos(angle) < -0.3;
    const hand = (side) => (prone ? [side * 0.16, -0.05] : [0.1, -0.35, 0.55]);
    return [0.95 + (i * MILL) / 8, {
      n: 1, x: -0.09 * sin(angle), z: -0.09 * cos(angle), y: 0.15 - 0.03 * cos(angle), ...circling(angle, 104 + 22 * Math.abs(sin(angle)), 15),
      b: -4 + 14 * cos(angle), hu: 0.1, hy: 0, kl: 10, kr: 10, fl: [0.74, -0.67, 0.05], fr: [0.74, -0.67, 0.05], hl: hand(1), hr: hand(-1),
    }];
  }),
  // Up on his shoulders, one leg forward and one back.
  [5.85, { a: 1290, s: -1185, p: 166, b: 18, y: 0.18, x: 0.02, z: 0, fl: [0.1, -0.75, 0.65], fr: [0.1, -0.8, -0.6], hl: [0.3, -0.75, -0.25], hr: [0.3, -0.75, -0.25] }],
  [6.65, { a: 1292, s: -1185, p: 168, b: 18, y: 0.18, fl: [0.1, -0.72, 0.68], fr: [0.1, -0.74, -0.66], hl: 0, hr: 0 }],
  [6.95, { n: 0, a: 1380, s: -1300, p: 60, y: 0.17, b: 34, fl: [0.2, -0.4, 0.6], fr: [0.2, -0.4, 0.6], hl: [0.4, -0.4, 0.7], hr: [0.4, -0.4, 0.7] }],
], { hold: 6.25, end: { a: 1464, s: -1440 } });

const headspin = part('headspin', 7.2, [
  [0.5, { x: 0, y: 0.27, z: -0.12, p: 78, b: 30, hl: [0.17, 0.12], hr: [-0.17, 0.12], fl: 0, fr: 0 }],
  [1, { n: 1, x: 0, z: 0.05, y: 0.2, a: 24, p: 125, b: 10, hu: 0, hl: 0, hr: 0, fl: [0.1, -0.8, 0.5], fr: 0 }],
  [1.5, { z: 0, y: 0.205, a: 60, p: 180, b: 0, hy: 0, hl: 0, hr: 0, fl: [0.72, -0.68, 0], fr: [0.72, -0.68, 0] }],
  [2, { a: 230, hl: [0.95, 0.1, 0.1], hr: [0.95, 0.1, 0.1] }],
  [2.6, { a: 520, fl: [0.6, -0.76, 0.2], fr: [0.6, -0.76, -0.2] }],
  [3.4, { a: 980, p: 180, fl: [0.12, -0.6, 0.35], fr: [0.1, -0.98, 0], hl: [0.5, -0.5, 0.4], hr: [0.5, -0.5, 0.4] }],
  [4.2, { a: 1440, fl: [0.12, -0.6, 0.35], fr: [0.1, -0.98, 0], hl: [0.5, -0.5, 0.4], hr: [0.5, -0.5, 0.4] }],
  [4.5, { hl: [0.8, 0.1, 0.4], hr: [0.8, 0.1, 0.4] }],
  [4.8, { a: 1700, fl: [0.8, -0.5, 0.1], fr: [0.6, -0.78, 0.1], hl: [0.17, -0.12], hr: [-0.17, -0.12] }],
  [5.2, { a: 1770, p: 180, c: 6, fl: [0.75, -0.35, 0.35], fr: [0.3, -0.95, 0] }],
  [5.9, { n: 1, a: 1772, p: 180, c: 8, z: 0, y: 0.205, hl: 0, hr: 0, fl: [0.75, -0.3, 0.38], fr: [0.3, -0.96, 0] }],
  [6.4, { n: 0, a: 1790, y: 0.33, z: 0.1, p: 95, b: 30, c: 0, hl: [0.3, 0.2, 0.7], hr: [0.3, 0.2, 0.7], fl: [0.12, 0.2], fr: [0.1, -0.7, 0.6] }],
], { hold: 5.6, end: { a: 1824 } });

const FLARE = 1.52;
const flare = part('flare', 7.3, [
  [0.45, { y: 0.3, x: -0.03, z: -0.14, p: 80, b: 25, a: 5, s: 0, hr: [-0.13, 0], hl: [0.13, 0], fl: [0.3, -0.12], fr: 0 }],
  ...round(25, (i) => {
    const angle = -180 + i * 45;
    const tip = 74 - 24 * cos(angle);
    const [x, y, z] = [-0.09 * sin(angle), 0.37, -0.03 * cos(angle)];
    const leg = (by) => {
      const way = angle + by;
      const rise = 14 - 12 * cos(way);
      return [x + 0.3 * sin(tip) * sin(angle) + 0.58 * cos(rise) * sin(way), y - 0.3 * cos(tip) + 0.58 * sin(rise),
        z + 0.3 * sin(tip) * cos(angle) + 0.58 * cos(rise) * cos(way), FREE];
    };
    const hand = (side) => (side * sin(angle) > 0.5 ? [0.8, 0.45, 0.3] : [side * 0.12, 0]);
    return [0.95 + (i * FLARE) / 8, {
      n: 1, x, y, z, ...circling(angle, tip), b: 0, hu: 0.45, hy: 0, kl: 5, kr: 5, fl: leg(50), fr: leg(-50), hl: hand(1), hr: hand(-1),
    }];
  }),
  // Out of the last one into a handstand, legs apart.
  [5.95, { a: 1090, s: -1080, p: 178, y: 0.375, b: 0, hy: 0, x: 0, z: 0, hu: 0.1, fl: [0.85, -0.5, 0.15], fr: [0.3, -0.95, -0.1], hl: 0, hr: 0 }],
  [6.72, { n: 1, a: 1090, s: -1080, p: 180, y: 0.375, b: 0, hy: 0, hu: 0.1, fl: [0.87, -0.45, 0.18], fr: [0.3, -0.95, -0.12], hl: 0, hr: 0 }],
  [7, { n: 0, y: 0.34, z: -0.1, p: 80, a: 1095, b: 30, hl: [0.3, 0, 0.8], hr: [0.3, 0, 0.8], fl: [0.14, -0.05], fr: [0.1, -0.8, 0.2] }],
], { hold: 6.35, end: { a: 1104, s: -1080 } });

const WAVE = 1.2;
const worm = part('the worm', 7.3, [
  [0.4, { a: 80, y: 0.36, x: -0.12, p: 30, hl: [0.2, 0.2, 0.9], hr: [0.2, 0.2, 0.9], fl: 0, fr: 0, kl: 35, kr: 35 }],
  ...round(29, (i) => {
    // Chest, hips and feet rise one after the other, and he gets on by it.
    const beat = i / 8;
    const crest = (behind) => (0.5 + 0.5 * cos(beat * 360 - behind)) ** 1.2;
    const x = -0.24 + 0.13 * beat;
    const [neck, hips, feet] = [0.09 + 0.18 * crest(20), 0.05 + 0.27 * crest(110), GROUND + 0.46 * crest(200)];
    const hand = x + 0.3 + 0.08 * cos(beat * 360 - 40);
    return [0.95 + beat * WAVE, {
      a: 90, s: 0, x, y: hips, p: 90 + Math.asin((hips - neck) / 0.32) * 57.3, b: -34 * crest(200) + 14 * crest(110), hu: 0.45, hp: -15, kl: 35, kr: 35,
      hl: [hand, GROUND, -0.12, FREE], hr: [hand, GROUND, 0.12, FREE], fl: [x - 0.44, feet, -0.05, FREE], fr: [x - 0.44, feet, 0.05, FREE],
    }];
  }),
  // On his side, his head in his hand.
  [5.45, { hl: [0.6, 0.12, 0.2, FREE] }],
  [5.75, { a: 90, s: -84, p: 66, x: 0.12, y: 0.045, b: 0, c: 12, hu: 0.12, hy: 0, hp: 0, kl: 30, kr: 10,
    hl: [0.55, 0.19, 0.08, FREE], hr: [0.15, -0.75, 0.4], fl: [-0.34, GROUND, 0.02, FREE], fr: [-0.1, 0.08] }],
  [6.4, { a: 90, s: -84, p: 66, x: 0.12, y: 0.045, c: 12, hu: 0.12, hl: 0, hr: [0.15, -0.75, 0.4], fl: 0, fr: 0 }],
  [6.85, { y: 0.27, p: 20, s: -40, x: 0.05, hl: [0.3, -0.5, 0.7], hr: [0.4, -0.8, 0.2], fl: [0.14, 0.06] }],
], { hold: 6.1 });

const TUCK = { hl: [-0.2, -0.5, 0.7], hr: [-0.2, -0.5, 0.7], fl: [0.1, -0.1, 0.6], fr: [0.05, -0.2, 0.55] };
const backspin = part('backspin', 7.3, [
  [0.4, { y: 0.26, a: 40, p: -16, b: 25, fl: 0, fr: 0, hr: [0.4, -0.8, -0.4] }],
  [0.9, { n: 1, x: 0, y: 0.1, z: 0, a: 120, p: -88, b: 25, hu: 0.1, hy: 0, hr: [0.4, -0.5, 0.5], fl: [0.7, -0.66, 0.3], fr: [0.7, -0.66, 0.3], hl: [0.6, 0.3, 0.6] }],
  [1.5, { a: 420, y: 0.06, p: -108, b: 40, kl: 10, kr: 10, ...TUCK }],
  [3.9, { a: 1620, y: 0.06, p: -108, b: 40, ...TUCK }],
  [4.4, { a: 1790, y: 0.1, p: -100, s: -60, b: 10, fl: [0.4, -0.6, 0.5], fr: [0.3, -0.8, 0.3], hl: [0.4, 0, 0.8], hr: [0.4, 0, 0.8] }],
  // Over his shoulder on to his head and hands: the baby freeze.
  [5, { a: 1870, y: 0.2, p: -222, s: 0, x: 0.08, b: 20, c: -10, hl: [-0.08, 0.15], hr: [-0.05, -0.12], fl: [0.35, -0.2, 0.6], fr: [0.4, -0.6, 0.25] }],
  [5.9, { n: 1, a: 1871, y: 0.2, p: -224, x: 0.08, b: 20, c: -12, hu: 0.1, hl: 0, hr: 0, fl: [0.35, -0.2, 0.6], fr: [0.4, -0.62, 0.22] }],
  [6.5, { n: 0, a: 1850, p: -300, y: 0.3, x: 0, b: 30, c: 0, hl: [0.3, -0.2, 0.8], hr: [0.3, -0.2, 0.8], fl: [0.14, 0.06], fr: [0.1, -0.7, 0.5] }],
], { hold: 5.5, end: { a: 1824, p: 6 - 360 } });

const SWIPE = 1.45;
const swipes = part('swipes', 7.2, [
  [0.5, { y: 0.3, a: -60, p: -20, b: 0, w: -30, hy: 0, fl: [-0.3, 0.12], fr: 0, hl: [0.6, 0.2, 0.5], hr: [0.6, 0.3, 0.2] }],
  ...round(3, (i) => {
    const key = (at, set) => [0.95 + (i + at) * SWIPE, set];
    const roll = i * 360;
    return [
      // On his feet, belly up, the arms thrown over; on his hands; the legs over after them.
      key(0, { x: -0.04, y: 0.3, a: -90, p: -72, s: roll, w: 40, b: -14, hu: 0.2, fl: [-0.36, 0.13], fr: [-0.36, -0.13], hl: [0.4, 0.8, 0.4], hr: [0.6, 0.7, 0] }),
      key(0.3, { y: 0.3, p: -88, s: roll + 90, w: 70, b: 5, fl: 0, fr: 0, hl: [0.33, -0.12], hr: [0.8, 0.5, 0.2] }),
      key(0.42, { fl: 0, hr: [0.33, 0.12] }),
      key(0.55, { x: 0, y: 0.42, p: -112, s: roll + 200, w: 20, b: 0, hl: 0, fl: [0.75, -0.65, 0.15], fr: [0.6, -0.8, -0.2] }),
      key(0.75, { y: 0.42, p: -110, s: roll + 290, w: -20, hr: 0, hl: [0.7, 0.4, 0.4], fl: [0.75, -0.6, 0.3], fr: [0.75, -0.66, 0] }),
      key(0.9, { hr: 0, y: 0.36 }),
    ];
  }).flat(),
  [5.3, { x: -0.04, y: 0.3, a: -90, p: -72, s: 1080, w: 0, b: -14, fl: [-0.36, 0.13], fr: [-0.36, -0.13], hl: [0.5, 0.85, 0], hr: [0.33, -0.08] }],
  [5.65, { y: 0.32, p: -72, b: -20, fl: 0, fr: [0.2, -0.5, 0.84], hl: [0.35, 0.25, 0.9], hr: 0 }],
  [6.45, { a: -90, s: 1080, y: 0.32, x: -0.04, p: -72, b: -20, w: 0, hu: 0.2, fl: 0, fr: [0.2, -0.46, 0.87], hl: [0.35, 0.3, 0.88], hr: 0 }],
  [6.85, { y: 0.32, a: -40, p: -10, b: 10, fl: 0, fr: [-0.14, -0.05], hl: [0.4, -0.3, 0.7] }],
], { hold: 6.05, end: { s: 1080 } });

const spin = part('1990', 7.1, [
  [0.4, { y: 0.4, a: 10, p: 15, w: -30, hl: [0.7, 0.5, 0.3], hr: [0.7, 0.4, -0.2], fl: [0.05, 0.25], fr: 0 }],
  [0.9, { n: 1, x: 0.02, y: 0.29, z: 0.06, a: 40, p: 115, b: 10, w: 0, hl: [0, 0], hr: [-0.2, 0.05], fl: [0.1, -0.97, -0.1], fr: [0.2, -0.9, -0.3] }],
  [1.4, { a: 90, p: 172, x: 0, z: 0.085, y: 0.36, l: -8, b: 0, hu: 0.1, hl: 0, hr: [0.7, 0.3, 0.3], fl: [0.3, -0.85, 0.3], fr: [0.4, -0.85, -0.2] }],
  [1.8, { hr: [0.9, -0.1, 0.2], fl: [0.4, -0.9, 0.2], fr: [0.4, -0.9, -0.2] }],
  ...round(32, (i) => {
    // The shoulder stays over the hand, so the trunk goes round beside it.
    const turn = 90 + i * 45;
    return [1.4 + 3.5 * (i / 31) ** 0.88, { n: 1, a: turn, p: 180, l: -12, x: -0.085 * cos(turn), z: 0.085 * sin(turn), y: 0.365, hl: 0 }];
  }).slice(1),
  [3.4, { hr: [0.85, -0.3, 0.3], fl: [0.06, -0.99, 0.05], fr: [0.06, -0.99, -0.05] }],
  [4.4, { fl: [0.1, -0.97, 0.1], fr: [0.1, -0.97, -0.1] }],
  [5.2, { a: 1510, p: 176, l: -16, fl: [0.15, -0.5, 0.62], fr: [0.2, -0.8, -0.55], hr: [0.9, 0.05, 0.2] }],
  [5.9, { n: 1, x: -0.03, z: 0.08, y: 0.365, a: 1512, p: 176, l: -17, hu: 0.1, hl: 0, hr: [0.9, 0.08, 0.2], fl: [0.15, -0.46, 0.66], fr: [0.2, -0.78, -0.58] }],
  [6.4, { n: 0, a: 1500, y: 0.36, p: 70, l: 0, z: -0.05, x: 0, hl: [0.4, -0.5, 0.6], hr: [0.4, -0.5, 0.6], fl: [0.12, 0.05], fr: [0.2, -0.8, 0.2] }],
], { hold: 5.55, end: { a: 1464 } });

const GRIND = 1.3;
const grinder = part('coffee grinder', 7.2, [
  [0.5, { y: 0.21, p: 60, b: 12, hl: [0.13, 0.28], hr: [-0.13, 0.28], fr: [-0.42, 0.1], fl: 0 }],
  ...round(27, (i) => {
    // One leg sweeps the floor; the hands and the other foot let it by.
    const angle = 270 + i * 45;
    const hop = sin(angle - 30) > 0.5;
    const hand = (side) => (cos(angle) > 0.5 && side * sin(angle + side * 20) > 0 ? [0.5, -0.1, 0.85] : [0.02 + side * 0.13, 0.27]);
    return [1 + (i * GRIND) / 8, {
      x: -0.035 * sin(angle), z: -0.04 - 0.04 * cos(angle), y: hop ? 0.22 : 0.19, a: 24, p: 62, b: 10, hy: 0, kr: 25,
      fr: [0.45 * sin(angle), GROUND, 0.02 + 0.43 * cos(angle), FREE], fl: hop ? [0.03, 0.1, -0.02, FREE] : [0.03, 0], hl: hand(1), hr: hand(-1),
    }];
  }),
  // Down on one leg, the other straight out, arms folded.
  [5.75, { y: 0.215, x: -0.04, z: -0.03, a: 72, p: 16, b: 6, hy: -40, fl: [0.03, 0], fr: [0, -0.1, 0.99], hl: [-0.42, -0.1, 0.62], hr: [-0.42, -0.2, 0.62] }],
  [6.45, { y: 0.215, x: -0.04, a: 73, p: 12, b: 2, hy: -44, hp: -10, fl: 0, fr: [0, -0.06, 0.99], hl: 0, hr: 0 }],
], { hold: 6.1 });

const popping = part('popping', 7.2, [
  [0.35, { a: 4, y: 0.44, fl: 0, fr: 0 }],
  [0.5, { a: 6, y: 0.47, p: 0, b: -8, hy: 25, hl: [0.5, 0.5, 0.1], hr: [0.5, -0.5, 0.1], er: 110 }],
  [0.62, { y: 0.45, b: 4 }],
  [1, { a: 6, y: 0.465, b: 0, hy: 25, hl: 0, hr: 0, er: 110, el: 0 }],
  [1.14, { a: -6, y: 0.47, b: -8, hy: -25, hl: [0.5, -0.5, 0.1], el: 110, hr: [0.5, 0.5, 0.1], er: 0 }],
  [1.26, { y: 0.45, b: 4 }],
  [1.6, { a: -6, b: 0, y: 0.465, hy: -25, hl: 0, hr: 0, el: 110 }],
  // The wave: up through one hand, elbow and shoulder, and out through the others.
  [1.85, { a: 0, hy: 40, hl: [0.97, -0.05, 0.1], hr: [0.98, 0.02, 0.1], b: -5, el: 0 }],
  [2.15, { hl: [0.88, 0.42, 0.1], el: 0 }],
  [2.4, { hl: [0.86, -0.22, 0.1], el: 120, c: 0 }],
  [2.65, { hl: [0.94, -0.28, 0.1], el: 60, c: 15, b: 0, hy: 0 }],
  [2.9, { hl: [0.98, 0, 0.1], el: 0, c: 0, b: -16, y: 0.478, hr: [0.98, 0, 0.1], er: 0 }],
  [3.15, { c: -15, b: 0, y: 0.455, hr: [0.94, -0.28, 0.1], er: 60, hy: -20 }],
  [3.4, { c: 0, hr: [0.86, -0.22, 0.1], er: 120 }],
  [3.65, { hr: [0.86, 0.48, 0.1], er: 0, hy: -40 }],
  [3.9, { a: 0, y: 0.455, b: 0, hy: -40, hr: [0.97, 0, 0.1], hl: [0.98, 0, 0.1] }],
  // A clockwork turn, tick by tick.
  [4.05, { a: -20, y: 0.43, b: 6, hy: -20, hl: [0.1, -0.5, 0.52], hr: [0.15, -0.72, -0.3] }],
  [4.35, { a: -20, hy: -20, hl: 0, hr: 0 }],
  [4.45, { a: -45, y: 0.43, hy: 0, hl: [0.15, -0.72, -0.3], hr: [0.1, -0.5, 0.52] }],
  [4.75, { a: -45, hy: 0, hl: 0, hr: 0 }],
  [4.85, { a: -20, hl: [0.1, -0.5, 0.52], hr: [0.15, -0.72, -0.3] }],
  [5.1, { a: -20, y: 0.43, b: 6, p: 0, c: 0, hy: 0, hp: 0, hl: 0, hr: 0, fl: 0 }],
  // A hand to the cap.
  [5.4, { a: 14, y: 0.46, p: -6, b: -4, c: -12, l: -3, hy: -16, hp: 14, hr: [0.12, 0.42, 0.34], er: 75, hl: [0.42, -0.58, 0.05], fl: [0.2, 0.12], kl: 45 }],
  [6.3, { a: 15, y: 0.458, p: -7, b: -4, c: -13, l: -3, hy: -20, hp: 18, hr: 0, er: 75, hl: 0, fl: 0, fr: 0, kl: 48 }],
], { hold: 5.9 });

const STRIDE = 0.15;
const TOES = 0.085; // where the ankle is of a foot on its toes
const moonwalk = part('moonwalk', 7.3, [
  [0.35, { a: 60, x: 0.14, y: 0.46, p: 4, fl: 0, fr: 0, hl: [0.1, -0.75, 0.5], hr: [0.1, -0.8, -0.3] }],
  [0.75, { a: 90, x: 0.3, y: 0.462, fl: [0.38, TOES, -0.05, FREE], fr: [0.22, 0.05] }],
  ...round(5, (i) => {
    // One foot slides back flat while the other stands on its toes, and then they change.
    const x = 0.34 - i * STRIDE;
    const [ahead, behind] = [x + STRIDE / 2, x - STRIDE / 2];
    const feet = i % 2 ? ['fr', 'fl'] : ['fl', 'fr'];
    const z = (foot) => (foot === 'fl' ? -0.05 : 0.05);
    const swing = i % 2 ? 1 : -1;
    const at = 1 + i * 0.5;
    return [
      [at, { x, y: 0.468, b: 10, p: 2, hy: 0, hp: 8, [feet[0]]: [ahead, GROUND, z(feet[0]), FREE], [feet[1]]: [behind, TOES, z(feet[1]), FREE],
        hl: [0.12, -0.8, 0.45 * swing], hr: [0.12, -0.8, -0.45 * swing] }],
      [at + 0.36, { x: x - STRIDE, y: 0.458, [feet[0]]: [behind - STRIDE, GROUND, z(feet[0]), FREE], [feet[1]]: [behind, TOES, z(feet[1]), FREE] }],
    ];
  }).flat(),
  // Back over his shoulders, and up from them.
  [3.75, { n: 1, x: -0.42, y: 0.12, a: 90, p: -80, b: 24, hu: 0.2, fl: [0.05, -0.4, 0.75], fr: [0.05, -0.4, 0.75], hl: [0.4, 0.3, 0.6], hr: [0.4, 0.3, 0.6] }],
  [4.1, { n: 1, x: -0.42, y: 0.07, p: -128, b: 34, fl: [0.05, -0.05, 0.85], fr: [0.05, -0.05, 0.85], hl: [0.2, 0.55, 0.3], hr: [0.2, 0.55, 0.3] }],
  [4.45, { n: 0, x: -0.2, y: 0.36, p: -70, b: -24, fl: [0.05, -0.97, -0.15], fr: [0.05, -0.97, -0.15], hl: [0.2, 0.8, 0.2], hr: [0.2, 0.8, 0.2] }],
  [4.8, { x: 0, y: 0.31, p: 18, b: 20, fl: [0.08, -0.06], fr: [0.08, 0.08], hl: [0.3, -0.7, 0.3], hr: [0.3, -0.7, 0.3] }],
  // And over backwards.
  [5, { x: 0, y: 0.38, p: 0, fl: 0, fr: 0, hl: [0.3, 0.3, 0.9], hr: [0.3, 0.3, 0.9] }],
  [5.2, { x: -0.03, y: 0.62, p: -70, b: 0, hu: 0.2, hl: [0.1, 0.9, 0.1], hr: [0.1, 0.9, 0.1], fl: [0.06, -0.85, 0.1], fr: [0.06, -0.85, 0.1] }],
  [5.5, { x: -0.08, y: 0.74, p: -190, b: 26, fl: [0.06, -0.35, 0.6], fr: [0.06, -0.35, 0.6], hl: [0.1, -0.5, 0.75], hr: [0.1, -0.5, 0.75] }],
  [5.85, { x: -0.06, y: 0.4, a: 80, p: -340, b: 10, fl: [0.12, -0.05], fr: [-0.2, 0.06], hl: [0.8, -0.2, 0.3], hr: [0.8, -0.2, 0.3] }],
  [6, { x: -0.04, y: 0.3, p: -338, b: 22, hu: 0.4 }],
  [6.2, { a: 45, y: 0.36, x: -0.02, p: -368, b: -6, c: 0, hy: -30, hl: [0.75, 0.6, 0.15], hr: [0.72, -0.62, 0], kl: 40, kr: 40, fl: 0, fr: 0 }],
  [6.95, { a: 44, y: 0.355, x: -0.02, p: -370, b: -8, hy: -34, hl: [0.72, 0.64, 0.12], hr: 0, fl: 0, fr: 0 }],
], { hold: 6.57, end: { p: 6 - 360 } });

export const DANCES = [toprock, sixStep, windmill, headspin, flare, worm, backspin, swipes, spin, grinder, popping, moonwalk];

// Small and folded up in the middle of the logo.
const INSIDE = { ...TUCK, q: 1, g: 0.22, y: -0.04, a: 90, p: 20, b: 40 };
const LANDED = { q: 0, g: 1, fl: [0.12, -0.05], fr: [0.02, 0.1] };

export const OUT = [
  part('somersault', 2.2, [
    [0.3, { q: 1, g: 0.22, y: -0.07, p: 0 }],
    [0.6, { q: 0.84, g: 0.5, y: 0.3, p: 60, hl: [0.1, 0.8, 0.5], hr: [0.1, 0.8, 0.5], fl: [0.1, -0.95, -0.1], fr: [0.1, -0.8, 0.2], b: 0 }],
    [0.95, { q: 0.45, g: 0.85, y: 0.62, p: 220, b: 40, ...TUCK }],
    [1.4, { ...LANDED, y: 0.4, p: 375, a: 80, b: 20, hl: [0.7, 0.2, 0.5], hr: [0.7, 0.2, 0.5] }],
    [1.62, { y: 0.27, p: 392, b: 26, fl: 0, fr: 0, hl: [0.5, -0.4, 0.6], hr: [0.5, -0.5, 0.5] }],
  ], { start: INSIDE, end: { p: 366 } }),
  part('dive', 2.4, [
    [0.3, { q: 1, g: 0.22, y: -0.07 }],
    [0.6, { q: 0.86, g: 0.5, y: 0.22, p: 70, b: -10, hl: [0.1, 0.97, 0.2], hr: [0.1, 0.97, 0.2], fl: [0.08, -0.98, 0], fr: [0.08, -0.9, 0] }],
    [1.05, { q: 0.3, g: 0.95, y: 0.42, p: 118, b: 0, hu: 0.1, hl: [0.1, 0.97, 0.2], hr: [0.1, 0.97, 0.2], fl: [0.08, -0.98, -0.1], fr: [0.08, -0.95, -0.2] }],
    [1.3, { q: 0.12, g: 1, y: 0.33, p: 170, b: 30, hl: [0.12, 0.7, 0.4], hr: [0.12, 0.7, 0.4], fl: [0.08, -0.8, 0.4], fr: [0.08, -0.8, 0.4] }],
    [1.55, { q: 0.04, y: 0.1, p: 265, b: 44, ...TUCK }],
    [1.85, { ...LANDED, y: 0.24, p: 360, a: 80, b: 34, hu: 0.4, hl: [0.4, -0.3, 0.8], hr: [0.4, -0.3, 0.8] }],
  ], { start: INSIDE, end: { p: 366 } }),
  part('climb', 3, [
    // Out over the edge, a look down, a swing from the logo's foot, and a drop.
    [0.4, { q: 1, x: 0.13, y: -0.06, g: 0.4, p: 60, b: 10, hy: -30, hl: [0.3, 0.2, 0.8], hr: [0.3, 0.2, 0.8] }],
    [0.65, { x: 0.14, y: -0.08, g: 0.42, p: 60, hy: 30 }],
    [1, { x: 0.16, y: -0.52, g: 0.6, p: 0, b: 0, hy: 0, hl: [0.12, 0.98, 0.05], hr: [0.12, 0.98, 0.05], fl: [0.08, -0.9, 0.3], fr: [0.08, -0.95, 0.1] }],
    [1.3, { x: 0.08, y: -0.5, g: 0.62, p: 24, hl: [0.12, 0.97, -0.1], hr: [0.12, 0.97, -0.1], fl: [0.08, -0.9, -0.4], fr: [0.08, -0.95, -0.2] }],
    [1.6, { q: 1, x: 0.24, y: -0.48, g: 0.65, p: -26, hl: [0.12, 0.97, 0.2], hr: [0.12, 0.97, 0.2], fl: [0.08, -0.7, 0.6], fr: [0.08, -0.8, 0.5] }],
    [2.3, { ...LANDED, x: 0, y: 0.42, p: 10, a: 80, b: 10, hl: [0.8, 0.4, 0.2], hr: [0.8, 0.4, 0.2] }],
    [2.52, { y: 0.26, p: 26, b: 24, fl: 0, fr: 0, hl: [0.5, -0.4, 0.6], hr: [0.5, -0.5, 0.5] }],
  ], { start: INSIDE }),
];

const AWAY = { ...INSIDE, a: -90 };
export const BACK = [
  part('run', 2.4, [
    [0.4, { x: 0.2, y: 0.4, a: -70, p: 8, b: 10, fr: [0.12, -0.1], fl: [0.32, 0.06], hl: [0.1, -0.6, 0.6], hr: [0.1, -0.6, -0.5] }],
    [0.7, { x: 0.1, y: 0.46, a: -90, p: 20, fr: 0, fl: [0.05, -0.65, 0.65], hl: [0.1, -0.6, -0.6], hr: [0.1, -0.5, 0.65] }],
    [0.9, { x: -0.04, y: 0.42, fl: [-0.12, 0.05], fr: [0.05, -0.75, -0.5] }],
    [1.15, { x: -0.18, y: 0.42, p: 24, q: 0, g: 1, fl: 0, fr: [0.05, -0.55, 0.75], hl: [0.1, -0.5, 0.65], hr: [0.1, -0.6, -0.6] }],
    [1.35, { hl: [0.2, -0.1, 0.85], hr: [0.2, -0.2, 0.8] }],
    [1.6, { x: -0.1, y: 0.6, q: 0.5, g: 0.8, p: 60, b: -6, hl: [0.1, 0.9, 0.4], hr: [0.1, 0.8, 0.5], fl: [0.05, -0.9, -0.4], fr: [0.05, -0.6, 0.4] }],
    [2.05, { x: 0, y: 0.12, q: 0.97, g: 0.34, p: 95, b: 0, hl: [0.1, 0.9, 0.2], hr: [0.1, 0.9, 0.2], fl: [0.05, -0.95, 0], fr: [0.05, -0.95, 0] }],
  ], { end: AWAY }),
  part('backflip', 2.2, [
    [0.5, { y: 0.27, a: 80, p: 28, b: 20, fl: 0, fr: 0, hl: [0.2, -0.6, -0.65], hr: [0.2, -0.6, -0.65] }],
    [0.63, { hl: [0.3, -0.4, 0.6], hr: [0.3, -0.4, 0.6] }],
    [0.75, { y: 0.47, a: 90, p: -8, b: -8, q: 0, g: 1, fl: 0, fr: 0, hl: [0.15, 0.7, 0.6], hr: [0.15, 0.7, 0.6] }],
    [0.95, { fl: [0.06, -0.95, 0.1], fr: [0.06, -0.95, 0.1] }],
    [1.2, { y: 0.66, q: 0.4, g: 0.85, p: -170, b: 34, ...TUCK }],
    [1.85, { y: 0.14, q: 0.96, g: 0.36, p: -400, b: 10, hl: [0.1, 0.8, 0.4], hr: [0.1, 0.8, 0.4], fl: [0.05, -0.9, 0.2], fr: [0.05, -0.9, 0.2] }],
  ], { end: { ...INSIDE, p: -430 } }),
  part('pulled', 2.6, [
    // Something has him by the foot. He looks at it, hops after it, and is gone.
    [0.35, { a: 0, y: 0.41, x: 0.02, hy: -60, hp: 20, fl: 0, fr: [-0.3, 0.09, 0.02, FREE], hl: [0.7, 0, 0.4], hr: [0.7, -0.2, 0.4] }],
    [0.65, { a: 0, y: 0.42, hy: -60, x: 0.02, q: 0, fl: 0, fr: [-0.22, 0.12, 0.02, FREE] }],
    [0.9, { a: 20, x: -0.02, y: 0.44, l: -20, c: -14, fr: [0.8, -0.35, 0.3], fl: [0.02, 0.05], hl: [0.8, 0.5, 0], hr: [0.8, 0.4, 0.2] }],
    [1.2, { x: -0.1, y: 0.4, q: 0.04, g: 1, l: -62, fl: [0.3, -0.7, 0.4], fr: [0.62, -0.78, 0.05], hl: [0.6, 0.75, 0.2], hr: [0.5, 0.85, 0.2] }],
    [1.7, { x: 0, y: 0.34, q: 0.5, g: 0.8, l: -112, c: 0, fl: [0.6, -0.5, 0.4], fr: [0.2, -0.97, 0], hl: [0.4, 0.88, 0.2], hr: [0.6, 0.75, -0.2] }],
    [2.25, { y: 0, q: 0.97, g: 0.4, l: -130, fl: [0.2, -0.85, 0.2], fr: [0.08, -0.98, 0], hl: [0.1, 0.95, 0], hr: [0.2, 0.9, 0] }],
  ], { end: { ...INSIDE, a: 0, l: -120, p: 0, b: 0, fl: [0.1, -0.6, 0.3], fr: [0.05, -0.9, 0], hl: [0.1, 0.7, 0.3], hr: [0.1, 0.7, 0.3] } }),
];

/** Straight home, from wherever he is. */
export const HOME = part('home', 1.3, [
  [0.2, { q: 0, g: 1, y: 0.42, a: -60, p: 30, ...TUCK }],
  [0.65, { q: 0.5, g: 0.75, y: 0.45, p: 200, b: 40, a: -90 }],
  [1.1, { q: 0.97, g: 0.36, y: 0.1, p: 380, b: 10, hl: [0.1, 0.8, 0.4], hr: [0.1, 0.8, 0.4], fl: [0.05, -0.9, 0.2], fr: [0.05, -0.9, 0.2] }],
], { end: { ...AWAY, p: 400 } });

/** How he stands at `t` seconds of a part, with the logo at `logo` from the middle of his floor. */
export const bodyAt = (part, t, logo) => solve(poseAt(part.tracks, Math.min(t, part.length), logo));

const TURN = 0.15; // seconds from what he is doing to the way home

/**
 * The way home for one who leaves `part` at `from` seconds: how long it takes, and his body `t` seconds after.
 * What he was doing runs out while he turns to it, and where he is already on the way, he joins it there.
 */
export function homeward(part, from, logo) {
  const { pelvis: [x] } = bodyAt(part, from, logo);
  let joined = 0;
  while (x < -BOX.half && joined < HOME.length - TURN && bodyAt(HOME, joined, logo).pelvis[0] > x) joined += 0.01;
  const length = HOME.length - joined;
  const over = Math.min(0.4, length);
  return {
    length,
    at(t, to) {
      if (t >= over) return bodyAt(HOME, joined + t, to);
      const left = Math.min(t, TURN);
      return between(bodyAt(part, from + left * (1 - left / TURN / 2), to), bodyAt(HOME, joined + t, to), left / TURN, t / over);
    },
  };
}

/** What he may take up while he dances: to each side of the middle of his floor, and above it. */
export const BOX = { half: 0.9, height: 1.3 };

/** Gives the list's things in turn, all of them before one comes back and never the same twice in a row. */
export function shuffled(list, random = Math.random) {
  let left = [];
  let last = null;
  return () => {
    if (left.length === 0) {
      left = [...list];
      for (let i = left.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [left[i], left[j]] = [left[j], left[i]];
      }
      // They are taken from the end.
      if (left.at(-1) === last) left.unshift(left.pop());
    }
    last = left.pop();
    return last;
  };
}
