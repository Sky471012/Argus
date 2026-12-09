'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEnv, EnvError } = require('../src/config/env');

const VALID = {
  MONGO_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/argus',
  JWT_SECRET: 'a-sufficiently-long-dev-secret',
};

test('loadEnv accepts a minimal valid environment', () => {
  const env = loadEnv({ ...VALID });
  assert.equal(env.nodeEnv, 'development');
  assert.equal(env.port, 4000);
  assert.equal(env.mongoUri, VALID.MONGO_URI);
  assert.ok(env.isProduction === false);
  assert.ok(Object.isFrozen(env));
});

test('loadEnv reports every problem at once', () => {
  try {
    loadEnv({ PORT: 'abc' });
    assert.fail('expected EnvError');
  } catch (err) {
    assert.ok(err instanceof EnvError);
    assert.ok(err.problems.some((p) => p.includes('MONGO_URI')));
    assert.ok(err.problems.some((p) => p.includes('JWT_SECRET')));
    assert.ok(err.problems.some((p) => p.includes('PORT')));
  }
});

test('loadEnv rejects a malformed MONGO_URI', () => {
  assert.throws(
    () => loadEnv({ ...VALID, MONGO_URI: 'postgres://nope' }),
    (err) => err instanceof EnvError && err.problems[0].includes('mongodb://')
  );
});

test('loadEnv enforces JWT secret length by environment', () => {
  assert.throws(
    () => loadEnv({ ...VALID, JWT_SECRET: 'short' }),
    (err) => err instanceof EnvError && err.problems[0].includes('at least 16')
  );
  assert.throws(
    () => loadEnv({ ...VALID, NODE_ENV: 'production', JWT_SECRET: 'only-sixteen-chars-x' }),
    (err) => err instanceof EnvError && err.problems[0].includes('at least 32')
  );
  assert.doesNotThrow(() =>
    loadEnv({ ...VALID, NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), CORS_ORIGINS: 'https://a.com' })
  );
});

test('loadEnv rejects a wildcard CORS origin in production', () => {
  assert.throws(
    () => loadEnv({ ...VALID, NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), CORS_ORIGINS: '*' }),
    (err) => err instanceof EnvError && err.problems[0].includes('cannot be "*"')
  );
});

test('loadEnv parses lists and numbers with defaults', () => {
  const env = loadEnv({ ...VALID, CORS_ORIGINS: 'https://a.com, https://b.com', METRICS_RETENTION_DAYS: '7' });
  assert.deepEqual(env.corsOrigins, ['https://a.com', 'https://b.com']);
  assert.equal(env.metricsRetentionDays, 7);
  assert.equal(env.enrollTokenTtlMin, 10);
  assert.equal(env.aiEnabled, false);
});

test('loadEnv rejects an out-of-range integer', () => {
  assert.throws(
    () => loadEnv({ ...VALID, PORT: '70000' }),
    (err) => err instanceof EnvError && err.problems[0].includes('PORT')
  );
});

test('loadEnv validates JWT_EXPIRES_IN format', () => {
  assert.throws(
    () => loadEnv({ ...VALID, JWT_EXPIRES_IN: 'soon' }),
    (err) => err instanceof EnvError && err.problems[0].includes('JWT_EXPIRES_IN')
  );
});
