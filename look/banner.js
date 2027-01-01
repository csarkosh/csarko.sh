// The day's banner, a cloth between two poles on the near ground, or on a line below the words on a phone. It is
// painted once, and then drawn in narrow strips that the wind lifts.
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

function cloth([colour, letters, trim, cut, words], size, width, height, ratio, font, lang) {
  const canvas = document.createElement('canvas');
  const room = size * 0.5;
  canvas.width = Math.ceil(width * ratio);
  canvas.height = Math.ceil((height + room) * ratio);
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  const notch = cut === 'tail' ? size * 0.55 : 0;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(width, 0);
  if (notch) c.lineTo(width - notch, height / 2);
  for (let x = width; x >= 0; x--) c.lineTo(x, height + CUTS[cut](x, size, width));
  if (notch) c.lineTo(notch, height / 2);
  c.closePath();
  c.fillStyle = colour;
  c.fill();
  c.globalCompositeOperation = 'source-atop';
  const bands = trim === 'pride' ? PRIDE : [trim];
  const band = trim === 'pride' ? 2.4 : Math.max(1.5, size * 0.07);
  bands.forEach((shade, i) => {
    c.fillStyle = shade;
    const y = (trim === 'pride' ? 0 : size * 0.16) + i * band;
    c.fillRect(0, y, width, band);
    c.fillRect(0, height - y - band, width, band);
  });
  // Folds, darker and lighter, as the cloth hangs.
  for (let i = 0; i < 7; i++) {
    c.fillStyle = i % 2 ? '#ffffff' : '#000000';
    c.globalAlpha = 0.035;
    c.fillRect(width * (i * 0.15 + 0.02), 0, width * 0.06, height + room);
  }
  c.globalAlpha = 1;
  c.fillStyle = letters;
  c.font = `800 ${size}px ${font}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(words[lang] ?? words.en, width / 2, height * 0.53);
  return canvas;
}

// The smallest letters that can be read, on a phone and on a wide page.
const LEAST = [10, 16];

/** Hangs `greeting` into a scene: what the words' box becomes with it, and how it is drawn at `t`. `centred` says
 * that the words stand in the middle, where a page may have more below them. */
function make(greeting) {
  return (box, w, h, ratio, font, lang, centred) => {
    const small = w < 760;
    const words = greeting[4][lang] ?? greeting[4].en;
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = `800 100px ${font}`;
    const wide = probe.measureText(words).width / 100 + 2.2;
    const [x1, top, x2, bottom] = box ?? [w * 0.07, h, w * 0.5, small ? h * 0.4 : 0];
    // Where it may hang, the best place first: from, to, its upper edge, and whether on a line or between poles.
    const ground = (size) => h * 0.83 - size * 1.95;
    const above = [22, w - 22, (size) => top - size * 2.4, true];
    const left = Math.max(w * 0.03, x1 + 14);
    const places = small ? [[22, w - 22, () => bottom + 2, true], above]
      : centred ? [[w * 0.03, x1 - 30, ground], above]
        : [[left, Math.min(w * 0.97, Math.max(w * 0.42, left + 250, left + LEAST[1] * wide)), (size) => Math.max(bottom + 8, ground(size))], [x2 + 30, Math.min(w * 0.97, x2 + w * 0.36), ground]];
    let size;
    const found = places.find(([from, to, y, line]) => {
      size = Math.min(line ? 21 : Math.max(22, h * 0.05), (to - from) / wide);
      return size > LEAST[small ? 0 : 1] - 0.01 && y(size) >= 56 && y(size) + size * 2.5 <= h * 0.97;
    });
    if (!found) return { draw() {}, box };
    const line = found[3];
    const width = size * wide;
    const height = size * 1.95;
    const x0 = line ? (w - width) / 2 : found[0];
    const y0 = found[2](size);
    const floor = (x) => h * 0.975 - h * 0.022 * Math.sin(x / w * 4 + 1);
    const sheet = cloth(greeting, size, width, height, ratio, font, lang);
    const draw = (ctx, t, dark) => {
      const wave = (x) => Math.sin(Math.PI * x / width) * (size * 0.16 + size * 0.09 * Math.sin(t * 1.3 - x / size * 0.55));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = dark ? '#0e1715' : '#33483f';
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (line) {
        ctx.lineWidth = 1.5;
        ctx.moveTo(-4, y0 - 12);
        ctx.lineTo(x0 + 1, y0 + 1);
        ctx.moveTo(x0 + width - 1, y0 + 1);
        ctx.lineTo(w + 4, y0 - 12);
      } else {
        ctx.lineWidth = Math.max(4, size * 0.17);
        for (const x of [x0 - size * 0.3, x0 + width + size * 0.3]) {
          ctx.moveTo(x, y0 - size * 0.35);
          ctx.lineTo(x, floor(x));
        }
      }
      ctx.stroke();
      if (!line) {
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (const y of [y0 + 1, y0 + height - 1]) {
          ctx.moveTo(x0 - size * 0.3, y);
          ctx.lineTo(x0 + 1, y);
          ctx.moveTo(x0 + width - 1, y);
          ctx.lineTo(x0 + width + size * 0.3, y);
        }
        ctx.stroke();
      }
      const step = 3;
      for (let x = 0; x < width; x += step) {
        const part = Math.min(step + 0.6, width - x);
        ctx.drawImage(sheet, x * ratio, 0, part * ratio, sheet.height, x0 + x, y0 + wave(x), part, sheet.height / ratio);
      }
    };
    // What the day draws keeps clear of a banner on a line as it does of the words.
    return { draw, box: line && box ? [x1, Math.min(top, y0 - 12), x2, Math.max(bottom, y0 + height + size * 0.4)] : box };
  };
}

export default (id) => make(GREETINGS[id]);
