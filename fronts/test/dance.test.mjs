// The dances themselves, measured: every part is gone through in small steps for what an eye would miss.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARM, FOOT, GROUND, HEAD, LEG, TRUNK } from '../dance/body.js';
import { BACK, BOX, DANCES, HOME, OUT, bodyAt as standing, homeward, shuffled } from '../dance/moves.js';

const STEP = 1 / 120;
// The logo as it stands to the floor on a wide window, on a phone, and on the narrower of the two pages.
const LOGOS = [[-3.23, 1.72], [-3.21, 1.34], [-3.06, 1.91], [-2.59, 1.91]];
const ALL = [...DANCES, ...OUT, ...BACK, HOME];
const times = (part, step = STEP) => Array.from({ length: Math.ceil(part.length / step) + 1 }, (_, i) => Math.min(i * step, part.length));
const bodyAt = (part, t, logo = LOGOS[0]) => standing(part, t, logo);
const walk = (part, logo) => times(part).map((t) => ({ t, body: bodyAt(part, t, logo) }));
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const joints = ({ pelvis, mid, neck, head, arms, legs }) => ({
  pelvis, mid, neck, head,
  leftElbow: arms[0][1], leftHand: arms[0][2], rightElbow: arms[1][1], rightHand: arms[1][2],
  leftKnee: legs[0][1], leftFoot: legs[0][2], leftToe: legs[0][3], rightKnee: legs[1][1], rightFoot: legs[1][2], rightToe: legs[1][3],
});
const where = (part, t, what) => `${part.name} at ${t.toFixed(3)} s: ${what}`;

test('twelve dances with names of their own, each 2.5 to 3.5 s, and three ways out and back', () => {
  assert.equal(DANCES.length, 12);
  assert.equal(new Set(DANCES.map(({ name }) => name)).size, 12);
  for (const { name, length } of DANCES) assert.ok(length >= 2.5 && length <= 3.5, `${name}: ${length} s`);
  for (const ways of [OUT, BACK]) assert.equal(new Set(ways.map(({ name }) => name)).size, 3);
});

test('whatever is drawn, he is back in after six seconds', () => {
  const longest = (list) => Math.max(...list.map(({ length }) => length));
  // The logo takes another 0.3 s to settle (CLOSING in show.js); logo.test.mjs plays the whole of it.
  assert.ok(longest(OUT) + longest(DANCES) + longest(BACK) + 0.3 <= 6);
});

test('bones keep their length', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  for (const part of ALL) {
    for (const { t, body } of walk(part)) {
      const { g } = body;
      assert.ok(near(apart(body.pelvis, body.mid), TRUNK[0] * g) && near(apart(body.mid, body.neck), TRUNK[1] * g), where(part, t, 'trunk'));
      for (const [limbs, bones] of [[body.arms, ARM], [body.legs, [...LEG, FOOT]]]) {
        for (const limb of limbs) bones.forEach((bone, i) => assert.ok(near(apart(limb[i], limb[i + 1]), bone * g), where(part, t, `bone ${i}`)));
      }
    }
  }
});

test('nothing is under the floor', () => {
  for (const part of DANCES) {
    for (const { t, body } of walk(part)) {
      for (const [name, [, y]] of Object.entries(joints(body))) {
        assert.ok(y >= (name === 'head' ? HEAD : GROUND) - 0.004, where(part, t, `${name} at ${y.toFixed(3)}`));
      }
    }
  }
});

test('no joint jumps: neither where it is nor how fast it goes changes at once', () => {
  for (const part of ALL) {
    const seen = walk(part).map(({ t, body }) => ({ t, at: joints(body) }));
    for (let i = 1; i < seen.length - 1; i += 1) {
      for (const name of Object.keys(seen[i].at)) {
        const [before, now, after] = [-1, 0, 1].map((by) => seen[i + by].at[name]);
        const speed = apart(now, before) / STEP;
        const change = apart(sub(after, now), sub(now, before)) / STEP;
        // A hand or foot is whipped round and stops dead on the floor; the trunk has weight.
        const trunk = ['pelvis', 'mid', 'neck', 'head'].includes(name);
        assert.ok(speed < (trunk ? 13 : 22), where(part, seen[i].t, `${name} goes ${speed.toFixed(1)} heights a second`));
        assert.ok(change < (trunk ? 5.5 : 11), where(part, seen[i].t, `${name} changes by ${change.toFixed(1)} heights a second`));
      }
    }
  }
});

