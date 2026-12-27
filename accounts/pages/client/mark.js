/**
 * mark.js: the circle that says whether somebody is signed in in this browser. It goes by a cookie that every page
 * of the domain may read, so it asks no server. The account pages draw it and so does the script for titles, which
 * the build puts together with this file: so it needs nothing of a page, and imports nothing.
 */

const SHAPE = /^([A-Za-z0-9_-])\.([01])\.([0-9]+)$/;
const SVG = 'http://www.w3.org/2000/svg';

/** What the cookie called `name` in `cookies` says, as `{ letter, record, n }`, or null. */
export function markIn(cookies, name) {
  for (const each of cookies.split('; ')) {
    if (!each.startsWith(`${name}=`)) continue;
    const found = SHAPE.exec(each.slice(name.length + 1));
    if (found) return { letter: found[1], record: found[2] === '1', n: Number(found[3]) };
  }
  return null;
}

/** Whether a mark stands for somebody with an account to show. `_` is a browser that is paying for the first time. */
export const isSomebody = (mark) => mark !== null && mark.letter !== '_';

export function shape(name, attributes, ...inside) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...inside);
  return element;
}

// So that each mask has an id of its own.
let drawn = 0;

/**
 * The circle: for `null` the outline of a person, for nobody signed in; else a filled circle with the letter cut
 * out, or with a person where the letter is '-'. A page may colour the disc under it, of the class "ground".
 */
export function drawing(letter) {
  const svg = shape('svg', {
    viewBox: '0 0 28 28', width: 28, height: 28, 'aria-hidden': 'true', focusable: 'false',
  }, shape('circle', { class: 'ground', cx: 14, cy: 14, r: 14, fill: 'none' }));
  if (letter === null) {
    const lines = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round' };
    svg.append(shape('g', lines,
      shape('circle', { cx: 14, cy: 14, r: 13.25 }),
      shape('circle', { cx: 14, cy: 10.9, r: 3.7 }),
      shape('path', { d: 'M7.1 22.4c1.1-3.4 3.7-5.2 6.9-5.2s5.8 1.8 6.9 5.2' })));
    return svg;
  }
  drawn += 1;
  const id = `cs-mark-${drawn}`;
  const cut = letter === '-'
    ? shape('g', { fill: '#000' },
      shape('circle', { cx: 14, cy: 10.7, r: 4.1 }),
      shape('path', { d: 'M6.3 23.2c0-4.4 3.4-6.9 7.7-6.9s7.7 2.5 7.7 6.9z' }))
    : shape('text', {
      x: 14, y: 19.4, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 600, fill: '#000',
    }, letter);
  svg.append(
    shape('mask', { id }, shape('rect', { width: 28, height: 28, fill: '#fff' }), cut),
    shape('circle', { cx: 14, cy: 14, r: 14, fill: 'currentColor', mask: `url(#${id})` }),
  );
  return svg;
}

/** Resolves when whatever moves on `element` as it is now has come to rest. */
export const moved = (element) => Promise.allSettled(element.getAnimations().map((each) => each.finished));

/** Puts a drawing into `box` over the one that is there, which fades away and is then removed. */
export function draw(box, svg) {
  for (const old of box.children) {
    old.classList.add('gone');
    // A box that is not shown runs no animation, and the old drawing goes at once.
    moved(old).then(() => old.remove());
  }
  box.append(svg);
}
