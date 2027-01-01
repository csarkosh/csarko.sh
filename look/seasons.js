// What happens on which day. Everything is worked out from the date; there is nothing to switch on or off.

// The days on which a game or film came out, as [date, name]. The build fills them in from docs/ (build.mjs).
export const RELEASES = [];

// The nth weekday of a month, and its last Monday.
const nth = (y, m, wd, n) => new Date(y, m, 1 + (wd - new Date(y, m, 1).getDay() + 7) % 7 + (n - 1) * 7);
const lastMonday = (y, m) => new Date(y, m + 1, -((new Date(y, m + 1, 0).getDay() + 6) % 7));
const same = (a, b) => a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// Days of remembrance: Martin Luther King Jr. Day, Memorial Day, Juneteenth, September 11 and Veterans Day.
// The season's colours stay, nothing moves. Returns which one it is, from 1, or 0.
function rests(d) {
  const y = d.getFullYear();
  const days = [nth(y, 0, 1, 3), lastMonday(y, 4), new Date(y, 5, 19), new Date(y, 8, 11), new Date(y, 10, 11)];
  return days.findIndex((day) => same(d, day)) + 1;
}

// What the seasons look like, and the days that change it.
const LOOKS = {
  december: { base: 'winter', snow: 1, lights: 1, hat: 'santa' },
  newyear: { base: 'night', snow: 1, lights: 1 },
  winter: { base: 'winter', snow: 1 },
  valentine: { base: 'spring' },
  stpat: { base: 'spring' },
  henge: { base: 'summer' },
  halloween: { base: 'ween' },
  friday: { base: 'ween' },
  thanks: { base: 'fall' },
  halfway: { base: 'ween' },
  dead: { base: 'ween' },
  easter: { base: 'spring', snow: 0 },
  mardigras: { base: 'night', snow: 0 },
  hanukkah: { base: 'night', hat: '' },
  krampus: { base: 'night', hat: '' },
};
// These have the night's sky, and nothing else that is their season's otherwise.
const NIGHTS = ['july', 'meteors', 'premiere', 'lunar', 'earth', 'drivein', 'apollo', 'diwali', 'longnight', 'fullmoon'];
// What a season has in files of its own (days/), and days that share one. Any other day's file has the day's name.
const FILES = { december: '', winter: '', spring: '', summer: '', fall: '', newyear: 'fireworks', july: 'fireworks', halloween: 'dread', friday: 'dread' };

const RESTS = ['mlk', 'memorial', 'juneteenth', 'sept11', 'veterans'];
// The seasons themselves have no banner (greetings.js).
const PLAIN = ['winter', 'spring', 'summer', 'fall'];

const DAY = 864e5;
// A date as a whole number of days, so that two can be taken from each other.
const count = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
// The month and day as one number: 1031 is October 31.
const number = (d) => (d.getMonth() + 1) * 100 + d.getDate();
const MONTH = 29.530588861;

// When the moon is new for the k-th time since January 2000, in days since 1970, to a few minutes; with half a
// step, when it is full (Meeus, Astronomical Algorithms, chapter 49).
function moonAt(k) {
  const sun = 2.5534 + 29.1053567 * k;
  const moon = 201.5643 + 385.81693528 * k;
  const node = 160.7108 + 390.67050284 * k;
  const terms = [[-0.4072, moon], [0.17241, sun], [0.01608, 2 * moon], [0.01039, 2 * node], [0.00739, moon - sun], [-0.00514, moon + sun], [0.00208, 2 * sun]];
  return 10962.5968 + MONTH * k + terms.reduce((sum, [much, angle]) => sum + much * Math.sin(angle * Math.PI / 180), 0);
}
// The new moon nearest to day `c`, or the full one, as a day somewhere `hours` ahead of Greenwich.
const moonNear = (c, half, hours) => Math.floor(moonAt(Math.round((c - 10962.6) / MONTH - half) + half) + hours / 24);

function easter(y) {
  const c = Math.floor(y / 100);
  const a = y % 19;
  const h = (c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 19 * a + 15) % 30;
  const i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - a) / 11));
  const j = (y + Math.floor(y / 4) + i + 2 - c + Math.floor(c / 4)) % 7;
  return Date.UTC(y, 2, 28 + i - j) / DAY;
}

