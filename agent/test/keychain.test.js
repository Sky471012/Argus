'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { protect, unprotect, activeKeychainKind } = require('../src/identity/keychain');
const { saveIdentity, loadIdentity, clearIdentity } = require('../src/identity/store');
const { generateKeyPair } = require('../src/identity/signing');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'argus-keychain-'));
}

test('protect/unprotect round-trips the private key', () => {
  const keyPem = '-----BEGIN PRIVATE KEY-----\nsecret-bytes\n-----END PRIVATE KEY-----\n';
  const sealed = protect(Buffer.from(keyPem, 'utf8'));
  assert.ok(['dpapi', 'file'].includes(sealed.kind));
  assert.equal(sealed.kind, activeKeychainKind());
  const opened = unprotect(sealed.kind, sealed.data);
  assert.equal(opened.toString('utf8'), keyPem);
});

test('on non-Windows the fallback is labeled "file" (never silently "dpapi")', (t) => {
  if (process.platform === 'win32') return t.skip('running on Windows');
  const sealed = protect(Buffer.from('x'));
  assert.equal(sealed.kind, 'file');
});

test('unprotect rejects unknown keychain kinds', () => {
  assert.throws(() => unprotect('tpm', 'AAAA'), /Unknown keychain kind/);
});

test('on Windows-only sealings cannot be opened elsewhere', (t) => {
  if (process.platform === 'win32') return t.skip('running on Windows');
  assert.throws(() => unprotect('dpapi', Buffer.from('x').toString('base64')), /requires Windows/);
});

test('identity save/load round-trip persists a usable key', () => {
  const dir = tmpDir();
  try {
    const { publicKeyPem, privateKeyPem } = generateKeyPair();
    saveIdentity(dir, {
      deviceId: 'abc123',
      publicKeyPem,
      privateKeyPem,
      serverUrl: 'http://localhost:4000',
      name: 'WS-01',
    });

    const loaded = loadIdentity(dir);
    assert.equal(loaded.deviceId, 'abc123');
    assert.equal(loaded.serverUrl, 'http://localhost:4000');
    assert.equal(loaded.name, 'WS-01');
    assert.equal(loaded.privateKeyPem, privateKeyPem, 'private key survives seal/unseal');
    assert.ok(loaded.enrolledAt);

    // The on-disk file must never contain the raw key material.
    const raw = fs.readFileSync(path.join(dir, 'state.json'), 'utf8');
    assert.ok(!raw.includes('BEGIN PRIVATE KEY'), 'raw PEM never written to disk');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('state file is created with 0600 permissions', () => {
  if (process.platform === 'win32') return;
  const dir = tmpDir();
  try {
    const { publicKeyPem, privateKeyPem } = generateKeyPair();
    saveIdentity(dir, { deviceId: 'x', publicKeyPem, privateKeyPem, serverUrl: 'http://h' });
    const mode = fs.statSync(path.join(dir, 'state.json')).mode & 0o777;
    assert.equal(mode, 0o600, `expected 0600, got ${mode.toString(8)}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loadIdentity returns null when not enrolled; clearIdentity is safe', () => {
  const dir = tmpDir();
  try {
    assert.equal(loadIdentity(dir), null);
    clearIdentity(dir); // no throw
    const { publicKeyPem, privateKeyPem } = generateKeyPair();
    saveIdentity(dir, { deviceId: 'y', publicKeyPem, privateKeyPem, serverUrl: 'http://h' });
    clearIdentity(dir);
    assert.equal(loadIdentity(dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
