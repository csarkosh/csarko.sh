/**
 * server.mjs: the entry point. It reads the environment, wires the parts together and listens.
 * The only file the tests do not import.
 */

import http from 'node:http';
import { createApp } from './app.mjs';
import { readConfig } from './config.mjs';
import { createLimits } from './limits.mjs';
import { createLog } from './log.mjs';

const config = readConfig(process.env);
const log = createLog((line) => process.stdout.write(`${line}\n`));
const app = createApp({ copy: config.copy, routes: [], limits: createLimits({ now: Date.now, log }), log });
const server = http.createServer(app);

server.listen(config.port, () => log.line('listening', { port: server.address().port, copy: config.copy.name }));
process.on('SIGTERM', () => server.close());
