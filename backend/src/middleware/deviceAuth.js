'use strict';

const mongoose = require('mongoose');
const { asyncHandler, unauthorized, forbidden } = require('../lib/errors');
const { buildSigningPayload, verifySignature } = require('../lib/deviceSignature');
const Device = require('../models/Device');
const DeviceNonce = require('../models/DeviceNonce');

const NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Authenticates agent requests with the registered Ed25519 public key.
 *
 * Required headers:
 *   X-Device-Id        device ObjectId
 *   X-Device-Timestamp unix seconds, within ±DEVICE_CLOCK_SKEW_SEC
 *   X-Device-Nonce     unique per request, 16-128 URL-safe chars
 *   X-Device-Signature base64 Ed25519 over the canonical payload
 *
 * Canonical payload (see lib/deviceSignature.js):
 *   METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256_HEX(rawBody)
 *
 * On success sets req.device and req.orgId (derived from the device record,
 * never from client input). Nonce is consumed atomically AFTER signature
 * verification and status checks, so only fully-accepted requests burn a nonce.
 */
function deviceAuth(env) {
  return asyncHandler(async (req, res, next) => {
    const deviceId = req.get('x-device-id');
    const timestamp = req.get('x-device-timestamp');
    const nonce = req.get('x-device-nonce');
    const signature = req.get('x-device-signature');

    if (!deviceId || !timestamp || !nonce || !signature) {
      throw unauthorized('Missing device authentication headers', 'MISSING_DEVICE_HEADERS');
    }
    if (!mongoose.isValidObjectId(deviceId)) {
      throw unauthorized('Invalid device id', 'INVALID_DEVICE_ID');
    }
    if (!NONCE_RE.test(nonce)) {
      throw unauthorized('Invalid nonce format', 'INVALID_NONCE');
    }

    const tsSec = Number(timestamp);
    if (!Number.isInteger(tsSec)) {
      throw unauthorized('Invalid timestamp', 'INVALID_TIMESTAMP');
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - tsSec) > env.deviceClockSkewSec) {
      throw unauthorized('Timestamp outside the accepted window', 'STALE_TIMESTAMP');
    }

    const device = await Device.findById(deviceId);
    if (!device) throw unauthorized('Unknown device', 'UNKNOWN_DEVICE');

    const payload = buildSigningPayload({
      method: req.method,
      path: req.originalUrl,
      timestamp,
      nonce,
      body: req.rawBody || '',
    });
    if (!verifySignature(device.publicKey, payload, signature)) {
      throw unauthorized('Signature verification failed', 'INVALID_SIGNATURE');
    }

    // Status is checked after the signature so unauthenticated callers cannot
    // probe device state.
    if (device.status !== 'active') {
      const code =
        device.status === 'pending'
          ? 'DEVICE_PENDING'
          : device.status === 'suspended'
            ? 'DEVICE_SUSPENDED'
            : 'DEVICE_REVOKED';
      throw forbidden(`Device is ${device.status}`, code);
    }

    // Atomic single-use consumption: a duplicate insert fails with E11000.
    const nonceTtlMs = (env.deviceClockSkewSec * 2 + 60) * 1000;
    try {
      await DeviceNonce.create({
        deviceId: device._id,
        nonce,
        expiresAt: new Date(Date.now() + nonceTtlMs),
      });
    } catch (err) {
      const code = err && (err.code === 11000 || (err.cause && err.cause.code === 11000));
      if (code) throw unauthorized('Nonce already used', 'REPLAYED_NONCE');
      throw err;
    }

    await Device.updateOne({ _id: device._id }, { $set: { lastSeenAt: new Date() } });

    req.device = {
      id: String(device._id),
      orgId: String(device.orgId),
      name: device.name,
      status: device.status,
    };
    req.orgId = req.device.orgId;
    next();
  });
}

module.exports = { deviceAuth };
