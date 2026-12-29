// What happens on which day. Everything is worked out from the date; there is nothing to switch on or off.

// The nth weekday of a month, and its last Monday.
const nth = (y, m, wd, n) => new Date(y, m, 1 + (wd - new Date(y, m, 1).getDay() + 7) % 7 + (n - 1) * 7);
const lastMonday = (y, m) => new Date(y, m + 1, -((new Date(y, m + 1, 0).getDay() + 6) % 7));
const same = (a, b) => a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// Days of remembrance: Martin Luther King Jr. Day, Memorial Day, Juneteenth, September 11 and Veterans Day.
// The season's colours stay, nothing moves.
function rests(d) {
  const y = d.getFullYear();
  const days = [nth(y, 0, 1, 3), lastMonday(y, 4), new Date(y, 5, 19), new Date(y, 8, 11), new Date(y, 10, 11)];
  return days.some((day) => same(d, day)) ? 1 : 0;
}

const MOMENTS = {
  december: { base: 'winter', snow: 1, lights: 1, hat: 'santa' },
  newyear: { base: 'night', snow: 1, lights: 1, hat: 'party' },
  winter: { base: 'winter', snow: 1 },
  valentine: { base: 'spring' },
  stpat: { base: 'spring', hat: 'top' },
  spring: { base: 'spring' },
  henge: { base: 'henge' },
  summer: { base: 'summer' },
  july: { base: 'night', hat: 'sam' },
  meteors: { base: 'night' },
  fall: { base: 'fall' },
  halloween: { base: 'ween', hat: 'witch' },
  friday: { base: 'ween' },
  thanks: { base: 'fall' },
};

// `n` is the month and day as one number: 1031 is October 31.
function idOn(d) {
  if (d.getDate() === 13 && d.getDay() === 5) return 'friday';
  const thanksgiving = nth(d.getFullYear(), 10, 4, 4);
  const off = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - thanksgiving) / 864e5);
  if (off >= -1 && off <= 3) return 'thanks';
  const n = (d.getMonth() + 1) * 100 + d.getDate();
  const within = (from, to) => n >= from && n <= to;
  if (n >= 1231 || n <= 102) return 'newyear';
  if (n >= 1201) return 'december';
  if (n <= 319) return within(210, 214) ? 'valentine' : within(315, 317) ? 'stpat' : 'winter';
  if (n <= 531) return within(528, 530) ? 'henge' : 'spring';
  if (n <= 921) return within(701, 705) ? 'july' : within(711, 713) ? 'henge' : within(811, 813) ? 'meteors' : 'summer';
  return within(1017, 1031) ? 'halloween' : 'fall';
}

export function momentOf(d) {
  const id = idOn(d);
  const { base, snow = 0, lights = 0, hat = '' } = MOMENTS[id];
  return { id, base, snow, lights, hat, rest: rests(d) };
}
