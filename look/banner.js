// The day's greeting, a cloth that belongs to the place: on a billboard over the roofs of the city, along the
// harbor's pier, under the drive-in's screen, between the trees at the cabin. It is part of the still picture, in
// the light of the picture, and keeps off the header's words.
import { GREETINGS } from './greetings.js';

const PRIDE = ['#e0605c', '#eb9a53', '#efd36b', '#69ae7c', '#5f8fce', '#9a74bd'];
// How far the cloth's lower edge hangs below its hem at `x`, for each cut.
const CUTS = {
  plain: () => 0,
  tail: () => 0,
  scallop: (x, size) => size * 0.34 * Math.abs(Math.sin(x / size * Math.PI)) ** 0.6,
  tatter: (x, size) => size * (0.16 + 0.15 * Math.sin(x * 0.11) + 0.13 * Math.sin(x * 0.37 + 2) + (x % 23 < 4 ? -0.2 : 0)),
  bite: (x, size, wide) => {
    const q = (x - wide * 0.9) / (size * 0.7);
    return q * q < 1 ? -size * (0.62 * Math.sqrt(1 - q * q) + 0.07 * Math.sin(x * 1.1)) : 0;
  },
};

// Where a place has room for it, and the other room it has where a day's own things stand in the first: the middle, the
// upper edge for letters of `size`, how wide it may be, and how far it sags.
const SPOTS = {
  city({ w, small, U, H, x0, W, box }, size, other, centred) {
    // Beside centred words there is a strip at the left, and what stands under them is as wide as they are.
    const strip = centred && box ? Math.min(w * 0.24, box[0] - 44) : w * 0.24;
    return [small ? w * 0.3 : centred ? Math.min(w * 0.15, strip / 2 + 14) : x0 + W * (other ? 0.12 : 0.25), other ? H - size * 0.5 : H - U * 0.13 - size * 2.3, small ? w * 0.6 : centred ? strip : W * 0.34, 0];
  },
  harbor({ w, h, small, H, marks }, size, other) {
    const [x, y, wide] = marks.pier;
    return [small ? w * (other ? 0.5 : 0.43) : x + wide / 2, other ? H - h * 0.21 : y + 3, small ? w * 0.6 : Math.max(wide - 8, 290), other ? size * 0.35 : 0];
  },
  drivein({ small, marks }, size, other, centred, long) {
    const [, , x, y, wide, high] = marks.beam;
    // Off the trees, which stand before the screen's right end on a page of middling width.
    const middle = small ? x + wide / 2 : Math.min(x + wide / 2, x + wide * 0.86 - size * long / 2);
    return [middle, y + high + size * (other ? -2.2 : 0.7), small ? wide * 0.98 : Math.max(wide * 0.98, 290), 0];
  },
  cabin({ w, h, small, x0, W, H }, size, other) {
    return [small ? w * (other ? 0.42 : 0.55) : x0 + W * 0.5, other ? Math.min(H + h * 0.14, h - size * 3) : H - h * 0.1 - size * 2, small ? w * 0.6 : W * 0.38, other ? 0 : size * 0.35];
  },
};

// What holds it there. The cloth is `wide` and `high`, and its upper left corner is at `x` and `y`.
const HOLDS = {
  city(s, x, y, wide, high, size, other) {
    const { ctx, H, U, m, L } = s;
    if (other) {
      posts(s, x, y, wide, high + U * 0.02);
      return;
    }
    const roof = y + size * 2.3;
    const from = x - size * 0.9;
    const width = wide + size * 1.8;
    ctx.fillStyle = L(0.62);
    ctx.fillRect(from, roof, width, H - roof + 2);
    ctx.fillStyle = s.warm;
    let chance = 7;
    for (let q = from + 6; q < from + width - 6; q += 6) {
      for (let p = roof + 9; p < H - 6; p += 8) {
        chance = chance * 16807 % 2147483647;
        if (m.id !== 'friday' && chance % 100 < (s.dark ? 17 : 10)) ctx.fillRect(q, p, 2, 3);
      }
    }
    ctx.fillStyle = L(0.8);
    for (let i = 0; i < 5; i++) ctx.fillRect(x + (wide - 2) * i / 4, y - 2, 2, roof - y + 2);
    ctx.fillRect(x - 3, y - 3, wide + 6, high + 6);
    if (m.snow) {
      ctx.fillStyle = s.snowColour;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(from, roof, width, 2);
      ctx.fillRect(x - 3, y - 5, wide + 6, 2);
      ctx.globalAlpha = 1;
    }
  },
  harbor(s, x, y, wide, high, size, other) {
    const { ctx, h, H, L } = s;
    if (other) {
      ctx.fillStyle = L(0.76);
      for (const q of [x - 2, x + wide]) ctx.fillRect(q, y - 3, 2, H - y);
    } else {
      posts(s, x, y, wide, h * 0.05);
    }
  },
  drivein({ ctx, L }, x, y, wide, high) {
    ctx.fillStyle = L(0.86);
    ctx.fillRect(x - 3, y - 3, wide + 6, high + 6);
  },
  cabin(s, x, y, wide, high, size, other) {
    const { ctx, w, h, small, x0, W, L, box } = s;
    if (other) {
      posts(s, x, y, wide, high + h * 0.02);
      return;
    }
    ctx.strokeStyle = L(0.9);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    // From the tree, or from beside the words where they reach past it.
    const tree = small ? w * 0.2 : x0 + W * 0.28;
    ctx.moveTo(Math.min(x - 9, box && x >= box[2] ? Math.max(tree, box[2]) : tree), y - size * 0.5);
    ctx.lineTo(x + 1, y + 1);
    ctx.moveTo(x + wide - 1, y + 1);
    ctx.lineTo(small ? w * 0.86 : Math.max(x + wide + 9, x0 + W * 0.72), y - size * 0.5);
    ctx.stroke();
  },
};

