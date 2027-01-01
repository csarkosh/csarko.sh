// April Fools: the landscape hangs upside down until somebody touches it.
function hang(s) {
  const { ctx, w, h, box, small, state, ground } = s;
  if (!ctx.canvas || typeof document === 'undefined') return;
  const k = ctx.canvas.width / w;
  const up = document.createElement('canvas');
  const down = document.createElement('canvas');
  up.width = down.width = ctx.canvas.width;
  up.height = down.height = ctx.canvas.height;
  up.getContext('2d').drawImage(ctx.canvas, 0, 0);
  const top = small ? (box ? box[3] + 34 : h * 0.5) : h * 0.31;
  const soft = small ? 30 : h * 0.08;
  const from = small ? top - 30 : h * 0.27;
  const d = down.getContext('2d');
  d.setTransform(k, 0, 0, -k, 0, (top + h) * k);
  d.drawImage(up, 0, from * k, up.width, (h - from) * k, 0, top, w, h - top);
  d.setTransform(k, 0, 0, k, 0, 0);
  const fade = (x1, y1, x2, y2, a, b) => {
    const g = d.createLinearGradient(x1, y1, x2, y2);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    d.fillStyle = g;
    return g;
  };
  d.globalCompositeOperation = 'source-atop';
  fade(0, h * 0.84, 0, h, ground + '00', ground);
  d.fillRect(0, h * 0.84, w, h * 0.16);
  d.globalCompositeOperation = 'source-over';
  if (s.dark) {
    fade(0, top - soft, 0, top + 1, ground + '00', ground);
    d.fillRect(0, top - soft, w, soft + 1);
  } else {
    // The morning's ground is as pale as its sky, so the ceiling takes the land's colour.
    const g = fade(0, top - soft, 0, top + soft * 1.6, s.L(0.9) + '00', s.L(0.9) + '00');
    g.addColorStop(0.5, s.L(0.9));
    d.fillRect(0, top - soft, w, soft * 2.6);
  }
  // Nothing hangs behind the words.
  if (!small && box) {
    d.globalCompositeOperation = 'destination-in';
    fade(box[2] - 40, 0, box[2] + 30, 0, '#0000', '#000');
    d.fillRect(0, 0, w, h);
  }
  ctx.drawImage(down, 0, 0, w, h);
  state.up = up;
  state.cut = top - soft;
}

function turn(s, marks, mouse) {
  const { ctx, w, h, t, state, box } = s;
  // A clock that stands means less motion: turn at once.
  const stands = state.seen === t;
  state.seen = t;
  if (!state.up) return;
  if (mouse && mouse[1] > state.cut && !(box && mouse[0] < box[2] && mouse[1] < box[3])) state.go = true;
  if (state.go && state.at === undefined) state.at = stands ? t - 9 : t;
  const q = state.at === undefined ? 0 : Math.max(0, Math.min(1, (t - state.at) / 1.2));
  // The tower's crown and the beam would stand upright, so they wait.
  if (q < 1) ctx.clearRect(0, 0, w, h);
  if (!q) return;
  const k = state.up.width / w;
  const { cut } = state;
  ctx.save();
  if (q === 1) ctx.globalCompositeOperation = 'destination-over';
  ctx.globalAlpha = q * q * (3 - 2 * q);
  ctx.drawImage(state.up, 0, cut * k, state.up.width, (h - cut) * k, 0, cut, w, h - cut);
  ctx.restore();
}

function press(x, y, state) {
  state.go = true;
}

export default { front: hang, live: turn, click: press, quiet: 1 };
