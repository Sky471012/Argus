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
const { generateKeyPair } = require('./helpers/deviceClient');

const DB = 'argus_test_enroll';
let s;
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

async function registerOrg(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} Org`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.token, user: res.body.user, email };
}

async function createEnrollment(adminToken) {
  const res = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: adminToken });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.ok(res.body.token && res.body.token.length >= 40, 'raw token returned once');
  assert.ok(res.body.expiresAt, 'expiry returned');
  return res.body;
}

async function enroll(token, keyPair, overrides = {}) {
  return jsonFetch(s.baseUrl, '/api/agent/enroll', {
    method: 'POST',
    body: {
      token,
      publicKey: keyPair.publicKeyPem,
      name: 'Test Workstation',
      os: 'Windows 11 Pro',
      hostname: 'ws-test-01',
      agentVersion: '0.1.0',
      ...overrides,
    },
  });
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

test('admin creates an enrollment; only the hash is stored', async () => {
  const admin = await registerOrg('enr1');
  const invite = await createEnrollment(admin.token);

  // The raw token must not be recoverable from any API response.
  const list = await jsonFetch(s.baseUrl, '/api/enrollments', { token: admin.token });
  assert.equal(list.status, 200);
  assert.ok(list.body.items.length >= 1);
  for (const item of list.body.items) {
    assert.equal(item.token, undefined, 'listing never exposes the raw token');
    assert.ok(item.expiresAt);
  }

  // And not in the audit trail either.
  const audit = await jsonFetch(s.baseUrl, '/api/audit-logs?limit=100', { token: admin.token });
  assert.ok(!JSON.stringify(audit.body).includes(invite.token), 'raw token never audited');
});

test('agent enrolls with a valid token and lands in pending state', async () => {
  const admin = await registerOrg('enr2');
  const invite = await createEnrollment(admin.token);
  const keyPair = generateKeyPair();

  const res = await enroll(invite.token, keyPair);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.device.status, 'pending');
  assert.ok(res.body.deviceId, 'agent receives its device id');

  // Admin sees the pending device with submitted details.
  const list = await jsonFetch(s.baseUrl, '/api/devices', { token: admin.token });
  assert.equal(list.status, 200);
  const found = list.body.devices.find((d) => d.id === res.body.deviceId);
  assert.ok(found, 'device appears in admin list');
  assert.equal(found.os, 'Windows 11 Pro');
  assert.equal(found.hostname, 'ws-test-01');
  assert.equal(found.publicKey, undefined, 'list does not include the key');

  const detail = await jsonFetch(s.baseUrl, `/api/devices/${res.body.deviceId}`, { token: admin.token });
  assert.equal(detail.status, 200);
  assert.ok(detail.body.device.publicKey.includes('BEGIN PUBLIC KEY'), 'detail includes public key');
});

test('enrollment token is single-use — a second attempt fails', async () => {
  const admin = await registerOrg('enr3');
  const invite = await createEnrollment(admin.token);

  const first = await enroll(invite.token, generateKeyPair());
  assert.equal(first.status, 201);

  const second = await enroll(invite.token, generateKeyPair());
  assert.equal(second.status, 401);
  assert.equal(second.body.error.code, 'INVALID_ENROLLMENT_TOKEN');
});

test('concurrent enrollment attempts with one token: exactly one wins', async () => {
  const admin = await registerOrg('enr4');
  const invite = await createEnrollment(admin.token);

  const results = await Promise.all(
    Array.from({ length: 5 }, () => enroll(invite.token, generateKeyPair()))
  );
  const created = results.filter((r) => r.status === 201);
  const rejected = results.filter((r) => r.status === 401);
  assert.equal(created.length, 1, 'exactly one enrollment succeeds');
  assert.equal(rejected.length, 4, 'the rest are rejected');
});

test('expired enrollment tokens are rejected', async () => {
  const admin = await registerOrg('enr5');
  const invite = await createEnrollment(admin.token);

  // Force expiry directly (TTL cleanup is a backstop, not the gate).
  const EnrollmentToken = require('../src/models/EnrollmentToken');
  const orgId = (await jsonFetch(s.baseUrl, '/api/org', { token: admin.token })).body.org.id;
  await EnrollmentToken.updateMany({ orgId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

  const res = await enroll(invite.token, generateKeyPair());
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_ENROLLMENT_TOKEN');
});

test('unknown enrollment tokens are rejected', async () => {
  const res = await enroll('a'.repeat(43), generateKeyPair());
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_ENROLLMENT_TOKEN');
});

test('non-Ed25519 public keys are rejected', async () => {
  const admin = await registerOrg('enr6');
  const invite = await createEnrollment(admin.token);

  // RSA key — must not be accepted.
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rsaPem = rsa.publicKey.export({ type: 'spki', format: 'pem' });
  const res = await enroll(invite.token, { publicKeyPem: rsaPem }, { publicKey: rsaPem });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');

  // Garbage PEM.
  const invite2 = await createEnrollment(admin.token);
  const res2 = await enroll(invite2.token, { publicKeyPem: 'not-a-key' }, { publicKey: 'not-a-key' });
  assert.equal(res2.status, 400);
});

test('approval activates the device; rejection revokes it', async () => {
  const admin = await registerOrg('enr7');

  // Approve path.
  const invA = await createEnrollment(admin.token);
  const devA = await enroll(invA.token, generateKeyPair());
  const approve = await jsonFetch(s.baseUrl, `/api/devices/${devA.body.deviceId}/approve`, {
    method: 'POST',
    token: admin.token,
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.body.device.status, 'active');
  assert.ok(approve.body.device.approvedAt);

  // Cannot approve twice.
  const again = await jsonFetch(s.baseUrl, `/api/devices/${devA.body.deviceId}/approve`, {
    method: 'POST',
    token: admin.token,
  });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'INVALID_STATUS_TRANSITION');

  // Reject path.
  const invB = await createEnrollment(admin.token);
  const devB = await enroll(invB.token, generateKeyPair());
  const reject = await jsonFetch(s.baseUrl, `/api/devices/${devB.body.deviceId}/reject`, {
    method: 'POST',
    token: admin.token,
    body: { reason: 'Not on the asset register' },
  });
  assert.equal(reject.status, 200);
  assert.equal(reject.body.device.status, 'revoked');
  assert.equal(reject.body.device.rejectionReason, 'Not on the asset register');
});

test('suspend → resume → revoke lifecycle works', async () => {
  const admin = await registerOrg('enr8');
  const invite = await createEnrollment(admin.token);
  const dev = await enroll(invite.token, generateKeyPair());
  const id = dev.body.deviceId;
  await jsonFetch(s.baseUrl, `/api/devices/${id}/approve`, { method: 'POST', token: admin.token });

  const suspend = await jsonFetch(s.baseUrl, `/api/devices/${id}/suspend`, { method: 'POST', token: admin.token });
  assert.equal(suspend.body.device.status, 'suspended');

  // Cannot suspend a suspended device.
  const twice = await jsonFetch(s.baseUrl, `/api/devices/${id}/suspend`, { method: 'POST', token: admin.token });
  assert.equal(twice.status, 409);

  const resume = await jsonFetch(s.baseUrl, `/api/devices/${id}/resume`, { method: 'POST', token: admin.token });
  assert.equal(resume.body.device.status, 'active');
  assert.equal(resume.body.device.suspendedAt, null);

  const revoke = await jsonFetch(s.baseUrl, `/api/devices/${id}`, { method: 'DELETE', token: admin.token });
  assert.equal(revoke.body.device.status, 'revoked');

  // Revocation is idempotent.
  const revokeAgain = await jsonFetch(s.baseUrl, `/api/devices/${id}`, { method: 'DELETE', token: admin.token });
  assert.equal(revokeAgain.status, 200);
  assert.equal(revokeAgain.body.device.status, 'revoked');
});

test('only admins may create enrollments or manage devices; analysts can view', async () => {
  const admin = await registerOrg('enr9');
  const email = `analyst-${unique()}@example.com`;
  await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token: admin.token,
    body: { name: 'Ana', email, password: 'strong-pass-1', role: 'analyst' },
  });
  const login = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email, password: 'strong-pass-1' },
  });
  const analystToken = login.body.token;

  assert.equal((await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: analystToken })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, '/api/devices', { token: analystToken })).status, 200, 'analyst can view');

  const invite = await createEnrollment(admin.token);
  const dev = await enroll(invite.token, generateKeyPair());
  const id = dev.body.deviceId;
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/devices/${id}/approve`, { method: 'POST', token: analystToken })).status,
    403
  );
  assert.equal((await jsonFetch(s.baseUrl, `/api/devices/${id}`, { method: 'DELETE', token: analystToken })).status, 403);
});

