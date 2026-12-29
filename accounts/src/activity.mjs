/**
 * activity.mjs: the activity record: what somebody opens, how far they get, how long, and each sign-in,
 * only while their account may be recorded. A row is named by a hash of what it tells, so that the same
 * thing told twice is one row.
 *
 * activity/<hash>   { person, title, kind, chapter, minutes, device, system, browser, at, endsAt }
 *
 * `at` is when the row was first stored and never changes: a removal can go by it. The database removes a
 * row some time after its `endsAt`.
 */

import { createHash } from 'node:crypto';
import { mayHaveAccount } from '../countries.mjs';
import { beingDeleted } from './deletions.mjs';
import { lasting } from './typed.mjs';

const KEPT_FOR = 396 * 24 * 60 * 60 * 1000; // 13 months
// Longer than a browser's text is, so that nothing long is looked through.
const MOST_AGENT = 1000;

// The first that fits: most browsers also carry the names of Chrome and Safari.
const BROWSERS = [
  ['Edge', /\b(Edg|EdgA|EdgiOS)\//],
  ['Opera', /\b(OPR|OPT)\//],
  ['Samsung Internet', /\bSamsungBrowser\//],
  ['Firefox', /\b(Firefox|FxiOS)\//],
  ['Chrome', /\b(Chrome|CriOS)\//],
];
const APPLE = ['iOS', 'iPadOS', 'macOS'];

// `platform` is what the browser's text has in its first brackets.
function systemOf(platform, agent) {
  if (/^iP(hone|od)/.test(platform)) return ['phone', 'iOS'];
  if (platform.startsWith('iPad')) return ['tablet', 'iPadOS'];
  if (/\bAndroid\b/.test(platform)) return [/\bMobile\b/.test(agent) ? 'phone' : 'tablet', 'Android'];
  if (platform.startsWith('Macintosh')) return ['computer', 'macOS'];
  if (platform.startsWith('Windows NT')) return ['computer', 'Windows'];
  if (/\bCrOS\b/.test(platform)) return ['computer', 'ChromeOS'];
  if (/\bLinux\b/.test(platform)) return ['computer', 'Linux'];
  return ['unknown', 'unknown'];
}

/** The kind of device, the system and the browser, each a word of our own, never a part of `agent`. */
export function deviceOf(agent) {
  const found = typeof agent === 'string' && agent.length <= MOST_AGENT && /^Mozilla\/5\.0 \(([^)]*)\)/.exec(agent);
  if (!found) return { device: 'unknown', system: 'unknown', browser: 'unknown' };
  const [device, system] = systemOf(found[1], agent);
  const safari = APPLE.includes(system) && agent.includes('Version/') && agent.includes('Safari/');
  const browser = BROWSERS.find(([, mark]) => mark.test(agent))?.[0] ?? (safari ? 'Safari' : 'unknown');
  return { device, system, browser };
}

// JSON keeps each part apart from the next.
const nameOf = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** An account that is made again has the number of the one before it: an older row was that one's. */
export const isOfAccount = (row, { createdAt }) => !(row.at < createdAt);

export function createActivity({ store, people, switches, now = Date.now }) {
  // What a browser that only paid has of its own, as the session `id` holds it now, or null where it is not to
  // be written for: its switch is off, on the account that was paid for too, or its record is being removed.
  // `last` is to be called with what is recorded: the rows by which it is found from an account outlast it.
  async function ownNow(t, id) {
    const session = await t.get('sessions', id);
    const own = session?.own;
    if (!own) return null;
    const leading = [];
    for (const { order } of session.holds ?? []) {
      const row = await t.get('typed', order);
      if (row?.recordOff) return null;
      if (row) leading.push([order, row]);
    }
    if (await beingDeleted(`${own.id}.record`, t)) return null;
    const last = ({ endsAt }) => leading.forEach(([order, row]) => {
      const longer = lasting(row, endsAt.getTime());
      if (longer !== row) t.set('typed', order, longer);
    });
    return { own, last };
  }

  // Whether this account may be recorded now. `rules` are the switches.
  const mayRecord = ({ record, country }, rules) => record && rules.recording && mayHaveAccount(country, rules);

  function rowOf({ number }, { title, kind, chapter }, agent) {
    const at = now();
    return {
      person: number, title, kind, chapter, minutes: 0, ...deviceOf(agent),
      at: new Date(at), endsAt: new Date(at + KEPT_FOR),
    };
  }

  // The row of what a title told, among the rows of `number`: an account's, or a browser's own. `last` is ownNow's.
  async function add(t, number, { title, kind, chapter, visit, minutes }, agent, last = () => {}) {
    // The minutes of a visit go onto the row of its opening.
    const id = nameOf(number, title, visit, kind === 'minutes' ? 'open' : kind, chapter);
    const row = await t.get('activity', id);
    if (kind === 'minutes') {
      // The total of the visit so far, so it only grows. Without the opening there is nothing to add to.
      if (row && minutes > row.minutes) t.set('activity', id, { ...row, minutes });
    } else if (!row) {
      const added = rowOf({ number }, { title, kind, chapter }, agent);
      t.set('activity', id, added);
      last(added);
    }
  }

  return {
    /**
     * Stores what a title told in a browser that only paid, under its own id, going by the session `id` as it is
     * at the moment of writing. Gives 'done', or 'off' where nothing is paid yet or it is not to be recorded.
     */
    async noteOwn(id, event, agent) {
      const rules = await switches.read();
      return store.run(async (t) => {
        const { own, last } = await ownNow(t, id) ?? {};
        if (!own?.letter || !mayRecord(own, rules)) return 'off';
        await add(t, own.id, event, agent, last);
        return 'done';
      });
    },

    /**
     * Stores what a title told, checked already. `person` is as the router found them. Gives 'done', 'off'
     * where this account may not be recorded, or 'gone' where it is not there any more.
     */
    async note(person, event, agent) {
      const rules = await switches.read();
      return store.run(async (t) => {
        const held = await people.readAgain(person, t);
        if (!held) return 'gone';
        if (!mayRecord(held, rules)) return 'off';
        await add(t, held.number, event, agent);
        return 'done';
      });
    },

    /**
     * The row of a purchase that a page has said is owned (`kind` 'purchase'), or of its refund ('refund'):
     * once in the life of each order, which is marked in the same step, so that a record that is removed is not
     * written again. Only where the account, or the browser that only paid, may be recorded. One of `person`
     * and `own` is given, the second with the id of its `session`.
     */
    async purchase({ person, own, session }, { order, title, kind }, agent) {
      const rules = await switches.read();
      if (!person && !own?.letter) return;
      if (!mayRecord(person ?? own, rules)) return;
      await store.run(async (t) => {
        const found = person ? null : await ownNow(t, session);
        const held = person ? await people.readAgain(person, t) : found?.own;
        if (!held || !mayRecord(held, rules)) return;
        const number = person ? held.number : held.id;
        const bought = await t.get('orders', order);
        if (!bought || bought.recorded?.[kind]) return;
        const id = nameOf(number, kind, order);
        if (!await t.get('activity', id)) {
          const added = rowOf({ number }, { title, kind, chapter: null }, agent);
          t.set('activity', id, added);
          found?.last(added);
        }
        t.set('orders', order, { ...bought, recorded: { ...bought.recorded, [kind]: true } });
      });
    },

    /**
     * Among the writes of the caller's transaction: the row of the sign-in `id`, where the account may be
     * recorded. `title` is the one somebody came from, or null. It reads nothing.
     */
    signedIn(t, person, { id, title, agent, rules }) {
      if (!mayRecord(person, rules)) return;
      const row = rowOf(person, { title, kind: 'signin', chapter: null }, agent);
      t.set('activity', nameOf(person.number, title, id, 'signin', null), row);
    },

    /** Removes what was recorded of this number. `before` and `still` are as for the store's `removeWhere`. */
    forget: (number, options) => store.removeWhere('activity', 'person', number, options),

    /** The rows of an account, oldest first. */
    async list(person) {
      const rows = await store.list('activity', 'person', person.number);
      return rows.filter((row) => isOfAccount(row, person)).sort((a, b) => a.at - b.at);
    },
  };
}
