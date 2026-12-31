/**
 * give.mjs: gives titles to an account without a payment. A title that the account has already stays as it is, so
 * running it again changes nothing. The account sees them in its profile the next time it is opened.
 *
 *   node accounts/tools/give.mjs <local|test|live> <account number> <games | title | id="Name" ...>
 *
 * `games` is every game of the copy but the sample. A title that is not on the list yet is written with its name,
 * as next-game="Next Game": the profile says that it is not out, and links to it once it is on the list. The copy
 * online has to know gifts first. Deleting the account removes what was given to it.
 */

import { TITLES, titleOf } from '../titles.mjs';
import { beingDeleted } from '../src/deletions.mjs';
import { giftId, giftRow } from '../src/orders.mjs';
import { createPeople, isAccountNumber } from '../src/people.mjs';
import { command } from './lib.mjs';

export const name = 'give';
export const changes = true;
export const usage = 'usage: node accounts/tools/give.mjs <local|test|live> <account number> <games | title | id="Name" ...>';

// The titles that the words name, in the order of the list, or null where one of them is none.
function titlesOf(copy, words) {
  const every = TITLES.filter((title) => title.kind === 'game' && title.id !== 'sample' && title.copies.includes(copy.name));
  const named = words.flatMap((word) => {
    if (word === 'games') return every;
    const [, id, name] = /^([a-z][a-z0-9-]{1,31})=(\S.{0,59})$/.exec(word) ?? [];
    if (id) return TITLES.some((title) => title.id === id) ? [null] : [{ id, name, unlisted: true }];
    return [titleOf(word, copy.name)];
  });
  return named.length && named.every((title) => title && title.kind !== 'front') ? [...new Set(named)] : null;
}

export const fits = (copy, [number, ...words]) => isAccountNumber(number) && titlesOf(copy, words) !== null;

export async function run({ store, copy, args, print, now = Date.now }) {
  const [number, ...words] = args;
  if (!fits(copy, args)) {
    print(usage);
    return 1;
  }
  const titles = titlesOf(copy, words);
  const people = createPeople({ store, now });
  const owned = new Set((await store.list('orders', 'person', number))
    .filter((row) => row.state === 'owned').map((row) => row.title));
  const missing = titles.filter((title) => !owned.has(title.id));
  const at = now();
  const given = await store.run(async (t) => {
    const person = await t.get('people', number);
    if (!person || await beingDeleted(number, t)) return null;
    const there = await Promise.all(missing.map((title) => t.get('orders', giftId(title.id, number))));
    const wanted = missing.filter((_, i) => !there[i]);
    // The profile lists the newest first, so the first of the list is the newest.
    wanted.forEach((title, i) => t.set('orders', giftId(title.id, number),
      giftRow({ person: number, title: title.id, name: title.unlisted ? title.name : null, at: new Date(at - i) })));
    if (wanted.length) people.change(t, { ...person, number }, {});
    return wanted;
  });
  if (!given) {
    print('No such account here.');
    return 1;
  }
  for (const title of titles) print(`${title.name}: ${given.includes(title) ? 'given' : 'there already'}`);
  return 0;
}

await command(import.meta.url, { name, usage, fits, run, changes });
