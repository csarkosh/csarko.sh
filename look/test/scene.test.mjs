// Every place on every kind of day, painted into a recording context; then the page's side with a page made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paint } from '../draw.js';
import { live } from '../life.js';
import { RELEASES, momentOf } from '../seasons.js';
import { mount } from '../scene.js';
import { PLACES } from '../build.mjs';
import { recording } from './fake.mjs';

const places = await Promise.all(PLACES.map(async (name) => [name, (await import(`../places/${name}.js`)).PLACE]));
// As the build puts it in.
RELEASES.push(['2027-01-08', 'Just Us']);
// The moment of a date, with its day's own file.
async function whole(date) {
  const m = momentOf(date);
  return { ...m, state: {}, day: m.file ? (await import(`../days/${m.file}.js`)).default : undefined };
}
// One date of each moment of 2027, and each day of rest.
const dates = new Map();
for (let i = 0; i < 365; i++) {
  const date = new Date(2027, 0, 1 + i, 12);
  const { id, rest } = momentOf(date);
  dates.set(rest ? `rest ${i}` : id, date);
}

function picture(place, m, dark, w, h) {
  const { ctx, log } = recording();
  const box = [24, 80, w * 0.8, h * 0.5];
  m = { ...m, state: {} };
  const marks = paint(place, ctx, w, h, m, dark, dark ? '#16231f' : '#dbe5dc', box);
  for (const t of [9, 10.7, 15.2, 101.3]) live(place, ctx, w, h, t, m, dark, marks, marks.spot, box);
  return log;
}

test('every place paints and lives on every kind of day, the same each time', async () => {
  assert.equal([...dates.keys()].filter((name) => !name.startsWith('rest')).length, 40);
  assert.equal([...dates.keys()].filter((name) => name.startsWith('rest')).length, 5);
  for (const [name, place] of places) {
    for (const date of dates.values()) {
      const m = await whole(date);
      for (const dark of [true, false]) {
        for (const [w, h] of [[375, 760], [1280, 720]]) {
          const first = picture(place, m, dark, w, h);
          assert.ok(first.length > 100);
          assert.deepEqual(picture(place, m, dark, w, h), first, `${name} ${m.id} ${dark} ${w}x${h}`);
        }
      }
    }
  }
});

// The strings of lights hang below, and are left out.
test('no line is drawn strongly through the words', async () => {
  const inside = ([x, y], [left, top, right, bottom]) => x > left && x < right && y > top && y < bottom;
  for (const [name, place] of places) {
    for (const [day, date] of dates) {
      const m = await whole(date);
      for (const [w, h, box] of [[390, 760, [6, 90, 384, 400]], [768, 720, [10, 120, 600, 380]], [1280, 720, [80, 120, 670, 380]]]) {
        // The words themselves: `box` has 14 around them.
        const words = [box[0] + 14, box[1] + 14, box[2] - 14, box[3] - 14];
        const marks = paint(place, recording().ctx, w, h, m, true, '#16231f', box);
        for (let t = 9; t < 45; t += 1.3) {
          const { ctx, log } = recording();
          live(place, ctx, w, h, t, { ...m, lights: 0 }, true, marks, null, box);
          let alpha = 1;
          let path = [];
          for (const [what, ...values] of log) {
            if (what === 'globalAlpha') [alpha] = values;
            else if (what === 'beginPath') path = [];
            else if (what === 'moveTo' || what === 'lineTo') path.push(values);
            else if (what === 'stroke' && path.length === 2) {
              const [[x1, y1], [x2, y2]] = path;
              for (let q = 0; q <= 1; q += 0.1) {
                if (inside([x1 + (x2 - x1) * q, y1 + (y2 - y1) * q], words)) assert.ok(alpha <= 0.3, `${name} ${day} ${w} ${t}: ${alpha}`);
              }
            } else if (what === 'stroke') assert.ok(!path.some((point) => inside(point, words)) || alpha <= 0.3, `${name} ${day} ${w} ${t}: ${alpha}`);
          }
        }
      }
    }
  }
});

// A context that keeps only the filled circles, where they land and how strong: [x, y, radius, alpha].
function circles(found) {
  let at = [1, 0, 0, 1, 0, 0];
  let alpha = 1;
  let path = [];
  const kept = [];
  const by = (a, b, c, d, e, f) => {
    at = [at[0] * a + at[2] * b, at[1] * a + at[3] * b, at[0] * c + at[2] * d, at[1] * c + at[3] * d, at[0] * e + at[2] * f + at[4], at[1] * e + at[3] * f + at[5]];
  };
  const own = {
    save: () => kept.push([at, alpha]),
    restore: () => ([at, alpha] = kept.pop() ?? [at, alpha]),
    translate: (x, y) => by(1, 0, 0, 1, x, y),
    rotate: (a) => by(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0),
    scale: (x, y) => by(x, 0, 0, y, 0, 0),
    transform: by,
    setTransform: (...values) => (at = values),
    beginPath: () => (path = []),
    arc: (x, y, r) => path.push([at[0] * x + at[2] * y + at[4], at[1] * x + at[3] * y + at[5], r * Math.sqrt(Math.abs(at[0] * at[3] - at[1] * at[2]))]),
    fill: () => path.forEach((circle) => found.push([...circle, alpha])),
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 100 }),
  };
  const nothing = () => {};
  return new Proxy(own, {
    get: (_, name) => own[name] ?? nothing,
    set(_, name, value) {
      if (name === 'globalAlpha') alpha = value;
      return true;
    },
  });
}

