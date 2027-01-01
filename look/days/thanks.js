// Thanksgiving: the geese go south.
import { calm, loop } from '../kit.js';

function geese({ ctx, w, h, t, dark, box }) {
  const x = loop(t * 20 + w * 0.62, w + 260) - 130;
  const y = h * (w < 760 ? 0.56 : 0.17) + Math.sin(t * 0.3) * 8;
  ctx.strokeStyle = dark ? '#14201e' : '#2c423d';
  ctx.lineWidth = 2;
  for (let i = -5; i <= 5; i++) {
    const k = Math.abs(i);
    const px = x - k * 19;
    const py = y + i * 9 + k * 1.5;
    const f = Math.sin(t * 5 + i * 0.8) * 4;
    ctx.globalAlpha = calm(box, px, py, 14);
    ctx.beginPath();
    ctx.moveTo(px - 8, py - 2 - f);
    ctx.quadraticCurveTo(px - 3, py - 3, px, py);
    ctx.quadraticCurveTo(px + 3, py - 3, px + 8, py - 2 - f);
    ctx.stroke();
  }
}

export default { live: geese, crown: () => ['#ffb066', '#ff7a4a'] };
