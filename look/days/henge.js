// Manhattanhenge: the sun goes down at the end of the street, in the city. The other places have its sky.

function sun({ ctx, h, t, dark }, marks) {
  if (!marks.street) return;
  const [x, width, H] = marks.street;
  const R = h * 0.075;
  const y = H - R * 0.7;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - width / 2, 0, width, H);
  ctx.clip();
  ctx.fillStyle = dark ? '#ffd59a' : '#fff1cf';
  ctx.beginPath();
  ctx.arc(x, y, R, 0, 7);
  ctx.fill();
  ctx.restore();
  const g = ctx.createLinearGradient(0, H, 0, h);
  g.addColorStop(0, 'rgba(255,214,150,.85)');
  g.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = g;
  const k = 1 + 0.02 * Math.sin(t * 0.8);
  ctx.beginPath();
  ctx.moveTo(x - width / 2, H);
  ctx.lineTo(x + width / 2, H);
  ctx.lineTo(x + width * 2.6 * k, h);
  ctx.lineTo(x - width * 2.6 * k, h);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,206,140,.13)';
  ctx.beginPath();
  ctx.moveTo(x - width / 2, H - R);
  ctx.lineTo(x + width / 2, H - R);
  ctx.lineTo(x + width * 5, 0);
  ctx.lineTo(x - width * 5, 0);
  ctx.fill();
}

export default {
  live: sun,
  sky: [['#2b3640', '#8a5f5c', '#ffab66'], ['#c5dadb', '#f4dfc4', '#ffc98d']],
  stars: 0,
  moon: false,
};
