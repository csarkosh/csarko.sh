/**
 * The Games page's reading of its one answer (admin/CONTRACT.md, "Games"): which people a choice
 * of whose sessions and which game leaves, the sentence over them, the row per game, the countries,
 * machines and how it ran, and each person's words. Pure, no DOM: admin/test/games.test.mjs.
 *
 * A person is one browser in one game: each game gives a browser its own id, so ids are not
 * shared between games. `own` is null for a player, else why the person is taken for the owner or
 * a test; the page shows the two apart.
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
  { id: 'redhunt', name: 'The Red Hunt', short: 'The Red Hunt', ending: false, page: null },
];
/** The games with a picture in pictures/; any other shows its first letter. */
export const PICTURES = new Set(GAMES.map((g) => g.id));
export const PEOPLE_SHOWN = 12;
export const VISITS_SHOWN = 6;

export const keyOf = (p) => `${p.game}:${p.id}`;

export const ofWhom = (people, who) => people.filter((p) => (who === 'you') === (p.own !== null));
export const ofGame = (people, game) => (game ? people.filter((p) => p.game === game) : people);

/** The game's entry in `games`, or one made from an id nobody listed. */
export function gameOf(id, games = GAMES) {
  const known = games.find((g) => g.id === id);
  if (known) return known;
  const name = id.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || id;
  return { id, name, short: name, ending: true, page: null };
}

/** How many Players leaves out on a guess or a mark, not the ones a game itself says are the owner's. */
export const leftOut = (people, game) => ofGame(people, game).filter((p) => p.own !== null && p.own !== 'owner').length;
const num = (n) => n.toLocaleString('en-US');
export const leftOutWords = (n) => n === 1 ? '1 more looks like you or a test, so it is not counted.' : `${num(n)} more look like you or tests, so they are not counted.`;

/** The line that says people (and the map and machines) count a game at a time, when more than one is shown. */
export const perGameWords = (shown, who) => (new Set(shown.map((p) => p.game)).size < 2 ? null
  : who === 'you' ? 'A browser used in two games counts once in each.' : 'Someone who plays two games counts once in each.');

/** The people after the reader said `mark` ("me" or "not") of the id `id`. */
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

const WHY = { 'no-webgpu': 'no WebGPU graphics', 'no-adapter': 'no graphics access', software: 'graphics in software only', short: 'graphics card falls short' };
export const whyWords = (why) => (Object.hasOwn(WHY, why) ? WHY[why] : "it couldn't run");

const times = (n) => (n === 1 ? 'once' : `${n.toLocaleString('en-US')} times`);
const lowered = (part) => {
  const low = (text) => text.charAt(0).toLowerCase() + text.slice(1);
  return typeof part === 'string' ? low(part) : { b: low(part.b) };
};

/** Why those in `list` (visits or people) could not run it, in the sentence's words. */
const cantRun = (list, whose) => (list.every((x) => x.why === 'no-webgpu')
  ? `${whose} browser offers no WebGPU graphics` : `${whose} browser or graphics card can't run it`);

/** Under Players: who came, what was played, who could not start and who finished. */
function playersSentence(people, { to, span, games }) {
  if (!people.length) return [`Nobody came${to} ${span}.`];
  const played = people.filter((p) => p.kind === 'played');
  const stopped = people.filter((p) => p.kind === 'stopped');
  const finished = people.filter((p) => p.finished);
  const parts = [{ b: count(people.length, 'person came', 'people came') }, `${to} ${span}.`];

  if (!played.length) parts.push(' Nobody played.');
  else {
    const typical = median(played.map((p) => p.minutes));
    if (played.length === 1) parts.push(' ', { b: '1 played' }, `, for ${minutesWords(typical)}.`);
    else parts.push(' ', { b: `${num(played.length)} played` }, typical < 1 ? ': half of them under 1 min.' : `: half of them ${minutesWords(typical)} or more.`);
  }

  if (stopped.length) parts.push(' ', { b: `${num(stopped.length)} couldn't start` }, `: ${cantRun(stopped, 'their')}.`);

  if (finished.length) parts.push(' ', { b: `${num(finished.length)} finished.` });
  else if (played.some((p) => gameOf(p.game, games).ending)) parts.push(' Nobody finished.');
  return parts;
}

/**
 * Under You: sessions (page loads) and games. Not browsers: each game gives one its own id, so
 * nothing says which two games were played on the same one.
 */
