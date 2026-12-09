'use strict';

const express = require('express');
const { asyncHandler, notFound, badRequest } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { authenticate, requireRole } = require('../middleware/auth');
const Organization = require('../models/Organization');
const User = require('../models/User');
const audit = require('../services/auditService');

function createOrgRouter({ env }) {
  const router = express.Router();
  const auth = authenticate(env);

  router.get(
    '/',
    auth,
    asyncHandler(async (req, res) => {
      const org = await Organization.findById(req.orgId).lean();
      if (!org) throw notFound('Organization not found');
      const userCount = await User.countDocuments({ orgId: req.orgId });
      res.json({
        org: {
          id: String(org._id),
          name: org.name,
          createdAt: org.createdAt,
          userCount,
        },
      });
    })
  );

  const updateSchema = {
    name: rules.string({ min: 2, max: 80 }),
  };

  router.patch(
    '/',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = validate(req.body, updateSchema);
      if (Object.keys(body).length === 0) throw badRequest('VALIDATION_ERROR', 'No fields to update');

      const org = await Organization.findById(req.orgId);
      if (!org) throw notFound('Organization not found');

      const changes = {};
      if (body.name !== undefined && body.name !== org.name) {
        changes.name = { from: org.name, to: body.name };
        org.name = body.name;
      }
      if (Object.keys(changes).length > 0) {
        await org.save();
        await audit.record({
          orgId: req.orgId,
          actorType: 'user',
          actorId: req.user.id,
          actorName: req.user.email,
          action: 'org.updated',
          targetType: 'organization',
          targetId: org._id,
          targetName: org.name,
          metadata: { changes },
          ip: req.ip,
        });
      }

      res.json({ org: { id: String(org._id), name: org.name, createdAt: org.createdAt } });
    })
  );

  return router;
}

module.exports = { createOrgRouter };
