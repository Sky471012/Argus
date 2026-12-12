'use strict';

const path = require('path');

const NODE_ENVS = ['development', 'test', 'production'];
const LOG_LEVELS = ['debug', 'info', 'warn', 'error'];

class EnvError extends Error {
  constructor(problems) {
    super(`Invalid environment configuration:\n  - ${problems.join('\n  - ')}`);
    this.name = 'EnvError';
    this.problems = problems;
  }
}

function str(raw, key, def) {
  const v = raw[key];
  if (v === undefined || v === '') return def;
  return String(v);
}

function int(raw, key, def, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const v = raw[key];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new EnvError([`${key} must be an integer between ${min} and ${max} (got "${v}")`]);
  }
  return n;
}

function bool(raw, key, def) {
  const v = raw[key];
  if (v === undefined || v === '') return def;
  if (['true', '1', 'yes'].includes(String(v).toLowerCase())) return true;
  if (['false', '0', 'no'].includes(String(v).toLowerCase())) return false;
  throw new EnvError([`${key} must be true/false (got "${v}")`]);
}

function list(raw, key, def) {
  const v = raw[key];
  if (v === undefined || v === '') return def;
  return String(v)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Validates raw environment variables and returns a frozen, camelCased config.
 * Throws EnvError listing every problem found (fail fast at startup).
 */
function loadEnv(raw) {
  let source = raw;
  if (!source) {
    // Only load .env into process.env when the caller did not supply a source.
    require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
    source = process.env;
  }

  const problems = [];
  const env = {};

  const push = (fn, fallback) => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof EnvError) problems.push(...err.problems);
      else problems.push(err.message);
      return fallback;
    }
  };

  env.nodeEnv = push(() => {
    const v = str(source, 'NODE_ENV', 'development');
    if (!NODE_ENVS.includes(v)) throw new EnvError([`NODE_ENV must be one of ${NODE_ENVS.join(', ')} (got "${v}")`]);
    return v;
  }, 'development');

  env.port = push(() => int(source, 'PORT', 4000, { min: 1, max: 65535 }), 4000);

  env.logLevel = push(() => {
    const v = str(source, 'LOG_LEVEL', 'info');
    if (!LOG_LEVELS.includes(v)) throw new EnvError([`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')} (got "${v}")`]);
    return v;
  }, 'info');

  env.mongoUri = str(source, 'MONGO_URI', '');
  if (!env.mongoUri) {
    problems.push('MONGO_URI is required');
  } else if (!/^mongodb(\+srv)?:\/\//.test(env.mongoUri)) {
    problems.push('MONGO_URI must start with mongodb:// or mongodb+srv://');
  }

  env.jwtSecret = str(source, 'JWT_SECRET', '');
  const minSecret = env.nodeEnv === 'production' ? 32 : 16;
  if (env.jwtSecret.length < minSecret) {
    problems.push(`JWT_SECRET must be at least ${minSecret} characters long`);
  }
  if (env.nodeEnv === 'production' && /change[-_ ]?me|placeholder|example/i.test(env.jwtSecret)) {
    problems.push('JWT_SECRET must not be a placeholder value in production');
  }
  env.jwtExpiresIn = str(source, 'JWT_EXPIRES_IN', '1h');
  if (env.jwtExpiresIn !== 'never' && !/^\d+[smhd]$/.test(env.jwtExpiresIn)) {
    problems.push('JWT_EXPIRES_IN must look like 15m, 12h, 1d, or never');
  }

  env.corsOrigins = list(source, 'CORS_ORIGINS', ['http://localhost:5173']);
  if (env.nodeEnv === 'production' && env.corsOrigins.length === 0) {
    problems.push('CORS_ORIGINS must be set in production');
  }
  if (env.corsOrigins.includes('*') && env.nodeEnv === 'production') {
    problems.push('CORS_ORIGINS cannot be "*" in production');
  }

  env.enrollTokenTtlMin = push(() => int(source, 'ENROLL_TOKEN_TTL_MIN', 10, { min: 1, max: 120 }), 10);
  env.deviceClockSkewSec = push(() => int(source, 'DEVICE_CLOCK_SKEW_SEC', 300, { min: 30, max: 3600 }), 300);

  env.rateLimitWindowMs = push(() => int(source, 'RATE_LIMIT_WINDOW_MS', 60000, { min: 1000 }), 60000);
  env.rateLimitAuthMax = push(() => int(source, 'RATE_LIMIT_AUTH_MAX', 20, { min: 1 }), 20);
  env.rateLimitEnrollMax = push(() => int(source, 'RATE_LIMIT_ENROLL_MAX', 10, { min: 1 }), 10);
  env.rateLimitIngestMax = push(() => int(source, 'RATE_LIMIT_INGEST_MAX', 300, { min: 1 }), 300);
  env.rateLimitApiMax = push(() => int(source, 'RATE_LIMIT_API_MAX', 300, { min: 1 }), 300);

  // Enable when running behind a reverse proxy (nginx, Docker ingress) so
  // req.ip and audit logs record the real client, not the proxy address.
  env.trustProxy = push(() => bool(source, 'TRUST_PROXY', false), false);

  env.metricsRetentionDays = push(() => int(source, 'METRICS_RETENTION_DAYS', 14, { min: 1, max: 3650 }), 14);
  env.processEventRetentionDays = push(
    () => int(source, 'PROCESSEVENT_RETENTION_DAYS', 30, { min: 1, max: 3650 }),
    30
  );
  env.auditRetentionDays = push(() => int(source, 'AUDIT_RETENTION_DAYS', 180, { min: 1, max: 3650 }), 180);

  env.jobMaxAttempts = push(() => int(source, 'JOB_MAX_ATTEMPTS', 5, { min: 1, max: 50 }), 5);
  env.workerPollMs = push(() => int(source, 'WORKER_POLL_MS', 1000, { min: 100 }), 1000);
  env.workerLeaseSec = push(() => int(source, 'WORKER_LEASE_SEC', 60, { min: 5, max: 3600 }), 60);
  env.workerBatchSize = push(() => int(source, 'WORKER_BATCH_SIZE', 10, { min: 1, max: 100 }), 10);

  env.detectHighCpuPct = push(() => int(source, 'DETECT_HIGH_CPU_PCT', 90, { min: 1, max: 100 }), 90);
  env.detectHighCpuSustainedMin = push(
    () => int(source, 'DETECT_HIGH_CPU_SUSTAINED_MIN', 5, { min: 1, max: 1440 }),
    5
  );
  env.detectHighMemPct = push(() => int(source, 'DETECT_HIGH_MEM_PCT', 90, { min: 1, max: 100 }), 90);
  env.detectAnomalyZscore = push(() => Number(source.DETECT_ANOMALY_ZSCORE) || 3, 3);

  env.aiBaseUrl = str(source, 'AI_BASE_URL', 'https://api.openai.com/v1').replace(/\/$/, '');
  env.aiApiKey = str(source, 'AI_API_KEY', '');
  env.aiModel = str(source, 'AI_MODEL', 'gpt-4o-mini');
  env.aiTimeoutMs = push(() => int(source, 'AI_TIMEOUT_MS', 20000, { min: 1000, max: 120000 }), 20000);
  env.aiEnabled = env.aiApiKey.length > 0;

  env.isProduction = env.nodeEnv === 'production';
  env.isTest = env.nodeEnv === 'test';

  if (problems.length) throw new EnvError(problems);
  return Object.freeze(env);
}

module.exports = { loadEnv, EnvError };
