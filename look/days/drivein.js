import { fir, loop, mix, nearY, tall } from '../kit.js';

// Drive-In Movie Day: old horror reels. On the drive-in's screen, and elsewhere thrown on a wall, a sail or a bedsheet.

const INK = '#241e19';
const PAPER = '#d8ccb3';

// Where the picture falls and where the projector's lens is: [sx, sy, sw, sh, px, py].
function cinema(s) {
  const { w, h, H, small, x0, W, name, box } = s;
  if (name === 'drivein') {
    const [px, py, sx, sy, sw, sh] = s.marks.beam;
    return [sx, sy, sw, sh, px, py];
  }
  let sw = small ? w * 0.4 : W * 0.2;
  let sx = small ? w * 0.08 : x0 + W * 0.07;
  let sy = H - h * 0.22;
  let px = small ? w * (name === 'city' ? 0.7 : 0.66) : x0 - W * 0.02;
  if (name === 'harbor') {
    sx = small ? w * 0.18 : x0 + W * 0.2;
    sy = H + h * 0.055 - sw * 0.56 - 18;
  }
  if (name === 'cabin') sy = small ? H - h * 0.19 : H + h * 0.11 - sw * 0.56 - 30;
  if (name === 'city') sx = small ? w * 0.12 : w * 0.49;
  // On a phone it all begins below the words and the banner.
  if (name === 'cabin' && small && box) sy = Math.max(sy, box[3] + 64);
  if (name === 'city' && small && box) {
    const top = box[3] + 22;
    sw = Math.max(60, Math.min(sw, (H - top) / 0.73));
    sy = Math.max(sy, top + sw * 0.17);
  }
  return [sx, sy, sw, sw * 0.56, px, nearY(s, px) - 22];
}

function surface(s) {
  const { ctx, h, H, name } = s;
  if (name === 'drivein') return;
  const [sx, sy, sw, sh] = cinema(s);
  const post = s.L(0.86);
  const cloth = mix(PAPER, s.hor, 0.2);
  if (name === 'city') {
    const wall = s.L(0.68);
    const top = sy - sh * 0.3;
    ctx.fillStyle = wall;
    ctx.fillRect(sx - sw * 0.1, top, sw * 1.2, H - top + 2);
    ctx.fillRect(sx - sw * 0.14, top, sw * 1.28, 4);
    ctx.fillRect(sx + sw * 0.75, top - 14, sw * 0.18, 14);
    ctx.fillStyle = cloth;
    ctx.fillRect(sx, sy, sw, sh);
    return;
  }
  const foot = name === 'harbor' ? H + h * 0.055 : s.small ? H + h * 0.09 : H + h * 0.125;
  for (const [x, k] of [[sx - 11, -1], [sx + sw + 11, 1]]) {
    ctx.fillStyle = post;
    ctx.fillRect(x - 2.5, sy - 16, 5, foot - sy + 16);
    if (name === 'cabin') {
      for (const [a, b, r] of [[k * 6, -30, 19], [k * 21, -17, 14], [-k * 5, -17, 11], [k * 20, -36, 13], [k * 2, -50, 13], [k * 27, -4, 9], [k * 13, -46, 10]]) {
        ctx.beginPath();
        ctx.arc(x + a, sy + b, r, 0, 7);
        ctx.fill();
      }
    }
  }
  ctx.strokeStyle = post;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sx - 11, sy - 10);
  ctx.quadraticCurveTo(sx + sw / 2, sy + 6, sx + sw + 11, sy - 10);
  ctx.stroke();
  ctx.fillStyle = cloth;
  ctx.beginPath();
  ctx.moveTo(sx - 3, sy - 4);
  ctx.quadraticCurveTo(sx + sw / 2, sy + 3, sx + sw + 3, sy - 4);
  ctx.quadraticCurveTo(sx + sw - 2, sy + sh / 2, sx + sw + 2, sy + sh + 3);
  ctx.quadraticCurveTo(sx + sw / 2, sy + sh - 2, sx - 2, sy + sh + 3);
  ctx.quadraticCurveTo(sx + 2, sy + sh / 2, sx - 3, sy - 4);
  ctx.fill();
}

// A projector on three legs, its lens at (px, py) and looking towards the picture.
function projector(s) {
  const { ctx } = s;
  if (s.name === 'drivein') return;
  const [sx, , sw, , px, py] = cinema(s);
  const d = sx + sw / 2 > px ? 1 : -1;
  ctx.fillStyle = s.obj;
  ctx.strokeStyle = s.obj;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const k of [-24, -12, -2]) {
    ctx.moveTo(px - d * 12, py + 5);
    ctx.lineTo(px + d * k, py + 30);
  }
  ctx.stroke();
  ctx.fillRect(px - 12 - d * 12, py - 8, 24, 15);
  ctx.fillRect(px - 3 - d * 2, py - 4, 6, 8);
  for (const [k, r] of [[-22, 10], [-3, 8]]) {
    ctx.beginPath();
    ctx.arc(px + d * k, py - 17, r, 0, 7);
    ctx.fill();
  }
}

function shape(ctx, points) {
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.fill();
}

