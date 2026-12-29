// The choreography: twelve dances, three ways out of the logo and three back in. A part is a list of keys,
// [beat, { what he does }], in the words of body.js; between two keys he moves on a curve. Every dance begins and
// ends in READY, so that any of them can follow any other. The moves that go round are written by a loop.
//
// One more dance: a part here and in DANCES, no longer than the others (they take six seconds with the ways and the
// logo), and the count of twelve in test/dance.test.mjs and test/logo.test.mjs. A dance that turns ends in whole
// turns from READY, told by `end`: `{ a: 1464, s: -1440 }`. To see one of them, in the console of the front page:
//   const from = (name) => import(new URL(`dance/${name}.js`, document.querySelector('script[type=module]').src));
//   const [{ press }, { DANCES, OUT, BACK }] = await Promise.all([from('show'), from('moves')]);
//   press(document.querySelector('.app-name'), { out: () => OUT[0], dance: () => DANCES[12], back: () => BACK[0] });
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
  const all = [[0, { ...READY, ...start }], ...keys, [beats, { ...READY, ...end }]].sort(([a], [b]) => a - b);
  return { name, length: beats * BEAT, hold: hold * BEAT, tracks: tracks(all.map(([beat, set]) => [beat * BEAT, set])) };
}

const sin = (degrees) => Math.sin(degrees * Math.PI / 180);
const cos = (degrees) => Math.cos(degrees * Math.PI / 180);
const round = (count, key) => Array.from({ length: count }, (_, i) => key(i));
// The trunk of the moves that circle the hands: hips at `angle` round the shoulders (0 is towards the viewer),
// tipped by `tip` from upright, while the chest keeps to one side of the room.
const circling = (angle, tip, heading = 0) => ({ a: angle + 180, s: heading - angle - 180, p: tip });
const on = (angle, far) => [far * sin(angle), far * cos(angle)];
// The beat at which a circling move has got to an angle, from 0 at `at`. A round takes `beats`: he is quick
// where he pushes, round `push`, coasts on the far side, and every round is quicker than the last.
const clock = ({ at, beats, push, by = 0.25, quicker = 0.05 }) => (angle) => {
  const turns = angle / 360 - by * (sin(angle - push) + sin(push)) / (2 * Math.PI);
  return at + beats * (turns - quicker * turns ** 2);
};
const steps = (from, to, by) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);

const toprock = part('toprock', 6.05, [
  [0.35, { y: 0.39, b: 18, fr: 0, hl: [0.3, -0.35, 0.6], hr: [0.3, -0.35, 0.6] }],
  [0.7, { x: 0.03, y: 0.49, a: 40, fr: [-0.1, -0.62, 0.72] }],
  [1, { x: 0.08, y: 0.46, a: 58, w: -30, b: 0, c: -10, hy: -40, fr: [0.27, 0.2], fl: 0, hl: [0.94, 0.3, 0], hr: [0.94, 0.15, 0.2] }],
  [1.35, { y: 0.42, fr: 0 }],
  [2, { x: 0, y: 0.49, a: 0, w: 0, b: 14, c: 0, hy: 0, fr: [-0.17, -0.02], hl: [-0.35, -0.2, 0.62], hr: [-0.35, -0.05, 0.6] }],
  [2.35, { y: 0.39, fl: 0 }],
  [2.7, { x: -0.03, y: 0.49, a: -40, fl: [-0.1, -0.62, 0.72] }],
  [3, { x: -0.08, y: 0.46, a: -58, w: 30, b: 0, c: 10, hy: 40, fl: [-0.27, 0.2], fr: 0, hr: [0.94, 0.3, 0], hl: [0.94, 0.15, 0.2] }],
  [3.3, { y: 0.42, fl: 0 }],
  [3.7, { x: 0, y: 0.47, a: 0, w: 0, b: 14, c: 0, hy: 0, fl: [0.15, 0], hl: [0.7, 0.2, 0.4], hr: [0.7, 0.1, 0.4] }],
  [3.95, { y: 0.36, a: -40, w: -25, fr: 0, fl: 0, hl: [0.8, 0, 0.3], hr: [0.8, 0, 0.3] }],
  [4.4, { y: 0.58, a: 170, p: 0, w: 0, fl: [0.12, -0.75, 0.2], fr: [0.05, -0.97, 0], hl: [-0.2, -0.1, 0.55], hr: [-0.2, 0, 0.55] }],
  [4.75, { y: 0.38, a: 366, p: 0, b: 6, fl: [0.21, 0.08], fr: [-0.21, -0.04], hl: [-0.42, -0.02, 0.62], hr: [-0.42, -0.12, 0.66] }],
  [4.98, { y: 0.455, a: 384, p: -13, b: -12, c: 9, hy: -14, hp: -16, hl: 0, hr: 0, kl: 38, kr: 38 }],
  [5.68, { y: 0.45, a: 385, p: -14, b: -12, c: 10, hl: 0, hr: 0, hy: -20, hp: -18, fl: 0, fr: 0 }],
], { hold: 5.33, end: { a: 384 } });

