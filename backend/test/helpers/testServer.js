'use strict';

const { createApp } = require('../../src/app');
const { createLogger } = require('../../src/lib/logger');
const { loadEnv } = require('../../src/config/env');

const TEST_SECRET = 'test-secret-at-least-16-chars-long';

function makeTestEnv(overrides = {}) {
  return {
    nodeEnv: 'test',
    port: 0,
    logLevel: 'error',
    mongoUri: 'mongodb://localhost:27017/argus-test',
    jwtSecret: TEST_SECRET,
    jwtExpiresIn: '1h',
    corsOrigins: ['http://localhost:5173'],
    isProduction: false,
    isTest: true,
    ...overrides,
  };
}

function silentLogger() {
  return createLogger({ level: 'error' });
}

function fakeDb(connected = false) {
  return { isConnected: () => connected };
}

/** Boots the Express app on an ephemeral port for HTTP-level tests. */
async function startTestServer({ env = makeTestEnv(), db = fakeDb(false), logger = silentLogger() } = {}) {
  const app = createApp({ env, logger, db });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    server,
    baseUrl,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

module.exports = { startTestServer, makeTestEnv, fakeDb, TEST_SECRET, loadEnv };
