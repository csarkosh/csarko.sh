/**
 * routes.mjs: the calls of a game or film with a paid part: whether this browser owns it, and the ticket that
 * opens its paid files. Either half of a session opens. A ticket leaves only for a purchase that is started,
 * and only `start: true` here starts one. An answer to a title sets no cookie.
 */

import { folderOf, titleOf } from '../../titles.mjs';
import { Refusal } from '../http.mjs';

const unable = () => new Refusal(503, 'trouble');

/** `tickets` is what createTickets gives, or null where the copy has no settings for its files. */
export function createTitle({ copy, store, orders, tickets }) {
  // The counter of the browser's mark, read after anything Stripe was asked, which can move it on.
  async function counterOf({ person, session }) {
    if (person) return (await store.get('people', person.number))?.n ?? person.n;
    return ((await store.get('sessions', session.id))?.own ?? session.own).n;
  }

  // Stores the start. Where the database's answer to that is lost, the order is read once more: a start that is
  // stored is answered with its ticket, and any other call fails as it did.
  async function started(viewer, title) {
    try {
      return await orders.enter(viewer, title);
    } catch (error) {
      const order = await orders.titlesOf(viewer).then((titles) => titles.get(title), () => null);
      if (!order?.startedAt) throw error;
      return order;
    }
  }

  async function open(call) {
    const { body, viewer } = call;
    const item = titleOf(body.title, copy.name);
    if (!item) throw new Refusal(404, 'not-found');
    const titles = await orders.titlesOf(viewer, { fresh: body.fresh === true ? item.id : null });
    let order = titles.get(item.id) ?? null;
    const folder = tickets && folderOf(item, copy);
    // Read before a start is stored: nothing that can fail stands between the start and its ticket.
    const n = await counterOf(call);
    if (order && body.start === true) {
      // A start can end the time for a refund: none is stored where no ticket can follow.
      if (!folder) throw unable();
      order = await started(viewer, item.id);
    }
    if (!order) return { body: { state: 'not-owned', n } };
    if (!order.startedAt) return { body: { state: 'owned', started: false, n } };
    if (!folder) throw unable();
    return { body: { state: 'owned', started: true, ...tickets.ticket(folder), n } };
  }

  async function owned({ viewer }) {
    return { body: { titles: [...(await orders.titlesOf(viewer)).keys()] } };
  }

  const route = (name, run) => ({ method: 'POST', path: `/api/${name}`, who: 'title', signedIn: 'either', run });
  return { routes: [route('open', open), route('owned', owned)] };
}
