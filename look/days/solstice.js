import { calm, loop, nearY } from '../kit.js';

// The longest day: a great low sun that never quite sets. It rolls slowly along the horizon, behind whatever stands
// there, with its long light on the water or between the trees.

const PATHS = ['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'ellipse', 'rect', 'closePath'];

// The far hills' height at x.
function hill(s, y, amp, shift, x) {
  const q = x / s.w;
  return y - amp * (0.5 + 0.32 * Math.sin(q * 5 + shift) + 0.2 * Math.sin(q * 13 + shift * 3) + 0.1 * Math.sin(q * 31 + shift * 7));
}

// Keeps every shape that is filled above the horizon while the still picture is painted, for the sun to stand behind.
function back(s) {
  const real = s.ctx;
  const shapes = [];
  let path = [];
  s.state.shapes = shapes;
  s.state.real = real;
  s.ctx = new Proxy(real, {
    get: (to, key) => (typeof to[key] !== 'function' ? to[key] : (...a) => {
      if (key === 'beginPath') path = [];
      if (PATHS.includes(key)) path.push([key, a]);
      if (key === 'fill' && path.some(([k, p]) => (k === 'rect' ? p[1] : p[p.length - 1]) < s.H)) shapes.push(path.slice());
      if (key === 'fillRect' && a[1] < s.H && a[2] > 2 && a[3] < s.h * 0.6) shapes.push([['rect', a]]);
      return to[key](...a);
    }),
    set: (to, key, value) => {
      to[key] = value;
      return true;
    },
  });
}

function front(s) {
  s.ctx = s.state.real;
}

// Where the sun is now: [x, y, R].
function sun(s) {
  const { w, h, t, H, small, name } = s;
  const q = 0.5 - 0.5 * Math.cos(t * 0.025);
  const x = w * (small ? 0.3 + q * 0.4 : name === 'city' ? 0.43 + q * 0.18 : 0.5 + q * 0.16);
  const R = small ? 46 : h * 0.1;
  let y = H;
  if (name !== 'city') {
    const [far, next] = [[0.03, 0.15], [0.005, 0.1]];
    y = Math.min(hill(s, H - h * far[0], h * far[1], 1.4, x), hill(s, H - h * next[0], h * next[1], 3.9, x), H);
  }
  return [x, y - R * (name === 'city' ? (small ? 1.2 : 0.85) : 0.42), R];
}

function live(s) {
  const { ctx, w, h, t, H, dark, name, box, small } = s;
  const [x, y, R] = sun(s);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, H);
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
  // What stands before the sun is cut out of it, and the still picture shows there.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (const shape of s.state.shapes || []) {
    ctx.beginPath();
    for (const [key, a] of shape) ctx[key](...a);
    ctx.fill();
  }
  ctx.restore();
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
  front,
  live,
  sky: [['#2c3550', '#8b5663', '#ffa964'], ['#b4d2de', '#f3dcc4', '#ffc783']],
  stars: 0,
  moon: false,
};
