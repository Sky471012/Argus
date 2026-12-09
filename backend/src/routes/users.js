'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { asyncHandler, notFound, badRequest, conflict } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { publicUser } = require('../lib/serialize');
const { authenticate, requireRole } = require('../middleware/auth');
const User = require('../models/User');
const audit = require('../services/auditService');

const BCRYPT_ROUNDS = 10;

function createUserRouter({ env }) {
  const router = express.Router();
  const auth = authenticate(env);

  const createSchema = {
    name: rules.string({ required: true, min: 1, max: 80 }),
    email: rules.email({ required: true }),
    password: rules.string({ required: true, min: 8, max: 72 }),
    role: rules.oneOf(['admin', 'analyst', 'viewer'], { required: true }),
  };

  const updateSchema = {
    name: rules.string({ min: 1, max: 80 }),
    password: rules.string({ min: 8, max: 72 }),
    role: rules.oneOf(['admin', 'analyst', 'viewer']),
    status: rules.oneOf(['active', 'disabled']),
  };

  /** Admin-only listing of the caller's organization users. */
  router.get(
    '/',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const users = await User.find({ orgId: req.orgId }).sort({ createdAt: 1 }).lean();
      res.json({ users: users.map(publicUser) });
    })
  );

  router.post(
    '/',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = validate(req.body, createSchema);

      const existing = await User.findOne({ email: body.email }).select('_id').lean();
      if (existing) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');

      const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
      const user = await User.create({
        orgId: req.orgId,
        name: body.name,
        email: body.email,
        passwordHash,
        role: body.role,
      });

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: 'user.created',
        targetType: 'user',
        targetId: user._id,
        targetName: user.email,
        metadata: { role: user.role },
        ip: req.ip,
      });

      res.status(201).json({ user: publicUser(user) });
    })
  );

  router.patch(
    '/:id',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid user id');
      const body = validate(req.body, updateSchema);
      if (Object.keys(body).length === 0) throw badRequest('VALIDATION_ERROR', 'No fields to update');

      const user = await User.findOne({ _id: req.params.id, orgId: req.orgId });
      if (!user) throw notFound('User not found');

      // Lockout guard: never remove the last active admin of the org.
      const losesAdmin =
        (body.role !== undefined && body.role !== 'admin' && user.role === 'admin') ||
        (body.status === 'disabled' && user.role === 'admin');
      if (losesAdmin) {
        const otherAdmins = await User.countDocuments({
          orgId: req.orgId,
          role: 'admin',
          status: 'active',
          _id: { $ne: user._id },
        });
        if (otherAdmins === 0) throw conflict('Cannot remove the last active admin', 'LAST_ADMIN');
      }

      const changes = {};
      for (const [field, value] of Object.entries(body)) {
        if (field === 'password') continue;
        if (String(user[field]) !== String(value)) {
          changes[field] = { from: user[field], to: value };
          user[field] = value;
        }
      }
      if (body.password !== undefined) {
        user.passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
        changes.password = { from: '[changed]', to: '[changed]' };
      }

      if (Object.keys(changes).length > 0) {
        await user.save();
        await audit.record({
          orgId: req.orgId,
          actorType: 'user',
          actorId: req.user.id,
          actorName: req.user.email,
          action: 'user.updated',
          targetType: 'user',
          targetId: user._id,
          targetName: user.email,
          metadata: { changes },
          ip: req.ip,
        });
      }

      res.json({ user: publicUser(user) });
    })
  );

  return router;
}

module.exports = { createUserRouter };
