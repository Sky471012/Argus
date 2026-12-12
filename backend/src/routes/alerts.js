'use strict';

const express = require('express');
const mongoose = require('mongoose');
const { asyncHandler, notFound, badRequest, conflict } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { authenticate, requireRole } = require('../middleware/auth');
const { makeLimiter } = require('../middleware/rateLimit');
const Alert = require('../models/Alert');
const audit = require('../services/auditService');
const { publish } = require('../realtime/bus');
const { alertView } = require('../detection/alertView');
const { createInvestigator } = require('../detection/investigator');
const { AiError } = require('../services/aiClient');

const STATUSES = ['open', 'acknowledged', 'resolved'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const TYPES = ['threshold', 'process_match', 'device_offline'];

function createAlertRouter({ env, logger }) {
  const router = express.Router();
  const auth = authenticate(env);
  const investigator = createInvestigator({ env, logger });
  const investigateLimiter = makeLimiter({
    windowMs: env.rateLimitWindowMs,
    max: 10,
    name: 'investigate',
  });

  router.get(
    '/',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      const q = req.query || {};
      const filter = { orgId: req.orgId };

      if (q.status) {
        if (!STATUSES.includes(String(q.status))) throw badRequest('VALIDATION_ERROR', 'Unknown status filter');
        filter.status = String(q.status);
      }
      if (q.severity) {
        if (!SEVERITIES.includes(String(q.severity))) throw badRequest('VALIDATION_ERROR', 'Unknown severity filter');
        filter.severity = String(q.severity);
      }
      if (q.type) {
        if (!TYPES.includes(String(q.type))) throw badRequest('VALIDATION_ERROR', 'Unknown type filter');
        filter.type = String(q.type);
      }
      if (q.deviceId) {
        if (!mongoose.isValidObjectId(q.deviceId)) throw badRequest('VALIDATION_ERROR', 'Invalid device id');
        filter.deviceId = q.deviceId;
      }

      let limit = 50;
      if (q.limit !== undefined) {
        limit = Number(q.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          throw badRequest('VALIDATION_ERROR', 'limit must be an integer between 1 and 100');
        }
      }
      if (q.before) {
        const d = new Date(q.before);
        if (Number.isNaN(d.getTime())) throw badRequest('VALIDATION_ERROR', 'Invalid "before" date');
        filter.createdAt = { $lt: d };
      }

      const items = await Alert.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
      const hasMore = items.length > limit;
      const page = hasMore ? items.slice(0, limit) : items;

      const [openCount, ackCount, resolvedCount] = await Promise.all([
        Alert.countDocuments({ orgId: req.orgId, status: 'open' }),
        Alert.countDocuments({ orgId: req.orgId, status: 'acknowledged' }),
        Alert.countDocuments({ orgId: req.orgId, status: 'resolved' }),
      ]);

      res.json({
        items: page.map(alertView),
        hasMore,
        counts: { open: openCount, acknowledged: ackCount, resolved: resolvedCount },
      });
    })
  );

  router.get(
    '/:id',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid alert id');
      const alert = await Alert.findOne({ _id: req.params.id, orgId: req.orgId }).lean();
      if (!alert) throw notFound('Alert not found');
      res.json({ alert: alertView(alert) });
    })
  );

  const patchSchema = {
    status: rules.oneOf(['acknowledged', 'resolved'], { required: true }),
    note: rules.string({ max: 200 }),
  };

  /**
   * Lifecycle: open → acknowledged → resolved (open → resolved skips ack).
   * Anything out of order is a 409 — resolved is terminal.
   */
  router.patch(
    '/:id',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid alert id');
      const alert = await Alert.findOne({ _id: req.params.id, orgId: req.orgId });
      if (!alert) throw notFound('Alert not found');

      const body = validate(req.body, patchSchema);
      const { status } = body;

      const valid =
        (alert.status === 'open' && (status === 'acknowledged' || status === 'resolved')) ||
        (alert.status === 'acknowledged' && status === 'resolved');
      if (!valid) {
        throw conflict(
          `Cannot move alert from "${alert.status}" to "${status}"`,
          'INVALID_ALERT_TRANSITION'
        );
      }

      alert.status = status;
      if (status === 'acknowledged') {
        alert.acknowledgedBy = req.user.id;
        alert.acknowledgedAt = new Date();
      } else {
        alert.resolvedBy = req.user.id;
        alert.resolvedAt = new Date();
        alert.resolvedReason = body.note || null;
      }
      await alert.save();

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: status === 'acknowledged' ? 'alert.acknowledged' : 'alert.resolved',
        targetType: 'alert',
        targetId: alert._id,
        targetName: alert.title,
        metadata: { severity: alert.severity, rule: alert.ruleName, device: alert.deviceName },
        ip: req.ip,
      });

      const view = alertView(alert);
      publish('alert:updated', { orgId: String(req.orgId), alert: view });
      res.json({ alert: view });
    })
  );

  /**
   * Manual (re-)analysis: builds fresh context and asks the AI provider
   * for an investigation note. Overwrites any previous note. analyst+.
   */
  router.post(
    '/:id/investigate',
    investigateLimiter,
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      if (!env.aiEnabled) {
        throw badRequest('AI_DISABLED', 'AI analysis is not configured (set AI_API_KEY)');
      }
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid alert id');
      const alert = await Alert.findOne({ _id: req.params.id, orgId: req.orgId });
      if (!alert) throw notFound('Alert not found');

      try {
        await investigator.investigate(alert);
      } catch (err) {
        if (err instanceof AiError) throw badRequest(err.code, err.message);
        throw err;
      }

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: 'alert.investigated',
        targetType: 'alert',
        targetId: alert._id,
        targetName: alert.title,
        metadata: { model: alert.aiModel },
        ip: req.ip,
      });

      // investigateAlert already published alert:updated.
      res.json({ alert: alertView(alert) });
    })
  );

  return router;
}

module.exports = { createAlertRouter };
