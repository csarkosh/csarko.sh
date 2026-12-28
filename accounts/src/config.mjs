/**
 * config.mjs: what the service reads from its environment. A wrong or missing setting stops the
 * start, so that nothing forgotten falls back to the live copy's data.
 */

import { copyOf } from '../copies.mjs';

// The message never quotes the text: it holds secrets, and startup errors are logged.
function keysOf(text = '') {
  if (['', 'unset'].includes(text.trim())) return {};
  let keys = null;
  try {
    keys = JSON.parse(text);
  } catch {
    // Reported below: the parser's own message quotes the text.
  }
  if (typeof keys !== 'object' || keys === null || Array.isArray(keys)) throw new Error('KEYS is not a JSON object');
  return keys;
}

// The sender of the codes needs all six, so a copy that lacks one has no codes.
function mailOf(env) {
  const mail = {
    role: env.MAIL_ROLE, audience: env.MAIL_AUDIENCE, from: env.MAIL_FROM,
    set: env.MAIL_SET, known: env.MAIL_KNOWN, other: env.MAIL_OTHER,
  };
  return Object.values(mail).every(Boolean) ? mail : null;
}

export function readConfig(env) {
  if (!env.COPY) throw new Error('COPY is not set: live, test or local');
  const copy = copyOf(env.COPY);
  // Cloud Run sets K_SERVICE, and the local copy signs anybody in.
  if (copy.name === 'local' && env.K_SERVICE !== undefined) throw new Error('COPY=local runs only on a local machine');
  if (copy.name !== 'local') {
    for (const name of ['GOOGLE_CLOUD_PROJECT', 'FIRESTORE_DATABASE']) {
      if (!env[name]) throw new Error(`${name} is not set`);
    }
  }
  return {
    copy,
    port: Number(env.PORT || 8080),
    project: env.GOOGLE_CLOUD_PROJECT || null,
    database: env.FIRESTORE_DATABASE || null,
    keys: keysOf(env.KEYS),
    files: { origin: env.FILES_ORIGIN || null, keyId: env.FILES_KEY_ID || null },
    mail: mailOf(env),
    snapshotCaller: env.SNAPSHOT_CALLER || null,
    selfUrl: env.SELF_URL || null,
  };
}
