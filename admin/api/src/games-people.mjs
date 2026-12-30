/**
 * The Games page's answers (admin/CONTRACT.md, Games) from games-visits.sql's rows, one a page
 * load: pure functions, no I/O. A person is one browser in one game: each game gives a browser its
 * own visitor id, so one computer that played two games is two people. `own` says why a person is
 * taken for the owner or a test rather than a player, and is decided per id (the owner flag, a
 * mark) or, for "like", from a person's place and system.
 */

/** The games in the page's order; `ending` when a game can be finished, `page` its own deeper page. */
export const GAMES = [
  { id: "dayhike", name: "Day Hike", short: "Day Hike", ending: true, page: "/game-dayhike/" },
  { id: "portashford", name: "Port Ashford", short: "Port Ashford", ending: false, page: "/game-portashford/" },
  { id: "ascentfromdarkness", name: "The Ascent from Darkness", short: "Ascent", ending: true, page: null },
  { id: "downbelow", name: "There's Something Down Below", short: "Down Below", ending: true, page: null },
  // The live build sends no finish or checkpoint; only its earlier prototype did.
  { id: "redhunt", name: "The Red Hunt", short: "The Red Hunt", ending: false, page: null },
];

/** A person keeps this many of their visits, newest first. */
export const VISITS_KEPT = 20;
export const OWNS = ["owner", "marked", "test", "like"];

/** GAMES' entry, or one made from an id nobody listed. */
export function gameOf(id) {
  const known = GAMES.find((g) => g.id === id);
  if (known) return known;
  const name = id.split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || id;
  return { id, name, short: name, ending: true, page: null };
}

/** GAMES, then every other game `people` played. */
export function gamesOf(people) {
  const others = [...new Set(people.map((p) => p.game))].filter((id) => !GAMES.some((g) => g.id === id)).sort();
  return [...GAMES, ...others.map(gameOf)];
}

// Read once the (TM) and (R) marks are off. The longer of two names that start alike comes first.
const GRAPHICS = new RegExp(`(${[
  "RTX A?\\d+( Ti)?( SUPER)?", "GTX \\d+( Ti)?( SUPER)?", "GeForce GT \\d+", "GeForce \\w+", "Quadro \\w+", "NVIDIA T\\d{3,4}",
  "Radeon RX \\w+( XTX| XT)?", "Radeon (Pro|PRO) \\w+", "Radeon (HD|Vega|R\\d) \\d+", "Radeon \\w+", "Radeon",
  "Apple M\\d( Pro| Max| Ultra)?", "Apple GPU", "Mali-\\w+", "Xclipse \\w+", "PowerVR", "Adreno (X\\d(-\\d+)?|\\d{3})",
  "Tesla T4", "Basic Render", "Intel Arc( [AB]\\d{3}M?| \\d{3}[TV])?", "Intel HD Graphics( \\d+)?", "Iris Xe", "Iris[^,(]*", "UHD Graphics \\d*",
].join("|")})`);
/** A data centre's card: a machine nobody plays on. */
const DATACENTRE = /\bTesla\b|\bGRID\b|vGPU/;
const PLATFORMS = [["win32-", "Windows"], ["darwin-", "Mac"], ["linux-", "Linux"]];
/** An Apple handheld whose user agent did not say which. */
const EITHER_APPLE = "iPhone or iPad";

/** The system and graphics card to show for what a browser told; null for what it did not. */
export function systemOf({ os, mobile, gpu, handset }) {
  // "GeForce" goes first: the match is the leftmost one, and "GeForce RTX" alone names no card.
  const card = String(gpu ?? "").replace(/\((?:tm|r)\)/gi, "").replace(/\s+/g, " ").replace("RX RX ", "RX ").replace(/GeForce (?=RTX|GTX)/, "");
  const found = GRAPHICS.exec(card);
  const graphics = found ? found[1].replace("Radeon Graphics", "Radeon").trim() : null;
  // The user agent's word first: it needs no graphics, and alone tells an iPhone from an iPad.
  if (handset) return { os: handset === "Android" ? "Android phone" : handset, graphics };
  const named = PLATFORMS.find(([prefix]) => os?.startsWith(prefix))?.[1];
  // Before the platform: an iPhone's or iPad's browser reports darwin, as a Mac's does, and an Android's linux.
  if (mobile === true && named !== "Windows") return { os: named === "Mac" || /Apple/.test(card) ? EITHER_APPLE : "Android phone", graphics };
  return { os: named ?? (os ? "Linux" : null), graphics };
}

const tenth = (n) => Math.round(n * 10) / 10;

/** Minutes played: a beat every 30 s, and a match may run up to a minute past its last one. */
export function minutesOf({ beats, started, dur_ms: dur }) {
  const beaten = Number(beats ?? 0) * 0.5;
  return tenth(started && dur ? Math.max(beaten, Math.min(Number(dur) / 60_000, beaten + 1)) : beaten);
}

