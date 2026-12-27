// Draws the dancer on a canvas: lines with round ends, seen from a little above and without perspective, so
// that a turn on the floor shows its circle.
import { GROUND, HEAD, smooth } from './body.js';

const TILT = 14 * Math.PI / 180;
export const [ACROSS, DOWN] = [Math.cos(TILT), Math.sin(TILT)];

/** Where a point of his is in a drawing whose floor has its middle at `x, y`, `size` px to his height. */
export const place = ([x, y, z], { x: left, y: floor, size }) => [left + x * size, floor - (y * ACROSS - z * DOWN) * size];
const depth = ([, y, z]) => z * ACROSS + y * DOWN;

export function drawShadow(ctx, body, view) {
  const all = [body.pelvis, body.neck, body.head, ...body.arms.map((arm) => arm[2]), ...body.legs.map((leg) => leg[2])];
  const middle = (n) => all.reduce((sum, point) => sum + point[n], 0) / all.length;
  const low = Math.min(...all.map((point) => point[1]));
  const x = middle(0);
  const wide = (0.14 + 0.5 * all.reduce((sum, point) => sum + Math.abs(point[0] - x), 0) / all.length) * view.size;
  const [left, top] = place([x, 0, middle(2)], view);
  // Three rings: soft at its edge without a filter.
  for (const ring of [1.25, 1, 0.7]) {
    ctx.globalAlpha = 0.07 * body.g * Math.max(0.15, 1 - low * 1.6);
    ctx.beginPath();
    ctx.ellipse(left, top, wide * ring, wide * ring * 0.3, 0, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** What a fast hand or foot leaves behind it. `bodies` are his last ones, a step of `step` seconds apart, newest first. */
export function drawTrail(ctx, bodies, step, view) {
  const ends = ({ arms, legs }) => [arms[0][2], arms[1][2], legs[0][3], legs[1][3]];
  ctx.lineCap = 'butt';
  for (let i = 1; i < bodies.length; i += 1) {
    const [from, to] = [ends(bodies[i]), ends(bodies[i - 1])];
    const age = 1 - i / bodies.length;
    from.forEach((point, n) => {
      const speed = Math.hypot(...point.map((v, axis) => v - to[n][axis])) / step;
      ctx.globalAlpha = 0.3 * age * smooth((speed - 3) / 6);
      ctx.lineWidth = 2 * GROUND * bodies[i].g * view.size * (0.35 + 0.65 * age);
      ctx.beginPath();
      ctx.moveTo(...place(point, view));
      ctx.lineTo(...place(to[n], view));
      ctx.stroke();
    });
  }
  ctx.globalAlpha = 1;
}

function drawHead(ctx, { head, face, crown, g }, view) {
  const size = HEAD * g;
  const [x, y] = place(head, view);
  const side = [0, 1, 2].map((n) => crown[(n + 1) % 3] * face[(n + 2) % 3] - crown[(n + 2) % 3] * face[(n + 1) % 3]);
  const at = (up, ahead, out) => place(head.map((v, n) => v + size * (crown[n] * up + face[n] * ahead + side[n] * out)), view);
  const peak = () => {
    ctx.beginPath();
    for (let i = -6; i <= 6; i += 1) {
      const turn = i * Math.PI / 12;
      ctx.lineTo(...at(0.42 - 0.04 * Math.cos(turn), 0.55 + 0.95 * Math.cos(turn), 0.9 * Math.sin(turn)));
    }
    ctx.closePath();
    ctx.lineWidth = 0.022 * g * view.size;
    ctx.stroke();
    ctx.fill();
  };
  const disc = (more) => {
    ctx.beginPath();
    ctx.arc(x, y, (size + more) * view.size, 0, 7);
    ctx.fill();
  };
  const ahead = depth(face) > -0.1;
  if (!ahead) peak();
  ctx.globalCompositeOperation = 'destination-out';
  disc(0.016 * g);
  ctx.globalCompositeOperation = 'source-over';
  disc(0);
  // His face is paler than his cap: what is below its brim.
  const [cx, cy] = at(0.28, 0, 0);
  const [ux, uy] = at(1.28, 0, 0);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, (size - 0.012 * g) * view.size, 0, 7);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(Math.atan2(uy - cy, ux - cx) + Math.PI / 2);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 0.5;
  ctx.fillRect(-50, 0, 100, 100);
  ctx.restore();
  if (ahead) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineWidth = 0.03 * g * view.size;
    ctx.beginPath();
    ctx.moveTo(...at(0.24, 0.6, 0.85));
    ctx.lineTo(...at(0.2, 1.45, 0));
    ctx.lineTo(...at(0.24, 0.6, -0.85));
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    peak();
  }
}

/** Draws him in the canvas's own colour. The farther limbs come first and are paler. */
export function drawBody(ctx, body, view) {
  // A little thicker than his size while he is small, or he would be a hair.
  const thick = 2 * GROUND * body.g ** 0.6 * view.size;
  const line = (points, from = 0) => {
    ctx.beginPath();
    points.slice(from).forEach((point) => ctx.lineTo(...place(point, view)));
    ctx.stroke();
  };
  const middle = depth(body.mid);
  const things = [{
    far: middle,
    draw() {
      ctx.lineWidth = thick * 1.15;
      ctx.beginPath();
      ctx.moveTo(...place(body.pelvis, view));
      ctx.quadraticCurveTo(...place(body.mid, view), ...place(body.neck, view));
      ctx.lineTo(...place(body.head, view));
      ctx.stroke();
    },
  }, { far: depth(body.head) + 0.02, draw: () => drawHead(ctx, body, view) }];
  for (const [root, limbs, width] of [[body.neck, body.arms, 0.92], [body.pelvis, body.legs, 1]]) {
    for (const limb of limbs) {
      const far = (depth(limb[1]) + depth(limb[2])) / 2;
      things.push({
        far,
        draw() {
          // A gap in what it crosses, so that two limbs on each other are still two.
          ctx.globalCompositeOperation = 'destination-out';
          ctx.lineWidth = thick * width + 0.034 * view.size * body.g;
          line([limb[0].map((v, n) => (v + limb[1][n]) / 2), ...limb.slice(1)]);
          ctx.globalCompositeOperation = 'source-over';
          ctx.lineWidth = thick * width;
          ctx.globalAlpha = 0.64 + 0.36 * smooth((far - middle + 0.1) / 0.14);
          line([root, ...limb]);
          ctx.globalAlpha = 1;
        },
      });
    }
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { draw } of things.sort((a, b) => a.far - b.far)) draw();
}
