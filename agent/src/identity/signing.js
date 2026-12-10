'use strict';

const crypto = require('crypto');

/**
 * Canonical string signed by the agent (one line each, \n-separated):
 *
 *   METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256_HEX(rawBody)
 *
 * PATH is the exact request target being sent (including query string).
 * This MUST stay byte-for-byte identical to backend/src/lib/deviceSignature.js
 * — agent/test/signing.test.js asserts equality against the backend module.
 */
function buildSigningPayload({ method, path, timestamp, nonce, body }) {
  const bodyHash = crypto.createHash('sha256').update(body || '').digest('hex');
  return `${method.toUpperCase()}\n${path}\n${timestamp}\n${nonce}\n${bodyHash}`;
}

function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

/** Returns a base64 Ed25519 signature over the canonical payload. */
function signRequest({ privateKeyPem, method, path, timestamp, nonce, body }) {
  const payload = buildSigningPayload({ method, path, timestamp, nonce, body });
  const key = crypto.createPrivateKey(privateKeyPem);
  return crypto.sign(null, Buffer.from(payload), key).toString('base64');
}

/** Fresh URL-safe nonce, 16 bytes (meets backend's 16-128 char rule). */
function newNonce() {
  return crypto.randomBytes(16).toString('base64url');
}

module.exports = { buildSigningPayload, generateKeyPair, signRequest, newNonce };
