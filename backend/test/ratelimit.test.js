'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  connectTestDb,
  dropTestDb,
  closeTestDbs,
  startApiServer,
  jsonFetch,
  makeTestEnv,
} = require('./helpers/testServer');

const DB = 'argus_test_ratelimit';

test.before(async () => {
  process.env.RATE_LIMIT_IN_TESTS = '1';
  await connectTestDb(DB);
  await dropTestDb(DB);
});

test.after(async () => {
  delete process.env.RATE_LIMIT_IN_TESTS;
  await closeTestDbs();
});

test('auth endpoints return 429 after exceeding the configured limit', async () => {
  const s = await startApiServer({
    env: makeTestEnv({ rateLimitAuthMax: 3, rateLimitWindowMs: 60000 }),
  });
  try {
    const body = { email: 'nobody@example.com', password: 'wrong-password' };
    const statuses = [];
    for (let i = 0; i < 5; i++) {
      const res = await jsonFetch(s.baseUrl, '/api/auth/login', { method: 'POST', body });
      statuses.push(res.status);
    }
    // First three reach the handler (401), the rest are cut off (429).
    assert.deepEqual(statuses.slice(0, 3), [401, 401, 401]);
    assert.equal(statuses[3], 429, '4th request rate limited');
    assert.equal(statuses[4], 429);

    const last = await jsonFetch(s.baseUrl, '/api/auth/login', { method: 'POST', body });
    assert.equal(last.body.error.code, 'RATE_LIMITED');

    // Limit is scoped to auth: health endpoint still answers.
    const health = await jsonFetch(s.baseUrl, '/api/health');
    assert.equal(health.status, 200);
  } finally {
    await s.close();
  }
});