test('what a day brings is not as faint as the last firefly before it', async () => {
  const day = await whole(new Date(2027, 4, 29, 12));
  const seen = [];
  day.day = { ...day.day, live: ({ ctx }) => seen.push(ctx.globalAlpha) };
  for (const t of [9, 12]) {
    const own = {};
    const ctx = new Proxy(own, { get: (_, key) => own[key] ?? (() => ({ addColorStop() {} })) });
    live(places[0][1], ctx, 1440, 736, t, day, true, paint(places[0][1], ctx, 1440, 736, day, true, '#16231f', null), null, null);
  }
  assert.deepEqual(seen, [1, 1]);
});

test('on a phone no large circle lies over the words', async () => {
  const moments = await Promise.all([...dates.values()].map(whole));
  const over = new Set();
  for (const w of [375, 390]) {
    for (const [h, box] of [[523, [10, 74, w - 10, 207]], [498, [10, 74, w - 10, 182]], [888, [6, 176, w - 6, 582]]]) {
      // The words themselves: `box` has 14 around them.
      const [left, top, right, bottom] = [box[0] + 14, box[1] + 14, box[2] - 14, box[3] - 14];
      for (const [name, place] of places) {
        // Each place at the height its page has.
        if (h !== ({ city: 888, drivein: 498 }[name] ?? 523)) continue;
        for (const m of moments) {
          const found = [];
          const ctx = circles(found);
          const day = { ...m, state: {} };
          const marks = paint(place, ctx, w, h, day, true, '#16231f', box);
          for (const t of [9, 20]) live(place, ctx, w, h, t, day, true, marks, null, box);
          for (const [x, y, r, alpha] of found) {
            // The ordinary small moon.
            if (Math.abs(r - 17) < 0.01 && Math.abs(x - w * 0.82) < 0.01 && y === place.moonY) continue;
            if (r >= 8 && alpha > 0.3 && Math.hypot(x - Math.max(left, Math.min(right, x)), y - Math.max(top, Math.min(bottom, y))) < r - 4) over.add(`${m.id} ${name} ${w}x${h} at ${Math.round(x)},${Math.round(y)} r ${Math.round(r)}`);
          }
        }
      }
    }
  }
  assert.deepEqual([...over], []);
});

test('on Friday the 13th every width has a picture', async () => {
  const m = await whole(new Date(2027, 7, 13, 12));
  // Takes everything and keeps nothing: the recording one would need minutes.
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  for (const [name, place] of places) {
    for (let w = 280; w < 2600; w += 7) {
      for (const dark of [true, false]) assert.ok(paint(place, ctx, w, 720, m, dark, dark ? '#16231f' : '#dbe5dc', null).win.length, `${name} ${w}`);
    }
  }
});

test('on Friday the 13th one red window burns, and nothing stands in front of it', async () => {
  const m = await whole(new Date(2027, 7, 13, 12));
  assert.equal(m.id, 'friday');
  for (const [name, place] of places) {
    for (const w of [320, 375, 412, 430, 600, 768, 820, 1024, 1280, 1440, 1728, 1920]) {
      for (const dark of [true, false]) {
        const { ctx, log } = recording();
        paint(place, ctx, w, 720, m, dark, dark ? '#16231f' : '#dbe5dc', null);
        let colour;
        let alpha = 1;
        let red = null;
        for (const [what, ...values] of log) {
          if (what === 'fillStyle') [colour] = values;
          if (what === 'globalAlpha') [alpha] = values;
          if (what !== 'fillRect' || alpha < 1) continue;
          const [x, y, width, height] = values;
          if (colour === '#ff5c4a') {
            assert.equal(red, null, `${name} ${w}: only one`);
            red = values;
          } else if (red) {
            assert.ok(x > red[0] || y > red[1] || x + width < red[0] + red[2] || y + height < red[1] + red[3], `${name} ${w} ${dark}`);
          }
        }
        assert.ok(red, `${name} ${w}`);
      }
    }
  }
});

