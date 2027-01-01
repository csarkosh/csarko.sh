// Hanukkah: a hanukkiah in a lit window, with as many candles as the night says.
import { calm, mix, poly } from '../kit.js';

// The holders the candles take, night by night: from the right.
const ORDER = [4, 3, 2, 1, -1, -2, -3, -4];

// A lit window and the hanukkiah in it. Returns where its flames stand, as [x, y, size].
function window_(s, cx, bottom, width, height) {
  const { ctx, dark } = s;
  const x = cx - width / 2;
  const y = bottom - height;
  ctx.fillStyle = dark ? '#caa877' : '#f3e7ce';
  ctx.fillRect(x - 4, y - 4, width + 8, height + 8);
  const g = ctx.createLinearGradient(cx, bottom, cx, y);
  g.addColorStop(0, '#6d4a3c');
  g.addColorStop(1, '#231d2e');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, width, height);
  // Curtains drawn to the sides.
  ctx.fillStyle = '#2f4a78';
  for (const side of [-1, 1]) {
    const e = cx + side * width / 2;
    ctx.beginPath();
    ctx.moveTo(e, y);
    ctx.lineTo(e - side * width * 0.16, y);
    ctx.quadraticCurveTo(e - side * width * 0.03, y + height * 0.35, e - side * width * 0.05, y + height * 0.6);
    ctx.lineTo(e, bottom);
    ctx.fill();
  }
  ctx.fillStyle = dark ? '#e0c596' : '#fff6e2';
  ctx.fillRect(x - 8, bottom + 3, width + 16, 5);
  if (s.m.snow) {
    ctx.fillStyle = s.snowColour;
    ctx.fillRect(x - 8, bottom + 7, width + 16, 2.5);
    ctx.fillRect(x - 5, y - 7, width + 10, 3.5);
  }
  const step = Math.min(width * 0.9 / 9, (height - 4) / 6.5);
  const foot = bottom - 2;
  const cups = foot - step * 2.75;
  ctx.strokeStyle = '#e9c46c';
  ctx.lineWidth = Math.max(1.4, step * 0.2);
  ctx.beginPath();
  for (let i = 1; i <= 4; i++) {
    ctx.moveTo(cx + i * step, cups);
    ctx.ellipse(cx, cups, i * step, i * step * 0.56, 0, 0, Math.PI);
  }
  ctx.moveTo(cx, cups - step * 1.3);
  ctx.lineTo(cx, foot);
  ctx.stroke();
  ctx.fillStyle = '#e9c46c';
  poly(s, '#e9c46c', [[cx - step * 1.6, foot + 1], [cx - step * 0.5, foot - step * 0.5], [cx + step * 0.5, foot - step * 0.5], [cx + step * 1.6, foot + 1]]);
  const lit_ = ORDER.slice(0, s.m.more);
  const flames = [];
  for (let i = -4; i <= 4; i++) {
    const px = cx + i * step;
    const top = i ? cups : cups - step * 1.3;
    ctx.fillStyle = '#f2d88f';
    ctx.fillRect(px - step * 0.33, top - step * 0.22, step * 0.66, step * 0.32);
    if (i && !lit_.includes(i)) continue;
    const tall = step * 1.75;
    ctx.fillStyle = (i + 4) % 2 ? '#e8eef7' : '#8db8f4';
    ctx.fillRect(px - step * 0.19, top - tall, step * 0.38, tall - step * 0.2);
    flames.push([px, top - tall - 1, step]);
  }
  return flames;
}

// A house front with its roof, for the window to be in.
function front(s, x, foot, width, wall, roof) {
  const colour = s.L(s.dark ? 0.88 : 0.96);
  poly(s, colour, [[x, foot], [x, foot - wall], [x - 7, foot - wall], [x + width / 2, foot - wall - roof], [x + width + 7, foot - wall], [x + width, foot - wall], [x + width, foot]]);
  if (s.m.snow) {
    poly(s, s.snowColour, [[x - 9, foot - wall + 1], [x + width / 2, foot - wall - roof - 3], [x + width + 9, foot - wall + 1], [x + width / 2, foot - wall - roof + 2]]);
  }
}