/** `played` (a match started, some minutes, a finish, a death or a checkpoint), else `stopped` (turned away), else `looked`. */
export function visitKind(visit) {
  if (visit.started || visit.finished || Number(visit.beats ?? 0) > 0 || Number(visit.deaths ?? 0) > 0) return "played";
  if ((visit.light ?? null) !== null || (visit.checkpoint ?? null) !== null) return "played";
  return visit.away ? "stopped" : "looked";
}

// How far (0 to 1) a load must get before it counts as having gone anywhere. Down Below reports a
// little way for a walk around its entrance; The Ascent's dock is the first stretch of its way.
const DOWN_THE_SHAFT = 0.1;
const OFF_THE_DOCK = 0.05;

/** What a person got to, in a few words. */
export function headline({ game, kind, finished, pressed, phases = [], acts = [], far = null, light = null, checkpoint = null }) {
  if (kind === "stopped") return "Couldn't start";
  if (kind === "looked") return pressed ? "Pressed Play, left while loading" : "Looked at the title and left";
  if (finished) return "Finished it";
  const reached = (...names) => names.some((n) => phases.includes(n));
  switch (game) {
    case "dayhike":
      if (reached("chase")) return "Reached the chase";
      if (reached("scene")) return "Reached the summit";
      return far > 0.02 ? `Climbed ${Math.round(far * 100)}% of the way` : "Stayed near the start";
    case "ascentfromdarkness":
      if (light) return `Reached light ${light}`;
      return far > OFF_THE_DOCK ? "Left the dock" : "Stayed on the dock";
    case "downbelow":
      // "descent" is the game's first phase, sent as a run starts: it says nothing of how far.
      if (reached("ride", "return", "turn", "grab")) return "Reached the finale";
      if (acts.includes("power") || reached("lift", "fetch")) return "Got the lift working";
      if (acts.includes("pump")) return "Drained the water";
      if (acts.includes("winch")) return "Freed the winch";
      return far > DOWN_THE_SHAFT || reached("stealth") ? "Went down the shaft" : "Stayed at the entrance";
    case "redhunt":
      return checkpoint ? `Reached checkpoint ${checkpoint}` : "Walked the woods";
    case "portashford":
      return "Drove and walked around";
    default:
      return "Played";
  }
}

const idOf = (v) => v.vid || v.sid;
const keyOf = (v) => `${v.game}\n${idOf(v)}`;

/** The visits of each person, newest first. */
function grouped(visits) {
  const out = new Map();
  for (const v of visits) {
    const key = keyOf(v);
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(v);
  }
  for (const list of out.values()) list.sort((a, b) => Date.parse(b.first_at) - Date.parse(a.first_at) || String(a.sid).localeCompare(String(b.sid)));
  return out;
}

/** The newest known place of a person's visits (newest first), or null. */
function placeOf(list) {
  const v = list.find((x) => x.country);
  if (!v) return null;
  return { city: v.city?.replace(/\s*\(.*\)\s*$/, "") || null, region: v.region ?? null, country: v.country, la: v.la ?? null, lo: v.lo ?? null };
}

/** The newest known system and graphics, each on its own; a named iPhone or iPad over either of the two. */
function machineOf(list) {
  const told = list.map(systemOf);
  return { os: told.find((s) => s.os && s.os !== EITHER_APPLE)?.os ?? told.find((s) => s.os)?.os ?? null, graphics: told.find((s) => s.graphics)?.graphics ?? null };
}

const placed = (p) => Boolean(p?.country && p.region && p.city);
const samePlace = (a, b) => placed(a) && placed(b) && a.country === b.country && a.region === b.region && a.city === b.city;

/**
 * Why each person is not a player, by `game\nid`: null, or one of OWNS. In this order: marked
 * "not" (a player, whatever else says), an id with an owner-marked visit, one marked "me", one
 * with a data-centre card, and last "like": the place of an owner's or a marked person, with
 * either no system told or the same system and graphics. A "like" person makes nobody else one.
 */
export function ownersOf(visits, marks = {}) {
  const owners = new Set();
  const tests = new Set();
  for (const v of visits) {
    if (v.owner) owners.add(idOf(v));
    if (DATACENTRE.test(v.gpu ?? "")) tests.add(idOf(v));
  }
  const people = [...grouped(visits)].map(([key, list]) => {
    const id = idOf(list[0]);
    const mark = Object.hasOwn(marks, id) ? marks[id] : null;
    const own = mark === "not" ? null : owners.has(id) ? "owner" : mark === "me" ? "marked" : tests.has(id) ? "test" : undefined;
    return { key, own, place: placeOf(list), ...machineOf(list) };
  });
  const mine = people.filter((p) => (p.own === "owner" || p.own === "marked") && placed(p.place));
  const like = (p) => mine.some((m) => samePlace(m.place, p.place) && ((p.os === null && p.graphics === null) || (m.os === p.os && m.graphics === p.graphics)));
  return new Map(people.map((p) => [p.key, p.own !== undefined ? p.own : like(p) ? "like" : null]));
}

