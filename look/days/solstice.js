import { calm, loop, nearY } from '../kit.js';

// The longest day: a great low sun that never quite sets, behind whatever stands on the horizon, with its long light
// on the water or between the trees.

// A line of hills' height at x, as draw.js draws it.
function hill(s, y, amp, shift, x) {
  const q = x / s.w;
  return y - amp * (0.5 + 0.32 * Math.sin(q * 5 + shift) + 0.2 * Math.sin(q * 13 + shift * 3) + 0.1 * Math.sin(q * 31 + shift * 7));
}

// The top of the hills at x; the city's are too low to matter.
function skyline(s, x) {
  const { h, H, name } = s;
  return name === 'city' ? H : Math.min(H, hill(s, H - h * 0.03, h * 0.15, 1.4, x), hill(s, H - h * 0.005, h * 0.1, 3.9, x));
}

// The sun and its glow go into the still picture before the place, so that all of it stands in front of them.
function back(s) {
  const { ctx, w, H, dark, box } = s;
  const [x, y, R] = sun(s);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  for (let i = w + 8; i >= -8; i -= 8) ctx.lineTo(i, skyline(s, i));
  ctx.clip();
  // The glow round it, in faint rings that add up towards the middle.
  ctx.fillStyle = dark ? '#ffb268' : '#ffc46e';
  ctx.globalAlpha = (dark ? 0.026 : 0.034) * calm(box, x, y, R);
  for (let i = 1; i <= 16; i++) {
    ctx.beginPath();
    ctx.arc(x, y, R * (1 + i * 0.15), 0, 7);
    ctx.fill();
  }
  const disc = ctx.createLinearGradient(0, y - R, 0, y + R);
  disc.addColorStop(0, dark ? '#ffe2a6' : '#fff6da');
  disc.addColorStop(1, dark ? '#ff9461' : '#ffb166');
  ctx.globalAlpha = 1;
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, 7);
  ctx.fill();
  ctx.restore();
}

// Where the sun is: [x, y, R].
function sun(s) {
  const { w, h, small, name } = s;
  const x = w * (name === 'city' ? 0.5 : small ? 0.3 : 0.53);
  const R = small ? 46 : h * 0.1;
  return [x, skyline(s, x) - R * (name === 'city' ? (small ? 1.2 : 0.85) : 0.42), R];
}

// Its long light, which alone moves.
function live(s) {
  const { ctx, h, t, H, dark, name, small } = s;
  const [x, , R] = sun(s);
  const colour = dark ? '#ffc482' : '#fff3cf';
  ctx.fillStyle = colour;
  const water = name === 'city' || name === 'harbor';
  if (water) {
    // The glitter, narrow and dense far off, wide and broken near.
    const from = H + h * 0.015;
    const to = nearY(s, x) - 5;
    for (let i = 0; i < 46; i++) {
      const q = (i + 0.5) / 46;
      const yy = from + (to - from) * q ** 1.25;
      const wide = R * (0.75 + q * 1.1);
      for (let k = 0; k < 2; k++) {
        const a = loop(i * 0.618 + k * 0.5 + Math.sin(i * 7.3 + k) * 0.2, 1) - 0.5;
        const long = (5 + q * 26) * (0.5 + loop(i * 0.37 + k * 0.3, 1));
        const shine = 0.5 + 0.5 * Math.sin(t * (0.6 + loop(i * 0.29, 1)) + i * 2.4 + k * 3);
        ctx.globalAlpha = (0.25 + 0.6 * shine) * (1 - q * 0.45) * (1 - Math.abs(a));
        ctx.fillRect(x + a * wide * 1.7 - long / 2, yy, long, 1.2 + q * 1.4);
      }
    }
  } else {
    // Long light lying on the ground between the shadows of the trees.
    const from = H + h * (small ? 0.06 : 0.085);
    for (let i = -3; i <= 3; i++) {
      const to = nearY(s, x + i * R * 2.4) + 2;
      const far = x + i * R * 0.75;
      const near = x + i * R * 2.6;
      ctx.globalAlpha = (dark ? 0.09 : 0.22) * (1 - Math.abs(i) * 0.17) * (1 + 0.08 * Math.sin(t * 0.5 + i));
      ctx.beginPath();
      ctx.moveTo(far - R * 0.14, from);
      ctx.lineTo(far + R * 0.14, from);
      ctx.lineTo(near + R * 0.55, to);
      ctx.lineTo(near - R * 0.55, to);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

export default {
  back,
  live,
  sky: [['#2c3550', '#8b5663', '#ffa964'], ['#b4d2de', '#f3dcc4', '#ffc783']],
  stars: 0,
  moon: false,
};
