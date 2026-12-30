/**
 * The Games page: every game on one page (admin/CONTRACT.md, "Games"). Three rows of controls
 * (the range, whose sessions, which game), then four cards off one query: a sentence with a row a
 * game, the people and what each did, where they are, and what they play on. The range asks the
 * API again; whose sessions and which game only redraw what has come. What the page counts and
 * says is people.js; this file draws it.
 *
 * A person (a browser in one game) can be said to be the owner's ("That's me") or not ("Not me"):
 * they move at once, and the answer is read again.
 */

import { accountMenu, requireSession } from '/auth.js';
import { el, errorLine, hold, loading, settle, skeleton, tooltip } from '/charts.js';
import { loadApps, preview, readParam, source, viewerZone, writeParam } from '/data.js';
import { accordion, easeHeight, fadeIn, fadeOut, glideList, tokens } from '/motion.js';
import { savedAll, savedThenLive } from '/instant.js';
import {
  DEFAULT_DAYS, GAMES, OWN_WORDS, PEOPLE_SHOWN, PICTURES, RANGES, VISITS_SHOWN, WHOS, byDay, count, countries, deeper, detailWords, devices,
  gameOf, gameRows, graphicsFamilies, howItRan, keyOf, leftOut, leftOutWords, machineWords, minutesWords, ofGame, ofWhom, perGameWords, placeWords,
  points, remarked, rowWords, runs, sentence, visitWords, visitsWords,
} from '/games/people.js';

const SLUG = 'games';
const root = document.getElementById('top');
const grid = document.getElementById('cards');
const rows = { range: document.getElementById('range'), who: document.getElementById('who'), game: document.getElementById('game') };
const said = document.getElementById('said');
const account = document.getElementById('account');

const data = source();
let app = null;
let days = RANGES.some((r) => r.days === Number(readParam('range'))) ? Number(readParam('range')) : DEFAULT_DAYS;
let who = WHOS.some((w) => w.who === readParam('who')) ? readParam('who') : 'players';
let game = readParam('game') ?? '';
// The answer drawn, of the range on screen; null while one is on its way.
let answer = null;
// Whether the People card shows everybody rather than its first lines.
let all = false;
let generation = 0;
// What the reader said of people, by id, laid over every answer: a saved or a slow one may be older.
const marks = new Map();
// A mark that was not saved, `{ message, turn }` by the person's key, until the next choice or a
// later mark that is saved.
const problems = new Map();
let turns = 0;

// ---------------------------------------------------------------- what the choice leaves

function chosen() {
  let people = answer.people;
  for (const [id, mark] of marks) people = remarked(people, id, mark);
  const games = [...answer.games];
  for (const p of people) if (!games.some((g) => g.id === p.game)) games.push(gameOf(p.game, games));
  const whose = ofWhom(people, who);
  return { people, games, whose, shown: ofGame(whose, game) };
}

// ---------------------------------------------------------------- motion

const finite = (node) => node.getAnimations({ subtree: true }).filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity);

/** `change()` to what `node` holds, its height eased to what that leaves. */
function eased(node, change, animate) {
  if (!animate) return change();
  const from = node.getBoundingClientRect().height;
  change();
  return easeHeight(node, from, node.getBoundingClientRect().height);
}

/**
 * Makes `nodes` the children of `host`, gliding (motion.js) when they are others or in another
 * order, and keeping the focus where it was.
 */
