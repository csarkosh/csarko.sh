/**
 * switch.mjs: turns sales, the EU, the UK or recording on or off, and lets an account into a copy
 * that takes listed people only. The service reads the change within half a minute.
 *
 *   node accounts/tools/switch.mjs <local|test|live> <sales|eu|uk|recording> <on|off>
 *   node accounts/tools/switch.mjs test allow <account number>
 */

import { SWITCHES } from '../countries.mjs';
import { command } from './lib.mjs';

export const name = 'switch';
export const changes = true;
export const usage = 'usage: node accounts/tools/switch.mjs <local|test|live> <sales|eu|uk|recording> <on|off>, or test allow <account number>';

const VALUES = { on: true, off: false };
// The form of accountNumber() in src/people.mjs: base 32 without i, l, o and u.
const NUMBER = /^[0-9a-hjkmnp-tv-z]{4}(-[0-9a-hjkmnp-tv-z]{4}){3}$/;

// What the words do to switches/main, or null when they are not understood.
function changeOf(copy, args) {
  if (args.length !== 2) return null;
  const [word, value] = args;
  if (word === 'allow') {
    if (!copy.listedOnly || !NUMBER.test(value)) return null;
    return (kept) => ({ ...kept, people: [...new Set([...(kept.people ?? []), value])] });
  }
  if (!Object.hasOwn(SWITCHES, word) || !Object.hasOwn(VALUES, value)) return null;
  return (kept) => ({ ...kept, [word]: VALUES[value] });
}

function stateOf(kept) {
  const all = { ...SWITCHES, people: [], ...kept };
  const count = all.people.length;
  return [
    ...Object.keys(SWITCHES).map((each) => `${each} ${all[each] ? 'on' : 'off'}`),
    `${count} ${count === 1 ? 'person' : 'people'}`,
  ].join(', ');
}

export const fits = (copy, args) => changeOf(copy, args) !== null;

export async function run({ store, copy, args, print }) {
  const change = changeOf(copy, args);
  if (!change) {
    print(usage);
    return 1;
  }
  const kept = await store.run(async (t) => {
    const changed = change((await t.get('switches', 'main')) ?? {});
    t.set('switches', 'main', changed);
    return changed;
  });
  print(stateOf(kept));
  return 0;
}

await command(import.meta.url, { name, usage, fits, run, changes });
