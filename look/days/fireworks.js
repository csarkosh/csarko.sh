// The Fourth of July and New Year: fireworks over the place, and a hat for each.
import { dash, rng } from '../kit.js';

const HATS = {
  july: '<path d="M9 0h20v24H9Z" fill="#fff"/><path d="M12 0h4v18h-4Zm8 0h4v18h-4Zm7 0h2v18h-2Z" fill="#d9463d"/><path d="M9 16h20v7H9Z" fill="#27488f"/><rect x="2" y="23" width="34" height="5" rx="2" fill="#27488f"/>',
  newyear: '<path d="M8 28 19 0l11 28Z" fill="#f7c548"/><path d="m13 16 9-7m-12 15 17-12" stroke="#c2513f" stroke-width="3"/><circle cx="19" cy="1" r="4" fill="#c2513f"/>',
};

function fireworks({ ctx, w, h, H, U, t, id, dark, box }, marks) {
  // On a phone: the room between the words and what stands on the land.
  const land = marks.beam ? marks.beam[3] - 6 : marks.houses ? Math.min(...marks.houses.map((q) => q[3])) : H - U * 0.29;
  const sparks = id === 'july' ? ['#ff8a7d', '#f7f2ea', '#9fc0ff'] : ['#ffd98f', '#f7f2ea', '#9adcc9'];
  ctx.lineWidth = 1.6;
  for (let k = 0; k < 3; k++) {
    const life = 5.4;
    const q = t + 2.6 + k * 1.8;
    const n = Math.floor(q / life);
    const s = (q % life) / 3.6;
    const rr = rng(n * 31 + k * 7 + 3);
    let x = (w < 760 ? 0.15 + rr() * 0.7 : 0.6 + rr() * 0.34) * w;
    let y = (0.13 + rr() * 0.2) * h;
    let R = h * (0.085 + rr() * 0.075);
    let from = h * 0.7;
    // They burst below the words, or where that is too tight, in the sky above them.
    if (w < 760 && box) {
      const room = land - box[3];
      if (room >= 60) {
        R = Math.min(R, room / 2);
        y = box[3] + R;
      } else {
        R = Math.min(48, box[1] * 0.44);
        y = box[1] * 0.5;
        x = w * 0.3 + x * 0.65;
        from = y + R + 20;
      }
    }
    if (s > 1) continue;
    if (s < 0.18) {
      ctx.strokeStyle = sparks[k];
      const v = s / 0.18;
      dash(ctx, box, 0.6, x, from + (y - from) * v, x, from + (y - from) * (v - 0.12));
      continue;
    }
    const v = (s - 0.18) / 0.82;
    const out = 1 - (1 - v) ** 3;
    ctx.strokeStyle = dark ? sparks[(k + n) % 3] : ['#c4483f', '#3a5f8f', '#a4761d'][(k + n) % 3];
    const glow = Math.min(1, v * 6) ** 2 * (1 - v) ** 1.2 * 0.85;
    for (const [count, f] of [[22, 1], [12, 0.55]]) {
      for (let i = 0; i < count; i++) {
        const angle = i / count * 6.283 + n;
        const d = R * f * out;
        const e = Math.max(0, d - R * 0.3 * f * (1 - v * 0.6));
        const fall = R * 0.35 * v * v;
        dash(ctx, box, glow, x + Math.cos(angle) * e, y + Math.sin(angle) * e + fall * 0.7, x + Math.cos(angle) * d, y + Math.sin(angle) * d + fall);
      }
    }
  }
  ctx.globalAlpha = 1;
}

const CROWNS = { july: ['#ff6a5e', '#f6efe4'], newyear: ['#ffd27a'] };

export default { live: fireworks, crown: (m) => CROWNS[m.id], hat: (m) => HATS[m.id] };
