'use strict';

const express = require('express');
const mongoose = require('mongoose');
const { asyncHandler, notFound, badRequest, conflict } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { authenticate, requireRole } = require('../middleware/auth');
const Device = require('../models/Device');
const Metric = require('../models/Metric');
const ProcessEvent = require('../models/ProcessEvent');
const SystemProfile = require('../models/SystemProfile');
const audit = require('../services/auditService');
const { publish } = require('../realtime/bus');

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

    publish('device:changed', { orgId: req.orgId, device: deviceView(device) });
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

        publish('device:changed', { orgId: req.orgId, device: deviceView(device) });
      }

      res.json({ device: deviceView(device) });
    })
  );

  /** Loads a device scoped to the caller's org — shared by the read APIs. */
  async function loadDevice(req) {
    if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid device id');
    const device = await Device.findOne({ _id: req.params.id, orgId: req.orgId }).lean();
    if (!device) throw notFound('Device not found');
    return device;
  }

  function parseDateParam(value, field) {
    if (value === undefined) return undefined;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) throw badRequest('VALIDATION_ERROR', `${field} must be an ISO-8601 date`);
    return d;
  }

  function parseLimit(value, { def, max }) {
    if (value === undefined) return def;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > max) {
      throw badRequest('VALIDATION_ERROR', `limit must be an integer between 1 and ${max}`);
    }
    return n;
  }

  /** Time-ordered metric points, newest first. */
  router.get(
    '/:id/metrics',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      const device = await loadDevice(req);
      const filter = { orgId: req.orgId, deviceId: device._id };

      const from = parseDateParam(req.query.from, 'from');
      const to = parseDateParam(req.query.to, 'to');
      if (from || to) {
        filter.at = {};
        if (from) filter.at.$gte = from;
        if (to) filter.at.$lte = to;
      }

      const limit = parseLimit(req.query.limit, { def: 200, max: 1000 });
      const points = await Metric.find(filter).sort({ at: -1 }).limit(limit).lean();

      res.json({
        deviceId: String(device._id),
        points: points.map((p) => ({
          at: p.at,
          cpuPct: p.cpuPct,
          memUsedPct: p.memUsedPct,
          memUsedBytes: p.memUsedBytes,
          memTotalBytes: p.memTotalBytes,
        })),
      });
    })
  );

  /** Recent process snapshots, newest first. */
  router.get(
    '/:id/processes',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      const device = await loadDevice(req);
      const limit = parseLimit(req.query.limit, { def: 20, max: 100 });
      const snapshots = await ProcessEvent.find({ orgId: req.orgId, deviceId: device._id })
        .sort({ at: -1 })
        .limit(limit)
        .lean();

      res.json({
        deviceId: String(device._id),
        snapshots: snapshots.map((s) => ({ at: s.at, count: s.count, processes: s.processes })),
      });
    })
  );

  /** Latest static system profile for the device. */
  router.get(
    '/:id/system',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      const device = await loadDevice(req);
      const doc = await SystemProfile.findOne({ orgId: req.orgId, deviceId: device._id }).lean();
      if (!doc) throw notFound('System profile not yet reported');
      res.json({ deviceId: String(device._id), updatedAt: doc.updatedAt, profile: doc.profile });
    })
  );

  return router;
}

module.exports = { createDeviceRouter };