function arrange(host, nodes, animate) {
  const now = [...host.children].filter((n) => !n.hasAttribute('data-ghost'));
  if (now.length === nodes.length && now.every((n, i) => n === nodes[i])) return;
  const focused = host.contains(document.activeElement) ? document.activeElement : null;
  const change = () => host.replaceChildren(...nodes);
  if (animate) glideList(host, change, (n) => n.dataset.key ?? null);
  else change();
  if (focused?.isConnected) focused.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- the pieces

const picture = (id, name) => (PICTURES.has(id)
  ? el('img', { class: 'gm-pic', src: `/games/pictures/${id}.webp`, alt: '', width: 56, height: 32 })
  : el('span', { class: 'gm-tile', 'aria-hidden': 'true' }, name.slice(0, 1).toUpperCase()));

const runsMark = (fps) => {
  const ran = runs(fps);
  return ran ? el('span', { class: `gm-ok ${ran.tone}`, title: `${Math.round(fps)} pictures a second` }, ran.word) : el('span', { class: 'gm-untold' });
};

const told = (parts) => parts.map((p) => (typeof p === 'string' ? p : el('b', { class: p.b.length > 20 ? 'gm-long' : null }, p.b)));

const notConfigured = () => el('p', { class: 'empty' }, `Not configured (${answer.notConfigured?.games ?? 'GAMES_LOG'})`);

// ---------------------------------------------------------------- the sentence and the games

/** A game's row, made once: pressing it shows that game alone, pressing it again shows all. */
function gameRow(id) {
  const name = el('b');
  const segments = ['gm-played', 'gm-looked', 'gm-cant'].map((cls) => el('i', { class: cls }));
  const words = el('small');
  const min = el('span');
  const fin = el('span');
  const minCell = el('span', { class: 'gm-min' }, el('span', { class: 'sr-only' }, ' Typical play '), min);
  const finCell = el('span', { class: 'gm-fin' }, el('span', { class: 'sr-only' }, ' Finished '), fin);
  const ran = el('span', { class: 'gm-ran' });
  const node = el('button', { type: 'button', class: 'gm-gr', 'data-key': id, 'data-game': id, 'aria-pressed': 'false' });
  node.addEventListener('click', () => choose({ game: game === id ? '' : id }));
  return { node, name, segments, words, min, fin, minCell, finCell, ran };
}

function summaryView() {
  const say = el('p', { class: 'gm-say' });
  const head = el('div', { class: 'gm-gr gm-head', 'aria-hidden': 'true' },
    el('span'), el('span', {}, 'Game'), el('span', {}, 'People'), el('span', { class: 'gm-min' }, 'Typical play'), el('span', { class: 'gm-fin' }, 'Finished'), el('span', {}, 'Runs'));
  const list = el('div', { class: 'gm-games', role: 'group', 'aria-label': 'Games: press one to see it alone' });
  const key = el('div', { class: 'gm-key' },
    ...[['gm-played', 'Played'], ['gm-looked', 'Only looked'], ['gm-cant', "Couldn't start"]].map(([cls, label]) => el('span', {}, el('i', { class: cls, 'aria-hidden': 'true' }), label)));
  const tail = el('div', { class: 'gm-tail' });
  const made = new Map();
  let tailSays = null;

  function update(animate) {
    const { people, games, whose, shown } = chosen();
    const parts = sentence(shown, { who, game, days, games, of: answer.capped ? answer.people.length : null });
    const text = parts.map((p) => (typeof p === 'string' ? p : p.b)).join('');
    if (say.textContent !== text) {
      eased(say, () => say.replaceChildren(...told(parts)), animate);
      if (animate) fadeIn(say, tokens().short3);
    }

    const perGame = gameRows(whose, games);
    const max = Math.max(1, ...perGame.map((r) => r.came));
    const widths = [];
    const nodes = perGame.map((r) => {
      if (!made.has(r.id)) made.set(r.id, gameRow(r.id));
      const row = made.get(r.id);
      if (!row.node.firstChild) {
        row.node.append(picture(r.id, r.name), row.name,
          el('span', { class: 'gm-mw' }, el('span', { class: 'gm-meter', 'aria-hidden': 'true' }, ...row.segments), row.words),
          row.minCell, row.finCell, row.ran);
      }
      row.node.setAttribute('aria-pressed', String(game === r.id));
      row.name.textContent = r.name;
      row.words.textContent = rowWords(r);
      row.min.textContent = r.played ? minutesWords(r.minutes) : '';
      row.fin.textContent = !r.ending ? 'no ending' : r.played ? String(r.finished) : '';
      row.minCell.firstChild.textContent = r.played ? ' Typical play ' : '';
      row.finCell.firstChild.textContent = r.ending && r.played ? ' Finished ' : ' ';
      row.ran.replaceChildren(r.played ? runsMark(r.fps) : '');
      [r.played, r.looked, r.stopped].forEach((n, i) => widths.push([row.segments[i], (100 * n) / max]));
      return row.node;
    });
    arrange(list, nodes, animate);
    // Laid out as it was before the new widths, so that they move to them.
    if (animate) void list.offsetWidth;
    for (const [segment, width] of widths) {
      segment.style.width = `${width}%`;
      segment.classList.toggle('gm-none', !width);
    }

    const out = who === 'players' ? leftOut(people, game) : 0;
    const link = game ? deeper(gameOf(game, games)) : null;
    const errors = Object.entries(answer.errors ?? {});
    const says = JSON.stringify([out, link, errors]);
    if (says === tailSays) return;
    tailSays = says;
    const lines = [];
    if (out) {
      const you = el('a', { class: 'inline-link', href: `?${preview ? 'preview&' : ''}who=you` }, 'See them under You');
      you.addEventListener('click', (event) => {
        event.preventDefault();
        choose({ who: 'you' });
        rows.who.querySelector('button[aria-pressed="true"]')?.focus();
      });
      lines.push(el('p', { class: 'note' }, `${leftOutWords(out)} `, you));
    }
    if (link) lines.push(el('p', {}, el('a', { class: 'inline-link', href: `${link.href}${preview ? '?preview' : ''}` }, link.text)));
    for (const [part, message] of errors) lines.push(errorLine(part === 'marks' ? 'Your marks could not be read.' : `${part} failed.`, String(message)));
    eased(tail, () => tail.replaceChildren(...lines), animate);
    if (animate) lines.forEach((line) => fadeIn(line, tokens().short3));
  }

  return { nodes: [say, head, list, key, tail], update };
}

// ---------------------------------------------------------------- the people

const clock = new Intl.DateTimeFormat('en-US', { timeZone: viewerZone, hour: 'numeric', minute: '2-digit' });
const date = new Intl.DateTimeFormat('en-US', { timeZone: viewerZone, month: 'short', day: 'numeric' });

/** A person's line and, under it, their visits and the button that says whose browser it is. */
function fillPerson(line, p, games) {
  const name = gameOf(p.game, games).name;
  const [system, graphics] = machineWords(p);
  const why = who === 'you' ? OWN_WORDS[p.own] ?? '' : '';
  const problem = problems.get(keyOf(p))?.message ?? '';
  const says = JSON.stringify([p, name, game, why, problem]);
  if (line.says === says) return;
  line.says = says;
  line.summary.replaceChildren(
    picture(p.game, name),
    el('span', { class: 'gm-what' }, el('b', {}, p.headline), el('small', {}, [game ? '' : name, detailWords(p), why].filter(Boolean).join(' · '))),
    el('span', { class: 'gm-who' }, el('span', {}, placeWords(p.place)), el('small', {}, visitsWords(p))),
    el('span', { class: 'gm-sys' }, el('span', {}, system), el('small', {}, graphics)),
    p.kind === 'played' ? runsMark(p.fps) : el('span', { class: 'gm-untold' }));
  const list = el('ol', {}, ...p.visits.slice(0, VISITS_SHOWN).map((v) => el('li', {},
    el('span', { class: 'mono' }, `${date.format(Date.parse(v.at))}, ${clock.format(Date.parse(v.at))}`),
    el('span', {}, visitWords(v)))));
  const mark = who === 'players' ? 'me' : p.own === 'owner' ? null : 'not';
  let button = null;
  if (mark) {
    button = el('button', { type: 'button', class: 'btn small' }, mark === 'me' ? "That's me" : 'Not me');
    button.addEventListener('click', () => markAs(p, mark));
  }
  const held = line.det.contains(document.activeElement);
  line.det.replaceChildren(list, ...(button ? [button] : []), ...(problem ? [errorLine('That could not be saved.', problem)] : []));
  if (held) (button ?? line.summary).focus({ preventScroll: true });
}

function personLine(key) {
  const summary = el('summary', { class: 'gm-row' });
  const det = el('div', { class: 'gm-det' });
  const node = el('details', { class: 'gm-person', 'data-key': key }, summary, det);
  accordion(node);
  return { node, summary, det, says: null };
}

function peopleView() {
  const capped = el('p', { class: 'note' });
  const perGame = el('p', { class: 'note gm-each' });
  // A mark that was not saved, of a person whose line the choice on screen does not show.
  const unseen = el('div');
  let unseenSays = null;
  const list = el('div', { class: 'gm-people' });
  const lines = new Map();
  const headings = new Map();
  const none = el('p', { class: 'empty', 'data-key': 'none' }, 'Nobody in this range.');
  const more = el('button', { type: 'button', class: 'btn small gm-more', 'data-key': 'more' });
  more.addEventListener('click', () => {
    all = !all;
    update(true);
    remember('people');
  });

  function update(animate) {
    const { games, shown } = chosen();
    capped.hidden = !answer.capped;
    if (answer.capped) capped.textContent = `Only the newest ${answer.people.length.toLocaleString('en-US')} of ${answer.total.toLocaleString('en-US')} people in this range are here.`;
    const words = perGameWords(shown, who);
    perGame.hidden = !words;
    perGame.textContent = words ?? '';
    const nodes = [];
    for (const day of byDay(all ? shown : shown.slice(0, PEOPLE_SHOWN), viewerZone)) {
      if (!headings.has(day.day)) headings.set(day.day, el('h3', { class: 'gm-day', 'data-key': `day:${day.day}` }, day.label));
      nodes.push(headings.get(day.day));
      for (const p of day.people) {
        const key = keyOf(p);
        if (!lines.has(key)) lines.set(key, personLine(key));
        fillPerson(lines.get(key), p, games);
        nodes.push(lines.get(key).node);
      }
    }
    if (!shown.length) nodes.push(none);
    if (shown.length > PEOPLE_SHOWN) {
      more.textContent = all ? 'Show fewer' : `Show all ${shown.length.toLocaleString('en-US')}`;
      nodes.push(more);
    }
    arrange(list, nodes, animate);
    const here = new Set(nodes.map((n) => n.dataset.key));
    const lost = [...problems].filter(([key]) => !here.has(key)).at(-1)?.[1].message ?? null;
    if (lost !== unseenSays) {
      unseenSays = lost;
      unseen.replaceChildren(...(lost === null ? [] : [errorLine('That could not be saved.', lost)]));
    }
  }

  return {
    nodes: [capped, perGame, unseen, list],
    update,
    line: (key) => lines.get(key),
    /** The lines on screen, in order. */
    lines: () => [...list.querySelectorAll(':scope > details:not([data-ghost])')],
  };
}

// ---------------------------------------------------------------- bars

/** Labelled bars, each kept by its name so that a redraw moves and resizes it. */
function barList(label) {
  const node = el('div', { class: 'gm-bars', role: 'list', 'aria-label': label });
  const made = new Map();
  // A list's child has to be a list item, the empty words too.
  const none = el('p', { class: 'empty', role: 'listitem', 'data-key': 'none' }, 'Nobody in this range.');
  return {
    node,
    update(entries, animate) {
      const max = Math.max(1, ...entries.map(([, n]) => n));
      const widths = [];
      const nodes = entries.map(([name, n]) => {
        if (!made.has(name)) {
          made.set(name, el('div', { class: 'gm-br', role: 'listitem', 'data-key': name }, el('span', {}, name), el('span'), el('i', { 'aria-hidden': 'true' })));
        }
        const bar = made.get(name);
        bar.children[1].textContent = n.toLocaleString('en-US');
        widths.push([bar.children[2], (100 * n) / max]);
        return bar;
      });
      arrange(node, nodes.length ? nodes : [none], animate);
      if (animate) void node.offsetWidth;
      for (const [fill, width] of widths) fill.style.width = `${width}%`;
    },
  };
}

// ---------------------------------------------------------------- where they are

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgNode = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};
/** The flat world, loaded with the first map: about 50 KB the rest of the page does without. */
let worldOnce = null;
const loadWorld = () => (worldOnce ??= import('/world.js'));