test('device management is isolated between organizations', async () => {
  const orgA = await registerOrg('enrA');
  const orgB = await registerOrg('enrB');

  const inviteA = await createEnrollment(orgA.token);
  const devA = await enroll(inviteA.token, generateKeyPair());
  const idA = devA.body.deviceId;

  // Org B cannot see, approve or revoke org A's device.
  const listB = await jsonFetch(s.baseUrl, '/api/devices', { token: orgB.token });
  assert.equal(listB.status, 200);
  assert.equal(listB.body.devices.length, 0, 'org B sees no devices');

  const detailB = await jsonFetch(s.baseUrl, `/api/devices/${idA}`, { token: orgB.token });
  assert.equal(detailB.status, 404);

  const approveB = await jsonFetch(s.baseUrl, `/api/devices/${idA}/approve`, { method: 'POST', token: orgB.token });
  assert.equal(approveB.status, 404);

  const revokeB = await jsonFetch(s.baseUrl, `/api/devices/${idA}`, { method: 'DELETE', token: orgB.token });
  assert.equal(revokeB.status, 404);

  // The device is untouched.
  const detailA = await jsonFetch(s.baseUrl, `/api/devices/${idA}`, { token: orgA.token });
  assert.equal(detailA.body.device.status, 'pending');
});

