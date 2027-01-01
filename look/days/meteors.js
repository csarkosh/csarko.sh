// The Perseids, in August.
import { dash, rng } from '../kit.js';

function meteors({ ctx, w, h, t, dark, box }) {
  for (let k = 0; k < 3; k++) {
    const life = 4.6;
    const q = t + 1 + k * 1.9;
    const n = Math.floor(q / life);
    const s = (q % life) / 1.3;
    if (s > 1) continue;
    const rr = rng(n * 17 + k * 5);
    const x = w * (0.3 + rr() * 0.75);
    const y = h * rr() * 0.28;
    const d = h * 0.55 * s;
    const length = h * 0.2 * Math.sin(s * Math.PI);
    const line = [x - d, y + d * 0.5, x - d + length, y + (d - length) * 0.5];
    const g = ctx.createLinearGradient(...line);
    g.addColorStop(0, dark ? 'rgba(255,255,255,.95)' : 'rgba(30,60,80,.8)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2;
    dash(ctx, box, 1, ...line);
  }
}

export default { live: meteors };
