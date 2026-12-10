'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const {
  connectTestDb,
  dropTestDb,
  closeTestDbs,
  startApiServer,
  jsonFetch,
} = require('./helpers/testServer');
const { generateKeyPair, signedFetch } = require('./helpers/deviceClient');

const DB = 'argus_test_devauth';
let s;
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Registers an org, enrolls a device and approves it. Returns handles. */
async function setupActiveDevice(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const reg = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} Org`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const adminToken = reg.body.token;

  const invite = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: adminToken });
  const keyPair = generateKeyPair();
  const enrolled = await jsonFetch(s.baseUrl, '/api/agent/enroll', {
    method: 'POST',
    body: {
      token: invite.body.token,
      publicKey: keyPair.publicKeyPem,
      name: `${prefix} device`,
      os: 'Windows 11',
    },
  });
  assert.equal(enrolled.status, 201, JSON.stringify(enrolled.body));
  const deviceId = enrolled.body.deviceId;

  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/approve`, { method: 'POST', token: adminToken });

  return { adminToken, deviceId, keyPair, orgEmail: email };
}

test.before(async () => {
  await connectTestDb(DB);
  await dropTestDb(DB);
  s = await startApiServer();
});

test.after(async () => {
  await s.close();
  await closeTestDbs();
});

test('heartbeat with a valid signature succeeds and refreshes lastSeenAt', async () => {
  const { adminToken, deviceId, keyPair } = await setupActiveDevice('auth1');

  const res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: { agentTime: Date.now() },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.ok, true);
  assert.equal(res.body.deviceId, deviceId);
  assert.ok(res.body.serverTime);

  const detail = await jsonFetch(s.baseUrl, `/api/devices/${deviceId}`, { token: adminToken });
  assert.equal(detail.status, 200);
  assert.ok(detail.body.device.lastSeenAt, 'lastSeenAt refreshed');
});

test('requests without device headers are rejected', async () => {
  const res = await fetch(`${s.baseUrl}/api/agent/heartbeat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, 'MISSING_DEVICE_HEADERS');
});

test('invalid device id and unknown device are rejected', async () => {
  const { keyPair } = await setupActiveDevice('auth2');

  const badId = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId: 'not-an-objectid',
    privateKey: keyPair.privateKey,
    body: {},
  });
  assert.equal(badId.status, 401);
  assert.equal(badId.body.error.code, 'INVALID_DEVICE_ID');

  const unknown = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    privateKey: keyPair.privateKey,
    body: {},
  });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error.code, 'UNKNOWN_DEVICE');
});

test('wrong signature key is rejected', async () => {
  const { deviceId } = await setupActiveDevice('auth3');
  const attacker = generateKeyPair();

  const res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: attacker.privateKey,
    body: {},
  });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_SIGNATURE');
});

test('tampered body after signing is rejected', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('auth4');

  // Sign one body, send another by monkey-patching fetch input:
  const bodyStr = JSON.stringify({ level: 'low' });
  const ts = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomBytes(16).toString('base64url');
  const { buildSigningPayload } = require('../src/lib/deviceSignature');
  const payload = buildSigningPayload({
    method: 'POST',
    path: '/api/agent/heartbeat',
    timestamp: ts,
    nonce,
    body: bodyStr,
  });
  const signature = crypto.sign(null, Buffer.from(payload), keyPair.privateKey).toString('base64');

  const res = await fetch(`${s.baseUrl}/api/agent/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': deviceId,
      'X-Device-Timestamp': String(ts),
      'X-Device-Nonce': nonce,
      'X-Device-Signature': signature,
    },
    body: JSON.stringify({ level: 'critical' }), // differs from signed body
  });
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, 'INVALID_SIGNATURE');
});

test('replayed nonce is rejected', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('auth5');

  const nonce = crypto.randomBytes(16).toString('base64url');
  const first = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {},
    nonce,
  });
  assert.equal(first.status, 200);

  const replay = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {},
    nonce,
  });
  assert.equal(replay.status, 401);
  assert.equal(replay.body.error.code, 'REPLAYED_NONCE');
});

