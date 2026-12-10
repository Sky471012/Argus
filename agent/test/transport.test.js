'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { Client, TransportError } = require('../src/transport/client');
const { generateKeyPair, buildSigningPayload } = require('../src/identity/signing');
const { startMockServer } = require('./helpers/mockServer');

let mock;

test.before(async () => {
  mock = await startMockServer();
});

test.after(async () => {
  await mock.close();
});

test('enroll posts the public key and receives a device id', async () => {
  const client = new Client({ baseUrl: mock.baseUrl });
  const { publicKeyPem } = generateKeyPair();
  const res = await client.enroll({
    token: 'tok'.repeat(15),
    publicKey: publicKeyPem,
    name: 'WS-T1',
    os: 'Windows_NT 10.0',
    hostname: 'ws-t1',
    agentVersion: '0.1.0',
  });
  assert.ok(res.deviceId);
  assert.equal(res.device.status, 'pending');

  const recorded = mock.state.enrollments.at(-1);
  assert.equal(recorded.body.name, 'WS-T1');
  assert.equal(recorded.body.publicKey, publicKeyPem);
});

test('signedPost headers carry a signature the backend accepts', async () => {
  const client = new Client({ baseUrl: mock.baseUrl });
  const { publicKeyPem, privateKeyPem } = generateKeyPair();
  const deviceId = 'dev_sig';
  mock.state.devices.set(deviceId, { status: 'active', publicKey: publicKeyPem });

  const res = await client.signedPost({
    deviceId,
    privateKeyPem,
    path: '/api/agent/heartbeat',
    body: { agentTime: 123 },
  });
  assert.equal(res.ok, true);
  assert.ok(mock.state.heartbeats.some((h) => h.deviceId === deviceId));
  assert.equal(mock.state.badSignatures, 0, 'mock verified the signature with the backend lib');
});

test('signing covers method, path, timestamp, nonce and body hash', () => {
  // Structural check: every field participates (changing any one changes payload).
  const base = { method: 'POST', path: '/p', timestamp: 1, nonce: 'n'.repeat(16), body: 'x' };
  const p0 = buildSigningPayload(base);
  assert.notEqual(buildSigningPayload({ ...base, method: 'GET' }), p0);
  assert.notEqual(buildSigningPayload({ ...base, path: '/q' }), p0);
  assert.notEqual(buildSigningPayload({ ...base, timestamp: 2 }), p0);
  assert.notEqual(buildSigningPayload({ ...base, nonce: 'm'.repeat(16) }), p0);
  assert.notEqual(buildSigningPayload({ ...base, body: 'y' }), p0);
});

test('non-2xx responses raise TransportError with server code', async () => {
  const client = new Client({ baseUrl: mock.baseUrl });
  const { publicKeyPem, privateKeyPem } = generateKeyPair();
  const deviceId = 'dev_pending';
  mock.state.devices.set(deviceId, { status: 'pending', publicKey: publicKeyPem });

  await assert.rejects(
    () => client.signedPost({ deviceId, privateKeyPem, path: '/api/agent/heartbeat', body: {} }),
    (err) => {
      assert.ok(err instanceof TransportError);
      assert.equal(err.status, 403);
      assert.equal(err.code, 'DEVICE_PENDING');
      return true;
    }
  );
});

test('network failures become TransportError with code NETWORK_ERROR', async () => {
  const client = new Client({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 2000 });
  await assert.rejects(
    () => client.enroll({ token: 't'.repeat(30), publicKey: 'k', name: 'n', os: 'o' }),
    (err) => {
      assert.ok(err instanceof TransportError);
      assert.equal(err.code, 'NETWORK_ERROR');
      return true;
    }
  );
});

test('a wrong key is rejected by the verifier', async () => {
  const client = new Client({ baseUrl: mock.baseUrl });
  const { publicKeyPem } = generateKeyPair();
  const attacker = generateKeyPair();
  const deviceId = 'dev_wrongkey';
  mock.state.devices.set(deviceId, { status: 'active', publicKey: publicKeyPem });

  const before = mock.state.badSignatures;
  await assert.rejects(
    () => client.signedPost({ deviceId, privateKeyPem: attacker.privateKeyPem, path: '/api/agent/heartbeat', body: {} }),
    (err) => err.status === 401 && err.code === 'INVALID_SIGNATURE'
  );
  assert.ok(mock.state.badSignatures > before, 'mock recorded the bad signature');
});