const six = clock({ at: 1.1, beats: 2, push: 90, by: 0.12, quicker: 0.06 });
const sixStep = part('six-step', 6, [
  [0.5, { y: 0.32, p: 30, hl: [0.4, -0.5, 0.75], hr: [0.4, -0.5, 0.75], fl: 0, fr: 0 }],
  ...round(19, (half) => {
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
    // A hand is off the floor while the legs pass its side, and no higher than it must be.
    const hand = (side, from) => {
      const by = angle % 360 - from;
      if (by < 0 || by > 120) return [side * 0.12, -0.05];
      return by % 120 === 0 ? [0.5, -0.4, 0.5] : [0.3, -0.3, 0.7];
    };
    return [six(angle), {
      n: 1, x: -0.05 * sin(angle), z: -0.04 - 0.02 * cos(angle), y: 0.345 - 0.04 * cos(angle) ** 4, ...circling(angle, 66 - 14 * cos(angle), 20), b: 10, hy: 0, kl: 30, kr: 30,
      hl: hand(1, 30), hr: hand(-1, 210), ...steps,
    }];
  }),
  // Leaning back on one hand, a leg kicked out.
  [4.1, { fl: 0 }],
  [4.2, { fr: [0.15, 0.08, -0.1, FREE] }],
  [4.4, { hr: [0.7, 0, 0.6] }],
  [4.45, { fr: [-0.12, 0.12] }],
  [4.7, { a: 825, s: -900, p: 48, b: -6, x: 0.1, y: 0.33, z: -0.02, hy: 30, hp: -10, fr: 0, fl: [0, 0.1, 0.99], hr: [0.45, 0.8, 0.1], hl: [0.18, -0.12] }],
  [5.3, { a: 824, s: -900, p: 50, b: -6, x: 0.1, y: 0.33, hy: 34, fr: 0, fl: [0, 0.14, 0.98], hr: [0.4, 0.84, 0.05], hl: 0 }],
], { hold: 5, end: { a: 744, s: -720 } });

const mill = clock({ at: 1, beats: 1.3, push: 90, by: 0.2, quicker: 0.05 });
const windmill = part('windmill', 6.05, [
  [0.4, { y: 0.32, p: 0, b: 28, a: 0, s: 0, hl: [0.2, -0.4, 0.8], hr: [0.2, -0.7, -0.5], fl: [0.8, -0.55, 0.2], fr: [0.5, -0.65, 0.5] }],
  // Upright, a turn and a spin cancel out: from here he falls straight back.
  [0.44, { p: 0, a: 135, s: -135 }],
  ...steps(-45, 855, 45).map((angle) => {
    // On his back with the legs towards the viewer at 0, on his chest and hands at 180.
    const prone = cos(angle) < -0.3;
    const x = -0.0002 * (angle + 45);
    const hand = (side) => (prone ? [side * 0.16 - 0.045 - 0.0725 * Math.floor(angle / 360), -0.05] : [0.3, -0.15, 0.6]);
    return [mill(angle), {
      n: 1, x: x - 0.09 * sin(angle), z: -0.09 * cos(angle), y: 0.15 - 0.03 * cos(angle), ...circling(angle, 104 + 22 * Math.abs(sin(angle)), 15),
      b: -4 + 14 * cos(angle), c: 0, hu: 0.1, hy: 0, kl: 10, kr: 10, fl: [0.74, -0.67, 0.05], fr: [0.74, -0.67, 0.05], hl: hand(1), hr: hand(-1),
    }];
  }),
  // The hands are down, the hips rise over one shoulder, and the legs open.
  [3.98, { el: 50, a: 1170, s: -1150, p: 172, x: -0.2, z: 0, y: 0.13, b: 0, c: 42, hl: 0, hr: 0, fl: [0.85, -0.45, 0.2], fr: [0.1, -0.7, -0.6] }],
  [4.72, { el: 50, n: 1, a: 1170, s: -1150, p: 174, x: -0.2, z: 0, y: 0.13, b: 0, c: 42, hl: 0, hr: 0, fl: [0.86, -0.42, 0.2], fr: [0.1, -0.68, -0.62] }],
  // Over the shoulder on to his back, and by the rock of it on to his feet.
  [4.8, { hl: [0.14, 0.05, -0.03, FREE] }],
  [5, { n: 1, s: -1120, p: 208, y: 0.11, b: 30, c: 14, hr: 0, fl: [0.3, -0.4, 0.7], fr: [0.1, -0.6, 0.3] }],
  [5.22, { el: 0, n: 1, x: -0.2, s: -1090, p: 256, y: 0.07, b: 38, c: 0, hl: [0.4, -0.3, 0.7], hr: [0.4, -0.3, 0.7], fl: [0.1, -0.2, 0.8], fr: [0.1, -0.25, 0.7] }],
  [5.42, { n: 0, a: 1170, s: -1080, p: 310, x: 0, y: 0.03, b: 38, hl: [0.2, -0.2, 0.9], hr: [0.2, -0.2, 0.9], fl: [0.12, -0.45, 0.6], fr: [0.1, -0.45, 0.55] }],
  [5.65, { a: 1150, p: 374, el: 0, x: 0, y: 0.2, b: 34, fl: [0.14, 0.06], fr: [0.06, -0.09], hl: [0.2, -0.2, 0.9], hr: [0.2, -0.2, 0.9] }],
], { hold: 4.35, end: { a: 1104, s: -1080, p: 366 } });

const headspin = part('headspin', 5.7, [
  [0.5, { x: 0, y: 0.27, z: -0.02, p: 78, b: 30, hl: [0.17, 0.24], hr: [-0.17, 0.24], fl: 0, fr: 0 }],
  [0.95, { n: 1, x: 0, z: 0.17, y: 0.2, a: 24, p: 125, b: 10, hu: 0, hl: 0, hr: 0, fl: [0.1, -0.8, 0.5], fr: 0 }],
  [1.4, { z: 0.12, y: 0.205, a: 60, p: 180, b: 0, hy: 0, hl: 0, hr: 0, fl: [0.72, -0.68, 0], fr: [0.72, -0.68, 0] }],
  [1.85, { a: 200, hl: [0.95, 0.1, 0.1], hr: [0.95, 0.1, 0.1] }],
  [2.4, { a: 500, fl: [0.75, -0.62, 0.15], fr: [0.75, -0.62, -0.15] }],
  // The knees come in, wide apart, and he is quicker for it.
  [2.95, { a: 850, p: 180, fl: [0.42, -0.34, 0.12], fr: [0.42, -0.34, 0.12], kl: 85, kr: 85, hl: [0.5, -0.5, 0.4], hr: [0.5, -0.5, 0.4] }],
  [3.4, { a: 1140, fl: [0.42, -0.34, 0.12], fr: [0.42, -0.34, 0.12], kl: 85, kr: 85, hl: [0.5, -0.5, 0.4], hr: [0.5, -0.5, 0.4] }],
  [3.6, { hl: [0.8, 0.1, 0.4], hr: [0.8, 0.1, 0.4] }],
  [3.85, { a: 1350, kl: 25, kr: 25, fl: [0.8, -0.5, 0.1], fr: [0.6, -0.78, 0.1], hl: [0.17, 0], hr: [-0.17, 0] }],
  [4.15, { a: 1410, p: 180, c: 6, fl: [0.75, -0.35, 0.35], fr: [0.3, -0.95, 0] }],
  [4.85, { n: 1, a: 1412, p: 180, c: 8, z: 0.12, y: 0.205, hl: 0, hr: 0, fl: [0.75, -0.3, 0.38], fr: [0.3, -0.96, 0] }],
  // The hands stay down until his feet are.
  [5.15, { n: 1, a: 1420, y: 0.24, z: 0.12, p: 128, b: 20, c: 0, hl: 0, hr: 0, fl: [0.14, -0.2], fr: [0.1, -0.85, 0.5] }],
  [5.38, { n: 0, a: 1440, y: 0.36, x: 0.03, z: -0.1, p: 70, b: 26, hl: [0.3, -0.2, 0.8], hr: [0.3, -0.2, 0.8], fl: 0, fr: [-0.14, -0.05] }],
], { hold: 4.5, end: { a: 1464 } });

