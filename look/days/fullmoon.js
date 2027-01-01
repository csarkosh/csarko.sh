// Every full moon: a big one, and a wolf who has something to say to it.
import { calm, loop, nearY, poly } from '../kit.js';

// Where the wolf sits: [x, y, its height, the moon's radius, whether it needs a crag].
function perch({ w, h, H, U, x0, W, small, name, box }) {
  const u = U * 0.01;
  // On a phone the top of the moon may come no higher than this.
  const top = (box ? box[3] : h * 0.4) + 4;
  if (name === 'city') {
    const tx = w * 0.925;
    const y = nearY({ w, h }, tx) - 31.4 * u;
    if (!small) return [tx, y, h * 0.13, h * 0.1, false];
    const k = Math.max(24, Math.min(56, (y - top) / 1.55));
    return [tx - 10, y, k, k * 0.57, false];
  }
  const rocky = name !== 'drivein';
  if (!small) {
    if (rocky) return [x0 + W * 0.72, H - h * 0.24, h * 0.15, h * 0.11, true];
    const sw = W * 0.5;
    return [x0 + W * 0.36 + sw * 0.76, H - sw * 0.46 - h * 0.015 - 6, h * 0.14, h * 0.105, false];
  }
  if (!rocky) {
    const sw = w * 0.56;
    const edge = H - sw * 0.46 - h * 0.015 - 6;
    // On the screen where there is sky above it, else on a rock beside it.
    if (edge - top >= 70) {
      const k = Math.min(64, (edge - top) / 1.39);
      return [w * 0.37 + sw * 0.76, edge, k, k * 0.69, false];
    }
  }
  const k = 40;
  return [w * (name === 'harbor' ? 0.83 : 0.2), top + k * 1.38, k, k * 0.68, true];
}

function moon(s) {
  const { ctx, dark, name } = s;
  const [x, y, k, R, rock] = perch(s);
  const mx = x + k * 0.04;
  const my = y - k * (name === 'city' ? 0.98 : 0.7);
  const disc = (dx, dy, r, colour, alpha) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(mx + dx * R, my + dy * R, r * R, 0, 7);
    ctx.fill();
  };
  for (const r of [1.75, 1.42, 1.18]) disc(0, 0, r, dark ? '#fdf0cc' : '#ffffff', dark ? 0.05 : 0.16);
  disc(0, 0, 1, dark ? '#fbf2d9' : '#fffcf0', 1);
  for (const [dx, dy, r] of [[-0.38, -0.34, 0.27], [-0.12, -0.5, 0.18], [-0.55, -0.04, 0.17], [0.34, -0.2, 0.21], [0.5, 0.06, 0.15], [0.16, 0.42, 0.12], [-0.28, 0.4, 0.09], [0.6, -0.42, 0.07]]) {
    disc(dx, dy, r, '#c9bd9c', 0.23);
  }
  if (!dark) {
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#8fa9b5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(mx, my, R, 0, 7);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // A crag for the places that have no roof to offer.
  if (rock && !(s.small && name !== 'drivein')) crag(s, 0.34);
}

// Its rock, going down `deep` wolf-heights-over-0.14 from his feet.
function crag(s, deep) {
  const [x, y, k] = perch(s);
  const c = k / 0.14;
  const at = (list) => list.map(([a, b]) => [x + a * c, y + b * c]);
  poly(s, s.L(0.7), at([[-0.105, 0.006], [-0.06, -0.006], [-0.01, 0.002], [0.05, -0.004], [0.1, 0.006], [0.115, 0.05], [0.14, 0.07], [0.15, 0.13], [0.2, 0.2], [0.23, deep], [-0.07, deep], [-0.04, 0.17], [-0.06, 0.11], [-0.035, 0.055], [-0.055, 0.032], [-0.095, 0.022]]));
  poly(s, s.L(0.8), at([[0.02, 0.03], [0.1, 0.006], [0.115, 0.05], [0.14, 0.07], [0.15, 0.13], [0.2, 0.2], [0.23, deep], [0.06, deep], [0.07, 0.16], [0.035, 0.1]]));
}

// On a phone it stands in front of the wood, where it can be seen, down to the near ground.
function paint(s) {
  if (!s.small || (s.name !== 'harbor' && s.name !== 'cabin')) return;
  const [x, y, k] = perch(s);
  crag(s, Math.max(0.34, (nearY(s, x) + 8 - y) * 0.14 / k));
}

