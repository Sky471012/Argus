'use strict';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SENSITIVE_KEY = /(pass(word)?|secret|token|private|credential|authorization|api[-_]?key|nonce|signature)/i;
const MAX_DEPTH = 6;

function redact(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > MAX_DEPTH) return '[depth-limit]';
  if (value instanceof Error) {
    return { name: value.name, message: value.message, code: value.code, stack: value.stack };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

function formatLine(level, msg, meta) {
  const entry = { time: new Date().toISOString(), level, msg, ...meta };
  return JSON.stringify(redact(entry));
}

function createLogger({ level = 'info', pretty = false } = {}) {
  const threshold = LEVELS[level] || LEVELS.info;

  function write(lvl, msg, meta) {
    if (LEVELS[lvl] < threshold) return;
    const line = pretty
      ? `${meta.time || new Date().toISOString()} ${lvl.toUpperCase().padEnd(5)} ${msg}${
          meta && Object.keys(meta).length ? ' ' + JSON.stringify(redact(meta)) : ''
        }`
      : formatLine(lvl, msg, meta || {});
    if (lvl === 'error' || lvl === 'warn') process.stderr.write(line + '\n');
    else process.stdout.write(line + '\n');
  }

  const logger = {
    level,
    debug: (msg, meta) => write('debug', msg, meta),
    info: (msg, meta) => write('info', msg, meta),
    warn: (msg, meta) => write('warn', msg, meta),
    error: (msg, meta) => write('error', msg, meta),
    child(bindings) {
      const base = redact(bindings);
      const wrap = (fn) => (msg, meta) => fn(msg, { ...base, ...(meta || {}) });
      return {
        level,
        debug: wrap(logger.debug),
        info: wrap(logger.info),
        warn: wrap(logger.warn),
        error: wrap(logger.error),
        // Chainable: child of a child merges bindings (server → worker, …).
        child: (more) => logger.child({ ...base, ...redact(more) }),
      };
    },
  };
  return logger;
}

module.exports = { createLogger, redact, LEVELS };