function disc(ctx, x, y, r, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
}

// A countdown leader: a hand sweeps once round for each number.
function leader(ctx, q) {
  const n = Math.floor(q / 2);
  ctx.fillStyle = '#8d8270';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 160, -1.5708, -1.5708 + (q / 2 - n) * 6.283);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-120, 0);
  ctx.lineTo(120, 0);
  ctx.moveTo(0, -55);
  ctx.lineTo(0, 55);
  ctx.stroke();
  for (const r of [41, 35]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 7);
    ctx.stroke();
  }
  // The figure, in strokes.
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const path = [[-10, -18, 10, -18, -2, -2, 10, 6, 5, 18, -10, 17], [-10, -14, 0, -20, 10, -13, -10, 18, 11, 18], [-7, -12, 3, -20, 3, 19]][n];
  for (let i = 0; i < path.length; i += 2) ctx.lineTo(path[i], path[i + 1]);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function castle(ctx) {
  disc(ctx, 38, -17, 22, '#f4ecd9');
  ctx.fillStyle = '#93856f';
  shape(ctx, [-110, 50, -110, 30, -70, 16, -30, 34, 10, 24, 50, 32, 110, 18, 110, 50]);
  ctx.fillStyle = INK;
  shape(ctx, [-45, 50, -10, 32, 4, 16, 20, 13, 58, 15, 66, 26, 80, 34, 105, 50]);
  for (const [x, w, top, roof] of [[8, 9, -8, 17], [21, 12, -18, 24], [37, 15, 1, 0], [52, 9, -11, 19]]) {
    ctx.fillRect(x, top, w, 20 - top);
    if (roof) shape(ctx, [x - 2, top, x + w / 2, top - roof, x + w + 2, top]);
    else for (let k = 0; k < 4; k++) ctx.fillRect(x + k * 4, top - 4, 2.5, 5);
  }
  ctx.fillStyle = PAPER;
  for (const [x, y] of [[11, 0], [26, -10], [26, 0], [43, 9], [55, -2]]) ctx.fillRect(x, y, 2.4, 5);
}

// A hand out of the earth before a leaning stone.
function grave(ctx) {
  ctx.fillStyle = '#93856f';
  ctx.beginPath();
  ctx.moveTo(-72, 36);
  ctx.lineTo(-66, -12);
  ctx.quadraticCurveTo(-48, -36, -34, -10);
  ctx.lineTo(-34, 36);
  ctx.fill();
  ctx.fillRect(48, -4, 5, 40);
  ctx.fillRect(40, 5, 21, 5);
  ctx.fillStyle = INK;
  ctx.fillRect(-52, -13, 4, 18);
  ctx.fillRect(-57, -9, 14, 4);
  ctx.beginPath();
  ctx.moveTo(-110, 50);
  ctx.lineTo(-110, 38);
  ctx.quadraticCurveTo(-55, 30, -28, 35);
  ctx.quadraticCurveTo(2, 14, 34, 34);
  ctx.quadraticCurveTo(75, 30, 110, 38);
  ctx.lineTo(110, 50);
  ctx.fill();
  shape(ctx, [-8, 28, -5, 8, -11, -5, -9, -13, 10, -14, 13, -4, 6, 9, 9, 28]);
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [k, p] of [[6, [-8, -3, -21, -12, -24, -23]], [5, [-7, -12, -14, -27, -11, -36]], [5, [-2, -13, -3, -32, 3, -43]], [5, [4, -13, 10, -29, 17, -36]], [4, [9, -10, 19, -18, 26, -20]]]) {
    ctx.lineWidth = k;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(p[2], p[3]);
    ctx.stroke();
    ctx.lineWidth = k * 0.6;
    ctx.beginPath();
    ctx.moveTo(p[2], p[3]);
    ctx.lineTo(p[4], p[5]);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

function bat(ctx) {
  disc(ctx, 0, -6, 31, '#f4ecd9');
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(0, 17);
  for (const d of [1, -1]) {
    const c = [[10, 6, 13, 14], [18, 0, 30, 14], [38, -2, 56, 11], [60, -8, 82, -17], [52, -30, 20, -12], [13, -8, 8, -10], [7, -17, 8, -24], [4, -19, 0, -17]];
    if (d > 0) {
      for (const [a, b, x, y] of c) ctx.quadraticCurveTo(a, b, x, y);
    } else {
      // The same wing, back along the other side.
      for (let i = c.length - 1; i >= 0; i--) {
        const [x, y] = i ? c[i - 1].slice(2) : [0, 17];
        ctx.quadraticCurveTo(-c[i][0], c[i][1], -x, y);
      }
    }
  }
  ctx.fill();
  ctx.fillStyle = '#93856f';
  shape(ctx, [-110, 50, -110, 40, -50, 30, -10, 42, 40, 34, 110, 44, 110, 50]);
}

// Someone very tall and thin, at the head of a stair, before a lit door.
function stair(ctx) {
  ctx.fillStyle = '#f4ecd9';
  ctx.fillRect(22, -44, 36, 58);
  ctx.fillStyle = INK;
  const steps = [-100, 50];
  for (let i = 0; i < 8; i++) steps.push(-92 + i * 15, 50 - i * 5, -77 + i * 15, 50 - i * 5);
  steps.push(28, 14, 110, 14, 110, 50);
  shape(ctx, steps);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-90, 30);
  ctx.lineTo(18, -6);
  for (let i = 0; i < 7; i++) {
    ctx.moveTo(-85 + i * 15, 28.3 - i * 5);
    ctx.lineTo(-85 + i * 15, 47 - i * 5);
  }
  ctx.stroke();
  disc(ctx, 39, -33, 4, INK);
  shape(ctx, [37, -29, 41, -29, 45, -24, 43, -6, 44, 14, 41.5, 14, 40, -4, 38.5, 14, 36, 14, 36, -6, 34, -24]);
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(35, -24);
  ctx.lineTo(29, -10);
  ctx.lineTo(28, 5);
  ctx.moveTo(44, -24);
  ctx.lineTo(49, -9);
  ctx.lineTo(50, 7);
  ctx.stroke();
}

