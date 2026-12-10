'use strict';

const express = require('express');
const { asyncHandler, badRequest, unauthorized } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { makeLimiter } = require('../middleware/rateLimit');
const { deviceAuth } = require('../middleware/deviceAuth');
const {
  isValidEd25519PublicKey,
  normalizePublicKey,
  hashToken,
} = require('../lib/deviceSignature');
const Device = require('../models/Device');
const EnrollmentToken = require('../models/EnrollmentToken');
const audit = require('../services/auditService');

/**
 * Device-facing (agent) endpoints. No user JWT — enrollment uses the
 * single-use token, all later calls use Ed25519 request signatures.
 */
function createAgentRouter({ env }) {
  const router = express.Router();
  const enrollLimiter = makeLimiter({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitEnrollMax,
    name: 'enrollment',
  });
  const ingestLimiter = makeLimiter({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitIngestMax,
    name: 'ingestion',
  });
  const auth = deviceAuth(env);

  const enrollSchema = {
    token: rules.string({ required: true, min: 20, max: 200 }),
    publicKey: rules.string({ required: true, min: 50, max: 1000 }),
    name: rules.string({ required: true, min: 1, max: 80 }),
    os: rules.string({ required: true, min: 1, max: 120 }),
    hostname: rules.string({ max: 120 }),
    agentVersion: rules.string({ max: 40 }),
  };

  /**
   * Consumes the enrollment token ATOMICALLY (findOneAndDelete filtered on
   * expiry) and creates a pending device. Two concurrent attempts with the
   * same token: exactly one wins.
   */
  router.post(
    '/enroll',
    enrollLimiter,
    asyncHandler(async (req, res) => {
      const body = validate(req.body, enrollSchema);

      const normalizedKey = normalizePublicKey(body.publicKey);
      if (!normalizedKey || !isValidEd25519PublicKey(normalizedKey)) {
        throw badRequest('VALIDATION_ERROR', 'publicKey must be a valid Ed25519 public key (PEM)');
      }

      const invitation = await EnrollmentToken.findOneAndDelete({
        tokenHash: hashToken(body.token),
        expiresAt: { $gt: new Date() },
      });
      if (!invitation) {
        // Same error for unknown, expired and already-consumed tokens.
        throw unauthorized('Enrollment token is invalid or expired', 'INVALID_ENROLLMENT_TOKEN');
      }

      const device = await Device.create({
        orgId: invitation.orgId,
        name: body.name,
        os: body.os,
        hostname: body.hostname,
        agentVersion: body.agentVersion,
        publicKey: normalizedKey,
        status: 'pending',
        enrolledAt: new Date(),
      });

      await audit.record({
        orgId: invitation.orgId,
        actorType: 'agent',
        actorId: device._id,
        actorName: body.hostname || body.name,
        action: 'device.enrolled',
        targetType: 'device',
        targetId: device._id,
        targetName: device.name,
        metadata: { os: device.os, agentVersion: device.agentVersion || null, status: 'pending' },
        ip: req.ip,
      });

      res.status(201).json({
        device: {
          id: String(device._id),
          name: device.name,
          os: device.os,
          status: device.status,
          enrolledAt: device.enrolledAt,
        },
        // The agent needs its own id for every subsequent signed request.
        deviceId: String(device._id),
      });
    })
  );

  /** Lightweight authenticated heartbeat; refreshes lastSeenAt. */
  router.post(
    '/heartbeat',
    ingestLimiter,
    auth,
    asyncHandler(async (req, res) => {
      res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        deviceId: req.device.id,
        status: req.device.status,
      });
    })
  );

  return router;
}

module.exports = { createAgentRouter };
