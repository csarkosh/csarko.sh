import { calm, loop, mix, nearY } from '../kit.js';

// Pride: six soft colours. The tower and its neighbours lit in them, a bow over the harbor, the screen's frame and
// beam, and lamps and a flag by the cabin.

const SIX = ['#f08a86', '#f6b076', '#f4da84', '#93d3a2', '#85b6ea', '#bb9ade'];

// Which colour a window of the city takes: by the column it stands in, or none.
function column(s, x) {
  const k = Math.floor((x - s.x0) / (s.W * (s.small ? 0.1 : 0.04)));
  return s.small || k % 2 ? SIX[loop(k >> (s.small ? 0 : 1), 6)] : 0;
}

function bow(s) {
  const { w, h, H, small, box } = s;
  const R = small ? w * 0.47 : Math.min(w * 0.23, w - (box ? box[2] : w * 0.5) - 50);
  // A phone's bow keeps its top under the words by sinking its middle under the water.
  const y = small ? Math.max(H, (box ? box[3] : h * 0.4) + 6 + R) : H;
  return [small ? w * 0.52 : w - R - w * 0.04, y, R, Math.max(3, R * 0.022)];
}

// The harbor's bow of light, behind the hill's town.
function back(s) {
  const { ctx, name, dark } = s;
  if (name !== 'harbor') return;
  const [x, y, R, wide] = bow(s);
  // Long words leave no room for it.
  if (R < 90) return;
  ctx.lineWidth = wide + 0.5;
  for (const [i, colour] of SIX.entries()) {
    ctx.strokeStyle = dark ? colour : mix(colour, '#6a5a9a', 0.12);
    ctx.globalAlpha = dark ? 0.34 : 0.55;
    ctx.beginPath();
    ctx.arc(x, y, R - i * wide, 3.1416, 6.2832);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function paint(s) {
  const { ctx, marks, name, h, H, dark } = s;
  if (name === 'city') {
    const [x, y, u] = marks.crown;
    const ground = y + 37 * u;
    // Six floodlit tiers down the top of the tower.
    for (const [i, colour] of SIX.entries()) {
      const top = 37 - i * 2.85;
      const k = top > 34.2 ? 1.5 : top > 29.2 ? 2.8 : 4;
      ctx.fillStyle = colour;
      ctx.globalAlpha = dark ? 0.82 : 0.9;
      ctx.fillRect(x - k * u, ground - top * u, k * u * 2, 2.6 * u);
    }
    ctx.globalAlpha = 1;
    for (const [a, b, k, n] of marks.win) {
      const colour = column(s, a);
      if (!colour || Math.abs(a - x) < 5 * u) continue;
      ctx.fillStyle = colour;
      ctx.fillRect(a - 0.5, b - 0.5, k + 1, n + 1);
    }
  }
  if (name === 'harbor') {
    marks.win.forEach(([a, b, k, n], i) => {
      ctx.fillStyle = SIX[i % 6];
      ctx.fillRect(a, b, k, n);
    });
  }
  if (name === 'drivein') {
    const [, , x, y, k, n] = marks.beam;
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 6; i++) {
      const d = 1.3 + (5 - i) * 2.5;
      ctx.strokeStyle = SIX[i];
      ctx.strokeRect(x - d, y - d, k + d * 2, n + d * 2);
    }
  }
}

// Where the cabin's lamps hang: spans from a post to one eave, along the eaves, and on to a second post.
function spans(s) {
  const [left, eave, , , right] = s.marks.houses[0];
  const k = right - left;
  const a = [left - k * 0.9, eave - k * 0.08];
  const b = [right + k * 0.6, eave - k * 0.05];
  return [[...a, left, eave - 3], [left, eave - 3, right, eave - 3], [right, eave - 3, ...b]];
}

// The posts the lamps hang from, and the pole of the flag.
function front(s) {
  const { ctx, name, h, obj } = s;
  if (name !== 'cabin') return;
  const lines = spans(s);
  ctx.fillStyle = obj;
  for (const [x, y] of [lines[0], lines[2].slice(2)]) ctx.fillRect(x - 2, y - 4, 4, nearY(s, x) - y + 8);
  const [x, y] = pole(s);
  ctx.fillRect(x - 2, y, 4, nearY(s, x) - y + 4);
  ctx.beginPath();
  ctx.arc(x, y - 1, 3.5, 0, 7);
  ctx.fill();
}

// The top of the flag's pole.
function pole(s) {
  const x = s.small ? s.w * 0.2 : s.x0 + s.W * 0.13;
  return [x, nearY(s, x) - (s.small ? 172 : s.h * 0.23)];
}

// Wavy dashes of one colour on the water, under what shines there.
function shine({ ctx, h, t, dark }, x, wide, from, to, colour, alpha) {
  ctx.fillStyle = dark ? colour : mix(colour, '#ffffff', 0.15);
  for (let y = from, i = 0; y < to; y += 4.5, i++) {
    const q = (y - from) / (to - from);
    const k = wide * (0.75 + 0.35 * Math.sin(i * 2.7 + x));
    ctx.globalAlpha = alpha * (1 - q * 0.75);
    ctx.fillRect(x - k / 2 + Math.sin(t * 0.8 + i * 1.3 + x) * (1 + q * 4), y, k, 1.8);
  }
}

// Cuts out of what is drawn next whatever stands in front of the water.
function before(s) {
  const { ctx, w, h, marks, name, small } = s;
  const out = (shapes) => {
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    for (const points of shapes) {
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    }
    ctx.clip('evenodd');
  };
  const block = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]];
  if (name === 'city') {
    // The water tank: roof and barrel, the deck, the legs.
    const [x, y, u] = marks.tank;
    const at = (list) => list.map(([a, b]) => [x + a * u, y + b * u]);
    const legs = [-4.6, -1.6, 1.6, 4.6].map((k) => block(x + k * u - 2, y - 14 * u, x + k * u + 2, y + u));
    out([at([[-6.2, -26.8], [0, -32.5], [6.2, -26.8], [5.4, -26.8], [5.4, -15], [-5.4, -15], [-5.4, -26.8]]), block(x - 6 * u, y - 15 * u, x + 6 * u, y - 14 * u), ...legs]);
  }
  if (name === 'harbor') {
    // The near firs, one cut each, as their boughs cross.
    const tall = small ? Math.min(h, 600) : h;
    for (const [q, size] of small ? [[0.02, 0.3], [0.96, 0.34], [0.86, 0.2]] : [[0.965, 0.52], [0.905, 0.34], [0.995, 0.4], [0.86, 0.22], [0.015, 0.2], [0.05, 0.13]]) {
      const x = w * q;
      const y = nearY(s, x) + 4;
      const k = size * tall;
      out([[[x, y - k - 2], [x + k * 0.25 + 1, y + 2], [x - k * 0.25 - 1, y + 2]]]);
    }
  }
}

