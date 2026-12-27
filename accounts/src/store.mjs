/**
 * store.mjs: where the documents are kept, in Firestore or in memory, both in the same shape.
 * A document is a plain object, and a field called `at` or ending in `At` holds a Date or null.
 * `kind` says which store it is, 'memory' or 'firestore'.
 * `removeWhere` goes a page of rows at a time and asks `still`, where it is given, between finding the rows of a
 * page and removing them. What it removed before a no stays removed, and counts in what it gives back.
 */

import { isDeepStrictEqual } from 'node:util';
import { FieldPath, FieldValue, Firestore, Timestamp } from '@google-cloud/firestore';

const PAGE = 300; // documents read or deleted at a time
const ATTEMPTS = 5; // as often as Firestore tries a transaction
const DATE_FIELD = /^at$|At$/;

const isPlain = (object) => [Object.prototype, null].includes(Object.getPrototypeOf(object));

// Neither store takes an ID that Firestore would not. Firestore itself reads a slash as a step into
// another collection, so it would not even refuse that one.
function checkId(id) {
  const fits = typeof id === 'string' && !['', '.', '..'].includes(id) && !id.includes('/')
    && !(id.startsWith('__') && id.endsWith('__'));
  if (!fits) throw new TypeError('no document can have this ID');
}

// What neither store writes. The database deletes a row by itself only when its `endsAt` is a real
// timestamp, so a number there would keep the row for ever.
function check(value, field = 'document') {
  if (value === undefined) throw new TypeError(`${field} is undefined`);
  const isDate = value instanceof Date && !Number.isNaN(value.getTime());
  if (DATE_FIELD.test(field) && value !== null && !isDate) throw new TypeError(`${field} is not a Date`);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (Array.isArray(item)) throw new TypeError(`${field} has an array directly inside it`);
      check(item, 'item');
    }
  } else if (['object', 'function'].includes(typeof value) && value !== null && !isDate) {
    if (!isPlain(value)) throw new TypeError(`${field} is neither a plain object nor a Date`);
    for (const [name, inner] of Object.entries(value)) check(inner, name);
  }
}

function checkDoc(doc) {
  if (typeof doc !== 'object' || doc === null || !isPlain(doc)) throw new TypeError('a document is a plain object');
  check(doc);
}

function checkBump(by) {
  check(by);
  if (Object.values(by).some((amount) => typeof amount !== 'number')) throw new TypeError('bump adds numbers');
}

const isOlder = (doc, before) => before === undefined || (doc.at instanceof Date && doc.at < before);

export function createMemoryStore() {
  // Name to id to document. A stored document is never changed in place: every write puts a new
  // one, so a transaction sees a change as another object.
  const collections = new Map();

  const stored = (name, id) => collections.get(name)?.get(id);
  // In the order of the ids, as Firestore gives them.
  const entries = (name) => [...(collections.get(name) ?? [])].sort(([a], [b]) => (a < b ? -1 : 1));
  const row = (id, doc) => ({ id, ...structuredClone(doc) });
  const copyOrNull = (doc) => (doc === undefined ? null : structuredClone(doc));

  // Without a document, the one that is there goes.
  function write(name, id, doc) {
    if (doc === undefined) {
      collections.get(name)?.delete(id);
      return;
    }
    if (!collections.has(name)) collections.set(name, new Map());
    collections.get(name).set(id, doc);
  }

  function matching(name, field, value) {
    if (value === undefined) throw new TypeError(`${field} is undefined`);
    return entries(name).filter(([, doc]) => Object.hasOwn(doc, field) && isDeepStrictEqual(doc[field], value));
  }

  return {
    kind: 'memory',
    async get(name, id) {
      checkId(id);
      return copyOrNull(stored(name, id));
    },
    async set(name, id, doc) {
      checkId(id);
      checkDoc(doc);
      write(name, id, structuredClone(doc));
    },
    async remove(name, id) {
      checkId(id);
      write(name, id);
    },
    async list(name, field, value) {
      return matching(name, field, value).map(([id, doc]) => row(id, doc));
    },
    async each(name, fn) {
      for (const [id] of entries(name)) {
        const doc = stored(name, id);
        if (doc !== undefined) await fn(row(id, doc));
      }
    },
    async bump(name, id, by) {
      checkId(id);
      checkBump(by);
      const doc = { ...stored(name, id) };
      for (const [field, amount] of Object.entries(by)) {
        doc[field] = (typeof doc[field] === 'number' ? doc[field] : 0) + amount;
      }
      write(name, id, doc);
    },
    async removeWhere(name, field, value, { before, still } = {}) {
      let removed = 0;
      let after = ''; // the last ID that was read: no ID is empty
      for (;;) {
        const page = matching(name, field, value).filter(([id]) => id > after).slice(0, PAGE);
        const gone = page.filter(([, doc]) => isOlder(doc, before));
        if (still && !await still()) return removed;
        for (const [id] of gone) write(name, id);
        removed += gone.length;
        if (page.length < PAGE) return removed;
        [after] = page.at(-1);
      }
    },
    async run(fn) {
      for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        const reads = [];
        const writes = [];
        const result = await fn({
          async get(name, id) {
            checkId(id);
            if (writes.length) throw new Error('a transaction must read before it writes');
            const doc = stored(name, id);
            reads.push([name, id, doc]);
            return copyOrNull(doc);
          },
          set(name, id, doc) {
            checkId(id);
            checkDoc(doc);
            writes.push([name, id, structuredClone(doc)]);
          },
          remove(name, id) {
            checkId(id);
            writes.push([name, id]);
          },
        });
        if (reads.every(([name, id, doc]) => stored(name, id) === doc)) {
          for (const change of writes) write(...change);
          return result;
        }
      }
      throw new Error('the transaction gave up: what it read kept changing');
    },
  };
}

