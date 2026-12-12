'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEnv, EnvError } = require('../src/config/env');
const { createApp } = require('../src/app');
const {
  makeTestEnv,
  silentLogger,
  fakeDb,
  startApiServer,
  jsonFetch,
  connectTestDb,
  dropTestDb,
  closeTestDbs,
} = require('./helpers/testServer');

const DB = 'argus_test_hardening';

test.before(async () => {
  await connectTestDb(DB);
  await dropTestDb(DB);
});

test.after(async () => {
  await closeTestDbs();
});

function prodRaw(overrides = {}) {
  return {
    NODE_ENV: 'production',
    MONGO_URI: 'mongodb://127.0.0.1:27017/argus',
    JWT_SECRET: 'a-real-production-secret-that-is-long-enough-0123456789',
    CORS_ORIGINS: 'https://console.example.com',
    ...overrides,
  };
}

test('production rejects placeholder JWT secrets', () => {
  assert.throws(
    () => loadEnv(prodRaw({ JWT_SECRET: 'change-me-to-a-long-random-secret-at-least-32-chars' })),
    (err) => err instanceof EnvError && err.problems.some((p) => p.includes('placeholder'))
  );
  assert.throws(
    () => loadEnv(prodRaw({ JWT_SECRET: 'short' })),
    (err) => err instanceof EnvError && err.problems.some((p) => p.includes('at least 32'))
  );
  // Strong, non-placeholder secret passes.
  const env = loadEnv(prodRaw());
  assert.equal(env.nodeEnv, 'production');
  assert.equal(env.trustProxy, false);
  assert.equal(env.rateLimitApiMax, 300);
});

test('TRUST_PROXY and RATE_LIMIT_API_MAX are parsed from raw env', () => {
  const env = loadEnv(prodRaw({ TRUST_PROXY: 'true', RATE_LIMIT_API_MAX: '42' }));
  assert.equal(env.trustProxy, true);
  assert.equal(env.rateLimitApiMax, 42);
});

test('trust proxy flag is applied to the express app', () => {
  const on = createApp({ env: makeTestEnv({ trustProxy: true }), logger: silentLogger(), db: fakeDb(false) });
  assert.equal(on.get('trust proxy'), 1);
  const off = createApp({ env: makeTestEnv({ trustProxy: false }), logger: silentLogger(), db: fakeDb(false) });
  assert.equal(off.get('trust proxy'), false);
});

test('global API limiter returns 429 after the shared budget is spent', async () => {
  process.env.RATE_LIMIT_IN_TESTS = '1';
  const s = await startApiServer({
    env: makeTestEnv({ rateLimitApiMax: 3, rateLimitAuthMax: 1000, rateLimitWindowMs: 60000 }),
  });
  try {
    const body = { email: 'nobody@example.com', password: 'wrong' };
    const statuses = [];
    for (let i = 0; i < 5; i++) {
      const res = await jsonFetch(s.baseUrl, '/api/auth/login', { method: 'POST', body });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses.slice(0, 3), [401, 401, 401]);
    assert.equal(statuses[3], 429, '4th request cut by the global API limiter');
    assert.equal(statuses[4], 429);

    // Health is mounted before the limiter — monitoring must never be cut.
    assert.equal((await jsonFetch(s.baseUrl, '/api/health')).status, 200);
  } finally {
    await s.close();
    delete process.env.RATE_LIMIT_IN_TESTS;
  }
});