function whereView() {
  const box = el('div', { class: 'world-map' });
  const svg = svgNode('svg', { viewBox: '0 0 960 420', role: 'group' });
  box.append(svg);
  const tip = tooltip(box);
  const marks = svgNode('g');
  const list = barList('Countries');
  let world = null;
  let spots = [];
  let drawnAs = null;

  function mark(spot, project) {
    const [x, y] = project(spot.lo, spot.la);
    const words = who === 'you' ? `${spot.n} of yours` : count(spot.n, 'person', 'people');
    const g = svgNode('g', { class: 'gm-pt', tabindex: 0, role: 'img', 'aria-label': `${spot.name}: ${words}` });
    g.append(svgNode('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: (5 + 3 * Math.sqrt(spot.n)).toFixed(1) }));
    const show = () => {
      const rect = svg.getBoundingClientRect();
      tip.show((x / 960) * rect.width, (y / 420) * rect.height, [{ v: spot.name, k: '', tone: 'none' }, { v: words, k: '', tone: 'none' }]);
    };
    g.addEventListener('pointerenter', show);
    g.addEventListener('focus', show);
    g.addEventListener('pointerleave', () => tip.hide());
    g.addEventListener('blur', () => tip.hide());
    return g;
  }

  function draw(animate) {
    if (!world) return;
    const says = JSON.stringify([who, spots]);
    if (says === drawnAs) return;
    drawnAs = says;
    tip.hide();
    // The biggest first, so it never hides a small one beside it.
    marks.replaceChildren(...spots.map((spot) => mark(spot, world.project)));
    if (animate) fadeIn(marks);
  }

  loadWorld().then((loaded) => {
    world = loaded;
    svg.append(svgNode('path', { class: 'land', d: world.LAND }), svgNode('path', { class: 'borders', d: world.BORDERS }), marks);
    draw(false);
    fadeIn(svg);
  }).catch(() => box.replaceChildren(el('p', { class: 'empty' }, 'The map could not be loaded.')));

  function update(animate) {
    const people = chosen().shown;
    spots = points(people);
    svg.setAttribute('aria-label', `A map of the world with ${spots.length} cit${spots.length === 1 ? 'y' : 'ies'} marked`);
    draw(animate);
    list.update(countries(people), animate);
  }

  return { nodes: [el('div', { class: 'gm-two' }, box, list.node)], update };
}

// ---------------------------------------------------------------- what they play on

function machinesView() {
  const lists = [['Device', devices], ['Graphics', graphicsFamilies], ['How it ran', howItRan]].map(([title, of]) => ({ title, of, list: barList(title) }));
  return {
    nodes: [el('div', { class: 'gm-three' }, ...lists.map(({ title, list }) => el('div', {}, el('h3', {}, title), list.node)))],
    update(animate) {
      const people = chosen().shown;
      for (const { of, list } of lists) list.update(of(people), animate);
    },
  };
}

// ---------------------------------------------------------------- the cards

const CARDS = [
  { id: 'summary', title: 'Summary', corner: true, view: summaryView, skeleton: { lines: 2, rows: 5, row: 56 } },
  { id: 'people', title: 'People', sub: 'Who came, what they did, and what they did it on. Press a line for each visit.', view: peopleView, skeleton: { rows: 12, row: 56 } },
  { id: 'where', title: 'Where they are', view: whereView, skeleton: { chart: 300 } },
  { id: 'machines', title: 'What they play on', sub: 'Only people whose browser said so.', view: machinesView, skeleton: { bars: 9, cols: 3 } },
];
// Each card's view of the answer on screen, by id.
const views = new Map();

function cardShell(def) {
  return el('section', { class: 'card', id: `card-${def.id}`, 'aria-labelledby': `title-${def.id}` },
    el('h2', { id: `title-${def.id}`, class: def.corner ? 'gm-corner' : null }, def.corner ? el('span', { class: 'sr-only' }, def.title) : def.title),
    def.sub ? el('p', { class: 'sub' }, def.sub) : null,
    loading(def.skeleton));
}

/** Once what a card is doing has ended, remembers the height it has in this view (charts.js). */
function remember(id) {
  const card = document.getElementById(`card-${id}`);
  const gen = generation;
  Promise.allSettled(finite(card).map((a) => a.finished)).then(() => {
    if (gen === generation && !card.querySelector('.skeleton')) settle(card, id);
  });
}

function redraw() {
  if (!answer || answer.people === null) return;
  for (const [id, view] of views) {
    view.update(true);
    remember(id);
  }
}

async function loadCard(def, gen, card, live, saved) {
  const body = card.querySelector('.body');
  body.setAttribute('aria-busy', 'true');
  views.delete(def.id);
  // A drawn card goes back to its skeleton while it reloads, held at the height this view had
  // last, else the one it has now (charts.js hold()).
  if (body.querySelector('.skeleton')) hold(card, def.id);
  else {
    const now = card.getBoundingClientRect().height;
    hold(card, def.id, now);
    await fadeOut(body)?.finished.catch(() => {});
    if (gen !== generation) return;
    body.replaceChildren(el('p', { class: 'sr-only' }, 'Loading'), skeleton(def.skeleton));
    fadeIn(body, tokens().short3);
    hold(card, def.id, now);
  }
  await savedThenLive({
    card, key: def.id, body, live, saved,
    current: () => gen === generation,
    draw: ([got]) => {
      answer = got;
      if (got.people === null) {
        views.delete(def.id);
        body.replaceChildren(notConfigured());
        return;
      }
      // A game the address names and the answer does not know is no choice.
      if (game && !got.games.some((g) => g.id === game)) {
        game = '';
        writeParam('game', null);
      }
      gameButtons(got.games);
      // The live answer over a saved one: the view stays, so an open line and the focus stay.
      const drawn = views.get(def.id);
      if (drawn) {
        drawn.update(false);
        return;
      }
      const view = def.view();
      body.replaceChildren(...view.nodes);
      view.update(false);
      views.set(def.id, view);
    },
    fail: (error) => body.replaceChildren(errorLine(`${def.title} could not be read.`, error.message)),
  });
}

/** One query for the four cards; each shows its own skeleton, then its own draw or error line. */
async function load() {
  generation += 1;
  const gen = generation;
  answer = null;
  const live = data.query(app, 'people', days).then((got) => [got]);
  live.catch(() => {});
  const saved = savedAll([data.saved(app, 'people', days)]);
  await Promise.allSettled(CARDS.map((def) => loadCard(def, gen, document.getElementById(`card-${def.id}`), live, saved)));
}

// ---------------------------------------------------------------- saying whose a browser is

async function markAs(p, mark) {
  const { id } = p;
  const key = keyOf(p);
  const before = marks.get(id);
  const turn = ++turns;
  problems.delete(key);
  const lines = () => views.get('people')?.lines() ?? [];
  // For a line that left with the focus in it: the one now in its place takes it (the last, when
  // it was the last), else the card's title.
  const handOn = (at) => {
    const now = lines();
    const heir = now[Math.min(at, now.length - 1)]?.querySelector('summary') ?? document.getElementById('title-people');
    if (!heir.matches('summary')) heir.setAttribute('tabindex', '-1');
    heir.focus({ preventScroll: true });
    return heir;
  };
  const at = lines().indexOf(views.get('people')?.line(key)?.node);
  marks.set(id, mark);
  redraw();
  const heir = handOn(at);
  said.textContent = mark === 'me' ? 'Marked as yours. It is under You now.' : 'Marked as not yours. It is with the players now.';
  try {
    await data.manual(app, 'mark', { id, mark });
  } catch (error) {
    // Back where it was, with why, unless the reader has said something else of it since.
    if (marks.get(id) !== mark) return;
    if (before === undefined) marks.delete(id);
    else marks.set(id, before);
    problems.set(key, { message: error.message, turn });
    said.textContent = 'That could not be saved.';
    redraw();
    const line = views.get('people')?.line(key);
    if (line?.node.isConnected) {
      line.node.open = true;
      // And the focus goes back with it, unless the reader has since taken it elsewhere.
      if (document.activeElement === heir) line.det.querySelector('button')?.focus({ preventScroll: true });
    }
    return;
  }
  const older = [...problems].filter(([, problem]) => problem.turn < turn);
  for (const [other] of older) problems.delete(other);
  if (older.length) redraw();
  // The sample has nothing to read again: it would not know the mark.
  if (data.kind === 'sample') return;
  const gen = generation;
  try {
    const got = await data.query(app, 'people', days);
    if (gen !== generation || got.people === null) return;
    answer = got;
    // The service may now take another person for the owner's, the one with the focus too.
    const place = lines().findIndex((n) => n.contains(document.activeElement));
    const held = lines()[place];
    redraw();
    if (held && !lines().includes(held)) handOn(place);
  } catch {
    // The list already shows the mark; the next load reads it.
  }
}

// ---------------------------------------------------------------- the controls

function button(row, label, press) {
  const node = el('button', { type: 'button' }, label);
  node.addEventListener('click', press);
  rows[row].append(node);
  return node;
}

const rangeButtons = new Map(RANGES.map((r) => [r.days, button('range', r.label, () => {
  if (days === r.days) return;
  days = r.days;
  all = false;
  problems.clear();
  writeParam('range', days === DEFAULT_DAYS ? null : String(days));
  pressed();
  load();
})]));
const whoButtons = new Map(WHOS.map((w) => [w.who, button('who', w.label, () => choose({ who: w.who }))]));
const gameChips = new Map();

/** A button a game, then any the answer names that was not known. */
function gameButtons(games) {
  for (const g of [{ id: '', short: 'All' }, ...games]) {
    if (!gameChips.has(g.id)) gameChips.set(g.id, button('game', g.short, () => choose({ game: g.id })));
  }
  pressed();
}

function pressed() {
  for (const [value, node] of rangeButtons) node.setAttribute('aria-pressed', String(value === days));
  for (const [value, node] of whoButtons) node.setAttribute('aria-pressed', String(value === who));
  for (const [value, node] of gameChips) node.setAttribute('aria-pressed', String(value === game));
}

/** Whose sessions or which game: what has come is drawn again, nothing is asked. */
function choose(next) {
  if ((next.who ?? who) === who && (next.game ?? game) === game) return;
  who = next.who ?? who;
  game = next.game ?? game;
  all = false;
  problems.clear();
  writeParam('who', who === 'players' ? null : who);
  writeParam('game', game || null);
  pressed();
  redraw();
}

// ---------------------------------------------------------------- the page

/**
 * Every card is on the page, held at its last height, from the first paint: restoring the sign-in
 * takes a second or so, and cards that appeared only after it would push the page about.
 */
function shells() {
  grid.replaceChildren(...CARDS.map(cardShell));
  for (const def of CARDS) hold(document.getElementById(`card-${def.id}`), def.id);
}

async function start() {
  try {
    const apps = await loadApps();
    app = apps.find((a) => a.slug === SLUG);
    if (!app) throw new Error(`${SLUG} is not in apps.json`);
  } catch (error) {
    grid.replaceChildren(el('section', { class: 'card' }, errorLine('apps.json could not be read.', error.message)));
    return;
  }
  load();
}

gameButtons(GAMES);
shells();
if (preview) {
  accountMenu(account, { preview: true });
  start();
} else {
  requireSession(root, (user) => {
    accountMenu(account, { account: user });
    start();
  });
}
