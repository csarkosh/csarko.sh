/**
 * The Games page's reading of its one answer (admin/CONTRACT.md, "Games"): which people a choice
 * of whose sessions and which game leaves, the sentence over them, the row per game, the countries,
 * machines and how it ran, and each person's words. Pure, no DOM: admin/test/games.test.mjs.
 *
 * A person is one browser in one game. `own` is null for a player, else why the person is taken
 * for the owner or a test; the page shows the two apart.
 */

export const RANGES = [{ days: 1, label: '24 hours' }, { days: 7, label: '7 days' }, { days: 30, label: '30 days' }];
export const DEFAULT_DAYS = 30;
export const WHOS = [{ who: 'players', label: 'Players' }, { who: 'you', label: 'You' }];
/** The games as the controls name them before the answer has come; the answer's list takes over. */
export const GAMES = [
  { id: 'dayhike', name: 'Day Hike', short: 'Day Hike', ending: true, page: '/game-dayhike/' },
  { id: 'portashford', name: 'Port Ashford', short: 'Port Ashford', ending: false, page: '/game-portashford/' },
  { id: 'ascentfromdarkness', name: 'The Ascent from Darkness', short: 'Ascent', ending: true, page: null },
  { id: 'downbelow', name: "There's Something Down Below", short: 'Down Below', ending: true, page: null },
  { id: 'redhunt', name: 'The Red Hunt', short: 'The Red Hunt', ending: true, page: null },
];
/** The games with a picture in pictures/; any other shows its first letter. */
export const PICTURES = new Set(GAMES.map((g) => g.id));
export const PEOPLE_SHOWN = 12;
export const VISITS_SHOWN = 6;

export const keyOf = (p) => `${p.game}:${p.id}`;

export const ofWhom = (people, who) => people.filter((p) => (who === 'you') === (p.own !== null));
export const ofGame = (people, game) => (game ? people.filter((p) => p.game === game) : people);

/** The newest line of each browser. */
export function onePerBrowser(people) {
  const seen = new Set();
  return people.filter((p) => !seen.has(p.id) && seen.add(p.id));
}
const browsers = (people) => onePerBrowser(people).length;

/** The game's entry in `games`, or one made from an id nobody listed. */
export function gameOf(id, games = GAMES) {
  const known = games.find((g) => g.id === id);
  if (known) return known;
  const name = id.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || id;
  return { id, name, short: name, ending: true, page: null };
}

/** The browsers Players leaves out on a guess or a mark, not the ones a game itself says are the owner's. */
export const leftOut = (people, game) => browsers(ofGame(people, game).filter((p) => p.own !== null && p.own !== 'owner'));

/** The people after the reader said `mark` ("me" or "not") of the browser `id`. */
export function remarked(people, id, mark) {
  return people.map((p) => (p.id !== id ? p : { ...p, own: mark === 'not' ? null : p.own === 'owner' ? 'owner' : 'marked' }));
}

export function median(values) {
  const list = values.filter((v) => v !== null && v !== undefined).sort((a, b) => a - b);
  return list.length ? list[list.length >> 1] : null;
}

export function minutesWords(m) {
  if (m === null || m === undefined) return '';
  return m < 1 ? 'under 1 min' : `${Math.round(m).toLocaleString('en-US')} min`;
}

export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const WHY = { 'no-webgpu': 'no WebGPU graphics', 'no-adapter': 'no graphics card it could use', software: 'graphics in software only', short: 'graphics card falls short' };
export const whyWords = (why) => WHY[why] ?? "it couldn't run";

/**
 * The line over the games, as parts: strings, and `{ b }` for what stands out. `people` are
 * already those of `who` and `game`.
 */
export function sentence(people, { who, game, days, games = GAMES }) {
  const to = game ? ` to ${gameOf(game, games).name}` : '';
  const span = `in the last ${days === 1 ? 'day' : `${days} days`}`;
  const you = who === 'you';
  if (!people.length) return [you ? `Nothing of yours${game ? ` in ${gameOf(game, games).name}` : ''} ${span}.` : `Nobody came${to} ${span}.`];
  const played = people.filter((p) => p.kind === 'played');
  const stopped = people.filter((p) => p.kind === 'stopped');
  const finished = people.filter((p) => p.finished);
  const size = you ? browsers : (list) => list.length;
  const n = size(people);
  const parts = [{ b: you ? `You came from ${count(n, 'browser')}` : count(n, 'person came', 'people came') }, `${to} ${span}.`];

  if (!played.length) parts.push(you ? ' Nothing was played.' : ' Nobody played.');
  else if (you) {
    const total = minutesWords(played.reduce((sum, p) => sum + p.minutes, 0));
    if (n === 1) parts.push(' ', { b: 'You played' }, ` for ${total}.`);
    else parts.push(' ', { b: `${browsers(played)} of them played` }, `, ${total} in all.`);
  } else {
    const typical = median(played.map((p) => p.minutes));
    if (played.length === 1) parts.push(' ', { b: '1 played' }, `, for ${minutesWords(typical)}.`);
    else parts.push(' ', { b: `${played.length} played` }, typical < 1 ? ': half of them under 1 min.' : `: half of them ${minutesWords(typical)} or more.`);
  }

  if (stopped.length) {
    const reason = stopped.every((p) => p.why === 'no-webgpu') ? 'their browser offers no WebGPU graphics' : "their browser or graphics card can't run it";
    parts.push(' ', { b: `${size(stopped)} couldn't start` }, `: ${reason}.`);
  }

  if (finished.length && you) parts.push(' ', { b: game && finished.length === 1 ? 'You finished it.' : `You finished ${count(finished.length, 'game')}.` });
  else if (finished.length) parts.push(' ', { b: `${finished.length} finished.` });
  else if (!you && played.some((p) => gameOf(p.game, games).ending)) parts.push(' Nobody finished.');
  return parts;
}

