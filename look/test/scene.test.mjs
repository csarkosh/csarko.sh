// Every place on every kind of day, painted into a recording context; then the page's side with a page made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paint } from '../draw.js';
import { live } from '../life.js';
import { momentOf } from '../seasons.js';
import { mount } from '../scene.js';
import { PLACES } from '../build.mjs';
import { recording } from './fake.mjs';

const places = await Promise.all(PLACES.map(async (name) => [name, (await import(`../places/${name}.js`)).PLACE]));
// One date of each moment of 2026, and each day of rest.
const dates = new Map();
for (let i = 0; i < 365; i++) {
  const date = new Date(2026, 0, 1 + i, 12);
  const { id, rest } = momentOf(date);
  dates.set(rest ? `rest ${i}` : id, date);
}

function picture(place, m, dark, w, h) {
  const { ctx, log } = recording();
  const box = [24, 80, w * 0.8, h * 0.5];
  const marks = paint(place, ctx, w, h, m, dark, dark ? '#16231f' : '#dbe5dc', box);
  for (const t of [9, 10.7, 15.2, 101.3]) live(place, ctx, w, h, t, m, dark, marks, marks.spot, box);
  return log;
}

test('every place paints and lives on every kind of day, the same each time', () => {
  assert.equal([...dates.keys()].filter((name) => !name.startsWith('rest')).length, 14);
  assert.equal([...dates.keys()].filter((name) => name.startsWith('rest')).length, 5);
  for (const [name, place] of places) {
    for (const date of dates.values()) {
      const m = momentOf(date);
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

// The least of a page that scene.js asks for.
function page({ date, less = false, scene = '' }) {
  const state = { frames: new Map(), timers: [], listeners: {}, asked: 0, hat: null, canvases: [], classes: new Set() };
  const on = (owner) => (type, handler) => {
    state.listeners[`${owner} ${type}`] = handler;
  };
  const header = { querySelectorAll: () => [], addEventListener: on('header') };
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
      documentElement: {},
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
    getComputedStyle: () => ({ getPropertyValue: () => ' #16231f' }),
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

test('a moving scene keeps one frame pending, only while it is seen', () => {
  const state = page({ date: '2026-12-24' });
  mount(CITY);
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

test('switching to less motion takes the pending frame back', () => {
  const state = page({ date: '2026-12-24' });
  mount(CITY);
  state.less = true;
  state.listeners['less change']();
  assert.equal(state.frames.size, 0);
});

test('under less motion, on days of rest and in a still scene no frame is asked for', () => {
  for (const options of [{ date: '2026-12-24', less: true }, { date: '2026-09-11' }, { date: '2026-12-24', scene: 'still' }]) {
    const state = page(options);
    mount(CITY);
    state.intersect(true);
    state.listeners['document visibilitychange']();
    assert.equal(state.asked, 0, JSON.stringify(options));
    assert.ok(state.canvases[0].log.length > 100);
  }
});

test('a day of rest has no hat', () => {
  const state = page({ date: '2028-07-04' });
  mount(CITY);
  assert.ok(state.hat);
  const resting = page({ date: '2029-01-15' });
  mount(CITY);
  assert.equal(resting.hat, null);
});

test('if anything fails the canvases go', () => {
  const state = page({ date: '2026-12-24' });
  globalThis.getComputedStyle = () => {
    throw new Error('no styles');
  };
  mount(CITY);
  assert.ok(state.canvases.every((canvas) => canvas.gone));
  assert.equal(state.frames.size, 0);
  assert.ok(!state.classes.has('on'));
});
