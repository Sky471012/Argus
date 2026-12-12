'use strict';

const mongoose = require('mongoose');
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
    rateLimitWindowMs: 60000,
    rateLimitAuthMax: 1000,
    rateLimitEnrollMax: 1000,
    rateLimitIngestMax: 10000,
    rateLimitApiMax: 10000,
    trustProxy: false,
    enrollTokenTtlMin: 10,
    deviceClockSkewSec: 300,
    jobMaxAttempts: 5,
    workerPollMs: 1000,
    workerLeaseSec: 60,
    workerBatchSize: 10,
    metricsRetentionDays: 14,
    processEventRetentionDays: 30,
    auditRetentionDays: 180,
    detectHighCpuPct: 90,
    detectHighCpuSustainedMin: 5,
    detectHighMemPct: 90,
    detectAnomalyZscore: 3,
    aiBaseUrl: 'https://example.invalid/v1',
    aiApiKey: '',
    aiModel: 'test-model',
    aiTimeoutMs: 1000,
    aiEnabled: false,
    ...overrides,
  };
}

function silentLogger() {
  return createLogger({ level: 'error' });
}

function fakeDb(connected = false) {
  return { isConnected: () => connected };
}

const dbConnections = new Map();

/**
 * Connects mongoose to an isolated database for a test file.
 * Uses one connection per db name so parallel test files never collide.
 */
async function connectTestDb(name) {
  if (dbConnections.has(name)) return dbConnections.get(name);
  const uri = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017';
  await mongoose.connect(uri, { dbName: name, serverSelectionTimeoutMS: 4000 });
  // Unique/TTL indexes must exist before tests rely on them for atomicity.
  const { ensureIndexes } = require('../../src/config/indexes');
  await ensureIndexes();
  dbConnections.set(name, mongoose.connection);
  return mongoose.connection;
}

async function dropTestDb(name) {
  const conn = dbConnections.get(name);
  if (!conn) return;
  await conn.dropDatabase();
  // dropDatabase removes every index — rebuild them so tests that rely on
  // unique/TTL atomicity (nonce replay, single-use tokens) keep working.
  const { ensureIndexes } = require('../../src/config/indexes');
  await ensureIndexes();
}

async function closeTestDbs() {
  for (const conn of dbConnections.values()) {
    if (conn.readyState === 1) await conn.dropDatabase();
  }
  dbConnections.clear();
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
}

/**
 * Boots the real app (with routes) against a connected test database.
 * Also attaches Socket.IO so realtime tests exercise the real wiring.
 */
async function startApiServer({ env = makeTestEnv(), logger = silentLogger() } = {}) {
  const db = require('../../src/config/db');
  const app = createApp({ env, logger, db });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.once('error', reject);
  });
  const { attachSocket } = require('../../src/realtime/socket');
  const realtime = attachSocket(server, { env, logger });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    server,
    baseUrl,
    realtime,
    async close() {
      await realtime.close();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Boots the Express app without a database (for pure HTTP tests). */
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

async function jsonFetch(baseUrl, path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let parsed = null;
  try {
    parsed = await res.json();
  } catch {
    /* no body */
  }
  return { status: res.status, body: parsed };
}

module.exports = {
  TEST_SECRET,
  makeTestEnv,
  silentLogger,
  fakeDb,
  connectTestDb,
  dropTestDb,
  closeTestDbs,
  startApiServer,
  startTestServer,
  jsonFetch,
  loadEnv,
};