test('enrollment lifecycle is fully audited', async () => {
  const admin = await registerOrg('enr10');
  const invite = await createEnrollment(admin.token);
  const dev = await enroll(invite.token, generateKeyPair());
  await jsonFetch(s.baseUrl, `/api/devices/${dev.body.deviceId}/approve`, { method: 'POST', token: admin.token });
  await jsonFetch(s.baseUrl, `/api/devices/${dev.body.deviceId}/suspend`, { method: 'POST', token: admin.token });
  await jsonFetch(s.baseUrl, `/api/devices/${dev.body.deviceId}`, { method: 'DELETE', token: admin.token });

  const logs = await jsonFetch(s.baseUrl, '/api/audit-logs?limit=100', { token: admin.token });
  const actions = logs.body.items.map((i) => i.action);
  for (const expected of [
    'enrollment.created',
    'device.enrolled',
    'device.approved',
    'device.suspended',
    'device.revoked',
  ]) {
    assert.ok(actions.includes(expected), `expected ${expected} in: ${actions.join(', ')}`);
  }

  const enrolled = logs.body.items.find((i) => i.action === 'device.enrolled');
  assert.equal(enrolled.actorType, 'agent');
  assert.equal(enrolled.targetName, 'Test Workstation');
});

test('analysts and admins can filter devices by status', async () => {
  const admin = await registerOrg('enr11');
  const inv = await createEnrollment(admin.token);
  const dev = await enroll(inv.token, generateKeyPair());
  await jsonFetch(s.baseUrl, `/api/devices/${dev.body.deviceId}/approve`, { method: 'POST', token: admin.token });

  const pending = await jsonFetch(s.baseUrl, '/api/devices?status=pending', { token: admin.token });
  assert.equal(pending.status, 200);
  assert.equal(pending.body.devices.length, 0);

  const active = await jsonFetch(s.baseUrl, '/api/devices?status=active', { token: admin.token });
  assert.equal(active.body.devices.length, 1);

  const bad = await jsonFetch(s.baseUrl, '/api/devices?status=bogus', { token: admin.token });
  assert.equal(bad.status, 400);
});
