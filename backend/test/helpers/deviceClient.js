'use strict';

const crypto = require('crypto');
const { buildSigningPayload } = require('../../src/lib/deviceSignature');

/** Generates an Ed25519 keypair the way the agent does. */
function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    privateKey,
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
  };
}

/**
 * Signs and sends a request exactly the way the agent must:
 * canonical payload over method, path, timestamp, nonce and raw body hash.
 */
async function signedFetch(baseUrl, path, { deviceId, privateKey, method = 'POST', body, headers = {}, timestamp, nonce }) {
  const bodyStr = body === undefined ? '' : JSON.stringify(body);
  const ts = timestamp !== undefined ? timestamp : Math.floor(Date.now() / 1000);
  const n = nonce !== undefined ? nonce : crypto.randomBytes(16).toString('base64url');

  const payload = buildSigningPayload({
    method,
    path,
    timestamp: ts,
    nonce: n,
    body: bodyStr,
  });
  const signature = crypto.sign(null, Buffer.from(payload), privateKey).toString('base64');

  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': deviceId,
      'X-Device-Timestamp': String(ts),
      'X-Device-Nonce': n,
      'X-Device-Signature': signature,
      ...headers,
    },
    body: bodyStr || undefined,
  });

  let parsed = null;
  try {
    parsed = await res.json();
  } catch {
    /* no body */
  }
  return { status: res.status, body: parsed };
}

module.exports = { generateKeyPair, signedFetch };