// The least of a page that scene.js asks for.
function page({ date, less = false, scene = '' }) {
  const state = { frames: new Map(), timers: [], listeners: {}, asked: 0, hat: null, canvases: [], classes: new Set() };
  const on = (owner) => (type, handler) => {
    state.listeners[`${owner} ${type}`] = handler;
  };
  const header = { querySelectorAll: () => [], querySelector: () => null, addEventListener: on('header') };
  const element = {
    dataset: { scene, date },
    parentElement: header,
    classList: { add: (c) => state.classes.add(c), remove: (c) => state.classes.delete(c) },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    append: (...canvases) => state.canvases.push(...canvases),
  };
  const logo = {
    querySelector: () => state.hat && { remove: () => { state.hat = null; } },
    insertAdjacentHTML: (_, html) => { state.hat = html; },
  };
  const media = (query) => ({
    get matches() {
      return query.includes('motion') ? state.less : false;
    },
    addEventListener: on(query.includes('motion') ? 'less' : 'light'),
  });
  state.less = less;
  state.element = element;
  Object.assign(globalThis, {
    document: {
      hidden: false,
      documentElement: { lang: 'en' },
      fonts: { ready: Promise.resolve() },
      querySelectorAll: () => [element],
      querySelector: () => logo,
      createElement: () => {
        const { ctx, log } = recording();
        return { log, getContext: () => ctx, remove() { this.gone = true; } };
      },
      addEventListener: on('document'),
    },
    matchMedia: media,
    getComputedStyle: () => ({ fontFamily: 'sans-serif', getPropertyValue: () => ' #16231f' }),
    devicePixelRatio: 3,
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class {
      constructor(callback) {
        state.intersect = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (callback) => {
      state.frames.set(++state.asked, callback);
      return state.asked;
    },
    cancelAnimationFrame: (id) => state.frames.delete(id),
  });
  return state;
}

const [, CITY] = places[0];
// Until the day's own files and its banner are there.
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
};
await import('../banner.js');
await import('../days/fireworks.js');

test('a moving scene keeps one frame pending, only while it is seen', async () => {
  const state = page({ date: '2026-12-24' });
  mount(CITY);
  await settle();
  assert.equal(state.frames.size, 1);
  assert.ok(state.classes.has('on'));
  assert.equal(state.canvases.length, 2);
  assert.equal(state.canvases[0].width, 2560);
  assert.match(state.hat, /^<svg class="hat" viewBox="0 0 40 30" aria-hidden="true">/);
  state.intersect(false);
  assert.equal(state.frames.size, 0);
  state.intersect(true);
  assert.equal(state.frames.size, 1);
  document.hidden = true;
  state.listeners['document visibilitychange']();
  assert.equal(state.frames.size, 0);
});

test('a place draws the scenes that name it and those that name none, and no other', async () => {
  const state = page({ date: '2026-12-24' });
  const drawn = [];
  const scene = (place) => ({
    ...state.element,
    dataset: { ...state.element.dataset, ...(place && { place }) },
    append: () => drawn.push(place ?? 'none'),
  });
  const scenes = [scene('harbor'), scene('city'), scene()];
  document.querySelectorAll = () => scenes;
  mount(CITY, 'city');
  await settle();
  assert.deepEqual(drawn, ['city', 'none']);
});

test('switching to less motion takes the pending frame back', async () => {
  const state = page({ date: '2026-12-24' });
  mount(CITY);
  await settle();
  state.less = true;
  state.listeners['less change']();
  assert.equal(state.frames.size, 0);
});

test('under less motion, on days of rest and in a still scene no frame is asked for', async () => {
  for (const options of [{ date: '2026-12-24', less: true }, { date: '2026-09-11' }, { date: '2026-12-24', scene: 'still' }]) {
    const state = page(options);
    mount(CITY);
    await settle();
    state.intersect(true);
    state.listeners['document visibilitychange']();
    assert.equal(state.asked, 0, JSON.stringify(options));
    assert.ok(state.canvases[0].log.length > 100);
  }
});

test('a day of rest has no hat', async () => {
  const state = page({ date: '2028-07-04' });
  mount(CITY);
  // Nothing is drawn before the day's own file is there.
  assert.equal(state.canvases.length, 0);
  await settle();
  assert.equal(state.canvases.length, 2);
  assert.ok(state.hat);
  const resting = page({ date: '2029-01-15' });
  mount(CITY);
  await settle();
  assert.equal(resting.hat, null);
});

test('if anything fails the canvases go', async () => {
  const state = page({ date: '2026-12-24' });
  globalThis.getComputedStyle = () => {
    throw new Error('no styles');
  };
  mount(CITY);
  await settle();
  assert.ok(state.canvases.every((canvas) => canvas.gone));
  assert.equal(state.frames.size, 0);
  assert.ok(!state.classes.has('on'));
});

test('a day whose files do not come has its season’s picture, and a late file is drawn then', async () => {
  const state = page({ date: '2027-07-04' });
  const timers = [];
  const { setTimeout: real } = globalThis;
  globalThis.setTimeout = (work, wait) => timers.push([work, wait]);
  try {
    mount(CITY);
    assert.equal(state.canvases.length, 0);
    // The time is up before the files are there.
    timers.find(([, wait]) => wait === 2000)[0]();
    await Promise.resolve();
    await Promise.resolve();
    await settle();
    assert.equal(state.canvases.length, 2);
    assert.ok(state.classes.has('on') || timers.some(([, wait]) => wait === 300));
  } finally {
    globalThis.setTimeout = real;
  }
});
