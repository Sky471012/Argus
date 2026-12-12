'use strict';

const express = require('express');
const mongoose = require('mongoose');
const { asyncHandler, notFound, badRequest } = require('../lib/errors');
const { validate, rules } = require('../lib/validate');
const { authenticate, requireRole } = require('../middleware/auth');
const DetectionRule = require('../models/DetectionRule');
const audit = require('../services/auditService');

const BASE_TYPES = ['threshold', 'process_match', 'device_offline'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

function ruleView(r) {
  return {
    id: String(r._id),
    name: r.name,
    description: r.description || null,
    type: r.type,
    severity: r.severity,
    enabled: r.enabled,
    config: r.config,
    createdBy: r.createdBy ? String(r.createdBy) : null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

/** Type-dependent config validation — returns a cleaned, whitelist-only config. */
function validateConfig(type, raw) {
  const cfg = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  if (!cfg) throw badRequest('VALIDATION_ERROR', 'config is required');

  if (type === 'threshold') {
    if (!['cpuPct', 'memUsedPct'].includes(cfg.metric)) {
      throw badRequest('VALIDATION_ERROR', 'config.metric must be cpuPct or memUsedPct');
    }
    const threshold = Number(cfg.threshold);
    if (!Number.isFinite(threshold) || threshold < 1 || threshold > 100) {
      throw badRequest('VALIDATION_ERROR', 'config.threshold must be a number between 1 and 100');
    }
    const forSamples = Number(cfg.forSamples);
    if (!Number.isInteger(forSamples) || forSamples < 1 || forSamples > 60) {
      throw badRequest('VALIDATION_ERROR', 'config.forSamples must be an integer between 1 and 60');
    }
    return { metric: cfg.metric, threshold, forSamples };
  }

  if (type === 'process_match') {
    if (!Array.isArray(cfg.names) || cfg.names.length < 1 || cfg.names.length > 50) {
      throw badRequest('VALIDATION_ERROR', 'config.names must be an array with 1 to 50 entries');
    }
    const names = [];
    for (const n of cfg.names) {
      const s = String(n).trim().toLowerCase();
      if (!s || s.length > 120) {
        throw badRequest('VALIDATION_ERROR', 'config.names entries must be 1-120 characters');
      }
      if (!names.includes(s)) names.push(s);
    }
    const match = cfg.match === 'exact' ? 'exact' : 'contains';
    return { names, match };
  }

  if (type === 'device_offline') {
    const minutes = Number(cfg.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      throw badRequest('VALIDATION_ERROR', 'config.minutes must be an integer between 1 and 1440');
    }
    return { minutes };
  }

  throw badRequest('VALIDATION_ERROR', `Unknown rule type "${type}"`);
}

function createRuleRouter({ env }) {
  const router = express.Router();
  const auth = authenticate(env);

  router.get(
    '/',
    auth,
    requireRole('admin', 'analyst'),
    asyncHandler(async (req, res) => {
      const list = await DetectionRule.find({ orgId: req.orgId }).sort({ createdAt: -1 }).lean();
      res.json({ rules: list.map(ruleView) });
    })
  );

  const createSchema = {
    name: rules.string({ required: true, min: 1, max: 80 }),
    description: rules.string({ max: 300 }),
    type: rules.oneOf(BASE_TYPES, { required: true }),
    severity: rules.oneOf(SEVERITIES, { required: true }),
  };

  router.post(
    '/',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = validate(req.body, createSchema);
      const config = validateConfig(body.type, req.body.config);

      const rule = await DetectionRule.create({
        orgId: req.orgId,
        name: body.name,
        description: body.description,
        type: body.type,
        severity: body.severity,
        enabled: true,
        config,
        createdBy: req.user.id,
      });

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: 'rule.created',
        targetType: 'rule',
        targetId: rule._id,
        targetName: rule.name,
        metadata: { type: rule.type, severity: rule.severity },
        ip: req.ip,
      });

      res.status(201).json({ rule: ruleView(rule) });
    })
  );

  const patchSchema = {
    name: rules.string({ min: 1, max: 80 }),
    description: rules.string({ max: 300 }),
    severity: rules.oneOf(SEVERITIES),
    enabled: rules.boolean(),
  };

  router.patch(
    '/:id',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid rule id');
      const rule = await DetectionRule.findOne({ _id: req.params.id, orgId: req.orgId });
      if (!rule) throw notFound('Rule not found');

      const body = validate(req.body, patchSchema);
      // Re-validate config against the (immutable) type whenever it changes.
      const config = req.body.config !== undefined ? validateConfig(rule.type, req.body.config) : null;

      if (body.name !== undefined) rule.name = body.name;
      if (body.description !== undefined) rule.description = body.description;
      if (body.severity !== undefined) rule.severity = body.severity;
      if (body.enabled !== undefined) rule.enabled = body.enabled;
      if (config) rule.config = config;
      await rule.save();

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: 'rule.updated',
        targetType: 'rule',
        targetId: rule._id,
        targetName: rule.name,
        metadata: { enabled: rule.enabled, severity: rule.severity },
        ip: req.ip,
      });

      res.json({ rule: ruleView(rule) });
    })
  );

  router.delete(
    '/:id',
    auth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.id)) throw badRequest('VALIDATION_ERROR', 'Invalid rule id');
      const rule = await DetectionRule.findOneAndDelete({ _id: req.params.id, orgId: req.orgId });
      if (!rule) throw notFound('Rule not found');

      await audit.record({
        orgId: req.orgId,
        actorType: 'user',
        actorId: req.user.id,
        actorName: req.user.email,
        action: 'rule.deleted',
        targetType: 'rule',
        targetId: rule._id,
        targetName: rule.name,
        metadata: { type: rule.type },
        ip: req.ip,
      });

      res.json({ ok: true, id: String(rule._id) });
    })
  );

  return router;
}

module.exports = { createRuleRouter, validateConfig };