// Countdown, then the four pictures, each coming up through the one before.
function reel(s) {
  const { ctx, dark, t, h } = s;
  const [sx, sy, sw, sh, px, py] = cinema(s);
  const drive = s.name === 'drivein';
  ctx.fillStyle = dark ? '#fff0d6' : '#fffaf0';
  ctx.globalAlpha = (dark ? 0.12 : 0.3) + 0.012 * Math.sin(t * 5) * Math.sin(t * 2.3);
  if (!drive) shape(ctx, px < sx ? [px, py - 3, sx, sy, sx + sw, sy, sx + sw, sy + sh, px, py + 3] : [px, py - 3, sx + sw, sy, sx, sy, sx, sy + sh, px, py + 3]);
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(sx, sy, sw, sh);
  ctx.clip();
  ctx.fillStyle = PAPER;
  ctx.globalAlpha = drive ? 1 : 0.9;
  ctx.fillRect(sx, sy, sw, sh);
  ctx.translate(sx + sw / 2, sy + sh / 2);
  ctx.scale(sh / 100, sh / 100);
  const q = t === 9 ? 10 : loop(t - 9, 34);
  const scenes = [castle, grave, bat, stair];
  const draw = (i, alpha) => {
    ctx.globalAlpha = alpha;
    if (i) scenes[i - 1](ctx);
    else leader(ctx, Math.min(5.999, q));
  };
  const i = q < 6 ? 0 : 1 + Math.floor((q - 6) / 7);
  const into = q < 6 ? 6 - q : 13 + (i - 1) * 7 - q;
  const f = Math.max(0, 1 - into / 1.6);
  draw(i, 1 - f * f);
  if (f) {
    ctx.globalAlpha = f * (1 - f);
    ctx.fillStyle = PAPER;
    ctx.fillRect(-120, -50, 240, 100);
    draw((i + 1) % 5, f);
  }
  // Scratches that wander, and specks.
  ctx.fillStyle = '#fff8e8';
  for (let k = 0; k < 3; k++) {
    ctx.globalAlpha = 0.4 * Math.max(0, Math.sin(t * 0.9 + k * 2.1));
    ctx.fillRect(((k * 71 + Math.floor((t * 0.9 + k * 2.1) / 6.283) * 47) % 180) - 90 + Math.sin(t * 2 + k) * 1.5, -50, 0.6, 100);
    const n = Math.floor(t / 2.4 + k / 3);
    disc(ctx, (n * 37 + k * 59) % 190 - 95, (n * 23 + k * 31) % 80 - 40, 1.1, INK);
  }
  ctx.globalAlpha = 1;
  // The vignette, from the sides and then from above and below.
  for (const [x, y, deep] of [[120, 0, 0.6], [0, 50, 0.34]]) {
    const g = ctx.createLinearGradient(-x, -y, x, y);
    for (const [at, k] of [[0, 1], [0.34, 0], [0.66, 0], [1, 1]]) g.addColorStop(at, `rgba(50,34,18,${k * deep})`);
    ctx.fillStyle = g;
    ctx.fillRect(-120, -50, 240, 100);
  }
  ctx.restore();
  if (drive) {
    // The firs that stand before the screen, over it again.
    const near = { ...s, marks: { tree: [] } };
    for (const [x, size] of s.small ? [[0.96, 0.34], [0.86, 0.2]] : [[0.965, 0.52], [0.905, 0.34], [0.995, 0.4], [0.86, 0.22]]) fir(near, s.w * x, nearY(s, s.w * x) + 4, tall(s) * size, s.obj);
    return;
  }
  // Its two reels turn.
  const d = sx + sw / 2 > px ? 1 : -1;
  ctx.strokeStyle = mix(s.obj, PAPER, 0.35);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [k, r] of [[-22, 8], [-3, 6]]) {
    for (let a = 0; a < 3; a++) {
      const turn = t * 0.8 + a * 2.094;
      ctx.moveTo(px + d * k, py - 17);
      ctx.lineTo(px + d * k + Math.cos(turn) * r, py - 17 + Math.sin(turn) * r);
    }
  }
  ctx.stroke();
}

export default { paint: surface, front: projector, live: reel };