// Sitting, facing left, in units of his height; `up` is how far his head is thrown back.
function wolf(ctx, x, y, k, up) {
  const move = (a, b) => ctx.moveTo(x + a * k, y + b * k);
  const line = (a, b) => ctx.lineTo(x + a * k, y + b * k);
  const curve = (a, b, c, d, e, f) => ctx.bezierCurveTo(x + a * k, y + b * k, x + c * k, y + d * k, x + e * k, y + f * k);
  ctx.beginPath();
  move(-0.25, 0);
  curve(-0.24, -0.04, -0.2, -0.05, -0.17, -0.06);
  curve(-0.15, -0.16, -0.16, -0.24, -0.17, -0.31);
  line(-0.205, -0.37);
  line(-0.185, -0.4);
  line(-0.215, -0.47);
  curve(-0.2, -0.56, -0.17, -0.61, -0.13, -0.68);
  line(-0.005, -0.69);
  curve(0.075, -0.63, 0.12, -0.5, 0.23, -0.41);
  curve(0.35, -0.32, 0.39, -0.17, 0.32, -0.075);
  // The tail, laid out behind him.
  curve(0.43, -0.09, 0.56, -0.05, 0.7, -0.15);
  curve(0.68, -0.07, 0.65, -0.05, 0.62, -0.035);
  line(0.66, -0.025);
  curve(0.55, 0.02, 0.4, 0.015, 0.28, 0);
  line(0.04, 0);
  curve(0.04, -0.04, 0.08, -0.05, 0.13, -0.06);
  curve(0.06, -0.1, 0.02, -0.18, 0.01, -0.27);
  curve(-0.02, -0.18, -0.05, -0.1, -0.055, 0);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.translate(x - 0.045 * k, y - 0.63 * k);
  ctx.rotate(0.06 + up * 0.94);
  ctx.beginPath();
  ctx.moveTo(0.1 * k, 0.04 * k);
  ctx.quadraticCurveTo(0.09 * k, -0.1 * k, 0.045 * k, -0.17 * k);
  // The far ear, then the near one.
  ctx.lineTo(0.085 * k, -0.31 * k);
  ctx.lineTo(0.005 * k, -0.22 * k);
  ctx.lineTo(0.005 * k, -0.31 * k);
  ctx.lineTo(-0.065 * k, -0.195 * k);
  ctx.quadraticCurveTo(-0.12 * k, -0.19 * k, -0.165 * k, -0.155 * k);
  ctx.lineTo(-0.31 * k, -0.135 * k);
  ctx.quadraticCurveTo(-0.36 * k, -0.11 * k, -0.325 * k, -0.075 * k);
  // The mouth opens as he sings.
  ctx.lineTo(-0.17 * k, -0.065 * k);
  ctx.lineTo(-0.295 * k, (-0.055 + up * 0.055) * k);
  ctx.quadraticCurveTo(-0.23 * k, (-0.012 + up * 0.045) * k, -0.14 * k, 0.005 * k);
  ctx.quadraticCurveTo(-0.1 * k, 0.03 * k, -0.095 * k, 0.09 * k);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function live(s, marks, mouse) {
  const { ctx, t, dark, name, h, H, box } = s;
  const [x, y, k, R] = perch(s);
  const q = loop(t - 6.5, 14);
  const rise = Math.max(0, Math.min(1, q / 1.4, (5.6 - q) / 1.4));
  const up = rise * rise * (3 - 2 * rise);
  // The moon's road on the water.
  // Not in the city, where the moon stands over the water tank.
  if (name === 'harbor') {
    ctx.fillStyle = dark ? '#fbeecb' : '#ffffff';
    for (let i = 0; i < 11; i++) {
      const yy = H + h * 0.02 + i * h * 0.012;
      const wide = R * (1.5 - i * 0.09) * (0.75 + 0.25 * Math.sin(t * 0.9 + i * 2.4));
      ctx.globalAlpha = (dark ? 0.3 : 0.55) * (1 - i / 13);
      ctx.fillRect(x - wide / 2 + Math.sin(t * 0.6 + i * 1.7) * 5, yy, wide, 1.6);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = s.obj;
  // A hatch on the point of the water tank's roof.
  if (name === 'city') {
    ctx.fillRect(x - k * 0.34, y, k * 1.02, 3);
    poly(s, s.obj, [[x - k * 0.2, y + 2], [x + k * 0.4, y + 2], [x, y + k * 0.16]]);
  }
  wolf(ctx, x, y + 1, k, up);
  const angle = 0.06 + up * 0.94;
  // A point of the head, as it is turned.
  const head = (a, b) => [x + (-0.045 + a * Math.cos(angle) - b * Math.sin(angle)) * k, y + 1 + (-0.63 + a * Math.sin(angle) + b * Math.cos(angle)) * k];
  if (up < 0.25) {
    const [ex, ey] = head(-0.1, -0.135);
    let lx = 0;
    let ly = 0;
    if (mouse) {
      const far = Math.max(40, Math.hypot(mouse[0] - ex, mouse[1] - ey));
      lx = (mouse[0] - ex) / far * k * 0.018;
      ly = (mouse[1] - ey) / far * k * 0.016;
    }
    ctx.fillStyle = '#ffb21e';
    for (const [a, b, r] of [[-0.135, -0.128, 0.017], [-0.068, -0.136, 0.02]]) {
      const [px, py] = head(a, b);
      ctx.globalAlpha = 1 - up * 4;
      ctx.beginPath();
      ctx.arc(px + lx, py + ly, Math.max(1.2, k * r), 0, 7);
      ctx.fill();
    }
  }
  // His breath, going up from his mouth.
  if (q > 1 && q < 7) {
    const [nx, ny] = head(-0.33, -0.07);
    ctx.fillStyle = dark ? '#eef3f4' : '#ffffff';
    for (let i = 0; i < 9; i++) {
      const p = loop(i / 9 + (q - 1) * 0.28, 1);
      const px = nx - p * k * 0.22 + Math.sin(p * 7 + t) * k * 0.05 * p;
      const py = ny - p * k * 0.62;
      ctx.globalAlpha = (dark ? 0.24 : 0.5) * (1 - p) * Math.min(1, p * 8) * Math.min(1, q - 1, (7 - q) * 0.8) * calm(box, px, py);
      ctx.beginPath();
      ctx.ellipse(px, py, k * (0.025 + p * 0.09), k * (0.018 + p * 0.05), -0.9, 0, 7);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

export default { back: moon, paint, live, moon: false };
