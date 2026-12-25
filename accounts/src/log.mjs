/**
 * log.mjs: the service's log, one JSON object a line. Callers pass no person, title or address,
 * and never an error's message.
 */

export function createLog(write) {
  const out = (record) => write(JSON.stringify(record));
  return {
    line: (event, fields = {}) => out({ severity: 'INFO', ...fields, event }),
    // What somebody should be told about: the alerting looks for the `alert` field.
    alert: (kind, fields = {}) => out({ ...fields, severity: 'ERROR', alert: kind }),
  };
}
