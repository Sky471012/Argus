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
const { enqueue } = require('../queue/jobQueue');
const { publish } = require('../realtime/bus');

const TELEMETRY_TYPES = new Set(['metrics', 'processes', 'system']);
const MAX_ITEMS_PER_BATCH = 100;

/**
 * Validates the agent's telemetry envelope by hand — the declarative
 * validator in lib/validate.js does not cover nested arrays of objects.
 *
 * Shape: { agentTime?: integer, items: [{ type, collectedAt, data }] }
 */
function validateTelemetry(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('VALIDATION_ERROR', 'Request body must be a JSON object');
  }

  const errors = [];
  if (body.agentTime !== undefined && !Number.isInteger(body.agentTime)) {
    errors.push('agentTime must be an integer');
  }

  const items = body.items;
  if (!Array.isArray(items) || items.length === 0) {
    errors.push('items must be a non-empty array');
  } else if (items.length > MAX_ITEMS_PER_BATCH) {
    errors.push(`items must have at most ${MAX_ITEMS_PER_BATCH} entries`);
  } else {
    items.forEach((item, i) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push(`items[${i}] must be an object`);
        return;
      }
      if (!TELEMETRY_TYPES.has(item.type)) {
        errors.push(`items[${i}].type must be one of: ${[...TELEMETRY_TYPES].join(', ')}`);
      }
      if (typeof item.collectedAt !== 'string' || Number.isNaN(Date.parse(item.collectedAt))) {
        errors.push(`items[${i}].collectedAt must be an ISO-8601 date string`);
      }
      if (!item.data || typeof item.data !== 'object' || Array.isArray(item.data)) {
        errors.push(`items[${i}].data must be an object`);
      }
    });
  }

  if (errors.length) throw badRequest('VALIDATION_ERROR', 'Validation failed', errors);
  return {
    agentTime: body.agentTime ?? null,
    items: items.map((item) => ({
      type: item.type,
      collectedAt: item.collectedAt,
      data: item.data,
    })),
  };
}

/**
 * Device-facing (agent) endpoints. No user JWT — enrollment uses the
 * single-use token, all later calls use Ed25519 request signatures.
 */
function createAgentRouter({ env, logger }) {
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
      const lastSeenAt = new Date().toISOString();
      publish('device:seen', { orgId: req.orgId, deviceId: req.device.id, lastSeenAt });

      // Device is back — close any live offline alerts (best effort; a
      // detection hiccup must never fail the heartbeat itself).
      try {
        const { resolveOfflineAlerts } = require('../detection/evaluator');
        await resolveOfflineAlerts({ orgId: req.orgId, deviceId: req.device.id });
      } catch (err) {
        if (logger) logger.warn('offline alert resolve failed', { err });
      }

      res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        deviceId: req.device.id,
        status: req.device.status,
      });
    })
  );

  /**
   * Telemetry ingestion. Validates the envelope, then enqueues a job — the
   * agent gets a fast 202 and the worker persists points asynchronously.
   * orgId comes from the authenticated device record, never the body.
   */
  router.post(
    '/telemetry',
    ingestLimiter,
    auth,
    asyncHandler(async (req, res) => {
      const { agentTime, items } = validateTelemetry(req.body);

      const job = await enqueue({
        type: 'ingest.batch',
        orgId: req.orgId,
        deviceId: req.device.id,
        payload: { agentTime, items },
        maxAttempts: env.jobMaxAttempts,
      });

      res.status(202).json({ ok: true, accepted: items.length, jobId: String(job._id) });
    })
  );

  return router;
}

module.exports = { createAgentRouter };
