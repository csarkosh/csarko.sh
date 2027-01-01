// Thanksgiving: the geese go south.
import { calm, loop } from '../kit.js';

function geese({ ctx, w, h, t, dark, box }) {
  // A phone has a smaller flock, high in the sky above the words.
  const small = w < 760;
  const pad = small ? 70 : 130;
  const x = loop(t * 20 + w * 0.62, w + pad * 2) - pad;
  const y = (small && box ? (box[1] > 120 ? box[1] * 0.55 : 38) : h * 0.17) + Math.sin(t * 0.3) * (small ? 4 : 8);
  const size = small ? 0.65 : 1;
  const many = small ? 3 : 5;
  ctx.strokeStyle = dark ? (small ? '#a2958f' : '#14201e') : '#2c423d';
  ctx.lineWidth = small ? 1.5 : 2;
  for (let i = -many; i <= many; i++) {
    const k = Math.abs(i);
    const px = x - k * 19 * size;
    const py = y + (i * 9 + k * 1.5) * size;
    const f = Math.sin(t * 5 + i * 0.8) * 4 * size;
    ctx.globalAlpha = calm(box, px, py, 14);
    ctx.beginPath();
    ctx.moveTo(px - 8 * size, py - 2 * size - f);
    ctx.quadraticCurveTo(px - 3 * size, py - 3 * size, px, py);
    ctx.quadraticCurveTo(px + 3 * size, py - 3 * size, px + 8 * size, py - 2 * size - f);
    ctx.stroke();
  }
}

export default { live: geese, crown: () => ['#ffb066', '#ff7a4a'] };