function yourSentence(people, { game, span, games }) {
  const name = game ? gameOf(game, games).name : '';
  if (!people.length) return [`Nothing of yours${name ? ` in ${name}` : ''} ${span}.`];
  const sessions = people.reduce((sum, p) => sum + p.count, 0);
  const opened = name || count(new Set(people.map((p) => p.game)).size, 'game');
  const parts = [{ b: `You opened ${opened} ${times(sessions)}` }, ` ${span}.`];

  const played = people.filter((p) => p.kind === 'played');
  if (!played.length) parts.push(' Nothing was played.');
  else {
    const total = minutesWords(played.reduce((sum, p) => sum + p.minutes, 0));
    parts.push(' ', { b: 'You played' }, ` for ${total}${sessions > 1 ? ' in all' : ''}.`);
  }

  const stopped = people.flatMap((p) => p.visits).filter((v) => v.kind === 'stopped');
  if (stopped.length) parts.push(' ', { b: `${count(stopped.length, 'time')} it couldn't start` }, `: ${cantRun(stopped, 'your')}.`);

  const finished = new Set(people.filter((p) => p.finished).map((p) => p.game)).size;
  if (finished) parts.push(' ', { b: game ? 'You finished it.' : `You finished ${count(finished, 'game')}.` });
  return parts;
}

/**
 * The line over the games, as parts: strings, and `{ b }` for what stands out. `people` are
 * already those of `who` and `game`; `of`, when the answer was cut, is how many people it holds.
 */
export function sentence(people, { who, game, days, games = GAMES, of = null }) {
  const to = game ? ` to ${gameOf(game, games).name}` : '';
  const span = `in the last ${days === 1 ? 'day' : `${days} days`}`;
  const parts = who === 'you' ? yourSentence(people, { game, span, games }) : playersSentence(people, { to, span, games });
  return of === null ? parts : [`Of the newest ${of.toLocaleString('en-US')}: `, lowered(parts[0]), ...parts.slice(1)];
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

/** The words beside a game's bar. */
export function rowWords({ came, played, stopped }) {
  if (!came) return 'Nobody yet';
  return `${num(came)} came, ${num(played)} played${stopped ? `, ${num(stopped)} couldn't start` : ''}`;
}

/** A game's Finished cell: none for a game nobody played here. */
export const rowFinished = ({ ending, played, finished }) => (!ending ? 'no ending' : played ? num(finished) : '');

/** A dot of the map, in words, and the map's own label. */
export const spotWords = (who, n) => (who === 'you' ? `${num(n)} of yours` : count(n, 'person', 'people'));
export const mapLabel = (n) => `A map of the world with ${count(n, 'city', 'cities')} marked`;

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
  if (/GTX|GeForce|Quadro|NVIDIA/.test(graphics)) return 'NVIDIA, older';
  if (/Radeon/.test(graphics)) return 'AMD';
  // An Adreno X is a laptop's chip, not a phone's.
  return /Mali|Adreno \d|Xclipse|PowerVR/.test(graphics) ? 'Phone chip' : 'Other';
}
// All six of family()'s names shown, so that no "Others" stands beside "Other".
export const graphicsFamilies = (people) => tally(people.filter((p) => p.graphics).map((p) => family(p.graphics)), 6);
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

export const visitsWords = (p) => (p.count > 1 ? `${num(p.count)} visits${p.days > 1 ? ` on ${num(p.days)} days` : ''}` : '1 visit');

/** The system, and the graphics card under it, or why neither is known. */
export const machineWords = (p) => [p.os ?? 'System not told', p.graphics ?? (p.os ? 'graphics not told' : 'left before it was read')];

const died = (n) => (n === 1 ? 'died once' : n === 2 ? 'died twice' : `died ${num(n)} times`);

/** What stands under a person's headline. */
export function detailWords(p) {
  if (p.kind === 'stopped') return whyWords(p.why);
  if (p.kind !== 'played') return '';
  return [`${minutesWords(p.minutes)} of play`, p.deaths ? died(p.deaths) : '', p.errors ? 'met an error' : ''].filter(Boolean).join(', ');
}

/** One visit of a person, after its date and time. */
export function visitWords(v) {
  return [
    // A load can have play with no press of Play in its log: it did not only look.
    v.kind === 'stopped' ? `turned away: ${whyWords(v.why)}` : v.pressed ? 'pressed Play' : v.kind === 'looked' ? 'looked at the title' : v.minutes ? '' : 'played',
    v.loaded ? `loaded in ${v.loaded} s` : '',
    v.minutes ? `played ${minutesWords(v.minutes)}` : '',
    v.fps !== null ? `${v.fps} pictures a second` : '',
    v.deaths ? `died ${num(v.deaths)}×` : '',
    v.errors ? (v.errors === 1 ? 'met an error' : `met ${num(v.errors)} errors`) : '',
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
