/**
 * service.mjs: puts the service together from its parts. server.mjs runs it in the cloud and
 * dev.mjs on this computer, so that the tests run what the cloud runs.
 */

import { createAccount } from './account/routes.mjs';
import { createActivity } from './activity.mjs';
import { createApp } from './app.mjs';
import { createCounts } from './counts.mjs';
import { createDeletions } from './deletions.mjs';
import { createHooks } from './hooks.mjs';
import { createSender } from './mail/sender.mjs';
import { createNotices } from './notices.mjs';
import { createOrders } from './orders.mjs';
import { createPeople } from './people.mjs';
import { createSell } from './sell/routes.mjs';
import { createSessions, readPerson } from './sessions.mjs';
import { createAttempts } from './signin/attempts.mjs';
import { createCodes } from './signin/code.mjs';
import { createFlow } from './signin/flow.mjs';
import { createGoogle } from './signin/google.mjs';
import { createStripe } from './stripe.mjs';
import { createSwitches } from './switches.mjs';
import { createTickets } from './tickets.mjs';
import { createTitle } from './title/routes.mjs';
import { createTotals } from './totals.mjs';
import { createTry } from './try.mjs';

/** The ways to sign in that `keys` has all the fields for; the others are null. */
export function createProviders({ copy, keys, endpoints = {}, now = Date.now, timeout }) {
  const { google } = keys;
  return {
    google: google?.id && google.secret ? createGoogle({
      id: google.id, secret: google.secret, redirectUri: `${copy.origin}/auth/google`, endpoints: endpoints.google, now, timeout,
    }) : null,
  };
}

/**
 * `config` is what config.mjs reads; `endpoints.stripe` is where Stripe is, on this computer, `endpoints.mail` where
 * Google and Amazon are for the mails, and `resolver` a stand-in for the name service that says whether a domain
 * takes mail. `pause` waits, and `mailTimeout` is all that one mail is waited for. `app` answers
 * the calls, `routes` lists them, `idle` waits for the mails that are on their way, `counts` holds the limits on paying without Google, and `resume` finishes the deletions that are still open, as a copy does when it starts.
 */
export function createService({
  copy, store, providers, limits, log, config, endpoints = {}, resolver, now = Date.now, pause, mailTimeout,
}) {
  const sessions = createSessions({ store, now });
  const people = createPeople({ store, now });
  const switches = createSwitches({ store, now });
  const activity = createActivity({ store, people, switches, now });
  // Stripe needs both: its key, and the secret that its messages are signed with. Without them nothing is sold.
  const keys = config.keys.stripe;
  const stripe = keys?.key && keys.hook ? createStripe({ key: keys.key, base: endpoints.stripe, now }) : null;
  const totals = createTotals({ store, log });
  const counts = createCounts({ store, switches, log, now });
  // Without all of its settings a copy has no sender: no codes, and nothing is sold, since a refund could not
  // be confirmed.
  const { known, other, ...mail } = config.mail ?? {};
  const sender = config.mail ? createSender({
    ...mail, tenants: { known, other }, replyTo: 'support@csarko.sh', endpoints: endpoints.mail, now, timeout: mailTimeout,
  }) : null;
  const notices = createNotices({ store, sender, stripe, counts, copy, log, now });
  const orders = createOrders({ store, stripe, people, copy, switches, log, totals, counts, notices, now });
  const deletions = createDeletions({ store, activity, now, log, steps: orders.steps });
  const parts = { copy, store, sessions, people, switches, activity, deletions, log, now };
  const attempts = createAttempts({ store, now });
  const codes = createCodes({ ...parts, attempts, counts, limits, sender, pause });
  const { routes } = createFlow({ ...parts, providers, orders, totals, codes, attempts });
  const sell = createSell({ ...parts, orders, totals, resolver, sells: Boolean(stripe && sender) });
  const hooks = createHooks({ orders, stripe, secret: keys?.hook ?? null, log, now });
  // All three, or this copy hands out no paid files.
  const { origin, keyId } = config.files ?? {};
  const key = config.keys.files?.key;
  const tickets = origin && keyId && key ? createTickets({ origin, keyId, key, now }) : null;
  const title = createTitle({ copy, store, orders, tickets });
  const served = [
    ...routes, ...codes.routes, ...createAccount({ ...parts, limits, codes, orders, notices, counts }).routes,
    ...sell.routes, ...title.routes, ...hooks.routes, ...createTry({ copy, log }),
  ];
  const app = createApp({
    copy, limits, log,
    routes: served,
    readPerson: readPerson({ copy, sessions, store, orders }),
  });
  return { app, routes: served, orders, counts, notices, resume: deletions.resume, idle: codes.idle };
}