const swing = clock({ at: 0.95 + 0.7, beats: 1.45, push: -20, by: 0.14, quicker: 0.05 });
const flare = part('flare', 6.05, [
  [0.45, { y: 0.3, x: -0.03, z: -0.14, p: 80, b: 25, a: 5, s: 0, hr: [-0.13, 0], hl: [0.13, 0], fl: [0.3, -0.12], fr: 0 }],
  ...steps(-180, 540, 45).map((angle) => {
    const tip = 74 - 24 * cos(angle);
    const [x, y, z] = [-0.09 * sin(angle), 0.37, -0.03 * cos(angle)];
    const leg = (by) => {
      const way = angle + by;
      // The legs go higher the longer he swings them.
      const rise = 14 - (12 + angle / 90) * cos(way);
      return [x + 0.3 * sin(tip) * sin(angle) + 0.58 * cos(rise) * sin(way), y - 0.3 * cos(tip) + 0.58 * sin(rise),
        z + 0.3 * sin(tip) * cos(angle) + 0.58 * cos(rise) * cos(way), FREE];
    };
    const hand = (side) => (side * sin(angle) > 0.5 ? [0.8, 0.35, 0.35] : [side * 0.12, 0]);
    return [swing(angle), {
      n: 1, x, y, z, ...circling(angle, tip), b: 0, hu: 0.45, hy: 0, kl: 5, kr: 5, fl: leg(50), fr: leg(-50), hl: hand(1), hr: hand(-1),
    }];
  }),
  // Out of the last one into a handstand, legs apart.
  [4.06, { a: 728, s: -720, l: 0, p: 178, y: 0.375, b: 0, hy: 0, x: 0, z: 0, hu: 0.1, fl: [0.85, -0.5, 0.15], fr: [0.3, -0.95, -0.1], hl: 0, hr: 0 }],
  [4.8, { n: 1, a: 728, s: -720, l: 0, p: 180, y: 0.375, x: 0, b: 0, hy: 0, hu: 0.1, fl: [0.87, -0.45, 0.18], fr: [0.3, -0.95, -0.12], hl: 0, hr: 0 }],
  // And out of it as from a cartwheel: a leg down beside the hands, the hips over it, and the hands up last.
  [5.13, { n: 1, x: 0.02, y: 0.36, a: 725, l: -58, s: -690, p: 180, hl: 0, hr: 0, fl: [0.38, 0.02], fr: [0.4, -0.88, -0.1] }],
  [5.35, { n: 0, x: 0.24, y: 0.4, l: -105, s: -640, b: 10, fl: 0, fr: [0.25, -0.9, -0.3], hl: [0.3, -0.3, 0.7], hr: [0.3, -0.2, 0.8] }],
  [5.65, { x: 0.14, y: 0.44, l: -165, s: -570, hu: 0.4, fl: 0, fr: [-0.1, -0.02] }],
], { hold: 4.43, end: { a: 744, s: -540, l: -180, p: 174 } });

const wave = (turns) => 0.95 + 1.22 * turns;
const worm = part('the worm', 6.05, [
  [0.4, { a: 80, y: 0.36, x: -0.12, p: 30, hl: [0.2, 0.2, 0.9], hr: [0.2, 0.2, 0.9], fl: 0, fr: 0, kl: 35, kr: 35 }],
  ...steps(0, 2, 1 / 8).map((turns) => {
    // Chest, hips and feet rise one after the other, and he gets on by it.
    const crest = (behind) => (0.5 + 0.5 * cos(turns * 360 - behind)) ** 1.2;
    const x = -0.24 + 0.14 * turns;
    const [neck, hips, feet] = [0.058 + 0.212 * crest(20), 0.05 + 0.27 * crest(110), GROUND + 0.46 * crest(200)];
    return [wave(turns), {
      a: 90, s: 0, x, y: hips, p: 90 + Math.asin((hips - neck) / 0.32) * 57.3, b: -34 * crest(200) + 14 * crest(110), hu: 0.75, hp: -20, kl: 35, kr: 35,
      fl: [x - 0.44, feet, -0.05, FREE], fr: [x - 0.44, feet, 0.05, FREE],
    }];
  }),
  // The hands press where they are, and hop on while the legs are high.
  ...round(3, (i) => [
    [wave(i - 0.02), { hl: [0.05 + 0.14 * i, -0.12], hr: [0.05 + 0.14 * i, 0.12] }],
    ...(i < 2 ? [[wave(i + 0.42), { hl: 0, hr: 0 }], [wave(i + 0.62), { hl: [0.19 + 0.14 * i, -0.12], hr: [0.19 + 0.14 * i, 0.12] }]] : []),
  ]).flat(),
  // The legs are down: on to his hip and an elbow, and his head into his hand.
  [3.75, { a: 90, s: -50, p: 66, x: 0.05, y: 0.045, b: 0, hu: 0.3, hl: [0.6, 0.05, 0.05, FREE], hr: 0, fl: [-0.44, GROUND, -0.02, FREE], fr: [-0.38, GROUND, 0.08, FREE] }],
  [4.1, { a: 90, s: -84, p: 66, x: 0.06, y: 0.045, b: 0, c: 12, hu: 0.12, hy: 0, hp: 0, kl: 30, kr: 10,
    hl: [0.49, 0.19, 0.08, FREE], hr: [0.15, -0.75, 0.4], fl: [-0.43, GROUND, 0.02, FREE], fr: [-0.16, 0.08] }],
  [4.8, { a: 90, s: -84, p: 66, x: 0.06, y: 0.045, c: 12, hu: 0.12, hl: 0, hr: [0.15, -0.75, 0.4], fl: 0, fr: 0 }],
  // A hand on the floor, a knee under him, and up.
  [5.15, { a: 84, s: -60, y: 0.1, x: 0.04, p: 58, c: 4, b: 14, hl: [0.5, 0.05, 0.05, FREE], hr: [0.3, 0.2], fl: [-0.24, 0.05, 0, FREE], fr: 0 }],
  [5.5, { y: 0.27, a: 60, p: 40, s: -30, x: 0, b: 18, c: 0, hl: [0.3, -0.5, 0.7], hr: [0.3, -0.5, 0.7], fl: [0.14, 0.06], fr: 0 }],
], { hold: 4.45 });