// Firestore gives its own timestamps back.
function fromFirestore(value) {
  if (value instanceof Timestamp) return value.toDate();
  if (Array.isArray(value)) return value.map(fromFirestore);
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, fromFirestore(inner)]));
}

// The owner's tools print the message.
class StoreTimeout extends Error {
  constructor(timeout) {
    super(`the database did not answer within ${timeout / 1000} seconds`);
    this.name = 'StoreTimeout';
  }
}

/**
 * Every call to the database rejects after `timeout` milliseconds, because the client itself waits
 * for up to a minute, or for ever. It goes on by itself, so a write that was given up on may still land.
 */
export function createFirestoreStore({ projectId, databaseId, timeout = 5000 }) {
  // Over REST there is no gRPC to load, which keeps a cold start short.
  const db = new Firestore({ projectId, databaseId, preferRest: true });

  async function inTime(call) {
    let timer;
    const over = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new StoreTimeout(timeout)), timeout);
    });
    try {
      // The race also takes a failure that comes later, which would otherwise end the process.
      return await Promise.race([call, over]);
    } finally {
      clearTimeout(timer);
    }
  }

  const ref = (name, id) => {
    checkId(id);
    return db.collection(name).doc(id);
  };
  const docOrNull = (snapshot) => (snapshot.exists ? fromFirestore(snapshot.data()) : null);
  const row = (snapshot) => ({ id: snapshot.id, ...fromFirestore(snapshot.data()) });
  const matching = async (name, field, value) => (await inTime(db.collection(name).where(field, '==', value).get())).docs;

  return {
    kind: 'firestore',
    async get(name, id) {
      return docOrNull(await inTime(ref(name, id).get()));
    },
    async set(name, id, doc) {
      checkDoc(doc);
      await inTime(ref(name, id).set(doc));
    },
    async remove(name, id) {
      await inTime(ref(name, id).delete());
    },
    async list(name, field, value) {
      return (await matching(name, field, value)).map(row);
    },
    async each(name, fn) {
      let page = db.collection(name).orderBy(FieldPath.documentId()).limit(PAGE);
      for (;;) {
        const { docs } = await inTime(page.get());
        for (const snapshot of docs) await fn(row(snapshot));
        if (docs.length < PAGE) return;
        page = page.startAfter(docs.at(-1).id);
      }
    },
    async bump(name, id, by) {
      checkBump(by);
      const adds = Object.entries(by).map(([field, amount]) => [field, FieldValue.increment(amount)]);
      await inTime(ref(name, id).set(Object.fromEntries(adds), { merge: true }));
    },
    // Each page is a call of its own: it has its own time, one that is cut off keeps what it has done, and the
    // rows of an account never all stand in memory.
    async removeWhere(name, field, value, { before, still } = {}) {
      let page = db.collection(name).where(field, '==', value).orderBy(FieldPath.documentId()).limit(PAGE);
      let removed = 0;
      for (;;) {
        const { docs } = await inTime(page.get());
        const gone = docs.filter((snapshot) => isOlder(fromFirestore(snapshot.data()), before));
        if (still && !await still()) return removed;
        if (gone.length) {
          const batch = db.batch();
          for (const snapshot of gone) batch.delete(snapshot.ref);
          await inTime(batch.commit());
          removed += gone.length;
        }
        if (docs.length < PAGE) return removed;
        page = page.startAfter(docs.at(-1).id);
      }
    },
    run(fn) {
      return inTime(db.runTransaction(async (transaction) => fn({
        async get(name, id) {
          return docOrNull(await transaction.get(ref(name, id)));
        },
        set(name, id, doc) {
          checkDoc(doc);
          transaction.set(ref(name, id), doc);
        },
        remove(name, id) {
          transaction.delete(ref(name, id));
        },
      })));
    },
  };
}
