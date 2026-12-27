// The dancer's body: a skeleton in three dimensions that a dance moves by its keys. Lengths are in his own
// height, x runs to the viewer's right, y up from the floor and z towards the viewer. He faces the viewer at
// a turn of 0, so his left is on the viewer's right.

export const TRUNK = [0.15, 0.15];
export const ARM = [0.165, 0.165];
export const LEG = [0.25, 0.24];
export const FOOT = 0.075;
export const HEAD = 0.085;
// Half as thick as he is drawn: a hand or foot at this height touches the floor.
export const GROUND = 0.028;
const NECK = 0.115;
const SHOULDER = 0.07;
const HIP = 0.045;
// A limb never gets quite straight, or its joint would snap as it does.
const REACH = 0.995;

const UP = [0, 1, 0];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => add(a, b, -1);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => add([0, 0, 0], a, 1 / (Math.hypot(...a) || 1));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const smooth = (v) => clamp(v) ** 2 * (3 - 2 * clamp(v));

// Turns are quaternions, [x, y, z, w]; `about` makes one of an axis and degrees.
const about = (axis, degrees) => {
  const half = degrees * Math.PI / 360;
  return [...axis.map((v) => v * Math.sin(half)), Math.cos(half)];
};
const both = (a, b) => [...add(add(cross(a, b), b, a[3]), a, b[3]), a[3] * b[3] - dot(a, b)];
const turned = (q, v) => {
  const t = add([0, 0, 0], cross(q, v), 2);
  return add(add(v, t, q[3]), cross(q, t));
};

// What a key may set. `x y z` is where his pelvis is, or with `n` 1 the root of his neck, which suits the
// moves that turn about the shoulders. The trunk is turned (`a`), leaned to his right (`l`), tipped forward
// (`p`: 90 is face down, -90 on his back, 180 on his head) and spun about its own length (`s`). The chest bends
// forward (`b`), to his right (`c`) and twists (`w`) against the pelvis; the head turns (`hy`), nods (`hp`)
// and rights itself (`hu`). `el er` swing the elbows about the arms, `kl kr` open the knees. `g` is his size and
// `q` how much of the way to the logo he is.
const REST = {
  x: 0, y: 0.47, z: 0, n: 0, a: 0, l: 0, p: 0, s: 0, b: 0, c: 0, w: 0,
  hy: 0, hp: 0, hu: 0.4, el: 0, er: 0, kl: 15, kr: 15, g: 1, q: 0,
};
// Left hand, right hand, left foot, right foot. A place is [x, z] planted on the floor, [x, y, z, 1] free in
// the room, or [out, up, forward] from the limb's own root, in its length. 0 keeps the place before.
const ENDS = ['hl', 'hr', 'fl', 'fr'];
const inRoom = (v) => (v.length === 2 ? [v[0], GROUND, v[1]] : v.slice(0, 3));

/**
 * Makes tracks of `keys`, a list of [time, { what: value }]: one for each thing they set. What a key leaves out
 * goes on to the next one that sets it, but for `n`, which stays as it is.
 */
export function tracks(keys) {
  const found = {};
  for (const [t, set] of keys) {
    for (const [what, value] of Object.entries({ n: found.n?.at(-1).v ?? 0, ...set })) {
      const track = found[what] ??= [];
      const kept = value === 0 && ENDS.includes(what) ? track.at(-1).v : value;
      track.push({ t, v: kept });
    }
  }
  return found;
}