const TUCK = { hl: [-0.2, -0.5, 0.7], hr: [-0.2, -0.5, 0.7], fl: [0.1, -0.1, 0.6], fr: [0.05, -0.2, 0.55] };
// On his back with his shins up and crossed, his hands on his knees from outside.
const CROSSED = { fl: [-0.06, -0.45, 0.62], fr: [0.02, -0.4, 0.68], kl: 60, kr: 60, hl: [0.35, -0.55, 0.75], hr: [0.35, -0.55, 0.75] };
const backspin = part('backspin', 5.9, [
  [0.4, { y: 0.26, a: 40, p: -16, b: 25, fl: 0, fr: 0, hr: [0.4, -0.8, -0.4] }],
  [0.85, { n: 1, x: 0, y: 0.1, z: 0, a: 120, p: -88, b: 25, hu: 0.1, hy: 0, hr: [0.4, -0.5, 0.5], fl: [0.7, -0.66, 0.3], fr: [0.7, -0.66, 0.3], hl: [0.6, 0.3, 0.6] }],
  [1.4, { a: 420, y: 0.06, p: -100, s: 0, b: 36, ...CROSSED }],
  [2.3, { a: 900, s: 0, ...CROSSED }],
  [3.15, { a: 1270, y: 0.06, p: -100, s: 0, b: 36, ...CROSSED }],
  [3.55, { a: 1430, y: 0.1, p: -104, s: -60, b: 10, kl: 25, kr: 25, fl: [0.4, -0.6, 0.5], fr: [0.3, -0.8, 0.3], hl: [0.4, 0, 0.8], hr: [0.4, 0, 0.8] }],
  // Over his shoulder on to his head and hands: the baby freeze, an elbow under the hip.
  [4, { a: 1500, y: 0.19, p: -232, s: 0, x: 0.2, b: 16, c: -10, hl: [0.36, -0.06], hr: [0.03, 0.08], fl: [0.35, -0.2, 0.6], fr: [0.4, -0.6, 0.25] }],
  [4.75, { n: 1, a: 1501, y: 0.19, p: -234, x: 0.2, b: 16, c: -12, hu: 0.1, hl: 0, hr: 0, fl: [0.35, -0.2, 0.6], fr: [0.4, -0.62, 0.22] }],
  [5.25, { n: 0, a: 1490, p: -300, y: 0.3, x: 0, b: 30, c: 0, hl: [0.3, -0.2, 0.8], hr: [0.3, -0.2, 0.8], fl: [0.14, 0.06], fr: [0.1, -0.7, 0.5] }],
], { hold: 4.4, end: { a: 1464, p: 6 - 360 } });

const SWIPE = 1.6;
const swipes = part('swipes', 6, [
  [0.45, { y: 0.28, x: -0.16, a: -70, p: 4, b: 20, w: -30, hy: 0, fl: [-0.24, 0.12], fr: [-0.24, -0.12], hl: [0.4, -0.5, 0.6], hr: [0.6, -0.4, -0.3] }],
  ...round(2, (i) => {
    const key = (at, set) => [0.85 + (i + at) * SWIPE, set];
    const roll = i * 360;
    const feet = { fl: [-0.24, 0.12], fr: [-0.24, -0.12] };
    return [
      // Up over his feet with the arms thrown, and backwards out of it, twisting: the hands catch him one after
      // the other, and only then do the legs go over.
      key(0, { x: -0.18, y: 0.37, a: -90, p: i ? -44 : -32, s: roll, w: 25, b: -10, c: 0, hu: 0.2, ...feet, hl: [0.45, 0.7, 0.4], hr: [0.6, 0.6, 0] }),
      key(0.18, { x: -0.12, y: 0.41, p: -58, s: roll + 50, w: 50, b: -8, fl: 0, fr: 0, hl: [0.35, 0.9, 0.2], hr: [0.7, 0.6, 0.1] }),
      key(0.34, { x: -0.05, y: 0.4, p: -92, s: roll + 120, w: 50, b: 5, fl: 0, fr: 0, hl: [0.35, -0.12], hr: [0.6, 0.7, 0.4] }),
      key(0.45, { fl: 0, fr: 0, hr: [0.35, 0.12] }),
      key(0.6, { x: 0.02, y: 0.44, p: -114, s: roll + 220, w: 15, b: 0, hl: 0, fl: [0.7, -0.68, 0.15], fr: [0.6, -0.8, -0.2] }),
      key(0.75, { x: 0, y: 0.42, p: -106, s: roll + 300, w: -20, hr: 0, hl: [0.7, 0.4, 0.4], fl: [0.7, -0.6, 0.35], fr: [0.7, -0.68, 0.1] }),
      key(0.85, { hr: 0, y: 0.34, x: -0.1, p: -76, ...feet }),
    ];
  }).flat(),
  // Caught in the middle of the next one: a hand, a foot, and the rest in the air.
  [4.4, { x: -0.02, y: 0.23, z: 0.05, a: -90, p: -72, s: 720, w: 0, b: -20, fl: 0, fr: [0.2, -0.5, 0.84], hl: [0.35, 0.25, 0.9], hr: 0 }],
  [5.1, { a: -90, s: 720, y: 0.23, x: -0.02, z: 0.05, p: -72, b: -20, w: 0, hu: 0.2, fl: 0, fr: [0.2, -0.46, 0.87], hl: [0.35, 0.3, 0.88], hr: 0 }],
  [5.55, { y: 0.34, a: -40, p: -6, b: 12, x: -0.12, z: 0, fl: 0, fr: [-0.14, -0.05], hl: [0.4, -0.3, 0.7] }],
], { hold: 4.75, end: { s: 720 } });

