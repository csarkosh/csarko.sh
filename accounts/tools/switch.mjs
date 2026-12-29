/**
 * switch.mjs: turns sales, the EU, the UK, recording, paying without Google or codes on or off, changes a
 * number of limits.mjs, and lets an account into a copy that takes listed people only. The service reads the
 * change within half a minute.
 *
 *   node accounts/tools/switch.mjs <local|test|live> <sales|eu|uk|recording|email|codes> <on|off>
 *   node accounts/tools/switch.mjs <local|test|live> limit [<name> [<number>]]
 *   node accounts/tools/switch.mjs test allow <account number>
 *   node accounts/tools/switch.mjs <local|test|live> down [<first day> [<last day>]]
 *
 * `down` adds days (YYYY-MM-DD, UTC) on which the refund button did not work: the time for a refund is that
 * much longer. Without a day it prints them.
 *
 * Setting all-sales-day also ends the lowered limit that fraud warnings and disputes bring.
 */

import { SWITCHES } from '../countries.mjs';
import { LIMITS } from '../limits.mjs';
import { limitsOf } from '../src/switches.mjs';
import { command } from './lib.mjs';

export const name = 'switch';
export const changes = true;
export const usage = 'usage: node accounts/tools/switch.mjs <local|test|live> <sales|eu|uk|recording|email|codes> <on|off>, limit [<name> [<number>]], test allow <account number>, or down [<first day> [<last day>]]';

const VALUES = { on: true, off: false };
// The form of accountNumber() in src/people.mjs: base 32 without i, l, o and u.
const NUMBER = /^[0-9a-hjkmnp-tv-z]{4}(-[0-9a-hjkmnp-tv-z]{4}){3}$/;

// The names that `limit` words ask about, or null where they ask for none.
function askedOf(args) {
  const [word, name, ...more] = args;
  if (word !== 'limit' || more.length || args.length > 2) return null;
  if (name === undefined) return Object.keys(LIMITS);
  return Object.hasOwn(LIMITS, name) ? [name] : null;
}

function setLimit(name, value) {
  if (!Object.hasOwn(LIMITS, name) || !/^(0|[1-9]\d{0,8})$/.test(value)) return null;
  return ({ loweredAt, ...kept }) => ({
    ...kept,
    ...(name !== 'all-sales-day' && loweredAt && { loweredAt }),
    limits: { ...kept.limits, [name]: Number(value) },
  });
}

const DAY = 24 * 60 * 60 * 1000;
// A button is not out for longer than this, so a longer range is a slip.
const MOST_DAYS = 100;

const isDay = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text))
  && new Date(Date.parse(text)).toISOString().startsWith(text);

// The days of `down` words, first and last among them, or null where they are not understood.
function daysOf([word, first, last = first, ...more]) {
  if (word !== 'down' || more.length || !isDay(first ?? '') || !isDay(last)) return null;
  const count = (Date.parse(last) - Date.parse(first)) / DAY + 1;
  if (!(count >= 1 && count <= MOST_DAYS)) return null;
  return Array.from({ length: count }, (_, i) => new Date(Date.parse(first) + i * DAY).toISOString().slice(0, 10));
}

const listed = (down = []) => (down.length ? `down on ${down.join(', ')}` : 'no days');

// What the words do to switches/main, or null when they are not understood.
function changeOf(copy, args) {
  if (args[0] === 'down') {
    const days = daysOf(args);
    return days && ((kept) => ({ ...kept, down: [...new Set([...(kept.down ?? []), ...days])].sort() }));
  }
  if (args[0] === 'limit') return args.length === 3 ? setLimit(args[1], args[2]) : null;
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

function holds(kept, names) {
  const limits = limitsOf(kept);
  return names.map((name) => {
    const lowered = name === 'all-sales-day' && kept?.loweredAt
      ? ` (lowered to ${limits['all-sales-lowered']} since ${kept.loweredAt.toISOString().slice(0, 10)})` : '';
    return `${name} ${limits[name]}${lowered}`;
  });
}

const printsDays = (args) => args.length === 1 && args[0] === 'down';

export const fits = (copy, args) => printsDays(args) || askedOf(args) !== null || changeOf(copy, args) !== null;

export async function run({ store, copy, args, print }) {
  if (printsDays(args)) {
    print(listed((await store.get('switches', 'main'))?.down));
    return 0;
  }
  const asked = askedOf(args);
  if (asked) {
    for (const line of holds(await store.get('switches', 'main'), asked)) print(line);
    return 0;
  }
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
  if (args[0] === 'down') print(listed(kept.down));
  else print(args[0] === 'limit' ? holds(kept, [args[1]])[0] : stateOf(kept));
  return 0;
}

await command(import.meta.url, { name, usage, fits, run, changes });
