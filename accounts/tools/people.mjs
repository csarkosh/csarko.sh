/**
 * people.mjs: lists the accounts of a copy, or one account with what its activity record holds. A buyer who
 * never signed in is listed from the orders, and what a browser that only paid has recorded stands with the
 * account it paid for, marked `browser`. It only reads, and never prints an email address.
 *
 *   node accounts/tools/people.mjs <local|test|live> [account number]
 */

import { isOfAccount } from '../src/activity.mjs';
import { isAccountNumber, waysTold } from '../src/people.mjs';
import { command } from './lib.mjs';

export const name = 'people';
export const usage = 'usage: node accounts/tools/people.mjs <local|test|live> [account number]';

export const fits = (copy, args) => args.length === 0 || (args.length === 1 && isAccountNumber(args[0]));

const HEADINGS = ['number', 'ways in', 'country', 'since', 'last seen', 'titles', 'minutes'];
const ROW_HEADINGS = ['time (UTC)', 'kind', 'title', 'chapter', 'minutes', 'device', 'system', 'browser'];
const NONE = '-';

const dayOf = (at) => at.toISOString().slice(0, 10);
const minuteOf = (at) => at.toISOString().slice(0, 16).replace('T', ' ');

// The columns under each other, two spaces apart.
function columns(lines) {
  const widths = lines[0].map((_, i) => lines.reduce((widest, line) => Math.max(widest, String(line[i]).length), 0));
  return lines.map((line) => line.map((cell, i) => String(cell).padEnd(widths[i])).join('  ').trimEnd());
}

// What is known of one account. `ways` and `recorded` are its rows of `identities` and `activity`, `browsed`
// what browsers that only paid for it have recorded.
function summaryOf(account, ways = [], recorded = [], browsed = []) {
  const oldestFirst = (a, b) => a.at - b.at;
  const own = recorded.filter((row) => isOfAccount(row, account)).sort(oldestFirst);
  const theirs = [...browsed].sort(oldestFirst);
  const rows = [...own, ...theirs].sort(oldestFirst);
  const seen = rows.at(-1)?.at;
  const titles = new Set(rows.map((row) => row.title).filter(Boolean));
  const fromRows = seen
    ? [dayOf(seen), titles.size, rows.reduce((sum, row) => sum + row.minutes, 0)]
    : [NONE, NONE, NONE];
  const told = waysTold(ways.map((way) => way.kind)).join(',') || NONE;
  const since = account.createdAt ? dayOf(account.createdAt) : NONE;
  return { account, own, theirs, seen, cells: [account.id, told, account.country ?? NONE, since, ...fromRows] };
}

// Newest seen first, those without a record after them, then the newest account first.
const newestFirst = (a, b) => (b.seen ?? 0) - (a.seen ?? 0) || (b.account.createdAt ?? 0) - (a.account.createdAt ?? 0);

async function everyRow(store, collection) {
  const rows = [];
  await store.each(collection, (row) => rows.push(row));
  return rows;
}

// The accounts asked for, with what is known of each. All of them are read in one go.
async function read(store, number) {
  const rowsOf = number
    ? (collection) => store.list(collection, 'person', number)
    : (collection) => everyRow(store, collection);
  const held = number && await store.get('people', number);
  const accounts = number ? [held && { ...held, id: number }].filter(Boolean) : await everyRow(store, 'people');
  const [ways, recorded, orders, typed] = await Promise.all(['identities', 'activity', 'orders', 'typed']
    .map(async (collection) => Map.groupBy(await rowsOf(collection), (row) => row.person)));
  // A buyer without an account is known from a payment alone.
  const known = new Set(accounts.map((account) => account.id));
  for (const [buyer, rows] of orders) {
    if (!buyer || known.has(buyer) || !rows.some((row) => row.paidAt)) continue;
    accounts.push({ id: buyer, country: typed.get(buyer)?.find((row) => row.form)?.form.country ?? null, createdAt: null });
  }
  const browsed = async (id) => (await Promise.all([...new Set((typed.get(id) ?? []).map((row) => row.own))]
    .map((own) => store.list('activity', 'person', own)))).flat();
  return Promise.all(accounts.map(async (account) => summaryOf(
    account, ways.get(account.id), recorded.get(account.id), await browsed(account.id),
  )));
}

export async function run({ store, args: [number], print }) {
  const found = await read(store, number);
  if (number && found.length === 0) {
    print(`no account has the number ${number}`);
    return 1;
  }
  for (const line of columns([HEADINGS, ...found.sort(newestFirst).map((each) => each.cells)])) print(line);
  if (!number) {
    print(`${found.length} ${found.length === 1 ? 'account' : 'accounts'}`);
    return 0;
  }
  const table = (recorded) => {
    const rows = recorded.map(({ at, kind, title, chapter, minutes, device, system, browser }) => [
      minuteOf(at), kind, title ?? NONE, chapter ?? NONE, minutes, device, system, browser,
    ]);
    if (rows.length) for (const line of columns([ROW_HEADINGS, ...rows])) print(line);
  };
  const [{ own, theirs }] = found;
  table(own);
  if (theirs.length) print('recorded by a browser that paid:');
  table(theirs);
  return 0;
}

await command(import.meta.url, { name, usage, fits, run });
