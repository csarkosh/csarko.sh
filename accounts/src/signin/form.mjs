/** form.mjs: the check of the form that says who somebody is: of a new account, and of a typed address. */

import { TERMS_VERSION } from '../../copies.mjs';
import { allCountries, mayHaveAccount, recordStart } from '../../countries.mjs';
import { Refusal } from '../http.mjs';

const COUNTRIES = new Set(allCountries());

// What the browser said about where it is. Anything else is nowhere, which is never a US browser.
function placeFrom(place) {
  const short = (text) => typeof text === 'string' && text.length <= 64;
  return short(place?.region) && short(place?.zone)
    ? { region: place.region, zone: place.zone }
    : { region: null, zone: null };
}

/** What is kept of the form. Throws where the form does not pass. */
export function checkForm(form, { headers, switches }) {
  const { country, agreed, terms, record, gpc, place } = form ?? {};
  if (agreed !== true || !COUNTRIES.has(country)) throw new Refusal(400, 'form');
  if (!mayHaveAccount(country, switches)) throw new Refusal(403, 'closed');
  if (terms !== TERMS_VERSION) throw new Refusal(409, 'terms');
  const start = recordStart(country, { place: placeFrom(place), gpc: gpc === true || headers['sec-gpc'] === '1', switches });
  return { country, terms, record: start === 'on' ? record !== false : start === 'ask' && record === true };
}
