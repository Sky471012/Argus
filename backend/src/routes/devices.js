'use strict';

const express = require('express');
const mongoose = require('mongoose');
const { asyncHandler, notFound, badRequest, conflict } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { authenticate, requireRole } = require('../middleware/auth');
const Device = require('../models/Device');
const audit = require('../services/auditService');

const TRANSITION_ERROR = 'INVALID_STATUS_TRANSITION';

function deviceView(d, { includeKey = false } = {}) {
  const out = {
    id: String(d._id),
    name: d.name,
    os: d.os,
    hostname: d.hostname || null,
    agentVersion: d.agentVersion || null,
    status: d.status,
    lastSeenAt: d.lastSeenAt || null,
    enrolledAt: d.enrolledAt,
    approvedAt: d.approvedAt || null,
    suspendedAt: d.suspendedAt || null,
    revokedAt: d.revokedAt || null,
    rejectionReason: d.rejectionReason || null,
    createdAt: d.createdAt,
  };
  if (includeKey) out.publicKey = d.publicKey;
  return out;
}

function createDeviceRouter({ env }) {
  const router = express.Router();
  const auth = authenticate(env);

  /** Analysts and admins can view devices. */
  router.get(
    '/',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      const filter = { orgId: req.orgId };
      if (req.query.status) {
        const status = String(req.query.status);
        if (!['pending', 'active', 'suspended', 'revoked'].includes(status)) {
          throw badRequest('VALIDATION_ERROR', 'Unknown status filter');
        }
        filter.status = status;
      }
      const devices = await Device.find(filter).sort({ createdAt: -1 }).lean();
      res.json({ devices: devices.map((d) => deviceView(d)) });
    })
  );

  router.get(
    '/:id',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid device id');
      const device = await Device.findOne({ _id: req.params.id, orgId: req.orgId }).lean();
      if (!device) throw notFound('Device not found');
      res.json({ device: deviceView(device, { includeKey: true }) });
    })
  );

  async function transition(req, res, { from, to, action, apply }) {
    if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid device id');
    const device = await Device.findOne({ _id: req.params.id, orgId: req.orgId });
    if (!device) throw notFound('Device not found');
    if (!from.includes(device.status)) {
      throw conflict(`Cannot ${action} a device in status "${device.status}"`, TRANSITION_ERROR);
    }

    apply(device);
    await device.save();

    await audit.record({
      orgId: req.orgId,
      actorType: 'user',
      actorId: req.user.id,
      actorName: req.user.email,
      action,
      targetType: 'device',
      targetId: device._id,
      targetName: device.name,
      metadata: { from: from.join('|'), to },
      ip: req.ip,
    });

    res.json({ device: deviceView(device) });
  }

  const rejectSchema = {
    reason: rules.string({ max: 200 }),
  };

  router.post(
    '/:id/approve',
    auth,
    requireRole('admin'),
    (req, res, next) =>
      transition(req, res, {
        from: ['pending'],
        to: 'active',
        action: 'device.approved',
        apply: (d) => {
          d.status = 'active';
          d.approvedAt = new Date();
          d.approvedBy = req.user.id;
          d.rejectionReason = undefined;
        },
      }).catch(next)
  );

  router.post(
    '/:id/reject',
    auth,
    requireRole('admin'),
    (req, res, next) => {
      let body;
      try {
        body = validate(req.body, rejectSchema);
      } catch (err) {
        return next(err);
      }
      return transition(req, res, {
        from: ['pending'],
        to: 'revoked',
        action: 'device.rejected',
        apply: (d) => {
          d.status = 'revoked';
          d.revokedAt = new Date();
          d.rejectionReason = body.reason || 'Rejected during enrollment review';
        },
      }).catch(next);
    }
  );

  router.post(
    '/:id/suspend',
    auth,
    requireRole('admin'),
    (req, res, next) =>
      transition(req, res, {
        from: ['active'],
        to: 'suspended',
        action: 'device.suspended',
        apply: (d) => {
          d.status = 'suspended';
          d.suspendedAt = new Date();
        },
      }).catch(next)
  );

  router.post(
    '/:id/resume',
    auth,
    requireRole('admin'),
    (req, res, next) =>
      transition(req, res, {
        from: ['suspended'],
        to: 'active',
        action: 'device.resumed',
        apply: (d) => {
          d.status = 'active';
          d.suspendedAt = undefined;
        },
      }).catch(next)
  );

  /** Immediate revocation — allowed from any non-revoked state, idempotent. */
  router.delete(
    '/:id',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid device id');
      const device = await Device.findOne({ _id: req.params.id, orgId: req.orgId });
      if (!device) throw notFound('Device not found');

      if (device.status !== 'revoked') {
        const from = device.status;
        device.status = 'revoked';
        device.revokedAt = new Date();
        await device.save();

        await audit.record({
          orgId: req.orgId,
          actorType: 'user',
          actorId: req.user.id,
          actorName: req.user.email,
          action: 'device.revoked',
          targetType: 'device',
          targetId: device._id,
          targetName: device.name,
          metadata: { from },
          ip: req.ip,
        });
      }

      res.json({ device: deviceView(device) });
    })
  );

  return router;
}

module.exports = { createDeviceRouter };
