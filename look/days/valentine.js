import { calm, loop } from '../kit.js';

// Valentine's: paper lanterns in the shape of hearts, rising.
function lanterns({ ctx, w, h, H, U, t, dark, many, box, flock }, marks) {
  // A phone's keep to the sky: above the words, and under them down to what stands on the land.
  const sky = w < 760 && box;
  const land = marks.beam ? marks.beam[3] - 6 : marks.houses ? Math.min(...marks.houses.map((q) => q[3])) : H - U * 0.29;
  const over = sky ? box[1] + 12 : 0;
  const under = sky ? Math.max(0, land - 12 - box[3] - 12) : 0;
  flock(Math.round(20 * many), (i, p, q, s) => {
    const z = 0.5 + s;
    const x = (w < 760 ? p : 0.38 + p * 0.62) * w + Math.sin(t * 0.35 + i) * 12;
    const k = sky ? 3 + z * 3.5 : 4 + z * 5;
    let y = loop(q * h - t * 9 * z, h * 0.86);
    let seen = Math.min(1, (h * 0.86 - y) / (h * 0.12)) * Math.max(0, Math.min(1, (y - h * 0.1) / (h * 0.08)));
    if (sky) {
      const v = loop(q * (over + under) - t * 9 * z, over + under);
      const below = v >= over;
      y = below ? box[3] + 12 + v - over : v;
      seen = Math.max(0, Math.min(1, (below ? Math.min(v - over, over + under - v) : Math.min(v, over - v)) / 10));
    }
    ctx.globalAlpha = seen * calm(box, x, y, k);
    ctx.fillStyle = dark ? '#ffa9b8' : '#cf5871';
    ctx.beginPath();
    ctx.moveTo(x - k * 0.6, y + k * 1.1);
    ctx.bezierCurveTo(x - k * 1.1, y + k * 0.2, x - k * 1.15, y - k * 1.3, x, y - k * 1.35);
    ctx.bezierCurveTo(x + k * 1.15, y - k * 1.3, x + k * 1.1, y + k * 0.2, x + k * 0.6, y + k * 1.1);
    ctx.fill();
    ctx.fillStyle = '#ffe7b0';
    ctx.globalAlpha *= 0.7 + 0.2 * Math.sin(t * 3 + i);
    ctx.beginPath();
    ctx.ellipse(x, y + k * 0.5, k * 0.38, k * 0.55, 0, 0, 7);
    ctx.fill();
  });
}

export default { live: lanterns, crown: () => ['#ff8fab'] };
