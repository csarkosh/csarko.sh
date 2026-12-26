/**
 * log.mjs: the service's log, one JSON object a line. Callers pass no person, title or address,
 * and never an error's message.
 */

import { Refusal } from './http.mjs';

export function createLog(write) {
  const out = (record) => write(JSON.stringify(record));
  return {
    line: (event, fields = {}) => out({ severity: 'INFO', ...fields, event }),
    // What somebody should be told about: the alerting looks for the `alert` field.
    alert: (kind, fields = {}) => out({ ...fields, severity: 'ERROR', alert: kind }),
  };
}

// One line for each call of a route: its result, and whatever `run` noted in `about`. A crash is logged
// by the shell.
export const logged = (log, event, run) => async (call) => {
  const about = {};
  try {
    const answer = await run(call, about);
    const { body } = answer;
    log.line(event, { ...about, result: body.done ? 'done' : body.new ? 'new' : 'ok' });
    return answer;
  } catch (error) {
    if (error instanceof Refusal) log.line(event, { ...about, result: error.code });
    throw error;
  }
};