// The slope of a curve in `b`, between the keys beside it: none where it turns back or rests, so that nothing
// swings past a key, and a planted foot stays where it is.
function slope(a, b, c, of) {
  if (!a || !c) return 0;
  const before = (of(b) - of(a)) / (b.t - a.t);
  const after = (of(c) - of(b)) / (c.t - b.t);
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

function curve(track, i, t, of) {
  const [z, a, b, c] = [track[i - 1], track[i], track[i + 1], track[i + 2]];
  const h = b.t - a.t;
  const s = (t - a.t) / h;
  const from = of(a);
  const to = of(b);
  return from + (to - from) * smooth(s)
    + h * s * (1 - s) * (slope(z, a, b, of) * (1 - s) - slope(a, b, c, of) * s);
}

// The key at or before `t`, never the last.
const keyAt = (track, t) => Math.max(0, track.findLastIndex((key, i) => key.t <= t && i < track.length - 1));

export function valueAt(track, t, rest = 0) {
  if (!track) return rest;
  if (track.length === 1) return track[0].v;
  return curve(track, keyAt(track, t), clamp(t, track[0].t, track.at(-1).t), (key) => key.v);
}

// Where the end of a limb is, and how firmly it is planted, from 0 to 1. `from` turns a place given from the
// limb's root into one in the room.
function endAt(track, t, from) {
  const i = keyAt(track, t);
  const [a, b] = [track[i], track[i + 1] ?? track[i]];
  const s = a === b ? 0 : clamp((t - a.t) / (b.t - a.t));
  const own = (key) => key?.v.length === 3;
  const planted = (key) => key.v.length === 2;
  const place = (key) => (own(key) ? from(key.v) : inRoom(key.v));
  const still = a === b || (planted(a) && planted(b) && a.v[0] === b.v[0] && a.v[1] === b.v[1]);
  if (still) return { at: place(b), hold: planted(b) ? 1 : 0 };
  const hold = (planted(a) ? smooth(1 - s * 1.5) : 0) + (planted(b) ? smooth(s * 1.5 - 0.5) : 0);
  if (own(a) !== own(b)) return { at: mix(place(a), place(b), smooth(s)), hold };
  if (planted(a) && planted(b)) {
    const step = Math.hypot(a.v[0] - b.v[0], a.v[1] - b.v[1]);
    return { at: add(mix(place(a), place(b), smooth(s)), UP, (0.03 + 0.22 * step) * Math.sin(Math.PI * smooth(s)) ** 2), hold };
  }
  // Only keys of the same kind shape the curve.
  const near = [track[i - 1], a, b, track[i + 2]].map((key) => (key && own(key) === own(a) ? key : undefined));
  const read = own(a) ? (key) => key.v : (key) => inRoom(key.v);
  const v = [0, 1, 2].map((n) => curve(near, 1, t, (key) => read(key)[n]));
  return { at: own(a) ? from(v) : v, hold };
}

// The trunk's points as they stand to the pelvis, and the two turns they come of.
function trunk({ turn, b, c, w, hu, g }) {
  const chest = both(both(turn, about(UP, w)), both(about([0, 0, 1], c), about([1, 0, 0], b)));
  const up = turned(chest, UP);
  const mid = add([0, 0, 0], turned(turn, UP), TRUNK[0] * g);
  const neck = add(mid, up, TRUNK[1] * g);
  const crown = unit(mix(up, UP, hu * smooth(up[1] * 1.5 + 1.5)));
  const beside = (q, from, by) => [1, -1].map((side) => add(from, turned(q, [side, 0, 0]), by * g));
  return {
    chest, mid, neck, crown, head: add(neck, crown, NECK * g),
    roots: [...beside(chest, neck, SHOULDER), ...beside(turn, [0, 0, 0], HIP)],
  };
}

/**
 * How he stands at `t` by the tracks of a part: what solve() draws a body from. `logo` is where the logo is,
 * as [x, y] from the middle of his floor.
 */
export function poseAt(part, t, logo = [0, 0]) {
  const pose = {};
  for (const what of Object.keys(REST)) pose[what] = valueAt(part[what], t, REST[what]);
  const { x, y, z, n, a, l, p, s, q, g } = pose;
  pose.turn = both(both(about(UP, a), about([0, 0, 1], l)), both(about([1, 0, 0], p), about(UP, s)));
  const body = trunk(pose);
  const way = [logo[0] * q, logo[1] * q, 0];
  pose.at = add(add([x, y, z], body.neck, -n), way);
  pose.ends = ENDS.map((name, i) => {
    const length = (i < 2 ? ARM[0] + ARM[1] : LEG[0] + LEG[1]) * g;
    const side = i % 2 ? -1 : 1;
    const from = ([out, up, forward]) => add(add(sub(pose.at, way), body.roots[i]),
      turned(i < 2 ? body.chest : pose.turn, [out * side, up, forward]), length);
    const { at, hold } = endAt(part[name], t, from);
    return { to: sub(add(at, way), pose.at), hold };
  });
  return pose;
}

// The joint between two bones that go from `root` towards `end`, on the side that `pole` points to. It stays
// above the floor, turned `aside` where it would go under, and the end within reach.
function bend(root, end, [first, second], pole, aside) {
  const way = sub(end, root);
  const far = clamp(Math.hypot(...way), 0.2 * (first + second), REACH * (first + second));
  const axis = unit(way);
  const along = (first ** 2 - second ** 2 + far ** 2) / (2 * far);
  const out = Math.sqrt(first ** 2 - along ** 2);
  const middle = add(root, axis, along);
  const beside = (v) => unit(add(v, axis, -dot(v, axis)));
  let side = beside(pole);
  const least = (GROUND - middle[1]) / out;
  if (side[1] < least) {
    // Straight down it could come up on either side, and would jump between them: so it is turned aside first.
    side = beside(add(side, aside, 2 * smooth((least - side[1]) * 2)));
    const up = unit(add(UP, axis, -axis[1]));
    const across = cross(axis, up);
    const rise = clamp(least / (up[1] || 1), -1, 1);
    side = add(add([0, 0, 0], up, rise), across, Math.sqrt(1 - rise ** 2) * (dot(side, across) < 0 ? -1 : 1));
  }
  return { joint: add(middle, side, out), end: add(root, axis, far), side };
}

// Which way a joint points: `pole` is it while the limb lies along `rest`, and it is carried along as the limb
// swings from there. All are as the trunk sees them.
const carried = (limb, rest, pole) => {
  const sum = add(limb, rest);
  return add(pole, sum, -dot(limb, pole) / (1 + dot(limb, rest) + 1e-6));
};

/** The joints of a pose: bones as long as they are, planted hands and feet where they are, all above the floor. */
export function solve(pose) {
  const { g, turn } = pose;
  const body = trunk(pose);
  const lengths = [ARM, ARM, LEG, LEG].map((bones) => bones.map((bone) => bone * g));
  let at = pose.at;
  const aim = ({ to, hold }) => add(add(pose.at, to), sub(at, pose.at), 1 - hold);
  const parts = [[[0, 0, 0], GROUND], [body.mid, GROUND], [body.head, HEAD + 0.005], ...body.roots.map((root) => [root, GROUND])];
  const lift = parts.map(([part, thick]) => thick * g - part[1]);
  for (let i = 0; i < 6; i += 1) {
    // The trunk follows what is planted, the less the looser it is, and then what would be under the floor comes up.
    pose.ends.forEach((end, n) => {
      const way = sub(aim(end), add(at, body.roots[n]));
      const far = Math.hypot(...way);
      const over = far - REACH * (lengths[n][0] + lengths[n][1]) - 0.2 * (1 / end.hold - 1);
      if (over > 0) at = add(at, way, over / far);
    });
    at = [at[0], Math.max(at[1], ...lift), at[2]];
  }
  const limbs = pose.ends.map((end, n) => {
    const side = n % 2 ? -1 : 1;
    const root = add(at, body.roots[n]);
    const to = aim(end);
    to[1] = Math.max(to[1], GROUND * g);
    const q = n < 2 ? body.chest : turn;
    const back = [-q[0], -q[1], -q[2], q[3]];
    const limb = unit(turned(back, sub(to, root)));
    let pole;
    if (n < 2) {
      // An elbow hangs down and out while the arm is held forward.
      const rest = unit([side * 0.4, 0, 1]);
      pole = turned(about(limb, side * [pose.el, pose.er][n]), carried(limb, rest, add([0, -1, 0], [side, 0, -0.4], 0.6)));
    } else {
      const open = [pose.kl, pose.kr][n - 2] * Math.PI / 180;
      pole = carried(limb, [0, -1, 0], [side * Math.sin(open), 0, Math.cos(open)]);
    }
    // Knees give way outward and to the front, elbows outward and to the back, whichever of it is not down.
    const [x, , z] = add(turned(q, [side, 0, 0]), turned(q, [0, 0, 1]), n < 2 ? -1 : 1);
    const aside = unit([x, 0, z]);
    const { joint, end: tip, side: bent } = bend(root, to, lengths[n], turned(q, pole), aside);
    if (n < 2) return [root, joint, tip];
    // On the floor a foot lies flat, or stands on its toes; in the air it points on from the shin.
    const front = turned(turn, [side * 0.3, 0, 1]);
    const up = turned(turn, UP);
    const flat = unit([front[0] - front[1] * up[0], 0, front[2] - front[1] * up[2]]);
    const over = tip[1] - GROUND * g;
    const dip = Math.min(over / (FOOT * g), 0.85);
    const shin = unit(sub(tip, joint));
    const toe = unit(mix(add(add([0, 0, 0], flat, Math.sqrt(1 - dip ** 2)), UP, -dip), add(shin, bent, 0.8), smooth((over / g - 0.05) / 0.12)));
    if (tip[1] + toe[1] * FOOT * g < GROUND * g) {
      const down = -over / (FOOT * g);
      const level = Math.sqrt((1 - down ** 2) / (1 - toe[1] ** 2));
      toe.splice(0, 3, toe[0] * level, down, toe[2] * level);
    }
    return [root, joint, tip, add(tip, toe, FOOT * g)];
  });
  const chestAhead = turned(both(body.chest, about(UP, pose.hy)), [0, 0, 1]);
  const ahead = unit(add(chestAhead, body.crown, -dot(chestAhead, body.crown)));
  const nod = pose.hp * Math.PI / 180;
  return {
    pelvis: at, mid: add(at, body.mid), neck: add(at, body.neck), head: add(at, body.head),
    crown: add(add([0, 0, 0], body.crown, Math.cos(nod)), ahead, Math.sin(nod)),
    face: add(add([0, 0, 0], ahead, Math.cos(nod)), body.crown, -Math.sin(nod)),
    arms: limbs.slice(0, 2), legs: limbs.slice(2), holds: pose.ends.map((end) => end.hold), g,
  };
}

// From one direction to another at an even speed, the long way round never.
function swung(a, b, k) {
  const axis = cross(a, b);
  const angle = Math.atan2(Math.hypot(...axis), dot(a, b)) * k;
  // Opposite ways have no axis of their own.
  const over = unit(Math.hypot(...axis) > 1e-4 ? axis : cross(a, Math.abs(a[1]) < 0.9 ? UP : [1, 0, 0]));
  return add(add([0, 0, 0], a, Math.cos(angle)), cross(over, a), Math.sin(angle));
}

/**
 * Between two bodies: `k` of the way, and `far` of it for where he is. Bone by bone, so that none gets shorter
 * and no knee jumps to its other side however far apart the two are.
 */
export function between(a, b, k, far = k) {
  const g = a.g + (b.g - a.g) * k;
  const bone = (from, of) => {
    const [one, two] = [of(a), of(b)];
    const long = Math.hypot(...one) / a.g;
    return add(from, swung(unit(one), unit(two), k), (long + (Math.hypot(...two) / b.g - long) * k) * g);
  };
  const pelvis = mix(a.pelvis, b.pelvis, far);
  const mid = bone(pelvis, (body) => sub(body.mid, body.pelvis));
  const neck = bone(mid, (body) => sub(body.neck, body.mid));
  const limb = (from, of, n) => {
    const joints = [];
    for (let i = 0; i < of(a).length; i += 1) joints.push(bone(joints.at(-1) ?? from, (body) => sub(of(body)[i], i ? of(body)[i - 1] : body[n])));
    return joints;
  };
  const body = {
    pelvis, mid, neck, head: bone(neck, ({ head, neck: from }) => sub(head, from)),
    crown: swung(a.crown, b.crown, k), face: swung(a.face, b.face, k),
    arms: [0, 1].map((i) => limb(neck, ({ arms }) => arms[i], 'neck')),
    legs: [0, 1].map((i) => limb(pelvis, ({ legs }) => legs[i], 'pelvis')),
    holds: [0, 0, 0, 0], g,
  };
  const points = [pelvis, mid, neck, body.head, ...body.arms.flat(), ...body.legs.flat()];
  const up = Math.max(0, ...points.map((point) => (point === body.head ? HEAD : GROUND) * g - point[1]));
  for (const point of points) point[1] += up;
  return body;
}
