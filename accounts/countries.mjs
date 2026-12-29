/**
 * countries.mjs: which countries may have an account and buy, and how recording starts there. What a browser says
 * about where it is comes from place.js, which this gives on. Browsers load both, so they stay free of Node imports.
 */

import { isUsBrowser } from './place.js';

export * from './place.js';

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

// Two-letter codes the browser can name that are not ISO countries: unions, groupings and old codes.
const NOT_COUNTRIES = codes('AC CP CQ DG EA EU EZ IC QO TA UN XA XB XK ZZ AN BU CS DD FX NT SU TP YD YU ZR UK NH NQ PC PU PZ RH VD WK MI JT FQ DY CT HV');

export const SWITCHES = { sales: true, eu: true, uk: true, recording: true, email: true, codes: true };

const isClosed = (code, switches) => (!switches.eu && EU_AND_EEA.has(code)) || (!switches.uk && code === 'GB');

export function mayHaveAccount(code, switches) {
  return OPEN.has(code) && !isClosed(code, switches);
}

export function mayBuy(code, switches) {
  return switches.sales && mayHaveAccount(code, switches);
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
