/**
 * lib.mjs: what makes a tool of the owner's into a command. It reads the copy's name, finds that
 * copy's data, runs the tool, prints what it says and ends with the exit code.
 *
 * A tool is a module with { name, usage, fits(copy, args), run({ store, copy, args, print }), changes },
 * where `run` resolves to the exit code and `changes` is true for a tool that stores something.
 */

import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import http from 'node:http';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { COPIES, copyOf } from '../copies.mjs';
import { createFirestoreStore } from '../src/store.mjs';

// The names accounts/_infra gives the project and its two databases.
export const PROJECT = 'csarko-accounts';
export const DATABASES = { test: 'test', live: '(default)' };

const NO_LOGIN = /default credentials|invalid_grant|invalid_rapt|reauth|UNAUTHENTICATED/i;

/** A copy in the cloud, reached with the owner's own Google login (Application Default Credentials). */
export function openStore(name, { create = createFirestoreStore } = {}) {
  // Firestore refuses a person's login that names no project to count the call against.
  process.env.GOOGLE_CLOUD_QUOTA_PROJECT = PROJECT;
  // Longer than the service waits: without a login the client tries for some ten seconds before it says so.
  return create({ projectId: PROJECT, databaseId: DATABASES[name], timeout: 30_000 });
}

// The local copy's data is in the memory of the process that runs it, so the tool runs there.
async function askLocal(origin, tool, args) {
  try {
    const request = http.request(new URL('/local/tool', origin), {
      method: 'POST', headers: { 'x-local-tool': '1' }, timeout: 10_000,
    });
    request.on('timeout', () => request.destroy(new Error('no answer in time')));
    request.end(JSON.stringify({ tool, args }));
    const [response] = await once(request, 'response');
    const answer = JSON.parse(await text(response));
    if (Array.isArray(answer.lines)) return answer;
  } catch {
    // Nobody there, or something that is not the local copy: said below.
  }
  return { lines: [`The local copy does not answer at ${origin}: start it with node accounts/dev.mjs, then run this again.`], code: 1 };
}

/** `argv` is the copy's name and then the tool's own words. Resolves to the exit code. */
export async function runTool(tool, argv, { print = console.log, open = openStore, origin = copyOf('local').origin } = {}) {
  const [name, ...args] = argv;
  // Before anything is opened.
  if (!Object.hasOwn(COPIES, name) || !tool.fits(copyOf(name), args)) {
    print(tool.usage);
    return 1;
  }
  try {
    if (name === 'local') {
      const { lines, code } = await askLocal(origin, tool.name, args);
      for (const line of lines) print(line);
      return code;
    }
    return await tool.run({ store: open(name), copy: copyOf(name), args, print });
  } catch (error) {
    const message = String(error?.message).split('\n')[0];
    print(NO_LOGIN.test(message)
      ? 'Sign in first with gcloud auth application-default login, then run this again.'
      : `That did not work: ${message}`);
    // A write that was given up on may still land.
    if (tool.changes && error?.name === 'StoreTimeout') {
      print('The change may still arrive: run the same again to be sure.');
    }
    return 1;
  }
}

/** Runs the tool when its module is what node was started with; an import of it runs nothing. */
export async function command(url, tool) {
  // The real path, or a run through a symbolic link would quietly do nothing.
  if (process.argv[1] && url === pathToFileURL(realpathSync(process.argv[1])).href) {
    // Without a login, Firestore's library fails the call and also leaves copies of the failure
    // that nobody waits for. The first would end the program before the advice is printed.
    process.on('unhandledRejection', (error) => {
      if (!NO_LOGIN.test(error?.message)) throw error;
    });
    const code = await runTool(tool, process.argv.slice(2));
    // The database's library can hold the program open, so it is ended here. An empty write is done only
    // after all that was written before it, so nothing on its way into a pipe is cut.
    process.stdout.write('', () => process.exit(code));
  }
}