const spin = part('1990', 5.9, [
  [0.4, { y: 0.4, a: 10, p: 15, w: -30, hl: [0.7, 0.5, 0.3], hr: [0.7, 0.4, -0.2], fl: [0.05, 0.25], fr: 0 }],
  [0.85, { n: 1, x: 0.02, y: 0.29, z: 0.06, a: 40, p: 115, b: 10, w: 0, hl: [0, 0], hr: [-0.2, 0.05], fl: [0.1, -0.97, -0.1], fr: [0.2, -0.9, -0.3] }],
  [1.3, { a: 90, p: 172, x: 0, z: 0.085, y: 0.38, l: -12, b: 0, hu: 0.1, hl: 0, hr: [0.8, 0.2, 0.3], fl: [0.35, -0.9, 0.2], fr: [0.4, -0.88, -0.2] }],
  ...steps(90, 1080, 45).map((turn, i) => (
    // The shoulder stays over the hand, so the trunk goes round beside it.
    [1.3 + 2.4 * (i / 22) ** 0.85, { n: 1, a: turn, p: 180, l: -20, x: -0.085 * cos(turn), z: 0.085 * sin(turn), y: 0.385, hl: 0 }]
  )).slice(1),
  // Legs together and the free arm on his chest: that makes him quick.
  [1.75, { hr: [0.9, -0.1, 0.2], fl: [0.2, -0.97, 0.1], fr: [0.2, -0.97, -0.1] }],
  [2.4, { hr: [-0.25, -0.35, 0.5], fl: [-0.05, -1, 0.03], fr: [-0.05, -1, -0.03] }],
  [3.4, { hr: [-0.25, -0.35, 0.5], fl: [-0.05, -1, 0.03], fr: [-0.05, -1, -0.03] }],
  [4.05, { n: 1, x: -0.03, z: 0.08, y: 0.38, a: 1150, p: 176, l: -17, fl: [0.15, -0.5, 0.62], fr: [0.2, -0.8, -0.55], hr: [0.9, 0.05, 0.2] }],
  [4.75, { n: 1, x: -0.03, z: 0.08, y: 0.38, a: 1152, p: 176, l: -17, hu: 0.1, hl: 0, hr: [0.9, 0.08, 0.2], fl: [0.15, -0.46, 0.66], fr: [0.2, -0.78, -0.58] }],
  // The other hand comes to help, one leg takes the floor, and he is up over it.
  [5.08, { n: 1, x: 0, z: 0.05, y: 0.32, a: 1165, l: -4, p: 124, hl: 0, hr: [0.02, 0.2], fl: [-0.3, 0.02], fr: [0.1, -0.95, -0.2] }],
  [5.3, { n: 0, x: -0.2, z: 0, y: 0.4, a: 1160, l: 0, p: 72, b: 10, hl: [0.3, -0.3, 0.8], hr: [0.3, -0.3, 0.8], fl: 0, fr: [0.12, -0.9, -0.3] }],
  [5.6, { x: -0.08, y: 0.45, a: 1125, p: 14, hu: 0.4, fl: 0, fr: [-0.14, -0.05] }],
], { hold: 4.4, end: { a: 1104 } });

const FACING = 62;
const grind = clock({ at: 1.15, beats: 1.4, push: FACING + 20, by: 0.3, quicker: 0.07 });
// On the floor before him: so far to his left, and so far ahead.
const before = (left, ahead) => [left * cos(FACING) + ahead * sin(FACING), ahead * cos(FACING) - left * sin(FACING)];
const grinder = part('coffee grinder', 5.6, [
  [0.36, { y: 0.22, p: 66, b: 14, hl: [0.3, -0.2, 0.9], hr: [0.3, -0.2, 0.9] }],
  [0.6, { y: 0.235, a: 50, p: 66, b: 14, hy: -20, hl: before(0.13, 0.33), hr: before(-0.13, 0.33), fr: [-0.2, 0.2], fl: before(0.09, 0.07) }],
  // One leg sweeps the floor all the way round him.
  ...steps(-60, FACING + 690, 30).map((angle) => {
    const [x, z] = before(0, -0.05);
    return [grind(angle), {
      x: x - 0.03 * sin(angle), z: z - 0.03 * cos(angle), a: FACING, b: 12, kr: 25,
      fr: [x + 0.47 * sin(angle), GROUND, z + 0.47 * cos(angle), FREE],
    }];
  }),
  // The hands let it by, and take his weight while the other foot hops over it.
  ...round(3, (i) => {
    const at = (by) => grind(FACING + i * 360 + by);
    const up = { hl: [0.45, 0.55, 0.7], hr: [0.5, 0.5, 0.7] };
    return [
      [at(-75), { y: 0.235, p: 66, hy: -20, hl: 0, hr: 0 }],
      [at(-38), { y: 0.215, p: 40, hy: -35, ...up }],
      ...(i < 2 ? [
        [at(-8), { y: 0.225, p: 42, fl: 0 }],
        [at(8), up],
        [at(30), { y: 0.26, p: 74 }],
        [at(48), { hy: -20, hl: before(0.13, 0.33), hr: before(-0.13, 0.33) }],
        [at(54), { y: 0.35, p: 90, fl: [...before(0.18, 0.1).toSpliced(1, 0, 0.22), FREE] }],
        [at(130), { y: 0.235, p: 66, fl: before(0.09, 0.07) }],
      ] : []),
    ];
  }).flat(),
  // Down on one leg, the other straight out, arms folded.
  [4.15, { y: 0.215, x: -0.04, z: -0.03, a: 72, p: 16, b: 6, hy: -40, fl: before(0.09, 0.07), fr: [0, -0.1, 0.99], hl: [-0.42, -0.1, 0.62], hr: [-0.42, -0.2, 0.62] }],
  [4.85, { y: 0.215, x: -0.04, a: 73, p: 12, b: 2, hy: -44, hp: -10, fl: 0, fr: [0, -0.06, 0.99], hl: 0, hr: 0 }],
], { hold: 4.5 });

