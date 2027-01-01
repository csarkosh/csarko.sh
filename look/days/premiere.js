// A release day: searchlights over the place, and a marquee that carries the name.
import { calm, loop, mix, nearY, poly } from '../kit.js';

// The front the marquee hangs on.
function theatre(s, x, foot, width, tall) {
  const colour = s.L(s.dark ? 0.88 : 0.95);
  poly(s, colour, [[x, foot], [x, foot - tall], [x + width * 0.2, foot - tall], [x + width * 0.28, foot - tall - 12], [x + width * 0.72, foot - tall - 12], [x + width * 0.8, foot - tall], [x + width, foot - tall], [x + width, foot]]);
  if (s.m.snow) {
    poly(s, s.snowColour, [[x, foot - tall - 3], [x + width * 0.2, foot - tall - 3], [x + width * 0.2, foot - tall], [x, foot - tall]]);
    poly(s, s.snowColour, [[x + width * 0.28, foot - tall - 15], [x + width * 0.72, foot - tall - 15], [x + width * 0.72, foot - tall - 12], [x + width * 0.28, foot - tall - 12]]);
    poly(s, s.snowColour, [[x + width * 0.8, foot - tall - 3], [x + width, foot - tall - 3], [x + width, foot - tall], [x + width * 0.8, foot - tall]]);
  }
}

// Its doors, lit, under the board.
function doors(s, cx, foot, height) {
  const { ctx } = s;
  for (let i = -2; i <= 2; i++) {
    ctx.fillStyle = s.warm;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(cx + i * 17 - 6, foot - height, 12, height - 2);
  }
  ctx.globalAlpha = 1;
}

// `lamps` are [x, y of the pivot, where the beam leans, how far it swings, pace].
function paint(s) {
  const { ctx, w, h, H, x0, W, small, marks } = s;
  const bw = small ? 188 : 250;
  const bh = small ? 58 : 74;
  let board;
  let lamps;
  if (s.name === 'city') {
    const x = small ? w * 0.08 : x0 + W * 0.28;
    const tall = small ? 116 : 142;
    theatre(s, x, H + 2, bw + 24, tall);
    board = [x + 12, H - tall + 9, bw, bh];
    doors(s, x + 12 + bw / 2, H, tall - bh - 20);
    const top = H - tall - 6;
    lamps = [[x + 18, top, 0.28, 0.34, 0.13], [x + bw + 8, top, -0.42, 0.34, 0.1], [w * 0.925, nearY(s, w * 0.925) - s.U * 0.325 - 9, 0.16, 0.36, 0.08]];
    if (small) lamps.pop();
  } else if (s.name === 'harbor') {
    const x = small ? w - bw - 30 : x0 + W * 0.56;
    const tall = small ? 112 : 138;
    const foot = H + h * 0.03;
    theatre(s, x, foot, bw + 24, tall);
    board = [x + 12, foot - tall + 9, bw, bh];
    doors(s, x + 12 + bw / 2, foot, tall - bh - 20);
    const top = foot - tall - 6;
    lamps = [[x + 18, top, 0.26, 0.34, 0.11], [x + bw + 8, top, -0.4, 0.34, 0.14], [small ? w * 0.13 : x0 + W * 0.18, H + h * 0.04, small ? 0.5 : 0.75, 0.25, 0.09]];
  } else if (s.name === 'drivein') {
    const [, , sx, sy, sw, sh] = marks.beam;
    ctx.fillStyle = '#1a2038';
    ctx.fillRect(sx, sy, sw, sh);
    board = [sx + sw * 0.07, sy + sh * 0.14, sw * 0.86, sh * 0.72];
    lamps = [[sx - (small ? 24 : 44), H + h * 0.075, 0.06, 0.34, 0.1], [sx + sw + (small ? 16 : 44), H + h * 0.075, -0.3, 0.34, 0.13], [sx + sw * 0.72, sy - 9, 0.22, 0.4, 0.08]];
  } else {
    const q = marks.houses[0];
    const width = small ? 146 : 220;
    const x = small ? 16 : q[0] - width - 22;
    const y = small ? H - 66 : H - h * 0.09;
    const foot = H + h * 0.14;
    ctx.fillStyle = s.obj;
    for (const k of [0.16, 0.84]) ctx.fillRect(x + width * k - 3, y, 6, foot - y);
    board = [x, y, width, bh];
    lamps = [[x + width * 0.86, y - 9, -0.18, 0.34, 0.12], [small ? w * 0.86 : q[4] + 52, H + h * 0.1, -0.24, 0.3, 0.09], [x + width * 0.12, y - 9, 0.3, 0.3, 0.1]];
  }
  const [x, y, width, height] = board;
  ctx.fillStyle = '#b4473d';
  ctx.fillRect(x - 5, y - 5, width + 10, height + 10);
  ctx.fillStyle = '#f7ecd2';
  ctx.fillRect(x + 6, y + 6, width - 12, height - 12);
  // The yokes the lamps hang in.
  for (const [px, py] of lamps) {
    poly(s, s.obj, [[px - 10, py + 11], [px - 5, py + 7], [px - 2, py - 1], [px + 2, py - 1], [px + 5, py + 7], [px + 10, py + 11]]);
  }
  marks.premiere = { board, lamps };
}