test('timestamps outside the skew window are rejected', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('auth6');
  const now = Math.floor(Date.now() / 1000);

  const tooOld = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {},
    timestamp: now - 3600,
  });
  assert.equal(tooOld.status, 401);
  assert.equal(tooOld.body.error.code, 'STALE_TIMESTAMP');

  const tooNew = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {},
    timestamp: now + 3600,
  });
  assert.equal(tooNew.status, 401);
  assert.equal(tooNew.body.error.code, 'STALE_TIMESTAMP');

  const nonNumeric = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {},
    timestamp: 'yesterday',
  });
  assert.equal(nonNumeric.status, 401);
  assert.equal(nonNumeric.body.error.code, 'INVALID_TIMESTAMP');
});

test('pending, suspended and revoked devices cannot send telemetry', async () => {
  const email = `states-${unique()}@example.com`;
  const reg = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: 'States Org', name: 'Admin', email, password: 'strong-pass-1' },
  });
  const adminToken = reg.body.token;

  const invite = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: adminToken });
  const keyPair = generateKeyPair();
  const enrolled = await jsonFetch(s.baseUrl, '/api/agent/enroll', {
    method: 'POST',
    body: { token: invite.body.token, publicKey: keyPair.publicKeyPem, name: 'State Device', os: 'Windows 11' },
  });
  const deviceId = enrolled.body.deviceId;

  // Pending → rejected with DEVICE_PENDING.
  let res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', { deviceId, privateKey: keyPair.privateKey, body: {} });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'DEVICE_PENDING');

  // Approve → works.
  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/approve`, { method: 'POST', token: adminToken });
  res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', { deviceId, privateKey: keyPair.privateKey, body: {} });
  assert.equal(res.status, 200);

  // Suspend → DEVICE_SUSPENDED.
  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/suspend`, { method: 'POST', token: adminToken });
  res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', { deviceId, privateKey: keyPair.privateKey, body: {} });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'DEVICE_SUSPENDED');

  // Resume → works again.
  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/resume`, { method: 'POST', token: adminToken });
  res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', { deviceId, privateKey: keyPair.privateKey, body: {} });
  assert.equal(res.status, 200);

  // Revoke → DEVICE_REVOKED, immediately.
  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}`, { method: 'DELETE', token: adminToken });
  res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', { deviceId, privateKey: keyPair.privateKey, body: {} });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'DEVICE_REVOKED');
});

test('successful heartbeats update lastSeenAt', async () => {
  const { adminToken, deviceId, keyPair } = await setupActiveDevice('auth7');

  const before = await jsonFetch(s.baseUrl, `/api/devices/${deviceId}`, { token: adminToken });
  assert.equal(before.body.device.lastSeenAt, null, 'never seen before first heartbeat');

  await signedFetch(s.baseUrl, '/api/agent/heartbeat', { deviceId, privateKey: keyPair.privateKey, body: {} });

  const after = await jsonFetch(s.baseUrl, `/api/devices/${deviceId}`, { token: adminToken });
  assert.ok(after.body.device.lastSeenAt, 'lastSeenAt set after heartbeat');
  assert.ok(new Date(after.body.device.lastSeenAt).getTime() <= Date.now() + 1000);
});

test('failed authentication does not update lastSeenAt', async () => {
  const { adminToken, deviceId, keyPair } = await setupActiveDevice('auth8');
  const attacker = generateKeyPair();

  await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: attacker.privateKey,
    body: {},
  });

  const after = await jsonFetch(s.baseUrl, `/api/devices/${deviceId}`, { token: adminToken });
  assert.equal(after.body.device.lastSeenAt, null, 'rejected requests must not count as liveness');
});

test('nonces are consumed only by fully accepted requests', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('auth9');
  const nonce = crypto.randomBytes(16).toString('base64url');

  // A revoked-device request with a fresh nonce fails on status, not nonce.
  // Use an invalid signature first: nonce must remain unconsumed.
  const attacker = generateKeyPair();
  await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: attacker.privateKey,
    body: {},
    nonce,
  });

  // The legitimate device can still use that nonce (it was never burned).
  const legit = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {},
    nonce,
  });
  assert.equal(legit.status, 200, 'nonce from a failed attempt is still usable');
});

test('malformed nonce format is rejected before any lookup', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('auth10');
  const res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {},
    nonce: 'short',
  });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_NONCE');
});
