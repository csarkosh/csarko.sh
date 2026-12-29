/**
 * server.mjs: the entry point. It reads the environment, wires the parts together and listens.
 * The only file the tests do not import.
 */

import { readConfig } from './config.mjs';
import { createServer } from './http.mjs';
import { createLimits } from './limits.mjs';
import { createLog } from './log.mjs';
import { createProviders, createService } from './service.mjs';
import { createFirestoreStore, createMemoryStore } from './store.mjs';

const config = readConfig(process.env);
const { copy } = config;
const local = copy.name === 'local';
const log = createLog((line) => process.stdout.write(`${line}\n`));
const store = local ? createMemoryStore() : createFirestoreStore({ projectId: config.project, databaseId: config.database });
const { app, resume } = createService({
  copy,
  store,
  providers: createProviders({ copy, keys: config.keys }),
  limits: createLimits({ now: Date.now, log }),
  log,
  config,
});
const server = createServer(app);

// A local copy is for this computer: no other machine on its networks gets in.
server.listen({ port: config.port, ...(local && { host: '127.0.0.1' }) }, () => {
  const { port, address } = server.address();
  log.line('listening', { port, address, copy: copy.name, store: store.kind });
  // Not waited for: a deletion that stopped half way does not make the start any slower.
  resume();
});
process.on('SIGTERM', () => server.close());