const popping = part('popping', 6, [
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
  [4.25, { a: -20, hy: -20, hl: 0, hr: 0 }],
  [4.35, { a: -45, y: 0.43, hy: 0, hl: [0.15, -0.72, -0.3], hr: [0.1, -0.5, 0.52] }],
  [4.6, { a: -45, y: 0.43, b: 6, p: 0, c: 0, hy: 0, hp: 0, hl: 0, hr: 0, fl: 0 }],
  // A hand to the cap.
  [4.9, { a: 14, y: 0.46, p: -6, b: -4, c: -12, l: -3, hy: -16, hp: 14, hr: [0.12, 0.42, 0.34], er: 75, hl: [0.42, -0.58, 0.05], fl: [0.2, 0.12], kl: 45 }],
  [5.6, { a: 15, y: 0.458, p: -7, b: -4, c: -13, l: -3, hy: -20, hp: 18, hr: 0, er: 75, hl: 0, fl: 0, fr: 0, kl: 48 }],
], { hold: 5.25 });

const STRIDE = 0.15;
const TOES = 0.085; // where the ankle is of a foot on its toes
const moonwalk = part('moonwalk', 6.05, [
  [0.3, { a: 60, x: 0.14, y: 0.46, p: 4, fl: 0, fr: 0, hl: [0.1, -0.75, 0.5], hr: [0.1, -0.8, -0.3] }],
  [0.62, { a: 90, x: 0.3, y: 0.462, fl: [0.38, TOES, -0.05, FREE], fr: [0.22, 0.05] }],
  ...round(4, (i) => {
    // One foot slides back flat while the other stands on its toes, and then they change.
    const x = 0.34 - i * STRIDE;
    const [ahead, behind] = [x + STRIDE / 2, x - STRIDE / 2];
    const feet = i % 2 ? ['fr', 'fl'] : ['fl', 'fr'];
    const z = (foot) => (foot === 'fl' ? -0.05 : 0.05);
    const swing = i % 2 ? 1 : -1;
    const at = 0.82 + i * 0.37;
    return [
      [at, { x, y: 0.468, b: 10, p: 2, hy: 0, hp: 8, [feet[0]]: [ahead, GROUND, z(feet[0]), FREE], [feet[1]]: [behind, TOES, z(feet[1]), FREE],
        hl: [0.12, -0.8, 0.45 * swing], hr: [0.12, -0.8, -0.45 * swing] }],
      [at + 0.28, { x: x - STRIDE, y: 0.458, [feet[0]]: [behind - STRIDE, GROUND, z(feet[0]), FREE], [feet[1]]: [behind, TOES, z(feet[1]), FREE] }],
    ];
  }).flat(),
  // Back over his shoulders, and up from them.
  [2.45, { x: -0.36, y: 0.2, p: -8, b: 34, fl: [-0.13, -0.05], fr: [-0.17, 0.05], hl: [0.2, 0, 0.9], hr: [0.2, 0, 0.9] }],
  [2.7, { n: 1, x: -0.46, y: 0.12, a: 90, p: -80, b: 24, hu: 0.2, fl: [0.05, -0.4, 0.75], fr: [0.05, -0.4, 0.75], hl: [0.4, 0.3, 0.6], hr: [0.4, 0.3, 0.6] }],
  [3.02, { n: 1, x: -0.46, y: 0.07, p: -128, b: 34, fl: [0.05, -0.05, 0.85], fr: [0.05, -0.05, 0.85], hl: [0.2, 0.55, 0.3], hr: [0.2, 0.55, 0.3] }],
  [3.36, { n: 0, x: -0.2, y: 0.36, p: -70, b: -24, fl: [0.05, -0.97, -0.15], fr: [0.05, -0.97, -0.15], hl: [0.2, 0.8, 0.2], hr: [0.2, 0.8, 0.2] }],
  [3.67, { x: 0, y: 0.31, p: 18, b: 20, fl: [0.08, -0.06], fr: [0.08, 0.08], hl: [0.3, -0.7, 0.3], hr: [0.3, -0.7, 0.3] }],
  // And over backwards.
  [3.87, { x: 0, y: 0.38, p: 0, fl: 0, fr: 0, hl: [0.3, 0.3, 0.9], hr: [0.3, 0.3, 0.9] }],
  [4.07, { x: -0.03, y: 0.62, p: -70, b: 0, hu: 0.2, hl: [0.1, 0.9, 0.1], hr: [0.1, 0.9, 0.1], fl: [0.06, -0.85, 0.1], fr: [0.06, -0.85, 0.1] }],
  [4.37, { x: -0.08, y: 0.74, p: -190, b: 26, fl: [0.06, -0.35, 0.6], fr: [0.06, -0.35, 0.6], hl: [0.1, -0.5, 0.75], hr: [0.1, -0.5, 0.75] }],
  [4.72, { x: -0.06, y: 0.4, a: 80, p: -340, b: 10, fl: [0.12, -0.05], fr: [-0.2, 0.06], hl: [0.8, -0.2, 0.3], hr: [0.8, -0.2, 0.3] }],
  [4.87, { x: -0.04, y: 0.3, p: -338, b: 22, hu: 0.4 }],
  [5.02, { a: 45, y: 0.36, x: -0.02, p: -368, b: -6, c: 0, hy: -30, hl: [0.75, 0.6, 0.15], hr: [0.72, -0.62, 0], kl: 40, kr: 40, fl: 0, fr: 0 }],
  [5.72, { a: 44, y: 0.355, x: -0.02, p: -370, b: -8, hy: -34, hl: [0.72, 0.64, 0.12], hr: 0, fl: 0, fr: 0 }],
], { hold: 5.37, end: { p: 6 - 360 } });

