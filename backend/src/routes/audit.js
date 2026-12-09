'use strict';

const express = require('express');
const { asyncHandler, badRequest } = require('../lib/errors');
const { authenticate, requireRole } = require('../middleware/auth');
const AuditLog = require('../models/AuditLog');

/**
 * Read-only audit trail for the caller's organization.
 * Admins and analysts may read; viewers may not (audit trails are sensitive).
 */
function createAuditRouter({ env }) {
  const router = express.Router();
  const auth = authenticate(env);

  router.get(
    '/',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      const q = req.query || {};
      const filter = { orgId: req.orgId };

      if (q.action) filter.action = String(q.action).slice(0, 80);
      if (q.actorId) filter.actorId = q.actorId;
      if (q.targetType) filter.targetType = String(q.targetType).slice(0, 40);
      if (q.targetId) filter.targetId = String(q.targetId).slice(0, 120);

      if (q.from || q.to) {
        filter.createdAt = {};
        if (q.from) {
          const d = new Date(q.from);
          if (Number.isNaN(d.getTime())) throw badRequest('VALIDATION_ERROR', 'Invalid "from" date');
          filter.createdAt.$gte = d;
        }
        if (q.to) {
          const d = new Date(q.to);
          if (Number.isNaN(d.getTime())) throw badRequest('VALIDATION_ERROR', 'Invalid "to" date');
          filter.createdAt.$lte = d;
        }
      }

      let limit = 50;
      if (q.limit !== undefined) {
        limit = Number(q.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          throw badRequest('VALIDATION_ERROR', 'limit must be an integer between 1 and 100');
        }
      }

      // Cursor: items strictly older than the given createdAt (index-friendly).
      if (q.before) {
        const d = new Date(q.before);
        if (Number.isNaN(d.getTime())) throw badRequest('VALIDATION_ERROR', 'Invalid "before" date');
        filter.createdAt = { ...(filter.createdAt || {}), $lt: d };
      }

      const items = await AuditLog.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean();

      const hasMore = items.length > limit;
      const page = hasMore ? items.slice(0, limit) : items;
      const last = page[page.length - 1];

      res.json({
        items: page.map((e) => ({
          id: String(e._id),
          action: e.action,
          actorType: e.actorType,
          actorName: e.actorName || null,
          actorId: e.actorId ? String(e.actorId) : null,
          targetType: e.targetType || null,
          targetId: e.targetId || null,
          targetName: e.targetName || null,
          metadata: e.metadata || null,
          ip: e.ip || null,
          createdAt: e.createdAt,
        })),
        hasMore,
        nextCursor: hasMore && last ? last.createdAt.toISOString() : null,
      });
    })
  );

  return router;
}

module.exports = { createAuditRouter };