/** One row as the line a person's accordion shows. */
function visitOf(v) {
  return {
    at: v.first_at,
    kind: visitKind(v),
    pressed: Boolean(v.pressed),
    why: v.away ? (v.why ?? null) : null,
    loaded: v.ready_ms === null || v.ready_ms === undefined ? null : Math.round(v.ready_ms / 1000),
    minutes: minutesOf(v),
    fps: Number(v.beats ?? 0) >= 2 && v.fps !== null && v.fps !== undefined ? Math.round(v.fps) : null,
    deaths: Number(v.deaths ?? 0),
    errors: Number(v.errors ?? 0),
    finished: Boolean(v.finished),
  };
}

const sum = (list, field) => list.reduce((n, x) => n + x[field], 0);
const most = (list, field) => list.reduce((best, x) => (x[field] === null || x[field] === undefined || (best !== null && best >= x[field]) ? best : x[field]), null);
const split = (list, field) => [...new Set(list.flatMap((x) => String(x[field] ?? "").split(",")).filter(Boolean))];

/**
 * The people of `visits`, newest first, their days counted in `tz`. `owners` (ownersOf) may be
 * decided over more visits than these: a short range must not forget who the owner is.
 */
export function peopleOf(visits, { marks = {}, tz = "UTC", owners = ownersOf(visits, marks) } = {}) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const people = [...grouped(visits)].map(([key, list]) => {
    const lines = list.map(visitOf);
    const game = list[0].game;
    const stopped = lines.find((l) => l.kind === "stopped");
    const kind = lines.some((l) => l.kind === "played") ? "played" : stopped ? "stopped" : "looked";
    const finished = lines.some((l) => l.finished);
    const pressed = lines.some((l) => l.pressed);
    return {
      id: idOf(list[0]),
      game,
      own: owners.get(key) ?? null,
      place: placeOf(list),
      ...machineOf(list),
      kind,
      finished,
      headline: headline({ game, kind, finished, pressed, phases: split(list, "phases"), acts: split(list, "acts"), far: most(list, "far"), light: most(list, "light"), checkpoint: most(list, "checkpoint") }),
      why: kind === "stopped" ? stopped.why : null,
      minutes: tenth(sum(lines, "minutes")),
      deaths: sum(lines, "deaths"),
      errors: sum(lines, "errors"),
      fps: lines.find((l) => l.fps !== null)?.fps ?? null,
      first: list.at(-1).first_at,
      last: list.reduce((last, v) => (Date.parse(v.last_at) > Date.parse(last) ? v.last_at : last), list[0].last_at),
      count: list.length,
      days: new Set(list.map((v) => day.format(Date.parse(v.first_at)))).size,
      visits: lines.slice(0, VISITS_KEPT),
    };
  });
  return people.sort((a, b) => Date.parse(b.last) - Date.parse(a.last) || a.game.localeCompare(b.game) || a.id.localeCompare(b.id));
}

const median = (values) => (values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0);

/** The health dot of one week: a fifth of the people unable to start, or anybody's play hit by an error. */
function healthOf({ people, played, stopped, errored }) {
  if (people === 0) return { status: "good", note: "Nobody came this week." };
  const parts = [];
  const n = (x) => x.toLocaleString("en-US");
  if (stopped * 5 >= people) parts.push(`${n(stopped)} of ${n(people)} people couldn't start`);
  if (errored > 0) parts.push(`${n(errored)} of ${n(played)} who played met an error`);
  return parts.length ? { status: "warning", note: `${parts.join(", and ")}.` } : { status: "good", note: "No trouble this week." };
}

/**
 * The index card from `windows`, each the people of 7 days, oldest first, the last one ending
 * now: players only, the last window against the one before, and every window in the trend.
 */
export function kpisOf(windows, { app = "games", at }) {
  const weeks = windows.map((list) => {
    const players = list.filter((p) => p.own === null);
    const played = players.filter((p) => p.kind === "played");
    return {
      people: players.length,
      played: played.length,
      minutes: Math.round(median(played.map((p) => p.minutes))),
      stopped: players.filter((p) => p.kind === "stopped").length,
      errored: played.filter((p) => p.visits.some((v) => v.kind === "played" && v.errors > 0)).length,
    };
  });
  const last = weeks.at(-1);
  const prev = weeks.at(-2);
  const kpi = (key, label, extra = {}) => ({ key, label, value: last[key], prev: prev[key], unit: "", trend: weeks.map((w) => w[key]), ...extra });
  return {
    app,
    at,
    kpis: [
      kpi("people", "People, 7 days"),
      kpi("played", "Played, 7 days"),
      kpi("minutes", "Typical play, 7 days", { unit: "min" }),
      kpi("stopped", "Couldn't start, 7 days", { good: "down" }),
    ],
    health: healthOf(last),
  };
}