export const DANCES = [toprock, sixStep, windmill, headspin, flare, worm, backspin, swipes, spin, grinder, popping, moonwalk];

// Small and folded up in the middle of the logo.
const INSIDE = { ...TUCK, q: 1, g: 0.22, y: -0.04, a: 90, p: 20, b: 40 };
const LANDED = { q: 0, g: 1, fl: [0.12, -0.05], fr: [0.02, 0.1] };
// So much of the way to the logo, and so high over his floor. He comes out of the logo's lower edge and goes back
// in by it, and flies between the bar and the heading: over the bar's links or the word he would be in the way.
// The room there is narrow, so he is small in the air (`g`) and low.
const flying = (q, high) => ({ q, y: high - 1.68 * q });

export const OUT = [
  part('somersault', 2.05, [
    [0.28, { q: 1, g: 0.22, y: -0.07, p: 0 }],
    [0.52, { ...flying(0.97, 1.2), g: 0.45, p: 50, hl: [0.1, 0.8, 0.5], hr: [0.1, 0.8, 0.5], fl: [0.1, -0.95, -0.1], fr: [0.1, -0.8, 0.2], b: 0 }],
    [0.88, { ...flying(0.52, 1.07), g: 0.72, p: 215, b: 40, ...TUCK }],
    [1.3, { ...LANDED, y: 0.4, p: 375, a: 80, b: 20, hl: [0.7, 0.2, 0.5], hr: [0.7, 0.2, 0.5] }],
    [1.5, { y: 0.27, p: 392, b: 26, fl: 0, fr: 0, hl: [0.5, -0.4, 0.6], hr: [0.5, -0.5, 0.5] }],
  ], { start: INSIDE, end: { p: 366 } }),
  part('dive', 2.3, [
    [0.28, { q: 1, g: 0.22, y: -0.07 }],
    [0.52, { ...flying(0.97, 1.05), g: 0.39, p: 80, b: -10, hl: [0.1, 0.97, 0.2], hr: [0.1, 0.97, 0.2], fl: [0.08, -0.98, 0], fr: [0.08, -0.9, 0] }],
    [0.95, { n: 0, x: 0, ...flying(0.36, 1.05), g: 0.8, p: 112, b: 0, hu: 0.1, hl: [0.1, 0.97, 0.2], hr: [0.1, 0.97, 0.2], fl: [0.08, -0.98, -0.1], fr: [0.08, -0.95, -0.2] }],
    // The hands, the back of the neck, the back and the seat touch one after another, and the feet come down close.
    [1.22, { n: 1, q: 0, g: 1, x: -0.4, y: 0.28, p: 152, b: 24, hl: [-0.24, -0.12], hr: [-0.24, 0.12], fl: [0.08, -0.85, 0.3], fr: [0.08, -0.8, 0.4] }],
    [1.4, { n: 1, x: -0.32, y: 0.09, p: 212, b: 42, hl: [0.35, 0.1, 0.8], hr: [0.35, 0.1, 0.8], fl: [0.1, -0.45, 0.65], fr: [0.1, -0.4, 0.6] }],
    [1.56, { n: 1, x: -0.28, y: 0.07, p: 262, b: 40, hl: [0.35, -0.3, 0.75], hr: [0.35, -0.3, 0.75], fl: [0.1, -0.3, 0.65], fr: [0.1, -0.3, 0.6] }],
    [1.72, { n: 0, x: -0.03, y: 0.03, p: 318, b: 38, fl: [0.12, -0.5, 0.55], fr: [0.1, -0.5, 0.5] }],
    [1.9, { ...LANDED, x: 0, y: 0.21, p: 374, a: 80, b: 34, hu: 0.4, hl: [0.4, -0.3, 0.8], hr: [0.4, -0.3, 0.8] }],
  ], { start: INSIDE, end: { p: 366 } }),
  part('climb', 2.34, [
    // Out over the edge, a look down, a swing from the logo's foot, and a drop.
    [0.3, { q: 1, x: 0.14, y: -0.1, g: 0.38, p: 40, b: 10, hy: -30, hl: [0.4, -0.5, 0.3], hr: [0.4, -0.5, 0.3] }],
    [0.48, { x: 0.15, y: -0.12, g: 0.4, p: 45, hy: 30 }],
    [0.76, { x: 0.12, y: -0.33, g: 0.37, p: 0, b: 0, hy: 0, hl: [0.12, 0.98, 0.05], hr: [0.12, 0.98, 0.05], fl: [0.08, -0.9, 0.3], fr: [0.08, -0.95, 0.1] }],
    [0.96, { x: 0.06, y: -0.33, g: 0.37, p: 24, hl: [0.12, 0.97, -0.1], hr: [0.12, 0.97, -0.1], fl: [0.08, -0.9, -0.4], fr: [0.08, -0.95, -0.2] }],
    [1.14, { q: 1, x: 0.24, y: -0.34, g: 0.37, p: -26, hl: [0.12, 0.97, 0.2], hr: [0.12, 0.97, 0.2], fl: [0.08, -0.7, 0.6], fr: [0.08, -0.8, 0.5] }],
    [1.5, { ...flying(0.45, 1.02), g: 0.46, p: -10, hl: [0.4, 0, 0.9], hr: [0.4, 0, 0.9], fl: [0.1, -0.6, 0.6], fr: [0.1, -0.7, 0.5] }],
    [1.84, { ...LANDED, x: 0, y: 0.42, p: 10, a: 80, b: 10, hl: [0.8, 0.4, 0.2], hr: [0.8, 0.4, 0.2] }],
    [2.03, { y: 0.26, p: 26, b: 24, fl: 0, fr: 0, hl: [0.5, -0.4, 0.6], hr: [0.5, -0.5, 0.5] }],
  ], { start: INSIDE }),
];

