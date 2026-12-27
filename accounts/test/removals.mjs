/**
 * removals.mjs: removals of more rows than `removeWhere` takes in one page, and what each of them must give. The
 * contract of the stores runs them, and so does the program with the fake Firestore.
 */

const CASES = [
  { rows: 0 },
  { rows: 300 },
  { rows: 301 },
  { rows: 650 },
  { rows: 650, sparing: true }, // every third row is newer than `before`
  { rows: 650, noAt: 2 }, // `still` says no when it is asked for the second time
  { rows: 650, firstNewer: 300 }, // nothing of the first page is older than `before`
];

// `leftWhenAsked` has the rows that were there each time `still` was asked, so the pages before had gone by then.
export const REMOVED = [
  { given: 0, leftWhenAsked: [0], left: 0, others: 1 },
  { given: 300, leftWhenAsked: [300, 0], left: 0, others: 1 },
  { given: 301, leftWhenAsked: [301, 1], left: 0, others: 1 },
  { given: 650, leftWhenAsked: [650, 350, 50], left: 0, others: 1 },
  { given: 433, leftWhenAsked: [650, 450, 250], left: 217, others: 1 },
  { given: 300, leftWhenAsked: [650, 350], left: 350, others: 1 },
  { given: 350, leftWhenAsked: [650, 650, 350], left: 300, others: 1 },
];

/** Runs each removal in a collection of its own, whose name `collection` gives. */
export async function removals(store, collection) {
  const found = [];
  for (const { rows, sparing, firstNewer = 0, noAt } of CASES) {
    const name = collection();
    const isNewer = (i) => i < firstNewer || (sparing && i % 3 === 0);
    const docs = Array.from({ length: rows }, (_, i) => [
      `r${String(i).padStart(3, '0')}`, { person: 'a', at: new Date(isNewer(i) ? 2000 : 500) },
    ]);
    // Somebody else's, in the middle of them.
    docs.push(['r300x', { person: 'b', at: new Date(500) }]);
    for (let start = 0; start < docs.length; start += 50) {
      await Promise.all(docs.slice(start, start + 50).map(([id, doc]) => store.set(name, id, doc)));
    }
    const count = async (person) => (await store.list(name, 'person', person)).length;
    const leftWhenAsked = [];
    const still = async () => {
      leftWhenAsked.push(await count('a'));
      return leftWhenAsked.length !== noAt;
    };
    const before = sparing || firstNewer ? new Date(1000) : undefined;
    const given = await store.removeWhere(name, 'person', 'a', { still, before });
    found.push({ given, leftWhenAsked, left: await count('a'), others: await count('b') });
  }
  return found;
}
