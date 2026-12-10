'use strict';

const path = require('path');
const { loadState } = require('./identity/store');

const DEFAULTS = {
  heartbeatMs: 30_000,
  metricsMs: 60_000,
  flushMs: 10_000,
  flushBatch: 20,
  queueMax: 5_000,
  sampleMs: 500,
};

const USAGE = `argus-agent — endpoint monitoring agent

Usage:
  node src/index.js enroll --server <url> --token <enrollment-token> [--name <device-name>]
  node src/index.js run    [--server <url>]
  node src/index.js status

Options:
  --server <url>     Backend base URL (env ARGUS_SERVER_URL)
  --token <token>    One-time enrollment token (env ARGUS_ENROLL_TOKEN)
  --name <name>      Display name for this device (default: hostname)
  --data-dir <dir>   State directory (env ARGUS_DATA_DIR, default agent/data)
  --heartbeat-ms <n> Heartbeat interval (env ARGUS_HEARTBEAT_MS)
  --metrics-ms <n>   Collection interval (env ARGUS_METRICS_MS)
  --flush-ms <n>     Telemetry flush interval (env ARGUS_FLUSH_MS)
`;

class ConfigError extends Error {
  constructor(problems) {
    super(`Invalid agent configuration:\n  - ${problems.join('\n  - ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

// Flags that always consume the following argument as their value.
// Anything else after "--" is treated as a boolean switch.
const VALUE_FLAGS = new Set(['server', 'token', 'name', 'data-dir', 'heartbeat-ms', 'metrics-ms', 'flush-ms']);

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const key = eq !== -1 ? a.slice(2, eq) : a.slice(2);
      if (eq !== -1) {
        args[key] = a.slice(eq + 1);
      } else if (VALUE_FLAGS.has(key) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) {
        args[key] = argv[++i];
      } else {
        args[key] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function int(raw, key, def, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (raw === undefined || raw === '') return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ConfigError([`${key} must be an integer between ${min} and ${max} (got "${raw}")`]);
  }
  return n;
}

function normalizeBaseUrl(url) {
  if (!url) return '';
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new ConfigError([`server must be a valid URL (got "${url}")`]);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new ConfigError([`server must be http(s) (got "${url}")`]);
  }
  return u.origin + u.pathname.replace(/\/$/, '');
}

/**
 * Builds config from argv + env, merged over anything saved at enroll time.
 * Explicit flag > environment variable > saved state > default.
 */
function loadConfig({ argv = [], env = process.env, dataDir: dataDirArg } = {}) {
  const args = parseArgs(argv);
  const command = args._[0] || null;

  const dataDir =
    dataDirArg ||
    args['data-dir'] ||
    env.ARGUS_DATA_DIR ||
    path.join(__dirname, '..', '..', 'data');

  const saved = loadState(dataDir);

  const serverUrl = normalizeBaseUrl(args.server || env.ARGUS_SERVER_URL || (saved && saved.serverUrl) || '');
  const token = args.token || env.ARGUS_ENROLL_TOKEN || '';

  const problems = [];
  if (!command) problems.push('command is required: enroll | run | status');
  else if (!['enroll', 'run', 'status'].includes(command)) problems.push(`unknown command "${command}"`);
  if (command === 'enroll' && !serverUrl) problems.push('server URL is required (--server or ARGUS_SERVER_URL)');
  if (command === 'enroll' && !token) problems.push('enrollment token is required (--token or ARGUS_ENROLL_TOKEN)');
  if ((command === 'run' || command === 'status') && !serverUrl && !(saved && saved.serverUrl)) {
    problems.push('not enrolled yet — run "enroll" first or pass --server');
  }

  const config = {
    command,
    serverUrl,
    token,
    dataDir,
    name: args.name || (saved && saved.name) || null,
    heartbeatMs: int(args['heartbeat-ms'] || env.ARGUS_HEARTBEAT_MS, 'heartbeat-ms', DEFAULTS.heartbeatMs, { min: 1000 }),
    metricsMs: int(args['metrics-ms'] || env.ARGUS_METRICS_MS, 'metrics-ms', DEFAULTS.metricsMs, { min: 1000 }),
    flushMs: int(args['flush-ms'] || env.ARGUS_FLUSH_MS, 'flush-ms', DEFAULTS.flushMs, { min: 1000 }),
    flushBatch: int(env.ARGUS_FLUSH_BATCH, 'flushBatch', DEFAULTS.flushBatch, { min: 1, max: 500 }),
    queueMax: int(env.ARGUS_QUEUE_MAX, 'queueMax', DEFAULTS.queueMax, { min: 10 }),
    sampleMs: int(env.ARGUS_SAMPLE_MS, 'sampleMs', DEFAULTS.sampleMs, { min: 50, max: 10_000 }),
    usage: USAGE,
  };

  if (problems.length) {
    const err = new ConfigError(problems);
    err.config = config;
    throw err;
  }
  return config;
}

module.exports = { loadConfig, parseArgs, ConfigError, DEFAULTS, USAGE };
