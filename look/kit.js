// What the days share (days/). The made script hands these to a day's file, which carries none of them itself.
import { calm } from './draw.js';

export { calm, fir, house, lit, mix, nearY, poly, rng, tall } from './draw.js';

export const loop = (v, n) => ((v % n) + n) % n;

// A line as strong as `alpha`, and as weak as its spot nearest to the middle of the words asks for.
export function dash(ctx, box, alpha, x1, y1, x2, y2) {
  ctx.globalAlpha = alpha * Math.min(...[0, 0.3, 0.7, 1].map((q) => calm(box, x1 + (x2 - x1) * q, y1 + (y2 - y1) * q, 20)));
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** A filled circle, `alpha` strong, and weak behind the words where it is given their `box`. */
export function dot(ctx, x, y, radius, colour, alpha = 1, box = null) {
  ctx.globalAlpha = alpha * calm(box, x, y, radius);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 7);
  ctx.fill();
}