function live(s, marks) {
  const { ctx, w, h, t, H, name, dark, box, small } = s;
  ctx.save();
  before({ ...s, marks });
  if (name === 'city') {
    const [x, , u] = marks.crown;
    const from = H + 3;
    const deep = nearY(s, x) - 8 - from;
    for (const [i, colour] of SIX.entries()) shine(s, x, 8 * u, from + deep * i / 6, from + deep * (i + 1) / 6, colour, 1);
    const wide = s.W * (small ? 0.1 : 0.04);
    for (let k = 0; s.x0 + k * wide < w; k++) {
      const a = s.x0 + (k + 0.5) * wide;
      const colour = column(s, a);
      if (colour && Math.abs(a - x) > 6 * u && Math.abs(a - marks.street[0]) > wide) shine(s, a, wide * 0.6, from + 2, from + deep * 0.6, colour, 0.75);
    }
  }
  if (name === 'harbor') {
    const [x, , R, wide] = bow(s);
    const from = H + h * 0.07;
    // The bow again in the water, as bands; a phone's is too fine for that.
    for (const [i, colour] of small || R < 90 ? [] : SIX.entries()) {
      for (const d of [-1, 1]) shine(s, x + d * (R - i * wide), wide * 1.2, from, from + h * 0.08, colour, 0.38);
    }
    for (const [i, [a, b, k]] of marks.win.entries()) {
      if (b > H - h * 0.12) shine(s, a + k / 2, k + 2, H + h * 0.02, H + h * 0.11, SIX[i % 6], 0.8);
    }
  }
  if (name === 'drivein') {
    const [px, py, x, y, k, n] = marks.beam;
    for (const [i, colour] of SIX.entries()) {
      ctx.fillStyle = colour;
      ctx.globalAlpha = (dark ? 0.26 : 0.42) * (1 + 0.08 * Math.sin(t * 0.7 + i));
      ctx.beginPath();
      ctx.moveTo(px - 3 + i, py - h * 0.022);
      ctx.lineTo(x + k * i / 6, y + n);
      ctx.lineTo(x + k * (i + 1) / 6, y + n);
      ctx.lineTo(px - 2 + i, py - h * 0.022);
      ctx.fill();
      // And across the picture itself.
      ctx.globalAlpha = 0.2;
      ctx.fillRect(x + k * i / 6, y, k / 6 + 0.5, n);
    }
  }
  if (name === 'cabin') {
    let i = 0;
    for (const [x1, y1, x2, y2] of spans(s)) {
      const sag = y1 === y2 ? 6 : Math.abs(x2 - x1) * 0.12 + 3;
      const at = (q) => [x1 + (x2 - x1) * q, y1 + (y2 - y1) * q + sag * 4 * q * (1 - q)];
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = s.obj;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let q = 0; q <= 1.001; q += 0.1) ctx.lineTo(...at(q));
      ctx.stroke();
      const count = Math.max(5, Math.round((x2 - x1) / 18));
      for (let j = 0; j < count; j++, i++) {
        const [x, y] = at((j + 0.5) / count);
        const b = 0.85 + 0.15 * Math.sin(t * 1.1 + i * 2.1);
        ctx.fillStyle = SIX[i % 6];
        for (const [r, alpha] of [[9, 0.2], [3.4, 1]]) {
          ctx.globalAlpha = alpha * b * calm(box, x, y, r);
          ctx.beginPath();
          ctx.ellipse(x, y + 5, r, r * 1.2, 0, 0, 7);
          ctx.fill();
        }
      }
    }
    const [x, y] = pole(s);
    const long = small ? 56 : h * 0.115;
    // The flag in the breeze, six bands.
    const wave = (q) => Math.sin(q * 5 - t * 1.6) * 4 * q + q * q * 5;
    for (const [j, colour] of SIX.entries()) {
      ctx.globalAlpha = calm(box, x + long / 2, y, long / 2);
      ctx.fillStyle = mix(colour, s.obj, dark ? 0.12 : 0);
      ctx.beginPath();
      for (let q = 0; q <= 1.001; q += 0.2) ctx.lineTo(x + 2 + q * long, y + 2 + j * long * 0.105 + wave(q));
      for (let q = 1; q >= -0.001; q -= 0.2) ctx.lineTo(x + 2 + q * long, y + 2.6 + (j + 1) * long * 0.105 + wave(q));
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

export default { back, paint, front, live, crown: () => ['#f08a86', '#f6b076'] };