const AWAY = { ...INSIDE, a: -90 };
export const BACK = [
  part('run', 2.05, [
    [0.34, { x: 0.2, y: 0.4, a: -70, p: 8, b: 10, fr: [0.12, -0.1], fl: [0.32, 0.06], hl: [0.1, -0.6, 0.6], hr: [0.1, -0.6, -0.5] }],
    [0.6, { x: 0.1, y: 0.46, a: -90, p: 20, fr: 0, fl: [0.05, -0.65, 0.65], hl: [0.1, -0.6, -0.6], hr: [0.1, -0.5, 0.65] }],
    [0.78, { x: -0.04, y: 0.42, fl: [-0.12, 0.05], fr: [0.05, -0.75, -0.5] }],
    [1, { x: -0.18, y: 0.42, p: 20, q: 0, g: 1, fl: 0, fr: [0.05, -0.55, 0.75], hl: [0.1, -0.5, 0.65], hr: [0.1, -0.6, -0.6] }],
    [1.15, { hl: [0.2, -0.1, 0.85], hr: [0.2, -0.2, 0.8] }],
    [1.32, { x: -0.1, ...flying(0.3, 1.05), g: 0.54, p: 66, b: -6, hl: [0.1, 0.9, 0.4], hr: [0.1, 0.8, 0.5], fl: [0.05, -0.9, -0.4], fr: [0.05, -0.6, 0.4] }],
    [1.7, { x: 0, ...flying(0.96, 1.17), g: 0.38, p: 60, b: 0, hl: [0.1, 0.9, 0.2], hr: [0.1, 0.9, 0.2], fl: [0.05, -0.95, 0], fr: [0.05, -0.95, 0] }],
  ], { end: AWAY }),
  part('backflip', 1.95, [
    [0.43, { y: 0.27, a: 80, p: 28, b: 20, fl: 0, fr: 0, hl: [0.2, -0.6, -0.65], hr: [0.2, -0.6, -0.65] }],
    [0.55, { hl: [0.3, -0.4, 0.6], hr: [0.3, -0.4, 0.6] }],
    [0.67, { y: 0.47, a: 90, p: -8, b: -8, q: 0, g: 1, fl: 0, fr: 0, hl: [0.15, 0.7, 0.6], hr: [0.15, 0.7, 0.6] }],
    [0.84, { fl: [0.06, -0.95, 0.1], fr: [0.06, -0.95, 0.1] }],
    [1.12, { ...flying(0.34, 1.11), g: 0.63, p: -170, b: 34, ...TUCK }],
    [1.6, { ...flying(0.96, 1.22), g: 0.42, p: -385, b: 10, hl: [0.1, 0.8, 0.4], hr: [0.1, 0.8, 0.4], fl: [0.05, -0.9, 0.2], fr: [0.05, -0.9, 0.2] }],
  ], { end: { ...INSIDE, p: -430 } }),
  part('pulled', 2.05, [
    // Something has him by the foot. He looks at it, hops after it, and is gone.
    [0.3, { a: 0, y: 0.41, x: 0.02, hy: -60, hp: 20, fl: 0, fr: [-0.3, 0.09, 0.02, FREE], hl: [0.7, 0, 0.4], hr: [0.7, -0.2, 0.4] }],
    [0.55, { a: 0, y: 0.42, hy: -60, x: 0.02, q: 0, fl: 0, fr: [-0.22, 0.12, 0.02, FREE] }],
    [0.76, { a: 20, x: -0.02, y: 0.44, l: -20, c: -14, fr: [0.8, -0.35, 0.3], fl: [0.02, 0.05], hl: [0.8, 0.5, 0], hr: [0.8, 0.4, 0.2] }],
    [1.02, { x: -0.1, y: 0.46, q: 0.04, g: 1, l: -62, fl: [0.3, -0.7, 0.4], fr: [0.62, -0.78, 0.05], hl: [0.6, 0.75, 0.2], hr: [0.5, 0.85, 0.2] }],
    [1.2, { ...flying(0.12, 1), g: 0.75 }],
    [1.4, { x: 0, ...flying(0.4, 1.07), g: 0.51, l: -100, c: 0, fl: [0.6, -0.5, 0.4], fr: [0.2, -0.97, 0], hl: [0.4, 0.88, 0.2], hr: [0.6, 0.75, -0.2] }],
    [1.8, { ...flying(0.97, 1.195), g: 0.38, l: -160, fl: [0.2, -0.85, 0.2], fr: [0.08, -0.98, 0], hl: [0.1, 0.95, 0], hr: [0.2, 0.9, 0] }],
  ], { end: { ...INSIDE, a: 0, l: -180, p: 0, b: 0, fl: [0.1, -0.6, 0.3], fr: [0.05, -0.9, 0], hl: [0.1, 0.7, 0.3], hr: [0.1, 0.7, 0.3] } }),
];

/** Straight home, from wherever he is. */
export const HOME = part('home', 1.3, [
  [0.2, { q: 0, g: 1, y: 0.42, a: -60, p: 30, ...TUCK }],
  [0.6, { ...flying(0.5, 1.08), g: 0.75, p: 200, b: 40, a: -90 }],
  [1, { ...flying(0.96, 1.22), g: 0.4, p: 372, b: 10, hl: [0.1, 0.8, 0.4], hr: [0.1, 0.8, 0.4], fl: [0.05, -0.9, 0.2], fr: [0.05, -0.9, 0.2] }],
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
