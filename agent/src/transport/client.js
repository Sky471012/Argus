'use strict';

const { signRequest, newNonce } = require('../identity/signing');

class TransportError extends Error {
  constructor(status, code, message, details) {
    super(message || `Request failed with status ${status}`);
    this.name = 'TransportError';
    this.status = status;
    this.code = code || 'TRANSPORT_ERROR';
    if (details !== undefined) this.details = details;
  }
}

/**
 * HTTP client for the backend's agent endpoints. Enrollment is unauthenticated
 * (single-use token); everything after it is signed with the device key.
 */
class Client {
  constructor({ baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 15_000 }) {
    if (!baseUrl) throw new Error('Client requires a baseUrl');
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async request(path, { method = 'POST', headers = {}, body } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    // Callers that sign a request pass the exact serialized string — it must
    // go on the wire byte-for-byte, so never re-stringify it here.
    const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    try {
      const res = await this.fetch(this.baseUrl + path, {
        method,
        // Default to JSON when a body is present; callers may override.
        headers: payload !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers,
        body: payload,
        signal: controller.signal,
      });
      let parsed = null;
      try {
        parsed = await res.json();
      } catch {
        /* no/invalid body */
      }
      if (!res.ok) {
        const err = parsed && parsed.error ? parsed.error : {};
        throw new TransportError(res.status, err.code, err.message, err.details);
      }
      return parsed;
    } catch (err) {
      if (err instanceof TransportError) throw err;
      if (err.name === 'AbortError') throw new TransportError(0, 'TIMEOUT', `Request to ${path} timed out`);
      throw new TransportError(0, 'NETWORK_ERROR', err.message);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Consumes the one-time enrollment token; returns { deviceId, device }. */
  async enroll({ token, publicKey, name, os, hostname, agentVersion }) {
    return this.request('/api/agent/enroll', {
      body: { token, publicKey, name, os, hostname, agentVersion },
    });
  }

  /**
   * Signs and POSTs to `path`. `path` must be the exact request target
   * (it goes into the signed payload), so it is also used as the URL.
   */
  async signedPost({ deviceId, privateKeyPem, path, body }) {
    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = newNonce();
    const bodyStr = JSON.stringify(body ?? {});
    const signature = signRequest({
      privateKeyPem,
      method: 'POST',
      path,
      timestamp,
      nonce,
      body: bodyStr,
    });
    return this.request(path, {
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceId,
        'X-Device-Timestamp': String(timestamp),
        'X-Device-Nonce': nonce,
        'X-Device-Signature': signature,
      },
      body: bodyStr,
    });
  }

  heartbeat(identity) {
    return this.signedPost({
      deviceId: identity.deviceId,
      privateKeyPem: identity.privateKeyPem,
      path: '/api/agent/heartbeat',
      body: { agentTime: Date.now() },
    });
  }

  /** Batched telemetry flush (contract implemented by backend Phase 5). */
  sendTelemetry(identity, items) {
    return this.signedPost({
      deviceId: identity.deviceId,
      privateKeyPem: identity.privateKeyPem,
      path: '/api/agent/telemetry',
      body: { agentTime: Date.now(), items },
    });
  }
}

module.exports = { Client, TransportError };
