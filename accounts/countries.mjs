/**
 * countries.mjs: which countries may have an account and buy, what a browser says about where it is,
 * and how recording starts there. Browsers load it too, so it must stay free of Node imports.
 */

const codes = (text) => new Set(text.split(' '));

const EU_AND_EEA = codes('AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK IS LI NO');
const OPEN = new Set([
  ...codes('CM EG KE NG UG ZA ZM ZW AM AU AZ BN GE HK ID IL IN JP KG KW KZ LA MO MY NP NZ PH QA SA SG TH TJ TW VN'),
  ...codes('BY CH GB MD UA BB BM KY MX VG CA US'),
  ...EU_AND_EEA,
]);

// Where somebody who has started the paid part of a title can no longer change their mind about it. It holds only
// countries where nothing was found against that (December 2026); everybody else keeps the 14 days. In the EU and
// the UK Link's own terms give them.
export const START_ENDS_REFUND = codes('AU BM CA CH HK ID IN JP KE NG NP NZ PH QA SA SG US VN ZM');

// A fixed list, so that what a US visitor sees never depends on a browser's zone data.
const US_ZONES = new Set([
  ...['Adak', 'Anchorage', 'Boise', 'Chicago', 'Denver', 'Detroit', 'Indiana/Indianapolis', 'Indiana/Knox',
    'Indiana/Marengo', 'Indiana/Petersburg', 'Indiana/Tell_City', 'Indiana/Vevay', 'Indiana/Vincennes',
    'Indiana/Winamac', 'Kentucky/Louisville', 'Kentucky/Monticello', 'Los_Angeles', 'Menominee', 'Metlakatla',
    'New_York', 'Nome', 'North_Dakota/Beulah', 'North_Dakota/Center', 'North_Dakota/New_Salem', 'Phoenix',
    'Sitka', 'Yakutat', 'Indianapolis', 'Louisville', 'Juneau'].map((city) => `America/${city}`),
  'Pacific/Honolulu',
]);

// Two-letter codes the browser can name that are not ISO countries: unions, groupings and old codes.
const NOT_COUNTRIES = codes('AC CP CQ DG EA EU EZ IC QO TA UN XA XB XK ZZ AN BU CS DD FX NT SU TP YD YU ZR UK NH NQ PC PU PZ RH VD WK MI JT FQ DY CT HV');

export const SWITCHES = { sales: true, eu: true, uk: true, recording: true };

const isClosed = (code, switches) => (!switches.eu && EU_AND_EEA.has(code)) || (!switches.uk && code === 'GB');

export function mayHaveAccount(code, switches) {
  return OPEN.has(code) && !isClosed(code, switches);
}

export function mayBuy(code, switches) {
  return switches.sales && mayHaveAccount(code, switches);
}

export function placeOf({ language, zone }) {
  let region = null;
  try {
    region = new Intl.Locale(language).region ?? null;
  } catch {
    // No tag, or a malformed one: it names no region.
  }
  return { region, zone };
}

// Zones that have a new name, for the countries open for accounts.
const RENAMED_ZONES = new Map([
  ['America/Coral_Harbour', 'America/Atikokan'],
  ['Asia/Calcutta', 'Asia/Kolkata'],
  ['Asia/Katmandu', 'Asia/Kathmandu'],
  ['Asia/Saigon', 'Asia/Ho_Chi_Minh'],
  ['Europe/Kiev', 'Europe/Kyiv'],
]);

// A browser and its lists of zones may use different names for one zone. Some engines rewrite both to one
// form and others (Safari) give a name back as they got it, so the renamed zones are matched here too.
function canonicalZone(zone) {
  if (!zone) return null; // Intl would read a missing zone as this machine's own
  try {
    const resolved = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
    return RENAMED_ZONES.get(resolved) ?? resolved;
  } catch {
    return null;
  }
}

function zonesOf(region) {
  try {
    const locale = new Intl.Locale(`und-${region}`);
    return locale.getTimeZones?.() ?? locale.timeZones ?? [];
  } catch {
    return [];
  }
}

export function guessCountry({ region, zone }) {
  if (!/^[A-Z]{2}$/.test(region)) return null;
  const canonical = canonicalZone(zone);
  if (!canonical) return null;
  const agrees = region === 'US'
    ? US_ZONES.has(zone) || US_ZONES.has(canonical)
    : zonesOf(region).some((listed) => canonicalZone(listed) === canonical);
  return agrees ? region : null;
}

export function isUsBrowser(place) {
  return guessCountry(place) === 'US';
}

// 'on' records from the start, 'ask' waits for a yes, 'off' never records.
export function recordStart(code, { place, gpc, switches }) {
  if (!switches.recording || gpc || isClosed(code, switches)) return 'off';
  return code === 'US' && isUsBrowser(place) ? 'on' : 'ask';
}

export function allCountries() {
  const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  return letters
    .flatMap((first) => letters.map((second) => first + second))
    .filter((code) => !NOT_COUNTRIES.has(code) && names.of(code));
}
