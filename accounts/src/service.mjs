/**
 * service.mjs: puts the service together from its parts. server.mjs runs it in the cloud and
 * dev.mjs on this computer, so that the tests run what the cloud runs.
 */

import { createAccount } from './account/routes.mjs';
import { createActivity } from './activity.mjs';
import { createApp } from './app.mjs';
import { createDeletions } from './deletions.mjs';
import { createPeople } from './people.mjs';
import { createSessions, readPerson } from './sessions.mjs';
import { createFlow } from './signin/flow.mjs';
import { createGoogle } from './signin/google.mjs';
import { createSwitches } from './switches.mjs';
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

/** `app` answers the calls. `resume` finishes the deletions that are still open, as a copy does when it starts. */
export function createService({ copy, store, providers, limits, log, now = Date.now }) {
  const sessions = createSessions({ store, now });
  const people = createPeople({ store, now });
  const switches = createSwitches({ store, now });
  const activity = createActivity({ store, people, switches, now });
  const deletions = createDeletions({ store, activity, now, log });
  const parts = { copy, store, sessions, people, switches, activity, deletions, log, now };
  const { routes } = createFlow({ ...parts, providers });
  const app = createApp({
    copy, limits, log,
    routes: [...routes, ...createAccount({ ...parts, limits }).routes, ...createTry({ copy, log })],
    readPerson: readPerson({ copy, sessions, store }),
  });
  return { app, resume: deletions.resume };
}
