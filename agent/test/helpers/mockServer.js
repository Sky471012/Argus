'use strict';

const http = require('http');
const {
  buildSigningPayload,
  verifySignature,
} = require('../../../backend/src/lib/deviceSignature');

/**
 * Stand-in for the backend's agent endpoints. Signature verification reuses
 * the REAL backend module, so any drift between agent signing and backend
 * verification fails these tests.
 *
 * Records every request for assertions. `state.telemetry404` flips the
 * ingestion endpoint off to simulate Phase 5 not being deployed yet.
 */
function startMockServer() {
  const state = {
    heartbeats: [],
    telemetryBatches: [],
    enrollments: [],
    badSignatures: 0,
    telemetry404: false,
    devices: new Map(), // deviceId -> { status, publicKey }
  };

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  function json(res, status, body) {
    const payload = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(payload);
  }

  function checkSignature(req, rawBody, deviceId) {
    const device = state.devices.get(deviceId);
    if (!device) return { ok: false, code: 'UNKNOWN_DEVICE' };

    const ts = req.headers['x-device-timestamp'];
    const nonce = req.headers['x-device-nonce'];
    const sig = req.headers['x-device-signature'];
    if (!ts || !nonce || !sig) return { ok: false, code: 'MISSING_DEVICE_HEADERS' };

    const payload = buildSigningPayload({
      method: req.method,
      path: req.url,
      timestamp: ts,
      nonce,
      body: rawBody.toString('utf8'),
    });
    if (!verifySignature(device.publicKey, payload, sig)) {
      state.badSignatures++;
      return { ok: false, code: 'INVALID_SIGNATURE' };
    }
    return { ok: true };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const raw = await readBody(req);
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      // Mirror express.json(): the body is only parsed with a JSON content type.
      const isJson = String(req.headers['content-type'] || '').includes('application/json');
      const parseBody = () => {
        if (!isJson) return {};
        return JSON.parse(raw.toString('utf8') || '{}');
      };

      if (req.method === 'POST' && path === '/api/agent/enroll') {
        if (!isJson) {
          return json(res, 400, { error: { code: 'VALIDATION_ERROR', message: 'Request body must be a JSON object' } });
        }
        const body = parseBody();
        if (!body.token || !body.publicKey) return json(res, 400, { error: { code: 'VALIDATION_ERROR', message: 'missing fields' } });
        const deviceId = `dev_${state.enrollments.length + 1}`;
        state.enrollments.push({ deviceId, body, at: Date.now() });
        state.devices.set(deviceId, { status: 'pending', publicKey: body.publicKey });
        return json(res, 201, {
          deviceId,
          device: { id: deviceId, name: body.name, status: 'pending' },
        });
      }

      if (req.method === 'POST' && path === '/api/agent/heartbeat') {
        const deviceId = req.headers['x-device-id'];
        const check = checkSignature(req, raw, deviceId);
        if (!check.ok) return json(res, 401, { error: { code: check.code, message: 'auth failed' } });
        const device = state.devices.get(deviceId);
        if (device.status !== 'active') {
          return json(res, 403, { error: { code: `DEVICE_${device.status.toUpperCase()}`, message: device.status } });
        }
        state.heartbeats.push({ deviceId, at: Date.now(), body: parseBody() });
        return json(res, 200, { ok: true, serverTime: new Date().toISOString(), deviceId, status: device.status });
      }

      if (req.method === 'POST' && path === '/api/agent/telemetry') {
        if (state.telemetry404) return json(res, 404, { error: { code: 'NOT_FOUND', message: 'no route' } });
        const deviceId = req.headers['x-device-id'];
        const check = checkSignature(req, raw, deviceId);
        if (!check.ok) return json(res, 401, { error: { code: check.code, message: 'auth failed' } });
        const device = state.devices.get(deviceId);
        if (device.status !== 'active') {
          return json(res, 403, { error: { code: `DEVICE_${device.status.toUpperCase()}`, message: device.status } });
        }
        const body = parseBody();
        state.telemetryBatches.push({ deviceId, items: body.items || [], at: Date.now() });
        return json(res, 202, { ok: true, accepted: (body.items || []).length });
      }

      json(res, 404, { error: { code: 'NOT_FOUND', message: `no route for ${req.method} ${path}` } });
    } catch (err) {
      json(res, 500, { error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve({
        server,
        baseUrl,
        state,
        setDeviceStatus(deviceId, status) {
          const d = state.devices.get(deviceId);
          if (d) d.status = status;
        },
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

module.exports = { startMockServer };
