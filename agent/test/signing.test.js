'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const agentSigning = require('../src/identity/signing');
const backendSig = require('../../backend/src/lib/deviceSignature');

test('agent payload builder is byte-identical to the backend', () => {
  const cases = [
    { method: 'post', path: '/api/agent/heartbeat', timestamp: 1700000000, nonce: 'n'.repeat(16), body: '{"a":1}' },
    { method: 'POST', path: '/api/agent/telemetry', timestamp: 42, nonce: 'x'.repeat(64), body: '' },
    { method: 'POST', path: '/api/agent/enroll?x=1', timestamp: 0, nonce: 'abcdefghijklmnop', body: undefined },
    { method: 'POST', path: '/p', timestamp: 99, nonce: 'q'.repeat(16), body: 'ünïcodé ✓' },
  ];
  for (const c of cases) {
    assert.equal(
      agentSigning.buildSigningPayload(c),
      backendSig.buildSigningPayload(c),
      `payload mismatch for ${JSON.stringify(c)}`
    );
  }
});

test('agent signature verifies against the backend verifier', () => {
  const { publicKeyPem, privateKeyPem } = agentSigning.generateKeyPair();
  const req = {
    privateKeyPem,
    method: 'POST',
    path: '/api/agent/heartbeat',
    timestamp: 1700000123,
    nonce: crypto.randomBytes(16).toString('base64url'),
    body: JSON.stringify({ agentTime: Date.now() }),
  };
  const sig = agentSigning.signRequest(req);
  const payload = agentSigning.buildSigningPayload(req);
  assert.equal(backendSig.verifySignature(publicKeyPem, payload, sig), true);
});

test('tampered payload fails backend verification', () => {
  const { publicKeyPem, privateKeyPem } = agentSigning.generateKeyPair();
  const req = {
    privateKeyPem,
    method: 'POST',
    path: '/api/agent/heartbeat',
    timestamp: 1700000123,
    nonce: 'a'.repeat(16),
    body: '{"level":"low"}',
  };
  const sig = agentSigning.signRequest(req);
  const tampered = agentSigning.buildSigningPayload({ ...req, body: '{"level":"critical"}' });
  assert.equal(backendSig.verifySignature(publicKeyPem, tampered, sig), false);
});

test('generated keys are Ed25519 and round-trip through the backend parser', () => {
  const { publicKeyPem, privateKeyPem } = agentSigning.generateKeyPair();
  assert.ok(publicKeyPem.includes('BEGIN PUBLIC KEY'));
  assert.ok(privateKeyPem.includes('BEGIN PRIVATE KEY'));
  assert.ok(backendSig.isValidEd25519PublicKey(publicKeyPem));
  const key = crypto.createPrivateKey(privateKeyPem);
  assert.equal(key.asymmetricKeyType, 'ed25519');
});

test('nonces are unique, URL-safe and 16+ chars', () => {
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const n = agentSigning.newNonce();
    assert.match(n, /^[A-Za-z0-9_-]{16,128}$/, 'meets backend nonce rule');
    assert.ok(!seen.has(n), 'nonce must be unique');
    seen.add(n);
  }
});
