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

/** Hangs `greeting` into a scene: what the words' box becomes with it, and how it is drawn at `t`. */
function make(greeting) {
  return (box, w, h, ratio, font, lang) => {
    const small = w < 760;
    const words = greeting[4][lang] ?? greeting[4].en;
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = `800 100px ${font}`;
    const wide = probe.measureText(words).width / 100 + 2.2;
    // Under words that stand on the left the cloth begins where they do; beside words in the middle it keeps clear.
    const middle = box && box[0] > w * 0.2;
    const left = small ? 22 : middle ? w * 0.03 : Math.max(w * 0.03, (box?.[0] ?? w * 0.07) + 14);
    const right = small ? w - 22 : middle ? box[0] - 30 : Math.max(w * 0.42, left + 250);
    const size = Math.min(small ? 21 : Math.max(22, h * 0.05), (right - left) / wide);
    const width = size * wide;
    const height = size * 1.95;
    const x0 = small ? (w - width) / 2 : left;
    const floor = (x) => h * 0.975 - h * 0.022 * Math.sin(x / w * 4 + 1);
    const y0 = small ? (box?.[3] ?? h * 0.4) + 2 : Math.max((box?.[3] ?? 0) + 8, h * 0.9 - height - h * 0.07);
    const sheet = cloth(greeting, size, width, height, ratio, font, lang);
    const draw = (ctx, t, dark) => {
      const wave = (x) => Math.sin(Math.PI * x / width) * (size * 0.16 + size * 0.09 * Math.sin(t * 1.3 - x / size * 0.55));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = dark ? '#0e1715' : '#33483f';
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (small) {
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
      if (!small) {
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
    // On a phone what the day draws under the words begins under the banner.
    return { draw, box: small && box ? [box[0], box[1], box[2], y0 + height + size * 0.4] : box };
  };
}

export default (id) => make(GREETINGS[id]);