// A shaft of light with straight edges, as wide at its foot as the lamp's glass.
function beam(s, x, y, angle, length) {
  const { ctx, dark } = s;
  const g = ctx.createLinearGradient(0, 0, 0, -length);
  const colour = dark ? '#fff1cf' : '#ffffff';
  g.addColorStop(0, colour);
  g.addColorStop(0.5, colour + '80');
  g.addColorStop(1, colour + '00');
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = g;
  for (const [narrow, wide, alpha] of [[7, 0.085, dark ? 0.2 : 0.5], [3, 0.035, dark ? 0.2 : 0.45]]) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(-narrow, -8);
    ctx.lineTo(-length * wide, -length);
    ctx.lineTo(length * wide, -length);
    ctx.lineTo(narrow, -8);
    ctx.fill();
  }
  // The drum of the lamp, turned where its beam goes.
  ctx.globalAlpha = 1;
  ctx.fillStyle = dark ? '#0f1a18' : '#27443d';
  ctx.fillRect(-9, -9, 18, 15);
  ctx.beginPath();
  ctx.arc(0, 6, 9, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = '#ffe9b4';
  ctx.beginPath();
  ctx.ellipse(0, -9, 9, 2.8, 0, 0, 7);
  ctx.fill();
  ctx.restore();
}

// Cut short before it reaches the words.
function reach(s, x, y, angle) {
  const most = s.h * (s.small ? 0.42 : 0.72);
  let d = 20;
  while (d < most && calm(s.box, x + Math.sin(angle) * d, y - Math.cos(angle) * d, d * 0.07) >= 1) d += 6;
  return d;
}

function width_(ctx, text, size) {
  return ctx.measureText(text)?.width ?? text.length * size * 0.62;
}

// The name in capitals, on one line, or on two where one would be small.
function title(s, name, [x, y, width, height]) {
  const { ctx } = s;
  const room = width - 24;
  const fit = (lines, most) => {
    let size = Math.round(most);
    for (; size > 8; size--) {
      ctx.font = '700 ' + size + 'px "Alegreya Sans", sans-serif';
      if (lines.every((line) => width_(ctx, line, size) <= room)) break;
    }
    return size;
  };
  let lines = [name.toUpperCase()];
  let size = fit(lines, height * 0.5);
  const words = lines[0].split(' ');
  if (size < height * 0.3 && words.length > 1) {
    // Broken where the longer line comes out shortest.
    let long = lines[0].length;
    for (let i = 1; i < words.length; i++) {
      const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const most = Math.max(two[0].length, two[1].length);
      if (most < long) [long, lines] = [most, two];
    }
  }
  size = fit(lines, lines.length > 1 ? height * 0.34 : height * 0.5);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#231c24';
  lines.forEach((line, i) => ctx.fillText(line, x + width / 2, y + height / 2 + 1 + (i - (lines.length - 1) / 2) * size * 1.05));
}

function live(s, marks) {
  const { ctx, t, box } = s;
  const { board, lamps } = marks.premiere;
  lamps.forEach(([x, y, lean, swing, pace], i) => {
    const angle = lean + swing * Math.sin(t * pace * 1.6 + i * 2.2);
    beam(s, x, y, angle, reach(s, x, y, angle));
  });
  const names = [].concat(s.m.more || []);
  if (names.length) {
    const q = loop(t, 6);
    ctx.globalAlpha = names.length > 1 ? Math.min(1, q * 2, (6 - q) * 2) : 1;
    title(s, names[Math.floor(t / 6) % names.length], board);
  }
  const [x, y, width, height] = board;
  const along = Math.round(width / 13);
  const down = Math.max(2, Math.round(height / 13));
  const bulbs = [];
  for (let i = 0; i < along; i++) bulbs.push([x + width * i / along, y]);
  for (let i = 0; i < down; i++) bulbs.push([x + width, y + height * i / down]);
  for (let i = 0; i < along; i++) bulbs.push([x + width * (1 - i / along), y + height]);
  for (let i = 0; i < down; i++) bulbs.push([x, y + height * (1 - i / down)]);
  bulbs.forEach(([px, py], i) => {
    // A slow wave runs round the board, one bulb in six the brightest.
    const b = 0.62 + 0.38 * Math.sin(i * 1.047 - t * 1.4);
    const a = calm(box, px, py, 4);
    ctx.fillStyle = mix('#ffb84d', '#fff6d0', b);
    ctx.globalAlpha = a * b * 0.2;
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, 7);
    ctx.fill();
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(px, py, 2.4, 0, 7);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
}

export default { paint, live, crown: () => ['#ffd27a', '#ff8a7d'] };