/** A row a game, most people first (ties in the list's order). */
export function gameRows(people, games) {
  return games.map((game) => {
    const came = people.filter((p) => p.game === game.id);
    const played = came.filter((p) => p.kind === 'played');
    return {
      ...game,
      came: came.length,
      played: played.length,
      looked: came.filter((p) => p.kind === 'looked').length,
      stopped: came.filter((p) => p.kind === 'stopped').length,
      finished: came.filter((p) => p.finished).length,
      minutes: median(played.map((p) => p.minutes)),
      fps: median(played.map((p) => p.fps)),
    };
  }).sort((a, b) => b.came - a.came);
}

/** How it ran, by pictures a second: a tone for the mark and the word, or null when not told. */
export function runs(fps) {
  if (fps === null || fps === undefined) return null;
  if (fps >= 50) return { tone: 'good', word: 'Smooth' };
  return fps >= 30 ? { tone: 'slow', word: 'Uneven' } : { tone: 'bad', word: 'Choppy' };
}

/** `[name, count]`, most first: the first `top`, the rest summed as Others. */
export function tally(names, top = 5) {
  const by = new Map();
  for (const name of names) by.set(name, (by.get(name) ?? 0) + 1);
  const all = [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const rest = all.slice(top).reduce((sum, [, n]) => sum + n, 0);
  return rest ? [...all.slice(0, top), ['Others', rest]] : all.slice(0, top);
}

let regions;
export function countryName(code) {
  try {
    regions ??= new Intl.DisplayNames('en', { type: 'region' });
    return regions.of(code);
  } catch {
    return code;
  }
}

export const countries = (people) => tally(people.map((p) => (p.place ? countryName(p.place.country) : 'Unknown')));
export const devices = (people) => tally(people.filter((p) => p.os).map((p) => p.os));

/** The make of a graphics card as the page groups them. */
export function family(graphics) {
  if (/Apple/.test(graphics)) return 'Apple';
  if (/RTX/.test(graphics)) return 'NVIDIA RTX';
  if (/GTX|GeForce/.test(graphics)) return 'NVIDIA, older';
  if (/Radeon/.test(graphics)) return 'AMD';
  return /Mali|Adreno|Xclipse|PowerVR/.test(graphics) ? 'Phone chip' : 'Other';
}
export const graphicsFamilies = (people) => tally(people.filter((p) => p.graphics).map((p) => family(p.graphics)));
export const howItRan = (people) => tally(people.filter((p) => p.kind === 'played' && runs(p.fps)).map((p) => runs(p.fps).word));

export const placeWords = (place) => (!place ? 'Place unknown' : place.city ? `${place.city}, ${countryName(place.country)}` : countryName(place.country));

/** The map's dots: people of one spot together, the most first. */
export function points(people) {
  const by = new Map();
  for (const { place } of people) {
    if (!place || typeof place.la !== 'number' || typeof place.lo !== 'number') continue;
    const key = `${place.lo.toFixed(1)},${place.la.toFixed(1)}`;
    const at = by.get(key) ?? { key, la: place.la, lo: place.lo, name: placeWords(place), n: 0 };
    at.n += 1;
    by.set(key, at);
  }
  return [...by.values()].sort((a, b) => b.n - a.n);
}

/** `people`, newest first, under the day in `timeZone` each was last seen. */
export function byDay(people, timeZone) {
  const key = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const label = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' });
  const days = [];
  for (const p of people) {
    const at = Date.parse(p.last);
    const day = key.format(at);
    if (days.at(-1)?.day !== day) days.push({ day, label: label.format(at), people: [] });
    days.at(-1).people.push(p);
  }
  return days;
}

export const visitsWords = (p) => (p.count > 1 ? `${p.count} visits${p.days > 1 ? ` on ${p.days} days` : ''}` : '1 visit');

/** The system, and the graphics card under it, or why neither is known. */
export const machineWords = (p) => [p.os ?? 'System not told', p.graphics ?? (p.os ? 'graphics not told' : 'left before it was read')];

const died = (n) => (n === 1 ? 'died once' : n === 2 ? 'died twice' : `died ${n} times`);

/** What stands under a person's headline. */
export function detailWords(p) {
  if (p.kind === 'stopped') return whyWords(p.why);
  if (p.kind !== 'played') return '';
  return [`${minutesWords(p.minutes)} of play`, p.deaths ? died(p.deaths) : '', p.errors ? 'met an error' : ''].filter(Boolean).join(', ');
}

/** One visit of a person, after its date and time. */
export function visitWords(v) {
  return [
    v.kind === 'stopped' ? `turned away: ${whyWords(v.why)}` : v.pressed ? 'pressed Play' : 'looked at the title',
    v.loaded ? `loaded in ${v.loaded} s` : '',
    v.minutes ? `played ${minutesWords(v.minutes)}` : '',
    v.fps !== null ? `${v.fps} pictures a second` : '',
    v.deaths ? `died ${v.deaths}×` : '',
    v.errors ? (v.errors === 1 ? 'met an error' : `met ${v.errors} errors`) : '',
    v.finished ? 'finished it' : '',
  ].filter(Boolean).join(', ');
}

/** Why a person is under You, where the page's guess or the reader's mark put them there. */
export const OWN_WORDS = { like: 'Looks like yours', test: 'Looks like a test machine', marked: 'You marked it' };

/** The link to a game's own page, or null when it has none. */
export function deeper(game) {
  if (!game?.page) return null;
  return { href: game.page, text: game.id === 'dayhike' ? "Open Day Hike's trail map and sessions" : `Open ${game.name}'s sessions` };
}