// How many candles burn tonight, one to eight: the evening belongs to the next day of the Hebrew calendar.
function candles(c) {
  const hebrew = new Intl.DateTimeFormat('en-u-ca-hebrew', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  for (let i = 1; i < 9; i++) if (hebrew.format((c + 2 - i) * DAY) === '25 Kislev') return i;
  return 0;
}

// What the year brings by itself, without the days that lie in it.
function season(d, n) {
  const within = (from, to) => n >= from && n <= to;
  const off = count(d) - count(nth(d.getFullYear(), 10, 4, 4));
  if (off >= -1 && off <= 3) return 'thanks';
  if (n >= 1231 || n <= 102) return 'newyear';
  if (n >= 1201) return 'december';
  if (n <= 319) return within(210, 214) ? 'valentine' : within(315, 317) ? 'stpat' : 'winter';
  if (n <= 531) return within(528, 530) ? 'henge' : 'spring';
  if (n <= 921) return within(701, 705) ? 'july' : within(711, 713) ? 'henge' : within(811, 813) ? 'meteors' : 'summer';
  return within(1017, 1031) ? 'halloween' : 'fall';
}

// Days that stay themselves, whatever moves onto them.
const KEPT = [101, 214, 317, 704, 1031, 1224, 1225, 1231];
const FIXED = { 202: 'groundhog', 401: 'fools', 422: 'earth', 430: 'halfway', 505: 'cinco', 606: 'drivein', 714: 'shark', 720: 'apollo', 807: 'lighthouse', 919: 'pirate', 1205: 'krampus' };

// The day itself, as [id, and what more there is to say about it], or nothing. The first that fits has the day.
function special(d, n, under) {
  const y = d.getFullYear();
  const c = count(d);
  const from = (day, first, last) => c - day >= first && c - day <= last;
  const names = RELEASES.filter(([date]) => from(Date.parse(date) / DAY, 0, 2)).map(([, name]) => name);
  if (names.length) return ['premiere', names];
  const night = n > 1120 ? candles(c) : 0;
  // Over Christmas the candles burn beside the tree's.
  if (night && n < 1231) return ['hanukkah', night];
  if (KEPT.includes(n)) return [];
  const sunday = easter(y);
  if (from(sunday, -48, -47)) return ['mardigras'];
  if (from(sunday, -2, 0)) return ['easter'];
  if (FIXED[n]) return [FIXED[n]];
  if (n < 223) {
    // The new moon of late January or February, by Beijing's clock.
    const first = moonNear(c, 0, 8);
    if (first >= Date.UTC(y, 0, 21) / DAY && first <= Date.UTC(y, 1, 20) / DAY && from(first, 0, 2)) return ['lunar'];
  }
  if (from(count(nth(y, 4, 0, 2)), -1, 0)) return ['mother'];
  // The sun stands still at this moment of the year.
  const turn = (start, year) => count(new Date((start + year * (y - 2000)) * DAY));
  if (c === turn(11129.068, 365.24163)) return ['solstice'];
  if (c === turn(11312.56, 365.24274)) return ['longnight'];
  if (n >= 624 && n <= 630) return ['pride'];
  if (from(count(nth(y, 8, 1, 1)), -2, 0)) return ['labor'];
  // Diwali is the evening in India on which the moon of late October or November is gone, and the one before it.
  const lamps = moonNear(c, 0, -12.5);
  const lit = lamps >= Date.UTC(y, 9, 17) / DAY && lamps <= Date.UTC(y, 10, 15) / DAY;
  if (lit && c === lamps) return ['diwali'];
  if (c === count(nth(y, 10, 0, 1))) return ['marathon'];
  if (n === 1101 || n === 1102) return ['dead'];
  if (lit && c === lamps - 1) return ['diwali'];
  const full = count(new Date(moonAt(Math.round((c - 10962.6) / MONTH - 0.5) + 0.5) * DAY));
  // The harvest moon is the full one nearest to the beginning of fall.
  if (Math.abs(full - Date.UTC(y, 8, 22) / DAY) < 15 && from(full, -1, 1)) return ['harvest'];
  return c === full && ['winter', 'spring', 'summer', 'fall', 'halloween', 'december'].includes(under) ? ['fullmoon'] : [];
}

/** What `d` is: its `id`, the season `under` it, the `file` of its own, and the look of both. */
export function momentOf(d) {
  const rest = rests(d);
  const n = number(d);
  const christmas = n === 1224 || n === 1225;
  const friday = d.getDate() === 13 && d.getDay() === 5;
  const under = friday ? 'friday' : season(d, n);
  const [id = under, more = 0] = friday || rest ? [] : special(d, n, under);
  const look = { base: under, snow: 0, lights: 0, hat: '', ...LOOKS[under], ...(NIGHTS.includes(id) && { base: 'night' }), ...LOOKS[id] };
  // Christmas keeps its hat beside the candles.
  if (christmas) look.hat = 'santa';
  const say = rest ? RESTS[rest - 1] : christmas ? (id === 'hanukkah' ? 'both' : 'christmas') : PLAIN.includes(id) ? '' : id;
  return { id, under, file: rest ? '' : FILES[id] ?? id, say, ...look, more, rest };
}
