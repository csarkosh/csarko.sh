// The still picture: its colours, its chance, and what the places share. A place says where its horizon is and
// paints its middle and what stands in front; `paint` does the rest and hands back where the moving things go.
// The order of the draws from `r` is the order of the mock-up's, so that every day's picture is the same one.

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const mix = (a, b, t) => {
  const to = rgb(b);
  return '#' + rgb(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
export const rng = (seed) => () => {
  seed = seed + 0x6D2B79F5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};

// From the top of the sky to the horizon: after sunset, and in the morning.
const SKY = {
  winter: [['#22343c', '#56646f', '#dba59a'], ['#c0d4dc', '#dae3e4', '#f7ddd0']],
  spring: [['#22383a', '#5f6b70', '#e6a3a4'], ['#c3dcd9', '#e2e7de', '#f9d6d3']],
  summer: [['#1d3740', '#5f6a6b', '#efa97a'], ['#b7dadf', '#dce8dc', '#fcdcb6']],
  fall: [['#283439', '#6b5d59', '#e08e60'], ['#cddad6', '#e9e0d0', '#f7cba6']],
  ween: [['#252b30', '#5c4242', '#dd6f43'], ['#c5cdc9', '#e3d3c4', '#f1b48f']],
  night: [['#13232b', '#27404b', '#6e7780'], ['#b4ccd6', '#cfdde0', '#eadcd8']],
};
export const RED = '#ff5c4a';

// `box` is [left, top, right, bottom] around the words; what drifts fades behind them.
export const calm = (box, x, y, reach = 0) =>
  box ? Math.max(0.1, Math.min(1, 1 - (Math.min(x - box[0], box[2] - x, y - box[1], box[3] - y) + reach) / 24)) : 1;

export function poly(s, colour, points) {
  const { ctx } = s;
  ctx.fillStyle = colour;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

/** A line of hills. Returns its height at any x. */
export function ridge(s, y, amp, shift, colour) {
  const { w, h, r } = s;
  const points = [[0, h]];
  for (let x = 0; x <= w + 8; x += 8) {
    const wave = 0.5 + 0.32 * Math.sin(x / w * 5 + shift) + 0.2 * Math.sin(x / w * 13 + shift * 3) + 0.1 * Math.sin(x / w * 31 + shift * 7);
    points.push([x, y - amp * wave]);
    // Unused, but the mock-up draws here and later draws must fall as they did.
    r();
  }
  points.push([w, h]);
  poly(s, colour, points);
  return (x) => points[Math.min(points.length - 2, Math.max(1, Math.round(x / 8) + 1))][1];
}

export function fir(s, x, y, size, colour, snow = s.m.snow) {
  const { ctx, h } = s;
  const tiers = 5;
  const down = (i) => size * (i / tiers) ** 0.92;
  const half = (i) => size * 0.23 * (i / tiers) + size * 0.02;
  const points = [[x, y - size]];
  for (let i = 1; i <= tiers; i++) {
    points.push([x + half(i), y - size + down(i)], [x + half(i) * 0.52, y - size + down(i) - size * 0.012]);
  }
  points.push([x + size * 0.025, y], [x + size * 0.025, y + size * 0.05], [x - size * 0.025, y + size * 0.05], [x - size * 0.025, y]);
  for (let i = tiers; i >= 1; i--) {
    points.push([x - half(i) * 0.52, y - size + down(i) - size * 0.012], [x - half(i), y - size + down(i)]);
  }
  poly(s, colour, points);
  if (snow) {
    ctx.globalAlpha = (s.dark ? 0.34 : 0.6) * (size > h * 0.15 ? 0.55 : 1);
    for (let i = 1; i <= tiers; i++) {
      const q = y - size + down(i);
      const k = half(i);
      poly(s, s.snowColour, [[x - k, q], [x - k * 0.25, q - size * 0.1], [x + k * 0.1, q - size * 0.075], [x - k * 0.1, q - size * 0.035], [x - k * 0.45, q - size * 0.03]]);
    }
    ctx.globalAlpha = 1;
  }
  if (size > h * 0.07) s.marks.tree.push([x, y - size * 0.45, size]);
}

/** `count` firs spread from `from` to `to`, standing on `yOf`. */
export function firRow(s, count, from, to, yOf, size, colour) {
  const { h, m, r } = s;
  for (let i = 0; i < count; i++) {
    const x = from + (to - from) * (i + r()) / count;
    const y = yOf(x) + 3;
    const own = size * (0.6 + r() * 0.7);
    const turned = m.base === 'fall' && r() < 0.45;
    fir(s, x, y, own, turned ? mix(colour, '#c9602f', 0.45) : colour, m.snow && size > h * 0.05);
  }
}

/** A lit window. On Friday the 13th all are dark, and at the end `paint` lights the first of `marks.win`, red. */
export function lit(s, x, y, width, height, colour) {
  const { ctx, marks } = s;
  const friday = s.m.id === 'friday';
  ctx.fillStyle = friday ? s.L(0.9) : colour;
  ctx.fillRect(x, y, width, height);
  if (!friday || !marks.win.length) marks.win.push([x, y, width, height, friday ? RED : colour]);
}

/** Returns [left, eaves, ridge x, ridge y, right]. */
export function house(s, x, y, width, height, colour, windows = 2) {
  const { ctx, m, r } = s;
  poly(s, colour, [[x, y], [x, y - height], [x + width / 2, y - height - width * 0.42], [x + width, y - height], [x + width, y]]);
  poly(s, colour, [[x + width * 0.7, y - height], [x + width * 0.7, y - height - width * 0.46], [x + width * 0.82, y - height - width * 0.46], [x + width * 0.82, y - height]]);
  s.marks.smoke.push([x + width * 0.76, y - height - width * 0.48]);
  if (m.snow) {
    ctx.strokeStyle = s.snowColour;
    ctx.globalAlpha = s.dark ? 0.75 : 1;
    ctx.lineWidth = Math.max(1.5, width * 0.05);
    ctx.beginPath();
    ctx.moveTo(x - width * 0.05, y - height + 1);
    ctx.lineTo(x + width / 2, y - height - width * 0.43);
    ctx.lineTo(x + width * 1.05, y - height + 1);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (let i = 0; i < windows; i++) {
    // On Friday the 13th none is missing, so that there is one to burn.
    if (r() < 0.78 || m.id === 'friday') lit(s, x + width * (0.2 + i * 0.6 / windows + 0.02), y - height * 0.72, width * 0.17, height * 0.3, r() < 0.4 ? RED : s.warm);
  }
  return [x, y - height, x + width / 2, y - height - width * 0.42, x + width];
}

/** The top of the near ground. */
export const nearY = (s, x) => s.h * 0.965 - s.h * 0.022 * Math.sin(x / s.w * 4 + 1) - s.h * 0.01 * Math.sin(x / s.w * 11);

/** What trees are measured by: a phone's scene may be far taller than what is seen of it below the words. */
export const tall = (s) => (s.small ? Math.min(s.h, 600) : s.h);

/** The firs at both edges, in front of everything. */
export function frontFirs(s) {
  const at = s.small ? [[0.02, 0.3], [0.96, 0.34], [0.86, 0.2]] : [[0.965, 0.52], [0.905, 0.34], [0.995, 0.4], [0.86, 0.22], [0.015, 0.2], [0.05, 0.13]];
  for (const [x, size] of at) fir(s, s.w * x, nearY(s, s.w * x) + 4, tall(s) * size, s.obj);
}

function sky(s, place, box) {
  const { ctx, w, h, H, m, dark, r, small, top, middle, hor } = s;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(small ? 0.8 : place.skyMiddle, middle);
  g.addColorStop(1, hor);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const stars = m.day?.stars ?? (m.base === 'night' ? 130 : 46);
  if (dark && stars) {
    ctx.fillStyle = '#fff';
    for (let i = 0; i < stars; i++) {
      const glow = 0.15 + r() * 0.5;
      const size = r() < 0.15 ? 2 : 1.2;
      const x = r() * w;
      const y = r() ** 1.6 * H * 0.6;
      ctx.globalAlpha = glow * (calm(box, x, y) < 1 ? 0 : 1);
      ctx.fillRect(x, y, size, size);
    }
    ctx.globalAlpha = 1;
  }
  if (m.day?.moon === false) return;
  // The moon after sunset, the pale sun in the morning.
  let [x, y, R] = small ? [w * 0.82, place.moonY, 17] : [w * 0.57, h * 0.24, h * 0.034];
  // Beside the words, never behind them, or not at all.
  if (!small && calm(box, x, y, R) < 1) {
    x = box[2] + R + 26;
    if (x + R > w) return;
  }
  s.marks.moon = [x, y, R];
  ctx.fillStyle = mix(hor, '#ffffff', dark ? 0.72 : 0.55);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.45);
  ctx.beginPath();
  if (dark) {
    ctx.arc(0, 0, R, Math.PI / 2, -Math.PI / 2);
    ctx.ellipse(0, 0, R * 0.45, R, 0, -Math.PI / 2, Math.PI / 2, true);
  } else {
    ctx.arc(0, 0, R, 0, 7);
  }
  ctx.fill();
  ctx.restore();
}

// For the places by the water: `from` is where it starts below the horizon, `reflects` the share of windows it
// mirrors, and `after` draws what stands on it.
export function openWater(s, { from, reflects, after }) {
  const { ctx, w, h, H, m, dark, r, top, hor, obj } = s;
  const g = ctx.createLinearGradient(0, H, 0, h * 0.97);
  const tint = m.day?.tint;
  const wet = dark ? hor : mix(hor, mix(top, '#6f9fa3', 0.45), 0.72);
  const q = (t) => (tint ? mix(s.L(t), tint, 0.55) : mix(wet, obj, t));
  g.addColorStop(0, q(dark ? 0.28 : 0.2));
  g.addColorStop(1, q(dark ? 0.86 : 0.5));
  const y0 = H + h * from;
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, w, h - y0);
  ctx.fillStyle = q(0.1);
  for (let i = 0; i < 70; i++) {
    const y = y0 + (h * 0.94 - y0) * r() ** 1.3;
    ctx.globalAlpha = 0.28 * (1 - (y - y0) / (h - y0));
    ctx.fillRect(r() * w, y, 20 + r() * 90, 1.3);
  }
  ctx.globalAlpha = 1;
  for (const [x, y, width, , colour] of s.marks.win) {
    if (y > H - h * 0.12 && r() < reflects) {
      ctx.fillStyle = colour;
      for (let i = 0; i < 6; i++) {
        ctx.globalAlpha = 0.3 - i * 0.045;
        ctx.fillRect(x - 1 + (i % 2) * 2, y0 + 5 + i * h * 0.013, width + 1, 2);
      }
    }
  }
  ctx.globalAlpha = 1;
  after?.(s);
}

// `doorway` keeps the trees from in front of the cabin.
function cherries(s, place) {
  const { ctx, w, h, H, r, small, x0, W, obj } = s;
  const count = small ? 6 : 11;
  for (let i = 0; i < count; i++) {
    const x = x0 + W * (i + 0.3 + r() * 0.4) / count;
    if (place.doorway && x > (small ? w * 0.3 : x0 + W * 0.36) && x < (small ? w * 0.8 : x0 + W * 0.68)) continue;
    const y = H + h * (place.water ? 0.012 : 0.1);
    const size = h * (0.03 + r() * 0.02);
    ctx.fillStyle = s.L(0.8);
    ctx.fillRect(x - 1.5, y - size, 3, size);
    for (let k = 0; k < 9; k++) {
      ctx.fillStyle = mix('#f3a9bb', k % 3 ? '#ffd9e0' : obj, k % 3 ? 0.3 : 0.2);
      ctx.beginPath();
      const bx = x + (r() - 0.5) * size * 1.7;
      const by = y - size * (1 + r() * 0.7);
      ctx.arc(bx, by, size * (0.3 + r() * 0.2), 0, 7);
      ctx.fill();
    }
  }
}

// The near ground is the page's own colour, so the page grows out of the picture.
function nearGround(s) {
  const { w, h } = s;
  const points = [[0, h + 1]];
  for (let x = 0; x <= w + 8; x += 8) points.push([x, nearY(s, x)]);
  points.push([w, h + 1]);
  poly(s, s.ground, points);
}

function snowLine(s) {
  const { ctx, w } = s;
  ctx.globalAlpha = s.dark ? 0.16 : 0.85;
  ctx.strokeStyle = s.snowColour;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, nearY(s, x));
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Paints `place` on the day `m` and returns the marks for `live`. `ground` is the page's colour, as #rrggbb. */
export function paint(place, ctx, w, h, m, dark, ground, box) {
  const small = w < 760;
  // How tall things are built: a tall phone screen does not stretch them.
  const U = small ? Math.min(h, 560) : h;
  const H = small ? h - U * place.horizon[0] : h * place.horizon[1];
  const x0 = small ? 0 : w * 0.4;
  const { day } = m;
  const [top, middle, hor] = (day?.sky ?? SKY[m.base])[dark ? 0 : 1];
  const obj = dark ? ground : '#2b5349';
  const s = {
    ctx, w, h, m, dark, ground, small, U, H, x0, box, state: m.state, name: place.name, W: w - x0, top, middle, hor, obj,
    r: rng(place.seed),
    L: (t) => mix(hor, obj, dark ? t : t * 0.82),
    snowColour: dark ? '#dfe8ea' : '#ffffff',
    warm: day?.warm ?? '#ffd9a0',
    marks: { win: [], string: [], tree: [], smoke: [], spot: [w * 0.6, h * 0.8] },
  };
  // What moves finds here how the picture was laid out.
  s.marks.still = s;
  sky(s, place, box);
  const [far, next] = place.ridges;
  ridge(s, H - h * far[0], h * far[1], 1.4, s.L(0.2));
  ridge(s, H - h * next[0], h * next[1], 3.9, s.L(0.34));
  // A day paints behind the place, on it, and in front of everything; its greeting hangs in the place itself.
  day?.back?.(s);
  place.middle(s);
  place.water?.(s);
  if (m.under === 'spring') cherries(s, place);
  day?.paint?.(s);
  m.hang?.(s);
  nearGround(s);
  place.front(s);
  if (m.id === 'friday') {
    ctx.fillStyle = RED;
    // A canvas passes over the colour, the fifth.
    ctx.fillRect(...s.marks.win[0]);
  }
  if (m.snow) snowLine(s);
  day?.front?.(s);
  ctx.globalAlpha = 1;
  return s.marks;
}