function paint(s) {
  const { w, h, H, x0, W, small, marks } = s;
  let flames;
  if (s.name === 'city') {
    const width = small ? 164 : 210;
    const x = small ? w * 0.09 : x0 + W * 0.27;
    const tall = small ? 124 : 152;
    // A brownstone on the waterfront.
    const colour = mix(s.L(0.9), '#6b3a30', 0.25);
    poly(s, colour, [[x, H + 2], [x, H - tall], [x + width, H - tall], [x + width, H + 2]]);
    poly(s, s.L(0.94), [[x - 6, H - tall], [x - 6, H - tall - 8], [x + width + 6, H - tall - 8], [x + width + 6, H - tall]]);
    if (s.m.snow) {
      poly(s, s.snowColour, [[x - 6, H - tall - 8], [x - 2, H - tall - 11], [x + width + 2, H - tall - 11], [x + width + 6, H - tall - 8]]);
    }
    flames = window_(s, x + width / 2, H - 15, width - 38, tall - 32);
  } else if (s.name === 'harbor') {
    const width = small ? 160 : 206;
    const x = small ? w * 0.48 : x0 + W * 0.58;
    const foot = H + h * 0.03;
    const wall = small ? 100 : 124;
    front(s, x, foot, width, wall, width * 0.25);
    // No string of lights across the window.
    marks.string = marks.string.filter((span) => span[2] < x - 8);
    flames = window_(s, x + width / 2, foot - 13, width - 36, wall - 18);
  } else if (s.name === 'drivein') {
    const [, , x, y, width, height] = marks.beam;
    ctxFill(s, '#1d2a48', x, y, width, height);
    flames = window_(s, x + width / 2, y + height - 10, width * (small ? 0.72 : 0.6), height - 18);
  } else {
    const q = marks.houses[0];
    const bw = q[4] - q[0];
    const foot = H + h * 0.11;
    const width = Math.max(78, bw * 0.66);
    flames = window_(s, q[0] + bw / 2, foot - 9, width, Math.max(58, foot - q[1] + 6));
    // The lights move up to the gable, clear of the window.
    marks.string.length = 0;
    marks.string.push([q[0], q[1] - 2, q[2], q[3] + 2], [q[2], q[3] + 2, q[4], q[1] - 2]);
  }
  marks.flames = flames;
}

function ctxFill({ ctx }, colour, x, y, width, height) {
  ctx.fillStyle = colour;
  ctx.fillRect(x, y, width, height);
}

function live({ ctx, t, box }, marks) {
  marks.flames.forEach(([x, y, step], i) => {
    const sway = (Math.sin(t * 2.3 + i * 1.9) + Math.sin(t * 3.7 + i)) * step * 0.04;
    const tall = step * (0.98 + 0.08 * Math.sin(t * 2.9 + i * 2.7));
    const a = calm(box, x, y, step);
    for (const [size, alpha] of [[1.15, 0.08], [0.72, 0.13]]) {
      ctx.globalAlpha = a * alpha;
      ctx.fillStyle = '#ffcf6e';
      ctx.beginPath();
      ctx.arc(x, y - tall * 0.4, step * size, 0, 7);
      ctx.fill();
    }
    for (const [k, colour] of [[1, '#ffb447'], [0.55, '#fff3c4']]) {
      ctx.globalAlpha = a;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x - step * 0.4 * k, y - tall * 0.05, x - step * 0.3 * k, y - tall * 0.5 * k, x + sway * k, y - tall * k);
      ctx.bezierCurveTo(x + step * 0.3 * k, y - tall * 0.5 * k, x + step * 0.4 * k, y - tall * 0.05, x, y);
      ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
}

export default { paint, live, lights: ['#8db8f4', '#f6efe4', '#ffd27a'], crown: () => ['#8db8f4', '#f6efe4'] };
