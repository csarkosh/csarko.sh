/**
 * deletions.mjs: accounts being deleted. A number is made from an address or from Google's ID, so it
 * comes back with the person, and whatever outlived a deletion would belong to the new account. So
 * while a deletion is open nothing is stored for its number: every transaction that stores something
 * for a number asks first. (A session's row that it has read may be written again without asking: that
 * brings no row back.)
 *
 * A run can stop at any call and be run again, several at once too, and it compares no clock. (`resume`
 * goes by time where a record is on again, so that what came since stays.) Rows that
 * are found, after which the deletion is seen to be still open, belong to the account that goes: each
 * step finds, asks, and only then removes, by name. A session's name never comes back, so removing it
 * late does no harm. The names of the ways in and of the person do, so those go in one transaction,
 * which also ends the deletion.
 *
 * deletions/<number>          { askedAt, by, done, endsAt }     `by` is the id of the session that asked
 * deletions/<number>.record   { askedAt, off, done, endsAt }    the activity record: switched off or only emptied
 *
 * A row is open while `done` is false, and its `endsAt` null. The database removes a row some time after
 * its `endsAt`.
 */

import { kindOf } from './log.mjs';

const DAY = 24 * 60 * 60 * 1000;
const DONE_KEPT = 30 * DAY;
// Longer than any session lasts unread: by then each has taken over that its record is off.
const OFF_KEPT = 396 * DAY;

const isOpen = (row) => Boolean(row) && !row.done;

/** Whether this account is being deleted. `from` is the store, or a transaction. */
export async function beingDeleted(number, from) {
  return isOpen(await from.get('deletions', number));
}

/**
 * `steps` remove what other parts keep of an account: [{ name, run(number, still) }]. `activity` removes
 * what was recorded of it.
 */
export function createDeletions({ store, activity, now = Date.now, log, steps = [] }) {
  // Gives the row while the deletion `name` that was asked for at `askedAt` is open, and null after that.
  const openSince = (name, askedAt) => async (from = store) => {
    const row = await from.get('deletions', name);
    return isOpen(row) && +row.askedAt === +askedAt ? row : null;
  };
  const end = (t, name, row) => t.set('deletions', name, { ...row, done: true, endsAt: new Date(now() + DONE_KEPT) });

  const rowsOf = (collection) => ({
    name: collection,
    run: (number, still) => store.removeWhere(collection, 'person', number, { still }),
  });

  async function removePerson(number, still) {
    const ways = await store.list('identities', 'person', number);
    await store.run(async (t) => {
      const row = await still(t);
      if (!row) return;
      const record = await t.get('deletions', `${number}.record`);
      for (const { id } of ways) t.remove('identities', id);
      t.remove('people', number);
      end(t, number, row);
      // An unfinished removal of the record ends here too: its name comes back with an account made again.
      if (isOpen(record)) end(t, `${number}.record`, record);
    });
  }

  const recorded = { name: 'activity', run: (number, still) => activity.forget(number, { still }) };
  const all = [
    rowsOf('sessions'), ...steps, { name: 'browsers', run: removeBrowsers }, recorded, { name: 'person', run: removePerson },
  ];

  // The browsers that paid with the account's address: the rows that lead to them go, and what each has
  // recorded. The removal of a record is asked for in the step that takes the row, so it is never lost.
  async function removeBrowsers(number, still) {
    for (const { id, own } of await store.list('typed', 'person', number)) {
      const askedAt = await store.run(async (t) => {
        if (!await still(t)) return null;
        const row = await t.get('typed', id);
        const asked = await t.get('deletions', `${own}.record`);
        // Gone already: by this very write, or by another run, which may have stopped before the removal.
        if (row?.person !== number) return isOpen(asked) ? asked.askedAt : null;
        const at = askRecord(t, own, { off: true });
        // A record that was switched off stays off: that alone is left, for the browser's session to take over.
        if (row.recordOff) t.set('typed', id, { own, recordOff: true, endsAt: new Date(now() + OFF_KEPT) });
        else t.remove('typed', id);
        return at;
      });
      if (askedAt) await removeRecorded(own, askedAt);
    }
  }

  function askRecord(t, number, { off }) {
    const askedAt = new Date(now());
    t.set('deletions', `${number}.record`, { askedAt, off, done: false, endsAt: null });
    return askedAt;
  }

  // A failure is told by the name of its step, and goes on to the caller.
  async function told(step, work) {
    try {
      await work();
    } catch (error) {
      log.alert('deletion', { step, ...kindOf(error) });
      throw error;
    }
  }

  async function run(number, askedAt) {
    for (const step of all) await told(step.name, () => step.run(number, openSince(number, askedAt)));
  }

  // What was recorded goes. It goes while any removal is open, this one or a later one: two calls at once both
  // say that the rows are gone, so each removes them. Only the one asked for last notes it done. `later` says
  // that this is not the call that asked for it.
  const removeRecorded = (number, askedAt, { later = false } = {}) => told('record', async () => {
    const name = `${number}.record`;
    // A later run leaves what came after the removal was asked for, where the record is on again. Where it is
    // off, nothing newer is there by right: a note can land between that time and the storing of the switch-off.
    const onAgain = later && (await store.get('people', number))?.record;
    const before = onAgain ? new Date(+askedAt + 1) : undefined;
    await activity.forget(number, { before, still: () => beingDeleted(name, store) });
    const still = openSince(name, askedAt);
    await store.run(async (t) => {
      const row = await still(t);
      if (row) end(t, name, row);
    });
  });

  return {
    /**
     * Deletes the account that was made at `createdAt`, for the session `by`. True: it is gone now.
     * False: this session has nothing to delete here.
     */
    async ask(number, { by, createdAt }) {
      const row = await store.run(async (t) => {
        const person = await t.get('people', number);
        const found = await t.get('deletions', number);
        if (person && +person.createdAt === +createdAt) {
          const opened = { askedAt: isOpen(found) ? found.askedAt : new Date(now()), by, done: false, endsAt: null };
          t.set('deletions', number, opened);
          return opened;
        }
        // This browser asked before: its answer was lost, or the deletion stopped after its session went.
        return found && found.by === by ? found : null;
      });
      if (!row) return false;
      if (isOpen(row)) await run(number, row.askedAt);
      return true;
    },

    /** Finishes the open deletion of this account, where there is one. */
    async finish(number) {
      const row = await store.get('deletions', number);
      if (isOpen(row)) await run(number, row.askedAt);
    },

    /**
     * Among the writes of the caller's transaction: asks for what was recorded of an account to be
     * removed, and gives `askedAt` for `removeRecord`.
     */
    askRecord,

    removeRecord: (number, askedAt) => removeRecorded(number, askedAt),

    /** Finishes everything that is open. Never rejects. */
    async resume() {
      let open;
      try {
        open = await store.list('deletions', 'done', false);
      } catch (error) {
        log.line('crash', { severity: 'ERROR', route: 'resume', ...kindOf(error) });
        return;
      }
      for (const { id, askedAt } of open) {
        const [number, record] = id.split('.');
        try {
          if (record) await removeRecorded(number, askedAt, { later: true });
          else await run(number, askedAt);
        } catch {
          // It has been told; the others still get their turn.
        }
      }
    },
  };
}
