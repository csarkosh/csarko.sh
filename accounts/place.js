/**
 * place.js: what a browser says about where it is, and the country that this shows. Apart from countries.mjs, so
 * that a page which asks only this does not load the lists of countries. A browser loads it as it is here.
 */

// A fixed list, so that what a US visitor sees never depends on a browser's zone data.
export const US_ZONES = new Set([
  ...['Adak', 'Anchorage', 'Boise', 'Chicago', 'Denver', 'Detroit', 'Indiana/Indianapolis', 'Indiana/Knox',
    'Indiana/Marengo', 'Indiana/Petersburg', 'Indiana/Tell_City', 'Indiana/Vevay', 'Indiana/Vincennes',
    'Indiana/Winamac', 'Kentucky/Louisville', 'Kentucky/Monticello', 'Los_Angeles', 'Menominee', 'Metlakatla',
    'New_York', 'Nome', 'North_Dakota/Beulah', 'North_Dakota/Center', 'North_Dakota/New_Salem', 'Phoenix',
    'Sitka', 'Yakutat', 'Indianapolis', 'Louisville', 'Juneau'].map((city) => `America/${city}`),
  'Pacific/Honolulu',
]);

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
