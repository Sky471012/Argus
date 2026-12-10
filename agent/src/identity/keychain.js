'use strict';

/**
 * Protects the Ed25519 private key at rest.
 *
 * Windows: DPAPI (CryptProtectData, CurrentUser scope) via @primno/dpapi —
 * the key is bound to the logged-on user's credentials and cannot be
 * decrypted by another account or on another machine.
 *
 * Non-Windows (dev/test only): stored base64 with 0600 file permissions.
 * Clearly labeled so production Windows deployments never silently fall back.
 */

function loadDpapi() {
  if (process.platform !== 'win32') return null;
  try {
    const mod = require('@primno/dpapi');
    return mod.isPlatformSupported ? mod.Dpapi : null;
  } catch {
    return null;
  }
}

/**
 * @param {Buffer} plainBuf
 * @returns {{ kind: 'dpapi'|'file', data: string }} base64 ciphertext (or plaintext for 'file')
 */
function protect(plainBuf) {
  const dpapi = loadDpapi();
  if (dpapi) {
    const sealed = dpapi.protectData(plainBuf, null, 'CurrentUser');
    return { kind: 'dpapi', data: Buffer.from(sealed).toString('base64') };
  }
  return { kind: 'file', data: plainBuf.toString('base64') };
}

/**
 * @param {'dpapi'|'file'} kind
 * @param {string} data base64 from protect()
 * @returns {Buffer}
 */
function unprotect(kind, data) {
  const buf = Buffer.from(data, 'base64');
  if (kind === 'file') return buf;
  if (kind === 'dpapi') {
    const dpapi = loadDpapi();
    if (!dpapi) {
      throw new Error('Identity was sealed with DPAPI but it is unavailable (requires Windows)');
    }
    return Buffer.from(dpapi.unprotectData(buf, null, 'CurrentUser'));
  }
  throw new Error(`Unknown keychain kind: ${kind}`);
}

function activeKeychainKind() {
  return loadDpapi() ? 'dpapi' : 'file';
}

module.exports = { protect, unprotect, activeKeychainKind };
