// The page's side: two canvases in every [data-scene], the still picture and what moves. Frames are asked for
// only while something may move and be seen. If anything fails, the canvases go and the CSS sky stays.
import { paint } from './draw.js';
import { wear } from './hats.js';
import { live } from './life.js';
import { momentOf } from './seasons.js';

const FADE = 300;
const FRAME = 31;
const DAY_LOOK = 60000;
const PAD = 14;
// A day's own file is fetched on its day only; the build puts in the name it is served under.
const load = (file) => import(`./days/${file}.js`).then((made) => made.default);
// Where the clock stands in a picture that does not move.
const STILL_T = 9;

// A page with more than one landscape carries a script for each, and `data-place` says whose a scene is.
export function mount(place, name) {
  for (const scene of document.querySelectorAll('[data-scene]')) {
    if (!scene.dataset.place || scene.dataset.place === name) setUp(place, scene);
  }
}

// `data-date="2026-10-31"` fixes the day.
function today(scene) {
  const { date } = scene.dataset;
  if (!date) return new Date();
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

// Around the words of the header: their text's own range, or with data-calm="box" the element itself.
function calmBox(scene) {
  const rects = [...scene.parentElement.querySelectorAll('[data-calm]')].map((element) => {
    if (element.dataset.calm === 'box') return element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect();
  }).filter((rect) => rect.width || rect.height);
  if (!rects.length) return null;
  const origin = scene.getBoundingClientRect();
  return [
    Math.min(...rects.map((r) => r.left)) - origin.left - PAD,
    Math.min(...rects.map((r) => r.top)) - origin.top - PAD,
    Math.max(...rects.map((r) => r.right)) - origin.left + PAD,
    Math.max(...rects.map((r) => r.bottom)) - origin.top + PAD,
  ];
}

function setUp(place, scene) {
  const listeners = new AbortController();
  let sized;
  let inView;
  const still = document.createElement('canvas');
  const life = document.createElement('canvas');
  let m;
  let marks;
  let box;
  let mouse = null;
  let size = '';
  let seen = true;
  let frame = 0;
  let fading = 0;
  let last = 0;
  let looked = 0;
  let failed = false;
  let coming;
  const start = performance.now();

  const fail = () => {
    failed = true;
    cancelAnimationFrame(frame);
    clearTimeout(fading);
    listeners.abort();
    sized?.disconnect();
    inView?.disconnect();
    still.remove();
    life.remove();
  };
  const safely = (work) => (...args) => {
    if (failed) return;
    try {
      work(...args);
    } catch {
      fail();
    }
  };
  const listen = (target, type, work) => target.addEventListener(type, safely(work), { signal: listeners.signal });

  const less = matchMedia('(prefers-reduced-motion: reduce)');
  const light = matchMedia('(prefers-color-scheme: light)');
  // Goes on once the day's own file is there, or with the season alone where it cannot be had.
  const ready = (moment, then) => {
    moment.state = {};
    if (!moment.file) then();
    else load(moment.file).then((day) => { moment.day = day; }, () => {}).then(then);
  };
  const same = (a, b) => ['id', 'more', 'rest'].every((key) => `${a[key]}` === `${b[key]}`);
  const moving = () => !less.matches && !m.rest && scene.dataset.scene !== 'still';
  const dark = () => !light.matches;

  function move(now) {
    const { width, height } = scene.getBoundingClientRect();
    if (!marks || !width || !height) return;
    const t = moving() ? STILL_T + (now - start) / 1000 : STILL_T;
    // A day of remembrance keeps the season's picture, and nothing of what it brings.
    const day = m.rest ? { ...m, id: 'rest', under: 'rest', lights: 0, snow: 0 } : m;
    live(place, life.getContext('2d'), width, height, t, day, dark(), marks, mouse, box);
    last = now;
  }

  function draw() {
    const { width, height } = scene.getBoundingClientRect();
    size = `${width}x${height}`;
    marks = null;
    if (!width || !height) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    for (const canvas of [still, life]) {
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    box = calmBox(scene);
    const ground = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    marks = paint(place, still.getContext('2d'), width, height, m, dark(), ground, box);
    move(performance.now());
  }

  const tick = safely((now) => {
    frame = 0;
    if (now - looked >= DAY_LOOK) newDay(now);
    if (now - last > FRAME) move(now);
    sync();
  });

  // Asks for a frame, or takes back the one that is pending.
  function sync() {
    if (seen && !document.hidden && moving()) {
      frame ||= requestAnimationFrame(tick);
    } else if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  // Fades the old picture out, draws, and fades the new one in.
  function redraw() {
    scene.classList.remove('on');
    clearTimeout(fading);
    // What moves holds its last picture while it fades.
    marks = null;
    fading = setTimeout(safely(() => {
      draw();
      scene.classList.add('on');
    }), less.matches ? 0 : FADE);
  }

  function newDay(now) {
    looked = now;
    const next = momentOf(today(scene));
    if (same(next, coming)) return;
    coming = next;
    ready(next, safely(() => {
      if (coming !== next) return;
      m = next;
      wear(m);
      redraw();
      sync();
    }));
  }

  const begin = safely(() => {
    looked = start;
    wear(m);
    scene.append(still, life);
    draw();
    scene.classList.add('on');

    sized = new ResizeObserver(safely(() => {
      const { width, height } = scene.getBoundingClientRect();
      if (`${width}x${height}` !== size) draw();
    }));
    sized.observe(scene);
    inView = new IntersectionObserver(safely((entries) => {
      seen = entries.at(-1).isIntersecting;
      sync();
    }));
    inView.observe(scene);

    document.fonts.ready.then(safely(draw));
    listen(light, 'change', redraw);
    listen(less, 'change', () => {
      draw();
      sync();
    });
    listen(document, 'visibilitychange', () => {
      if (!document.hidden) newDay(performance.now());
      sync();
    });
    // The scene itself takes no pointer, so its header listens.
    listen(scene.parentElement, 'pointermove', (e) => {
      const origin = scene.getBoundingClientRect();
      mouse = [e.clientX - origin.left, e.clientY - origin.top];
    });
    // Some days hold something to be found.
    listen(scene.parentElement, 'click', (e) => {
      if (!m.day?.click || !marks) return;
      const origin = scene.getBoundingClientRect();
      m.day.click(e.clientX - origin.left, e.clientY - origin.top, m.state, marks);
      if (!moving()) move(performance.now());
    });
    listen(scene.parentElement, 'pointerleave', () => {
      mouse = null;
    });
    sync();
  });

  safely(() => {
    m = momentOf(today(scene));
    coming = m;
    ready(m, begin);
  })();
}