test('knees and elbows bend the right way and never flip to the other side', () => {
  for (const part of ALL) {
    let before = null;
    for (const { t, body } of walk(part)) {
      const sides = [...body.arms, ...body.legs].map(([root, joint, end]) => {
        const way = sub(end, root);
        const along = dot(sub(joint, root), way) / dot(way, way);
        return joint.map((v, i) => v - root[i] - way[i] * along);
      });
      sides.forEach((side, i) => {
        const bent = Math.hypot(...side) / body.g;
        if (before && bent > 0.05 && Math.hypot(...before[i]) > 0.05 * body.g) {
          const turn = dot(side, before[i]) / Math.hypot(...side) / Math.hypot(...before[i]);
          assert.ok(turn > 0.7, where(part, t, `${['left elbow', 'right elbow', 'left knee', 'right knee'][i]} flips (${turn.toFixed(2)})`));
        }
      });
      // A shin folds back from its thigh, never forward.
      body.legs.forEach(([hip, knee, foot], i) => {
        if (Math.hypot(...sides[i + 2]) < 0.05 * body.g) return;
        const [thigh, shin] = [sub(knee, hip), sub(foot, knee)];
        const hinge = [thigh[1] * shin[2] - thigh[2] * shin[1], thigh[2] * shin[0] - thigh[0] * shin[2], thigh[0] * shin[1] - thigh[1] * shin[0]];
        const across = sub(body.legs[0][0], body.legs[1][0]);
        assert.ok(dot(hinge, across) / Math.hypot(...hinge) / Math.hypot(...across) > -0.75, where(part, t, `${i ? 'right' : 'left'} knee bends the wrong way`));
      });
      before = sides;
    }
  }
});

test('a planted hand or foot stays where it is', () => {
  for (const part of ALL) {
    const kept = [null, null, null, null];
    for (const { t, body } of walk(part)) {
      [...body.arms, ...body.legs].forEach((limb, i) => {
        if (body.holds[i] < 1) {
          kept[i] = null;
          return;
        }
        kept[i] ??= limb[2];
        assert.ok(apart(kept[i], limb[2]) < 0.012, where(part, t, `${['left hand', 'right hand', 'left foot', 'right foot'][i]} slides ${apart(kept[i], limb[2]).toFixed(3)}`));
      });
    }
  }
});

// How far the lowest of him is over the floor.
const over = (body) => Math.min(body.head[1] - HEAD, ...Object.values(joints(body)).map(([, y]) => y - GROUND));

test('he is on the floor but where he jumps, and comes down no faster than a fall', () => {
  // The spring from his back to his feet, and the backflip.
  const jumps = { moonwalk: [[1.6, 1.9], [2.1, 2.55]] };
  for (const part of DANCES) {
    let last = null;
    for (const { t, body } of walk(part)) {
      const jumping = (jumps[part.name] ?? []).some(([from, to]) => t > from && t < to);
      assert.ok(jumping || over(body) < 0.07, where(part, t, `he floats at ${over(body).toFixed(2)}`));
      const { pelvis, mid, neck } = body;
      const high = (pelvis[1] + mid[1] + neck[1]) / 3;
      if (last !== null) assert.ok((last - high) / STEP < 4, where(part, t, `he drops by ${((last - high) / STEP).toFixed(1)} heights a second`));
      last = high;
    }
  }
  // Out of the logo he lands once, and rolls or stands from there.
  for (const part of OUT) {
    let landed = false;
    for (const { t, body } of walk(part)) {
      landed ||= over(body) < 0.01;
      assert.ok(!landed || over(body) < 0.07, where(part, t, `he floats at ${over(body).toFixed(2)}`));
    }
    assert.ok(landed, part.name);
  }
});

test('the hands press in the worm and do not skate', () => {
  const worm = DANCES.find(({ name }) => name === 'the worm');
  const seen = walk(worm).filter(({ t }) => t > 0.55 && t < 1.8);
  for (const side of [0, 1]) {
    let slid = 0;
    seen.slice(1).forEach(({ body }, i) => {
      const [before, now] = [seen[i].body, body].map(({ arms }) => arms[side][2]);
      if (Math.max(before[1], now[1]) < GROUND + 0.004) slid += apart(before, now);
    });
    assert.ok(slid < 0.06, `${['left', 'right'][side]} hand slides ${slid.toFixed(2)} in all`);
  }
});

test('the leg of the coffee grinder goes through neither arm nor the other leg', () => {
  const along = ([a, b]) => Array.from({ length: 21 }, (_, i) => a.map((v, axis) => v + (b[axis] - v) * i / 20));
  const between = (one, two) => Math.min(...along(one).flatMap((p) => along(two).map((q) => apart(p, q))));
  const grinder = DANCES.find(({ name }) => name === 'coffee grinder');
  for (const { t, body: { arms, legs } } of walk(grinder).filter(({ t: at }) => at > 0.4 && at < 2)) {
    const [standing, sweeping] = legs.map((leg) => leg.slice(1, 3));
    for (const [name, limb] of [['shins', standing], ['left arm', arms[0].slice(1)], ['right arm', arms[1].slice(1)]]) {
      const far = between(sweeping, limb);
      assert.ok(far > 0.03, where(grinder, t, `${name}: ${far.toFixed(3)} apart`));
    }
  }
});

