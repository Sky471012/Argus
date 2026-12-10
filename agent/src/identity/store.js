'use strict';

const fs = require('fs');
const path = require('path');
const { protect, unprotect, activeKeychainKind } = require('./keychain');

const STATE_FILE = 'state.json';

function statePath(dataDir) {
  return path.join(dataDir, STATE_FILE);
}

function ensureDir(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
}

/** Atomically writes JSON (tmp + rename) with 0600 permissions. */
function writeJsonAtomic(filePath, value) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

/**
 * Persists the enrolled identity: device id, public key and the protected
 * private key. Raw private key never touches this file unencrypted on Windows.
 */
function saveIdentity(dataDir, { deviceId, publicKeyPem, privateKeyPem, serverUrl, name }) {
  ensureDir(dataDir);
  const sealed = protect(Buffer.from(privateKeyPem, 'utf8'));
  const state = {
    deviceId,
    publicKey: publicKeyPem,
    keychain: sealed.kind,
    protectedKey: sealed.data,
    serverUrl,
    name: name || null,
    enrolledAt: new Date().toISOString(),
  };
  writeJsonAtomic(statePath(dataDir), state);
  return state;
}

function loadState(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(statePath(dataDir), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/** Returns { deviceId, publicKeyPem, privateKeyPem, serverUrl, name, enrolledAt }. */
function loadIdentity(dataDir) {
  const state = loadState(dataDir);
  if (!state) return null;
  const privateKeyPem = unprotect(state.keychain, state.protectedKey).toString('utf8');
  return {
    deviceId: state.deviceId,
    publicKeyPem: state.publicKey,
    privateKeyPem,
    serverUrl: state.serverUrl,
    name: state.name,
    enrolledAt: state.enrolledAt,
    keychain: state.keychain,
  };
}

function clearIdentity(dataDir) {
  try {
    fs.unlinkSync(statePath(dataDir));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

module.exports = {
  saveIdentity,
  loadIdentity,
  loadState,
  clearIdentity,
  activeKeychainKind,
  statePath,
};
