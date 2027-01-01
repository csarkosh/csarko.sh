// Halloween, and every Friday the 13th.
import { calm, loop } from '../kit.js';

const WITCH = '<path d="M8 26C15 18 16 6 27 0c-3 5 0 8 1 13l4 13Z" fill="#4b2c60"/><path d="m11 21 19 0 1 4H8Z" fill="#ff8a1f"/><ellipse cx="20" cy="27" rx="19" ry="4" fill="#4b2c60"/>';

// Pairs of eyes that open in some of the firs, and blink. The city has no firs.
function firEyes({ ctx, t }, trees) {
  for (const [i, tree] of trees.entries()) {
    if (i % 3) continue;
    const q = loop(t * 0.16 + i * 0.37, 1);
    if (q > 0.45) continue;
    const open = Math.min(1, q * 14, (0.45 - q) * 14) * (q > 0.2 && q < 0.213 ? 0 : 1);
    ctx.fillStyle = '#ffd27a';
    ctx.globalAlpha = open * 0.95;
    const e = Math.max(1.5, tree[2] * 0.013);
    ctx.beginPath();
    ctx.arc(tree[0] - e * 2.1, tree[1], e, 0, 7);
    ctx.arc(tree[0] + e * 2.1, tree[1], e, 0, 7);
    ctx.fill();
  }
}

function bats({ ctx, w, h, t, dark, many, box, flock }) {
  flock(Math.round(9 * many), (i, p, q, s) => {
    const from = w < 760 ? 0 : w * 0.42;
    const x = from + loop(p * w - t * (14 + s * 16), w - from + 80) - 40;
    const y = h * ((w < 760 ? 0.5 : 0.1) + q * (w < 760 ? 0.2 : 0.38)) + Math.sin(t * 0.9 + i) * 14;
    const k = 6 + s * 9;
    const f = Math.sin(t * 7 + i * 2) * k * 0.5;
    ctx.globalAlpha = Math.min(1, (x - from + 40) / 90) * calm(box, x, y, k * 1.5);
    ctx.fillStyle = dark ? '#0b0f10' : '#2c3a37';
    ctx.beginPath();
    ctx.moveTo(x, y + k * 0.3);
    ctx.quadraticCurveTo(x - k * 0.5, y - k * 0.1, x - k * 1.5, y - f);
    ctx.quadraticCurveTo(x - k * 0.8, y - k * 0.5 - f * 0.5, x - k * 0.2, y - k * 0.3);
    ctx.lineTo(x, y - k * 0.15);
    ctx.lineTo(x + k * 0.2, y - k * 0.3);
    ctx.quadraticCurveTo(x + k * 0.8, y - k * 0.5 - f * 0.5, x + k * 1.5, y - f);
    ctx.quadraticCurveTo(x + k * 0.5, y - k * 0.1, x, y + k * 0.3);
    ctx.fill();
  });
}

function fog({ ctx, w, h, t, dark }) {
  ctx.globalAlpha = 1;
  for (let i = 0; i < 4; i++) {
    const y = h * (0.79 + i * 0.042);
    const g = ctx.createLinearGradient(0, y - h * 0.035, 0, y + h * 0.035);
    const c = dark ? '205,190,180' : '255,255,255';
    g.addColorStop(0, `rgba(${c},0)`);
    g.addColorStop(0.5, `rgba(${c},${dark ? 0.13 : 0.4})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let x = 0; x <= w + 20; x += 20) ctx.lineTo(x, y - h * 0.03 * (0.6 + 0.4 * Math.sin(x / w * 7 + t * 0.16 * (i % 2 ? 1 : -1) + i * 2)));
    ctx.lineTo(w, y + h * 0.035);
    ctx.lineTo(0, y + h * 0.035);
    ctx.fill();
  }
}

// Friday the 13th: someone stands there until the pointer comes near.
function watcher({ ctx, h, dark }, marks, mouse) {
  const [x, y] = marks.spot;
  const s = h * 0.1;
  const near = mouse && Math.hypot(mouse[0] - x, mouse[1] - y + s / 2) < 170;
  marks.seen ??= 1;
  marks.seen += (!near - marks.seen) * 0.06;
  ctx.globalAlpha = marks.seen;
  ctx.fillStyle = dark ? '#0b1110' : '#1a2b27';
  ctx.beginPath();
  ctx.ellipse(x, y - s * 0.93, s * 0.058, s * 0.078, 0, 0, 7);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - s * 0.035, y - s * 0.88);
  ctx.quadraticCurveTo(x - s * 0.15, y - s * 0.82, x - s * 0.13, y - s * 0.3);
  ctx.lineTo(x - s * 0.08, y);
  ctx.lineTo(x + s * 0.08, y);
  ctx.lineTo(x + s * 0.13, y - s * 0.3);
  ctx.quadraticCurveTo(x + s * 0.15, y - s * 0.82, x + s * 0.035, y - s * 0.88);
  ctx.fill();
}

function live(s, marks, mouse) {
  if (s.id === 'halloween') {
    firEyes(s, marks.tree);
    bats(s);
  }
  fog(s);
  if (s.id === 'friday') watcher(s, marks, mouse);
}

export default { live, warm: '#ff9a3d', crown: () => ['#ff8a1f'], hat: (m) => (m.id === 'halloween' ? WITCH : undefined) };
