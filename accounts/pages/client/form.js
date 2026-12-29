/**
 * form.js: the form that asks where somebody lives, whether they are 18 and agree to the terms, and about the
 * record, wherever it stands, and how "Keep me signed in" starts.
 */

import { TERMS_VERSION } from './copies.js';
import {
  SWITCHES, guessCountry, isUsBrowser, mayHaveAccount, recordStart,
} from './countries.js';
import { at, change, gpc, place, say } from './page.js';

/** How "Keep me signed in" starts, where nothing has been chosen. */
export const keepStart = () => isUsBrowser(place);

/** Wires the form with the id `id`, and gives what a page does with it. */
export function wireForm(id) {
  const form = at(id);
  const country = at('country');
  const yes = form.querySelector('[value="yes"]');
  const no = form.querySelector('[value="no"]');
  const howAsked = () => recordStart(country.value, { place, gpc, switches: SWITCHES });
  // A refusal of the record stays while the form does: no country brings the switch up on again.
  let refused = false;

  /** A country without accounts is said so, and the browser itself keeps the form from being sent. */
  function refuse(closed) {
    say('country-says', closed ? 'closed' : null);
    country.setCustomValidity(closed ? at('country-says').querySelector('[data-say="closed"]').textContent : '');
  }

  /** What the chosen country brings with it. */
  function chosen() {
    say('form-says');
    refuse(country.value !== '' && !mayHaveAccount(country.value, SWITCHES));
    at('record').checked = !refused;
    yes.checked = false;
    no.checked = false;
    change(() => {
      const how = howAsked();
      at('record-switch').hidden = how !== 'on';
      at('record-ask').hidden = how !== 'ask';
    });
  }

  form.addEventListener('change', ({ target }) => {
    if (target === at('record')) refused = !target.checked;
    else if (target.name === 'record') refused = target.value === 'no';
  });
  country.addEventListener('change', chosen);

  /** As a new visitor finds it, or with what `held` says was in it. */
  function fill(held = {}) {
    // A browser may bring back what was in it before a reload.
    form.reset();
    refused = held.record === false;
    country.value = held.country ?? guessCountry(place) ?? '';
    chosen();
    at('agreed').checked = held.agreed === true;
    if (held.record === true) yes.checked = true;
    else if (held.record === false) no.checked = true;
  }

  /** What the service is sent. */
  function values() {
    const how = howAsked();
    const record = (how === 'on' && at('record').checked) || (how === 'ask' && yes.checked);
    return { country: country.value, agreed: at('agreed').checked, terms: TERMS_VERSION, record, gpc, place };
  }

  /** What a page keeps of it while it is away: nothing is kept that was not chosen. */
  function chosenSoFar() {
    const how = howAsked();
    let record;
    if (how === 'on') record = at('record').checked;
    else if (how === 'ask' && (yes.checked || no.checked)) record = yes.checked;
    return { country: country.value, agreed: at('agreed').checked, record };
  }

  return { fill, values, refuse, chosenSoFar };
}