// A rail on two posts, `down` long.
function posts({ ctx, L }, x, y, wide, down) {
  ctx.fillStyle = L(0.86);
  ctx.fillRect(x - 4, y - 3, wide + 8, 4);
  for (const q of [x - 4, x + wide + 1]) ctx.fillRect(q, y, 3, down);
}

// The smallest letters that can be read, on a phone and on a wide page.
const LEAST = [9.5, 12];

/** Hangs `greeting` into the picture `s` while it is painted. */
function make([colour, letters, trim, cut, words, others = '']) {
  return (s) => {
    const { ctx, w, small, U, box, name } = s;
    const { fontFamily, textAlign } = getComputedStyle(ctx.canvas.closest('.scene').parentElement.querySelector('h1, h2') ?? ctx.canvas);
    const text = words[document.documentElement.lang.slice(0, 2)] ?? words.en;
    ctx.font = `800 100px ${fontFamily}`;
    const long = ctx.measureText(text).width / 100 + 1.7;
    // The other room on every page, or with a size after the place on phones or on wide pages alone.
    const other = others.split(' ').some((each) => [name, name + (small ? '-phone' : '-wide')].includes(each));
    // The first room that keeps off the words.
    const found = (name === 'city' ? [other, true] : [other]).map((second) => {
      const spot = (size) => SPOTS[name](s, size, second, textAlign === 'center', long);
      const size = Math.min(Math.max(small ? 12 : 14, U * 0.0235), spot(12)[2] / long);
      const [middle, y, , sag] = spot(size);
      const wide = size * long;
      const high = size * 1.75;
      let x = Math.max(6, middle - wide / 2);
      const meets = () => box && x < box[2] && x + wide > box[0] && y < box[3] && y + high > box[1];
      if (meets() && box[2] + 12 + wide < w * 0.97) x = box[2] + 12;
      return size >= LEAST[small ? 0 : 1] && !meets() && [size, x, y, wide, high, sag, second];
    }).find(Boolean);
    if (!found) return;
    const [size, x, y, wide, high, sag, second] = found;
    HOLDS[name](s, x, y, wide, high, size, second);
    ctx.save();
    ctx.translate(x, y);
    const notch = cut === 'tail' && name === 'cabin' ? size * 0.5 : 0;
    const hang = (q) => sag * 4 * q / wide * (1 - q / wide);
    ctx.beginPath();
    for (let q = 0; q <= wide; q++) ctx.lineTo(q, hang(q));
    if (notch) ctx.lineTo(wide - notch, high / 2);
    for (let q = wide; q >= 0; q--) ctx.lineTo(q, high + hang(q) + CUTS[cut](q, size, wide) * 0.7);
    if (notch) ctx.lineTo(notch, high / 2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, wide, high * 2);
    const bands = trim === 'pride' ? PRIDE : [trim];
    bands.forEach((shade, i) => {
      ctx.strokeStyle = shade;
      ctx.lineWidth = bands[1] ? 1.3 : 1.2;
      for (const top of [3 + i * 1.3, high - 3 - i * 1.3]) {
        ctx.beginPath();
        for (let q = 0; q <= wide + 4; q += 4) ctx.lineTo(q, top + hang(q));
        ctx.stroke();
      }
    });
    // The air between, and folds, darker and lighter.
    ctx.fillStyle = name === 'drivein' && !s.dark ? s.obj : s.L(0.5);
    ctx.globalAlpha = 0.3;
    ctx.fillRect(0, 0, wide, high * 2);
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = i % 2 ? '#ffffff' : '#000000';
      ctx.globalAlpha = 0.04;
      ctx.fillRect(wide * (i * 0.15 + 0.02), 0, wide * 0.06, high * 2);
    }
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = letters;
    ctx.font = `800 ${size}px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    // Each letter hangs as the cloth does.
    let q = size * 0.85;
    for (const letter of sag ? text : [text]) {
      const step = ctx.measureText(letter).width;
      ctx.fillText(letter, q, high * 0.54 + hang(q + step / 2) * (sag ? 1 : 0));
      q += step;
    }
    ctx.restore();
  };
}

export default (id) => make(GREETINGS[id]);
