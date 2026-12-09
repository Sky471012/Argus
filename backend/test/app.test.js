'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, makeTestEnv, fakeDb } = require('./helpers/testServer');

test('GET /api/health reports degraded and 503 when the database is down', async () => {
  const s = await startTestServer({ db: fakeDb(false) });
  try {
    const res = await fetch(`${s.baseUrl}/api/health`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.status, 'degraded');
    assert.equal(body.db, 'disconnected');
    assert.ok(typeof body.uptimeSec === 'number');
  } finally {
    await s.close();
  }
});

test('GET /api/health reports ok and 200 when the database is connected', async () => {
  const s = await startTestServer({ db: fakeDb(true) });
  try {
    const res = await fetch(`${s.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.db, 'connected');
  } finally {
    await s.close();
  }
});

test('unknown routes return a structured 404', async () => {
  const s = await startTestServer();
  try {
    const res = await fetch(`${s.baseUrl}/api/nope`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, 'NOT_FOUND');
  } finally {
    await s.close();
  }
});

test('malformed JSON bodies are rejected with 400', async () => {
  const s = await startTestServer();
  try {
    const res = await fetch(`${s.baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'INVALID_JSON');
  } finally {
    await s.close();
  }
});

test('security headers are applied and x-powered-by is removed', async () => {
  const s = await startTestServer();
  try {
    const res = await fetch(`${s.baseUrl}/api/health`);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('content-security-policy'));
    assert.ok(res.headers.get('x-content-type-options'));
  } finally {
    await s.close();
  }
});

test('CORS only allows configured origins', async () => {
  const s = await startTestServer({ env: makeTestEnv({ corsOrigins: ['http://localhost:5173'] }) });
  try {
    const allowed = await fetch(`${s.baseUrl}/api/health`, { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const denied = await fetch(`${s.baseUrl}/api/health`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);

    const agentReq = await fetch(`${s.baseUrl}/api/health`);
    assert.equal(agentReq.headers.get('access-control-allow-origin'), null);
  } finally {
    await s.close();
  }
});
