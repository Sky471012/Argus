'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { asyncHandler, unauthorized, conflict, forbidden } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { signToken } = require('../lib/tokens');
const { publicUser } = require('../lib/serialize');
const { authenticate } = require('../middleware/auth');
const { makeLimiter } = require('../middleware/rateLimit');
const User = require('../models/User');
const Organization = require('../models/Organization');
const audit = require('../services/auditService');

const BCRYPT_ROUNDS = 10;

const registerSchema = {
  orgName: rules.string({ required: true, min: 2, max: 80 }),
  name: rules.string({ required: true, min: 1, max: 80 }),
  email: rules.email({ required: true }),
  password: rules.string({ required: true, min: 8, max: 72 }),
};

const loginSchema = {
  email: rules.email({ required: true }),
  password: rules.string({ required: true, min: 1, max: 72 }),
};

function createAuthRouter({ env, logger }) {
  const router = express.Router();
  const authLimiter = makeLimiter({
    windowMs: env.rateLimitWindowMs,
    max: env.rateLimitAuthMax,
    name: 'authentication',
  });

  /**
   * Self-service registration always creates a NEW organization and makes
   * the caller its admin. Additional users are created by admins later.
   */
  router.post(
    '/register',
    authLimiter,
    asyncHandler(async (req, res) => {
      const body = validate(req.body, registerSchema);

      const existing = await User.findOne({ email: body.email }).select('_id').lean();
      if (existing) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');

      let org;
      let user;
      try {
        org = await Organization.create({ name: body.orgName });
        const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
        user = await User.create({
          orgId: org._id,
          name: body.name,
          email: body.email,
          passwordHash,
          role: 'admin',
        });
      } catch (err) {
        // Compensate: do not leave an org without an owner behind.
        if (org) await Organization.deleteOne({ _id: org._id }).catch(() => {});
        if (err && err.code === 11000) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');
        throw err;
      }

      await audit.record({
        orgId: org._id,
        actorType: 'user',
        actorId: user._id,
        actorName: user.email,
        action: 'org.created',
        targetType: 'organization',
        targetId: org._id,
        targetName: org.name,
        ip: req.ip,
      });
      await audit.record({
        orgId: org._id,
        actorType: 'user',
        actorId: user._id,
        actorName: user.email,
        action: 'user.registered',
        targetType: 'user',
        targetId: user._id,
        targetName: user.email,
        metadata: { role: 'admin' },
        ip: req.ip,
      });

      // Seed sensible default detection rules for the new org (non-fatal —
      // an empty rule set must never block registration).
      try {
        const { seedDefaultRules } = require('../detection/defaultRules');
        await seedDefaultRules({ orgId: org._id, userId: user._id, env });
      } catch (err) {
        logger.warn('default rule seeding failed', { err });
      }

      logger.info('organization registered', { orgId: String(org._id), userId: String(user._id) });
      const token = signToken(env, user);
      res.status(201).json({
        token,
        user: publicUser(user),
        org: { id: String(org._id), name: org.name },
      });
    })
  );

  router.post(
    '/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const body = validate(req.body, loginSchema);

      const user = await User.findOne({ email: body.email }).select('+passwordHash');
      const valid = user ? await bcrypt.compare(body.password, user.passwordHash) : false;

      if (!user || !valid) {
        if (user) {
          await audit.record({
            orgId: user.orgId,
            actorType: 'user',
            actorId: user._id,
            actorName: user.email,
            action: 'user.login_failed',
            targetType: 'user',
            targetId: user._id,
            targetName: user.email,
            ip: req.ip,
          });
        }
        // Same message whether the email exists or the password is wrong.
        throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      if (user.status !== 'active') {
        await audit.record({
          orgId: user.orgId,
          actorType: 'user',
          actorId: user._id,
          actorName: user.email,
          action: 'user.login_blocked',
          targetType: 'user',
          targetId: user._id,
          targetName: user.email,
          metadata: { reason: 'account_disabled' },
          ip: req.ip,
        });
        throw forbidden('Account is disabled', 'ACCOUNT_DISABLED');
      }

      user.lastLoginAt = new Date();
      await user.save();

      await audit.record({
        orgId: user.orgId,
        actorType: 'user',
        actorId: user._id,
        actorName: user.email,
        action: 'user.login',
        targetType: 'user',
        targetId: user._id,
        targetName: user.email,
        ip: req.ip,
      });

      const org = await Organization.findById(user.orgId).lean();
      res.json({
        token: signToken(env, user),
        user: publicUser(user),
        org: org ? { id: String(org._id), name: org.name } : null,
      });
    })
  );

  router.get(
    '/me',
    authenticate(env),
    asyncHandler(async (req, res) => {
      const org = await Organization.findById(req.orgId).lean();
      res.json({
        user: {
          id: req.user.id,
          name: req.user.name,
          email: req.user.email,
          role: req.user.role,
        },
        org: org ? { id: String(org._id), name: org.name } : null,
      });
    })
  );

  return router;
}

module.exports = { createAuthRouter };
