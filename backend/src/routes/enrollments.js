'use strict';

const express = require('express');
const mongoose = require('mongoose');
const { asyncHandler, badRequest, notFound } = require('../lib/errors');
const { authenticate, requireRole } = require('../middleware/auth');
const { makeLimiter } = require('../middleware/rateLimit');
const { generateEnrollmentToken, hashToken } = require('../lib/deviceSignature');
const EnrollmentToken = require('../models/EnrollmentToken');
const audit = require('../services/auditService');

/**
 * Admin-facing enrollment invitations. The raw token is returned exactly
 * once; only its SHA-256 hash is persisted.
 */
function createEnrollmentRouter({ env }) {
  const router = express.Router();
  const auth = authenticate(env);
  const enrollLimiter = makeLimiter({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitEnrollMax,
    name: 'enrollment',
  });

  router.post(
    '/',
    auth,
    requireRole('admin'),
    enrollLimiter,
    asyncHandler(async (req, res) => {
      const token = generateEnrollmentToken();
      const expiresAt = new Date(Date.now() + env.enrollTokenTtlMin * 60 * 1000);

      const doc = await EnrollmentToken.create({
        orgId: req.orgId,
        tokenHash: hashToken(token),
        expiresAt,
        createdBy: req.user.id,
      });

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: 'enrollment.created',
        targetType: 'enrollment',
        targetId: doc._id,
        metadata: { expiresAt: expiresAt.toISOString() },
        ip: req.ip,
      });

      // Raw token is not stored and cannot be recovered later.
      res.status(201).json({
        id: String(doc._id),
        token,
        expiresAt: expiresAt.toISOString(),
        ttlMinutes: env.enrollTokenTtlMin,
      });
    })
  );

  /** Lists outstanding (unexpired) invitations for this org. */
  router.get(
    '/',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const items = await EnrollmentToken.find({
        orgId: req.orgId,
        expiresAt: { $gt: new Date() },
      })
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        items: items.map((t) => ({
          id: String(t._id),
          expiresAt: t.expiresAt,
          createdAt: t.createdAt,
        })),
      });
    })
  );

  /** Cancels an outstanding invitation. */
  router.delete(
    '/:id',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) {
        throw badRequest('VALIDATION_ERROR', 'Invalid enrollment id');
      }
      const doc = await EnrollmentToken.findOneAndDelete({
        _id: req.params.id,
        orgId: req.orgId,
        expiresAt: { $gt: new Date() },
      });
      if (!doc) throw notFound('Enrollment not found or already consumed');

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: 'enrollment.cancelled',
        targetType: 'enrollment',
        targetId: doc._id,
        ip: req.ip,
      });
      res.status(204).end();
    })
  );

  return router;
}

module.exports = { createEnrollmentRouter };
