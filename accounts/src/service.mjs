/**
 * service.mjs: puts the service together from its parts. server.mjs runs it in the cloud and
 * dev.mjs on this computer, so that the tests run what the cloud runs.
 */

import { createApp } from './app.mjs';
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

export function createService({ copy, store, providers, limits, log, now = Date.now }) {
  const sessions = createSessions({ store, now });
  const { routes } = createFlow({
    copy, store, providers, sessions, log, now,
    people: createPeople({ store, now }),
    switches: createSwitches({ store, now }),
  });
  return createApp({
    copy, limits, log,
    routes: [...routes, ...createTry({ copy, routes, log })],
    readPerson: readPerson({ copy, sessions, store }),
  });
}
