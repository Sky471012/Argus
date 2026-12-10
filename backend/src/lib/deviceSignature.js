'use strict';

const crypto = require('crypto');

/**
 * Canonical string signed by the agent (one line each, \n-separated):
 *
 *   METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256_HEX(rawBody)
 *
 * PATH is the exact request target the agent sent (originalUrl).
 * Keep this format in sync with the agent's signer (agent/src/identity).
 */
function buildSigningPayload({ method, path, timestamp, nonce, body }) {
  const bodyHash = crypto.createHash('sha256').update(body || '').digest('hex');
  return `${method.toUpperCase()}\n${path}\n${timestamp}\n${nonce}\n${bodyHash}`;
}

/** Returns a KeyObject for valid Ed25519 public keys, else null. */
function parseEd25519PublicKey(pem) {
  if (typeof pem !== 'string') return null;
  try {
    const key = crypto.createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') return null;
    return key;
  } catch {
    return null;
  }
}

function isValidEd25519PublicKey(pem) {
  return parseEd25519PublicKey(pem) !== null;
}

/** Normalizes to canonical PEM SPKI so stored keys are consistent. */
function normalizePublicKey(pem) {
  const key = parseEd25519PublicKey(pem);
  if (!key) return null;
  return key.export({ type: 'spki', format: 'pem' });
}

function verifySignature(publicKeyPem, payload, signatureBase64) {
  const key = parseEd25519PublicKey(publicKeyPem);
  if (!key) return false;
  try {
    const signature = Buffer.from(signatureBase64, 'base64');
    if (signature.length !== 64) return false;
    return crypto.verify(null, Buffer.from(payload), key, signature);
  } catch {
    return false;
  }
}

/** Cryptographically random, URL-safe raw enrollment token (256 bits). */
function generateEnrollmentToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

module.exports = {
  buildSigningPayload,
  parseEd25519PublicKey,
  isValidEd25519PublicKey,
  normalizePublicKey,
  verifySignature,
  generateEnrollmentToken,
  hashToken,
};