test('he holds a pose for some 0.4 s, with his weight over what carries him', () => {
  for (const part of DANCES) {
    const [from, to] = [-0.2, 0.2].map((by) => bodyAt(part, part.hold + by));
    for (const [name, at] of Object.entries(joints(from))) {
      assert.ok(apart(at, joints(to)[name]) < 0.09, `${part.name}: ${name} moves ${apart(at, joints(to)[name]).toFixed(3)} while he holds`);
    }
    const { pelvis, mid, neck, head, arms, legs } = bodyAt(part, part.hold);
    const down = [[pelvis, GROUND], [neck, GROUND], [head, HEAD], ...[...arms, ...legs].flatMap((limb) => limb.slice(1).map((point) => [point, GROUND]))]
      .filter(([[, y], thick]) => y < thick + 0.03);
    const parts = [[pelvis, 3], [mid, 3], [neck, 2], [head, 1.2], ...legs.map((leg) => [leg[1], 1.6]), ...legs.map((leg) => [leg[2], 0.4]), ...arms.map((arm) => [arm[1], 0.6])];
    const whole = parts.reduce((sum, [, weight]) => sum + weight, 0);
    for (const axis of [0, 2]) {
      const middle = parts.reduce((sum, [at, weight]) => sum + at[axis] * weight, 0) / whole;
      const [low, high] = [Math.min(...down.map(([at, thick]) => at[axis] - thick)), Math.max(...down.map(([at, thick]) => at[axis] + thick))];
      assert.ok(middle > low - 0.05 && middle < high + 0.05, `${part.name}: his weight is at ${middle.toFixed(2)}, what carries him from ${low.toFixed(2)} to ${high.toFixed(2)}`);
    }
  }
});

test('every part ends as the next begins, and at rest', () => {
  const same = (one, two, name, off = 0) => {
    for (const [joint, at] of Object.entries(one)) assert.ok(apart(at, two[joint]) < 0.002 + off, `${name}: ${joint}`);
  };
  const ready = joints(bodyAt(DANCES[0], 0));
  for (const part of [...DANCES, ...OUT]) same(joints(bodyAt(part, part.length)), ready, `the end of ${part.name}`);
  for (const part of [...DANCES, ...BACK]) same(joints(bodyAt(part, 0)), ready, `the start of ${part.name}`);
  for (const part of ALL) same(joints(bodyAt(part, part.length - STEP)), joints(bodyAt(part, part.length)), `the rest of ${part.name}`, 0.01);
  // In the logo he is small enough not to be seen beside it.
  for (const [part, t] of [...OUT.map((way) => [way, 0]), ...[...BACK, HOME].map((way) => [way, way.length])]) {
    for (const [name, [x, y]] of Object.entries(joints(bodyAt(part, t)))) {
      assert.ok(Math.abs(x - LOGOS[0][0]) < 0.17 && Math.abs(y - LOGOS[0][1]) < 0.17, `${part.name}: ${name} is outside the logo`);
    }
  }
});

test('he keeps within the box he is given while he dances', () => {
  for (const part of DANCES) {
    for (const { t, body } of walk(part)) {
      for (const [name, [x, y]] of Object.entries(joints(body))) {
        assert.ok(Math.abs(x) < BOX.half && y < BOX.height, where(part, t, `${name} at ${x.toFixed(2)}, ${y.toFixed(2)}`));
      }
    }
  }
});

test('on the way home from any moment nothing breaks', () => {
  for (const part of [...DANCES, ...OUT]) {
    for (const from of times(part, 0.23)) {
      const home = homeward(part, from, LOGOS[0]);
      let last = null;
      // In a seventh of a second he turns from head down to feet down, so this is only a bound on a jump.
      for (let i = 0; i <= 30; i += 1) {
        const t = i * STEP;
        const now = joints(home.at(t, LOGOS[0]));
        for (const [name, at] of Object.entries(now)) {
          assert.ok(at.every(Number.isFinite), `${part.name} left at ${from}: ${name}`);
          if (last) assert.ok(apart(at, last[name]) / STEP < 60, `${part.name} left at ${from.toFixed(2)}: ${name} goes ${(apart(at, last[name]) / STEP).toFixed(1)}`);
        }
        last = now;
      }
    }
  }
});

test('the shuffle: all of them before one comes back, and never the same twice in a row', () => {
  for (const list of [DANCES, OUT]) {
    const next = shuffled(list);
    const seen = Array.from({ length: list.length * 40 }, next);
    for (let i = 0; i < seen.length; i += list.length) assert.equal(new Set(seen.slice(i, i + list.length)).size, list.length);
    seen.slice(1).forEach((one, i) => assert.notEqual(one, seen[i]));
    assert.ok(new Set(seen.map(({ name }, i) => (i % list.length ? null : name))).size > 2, 'it does not always begin the same');
  }
});
