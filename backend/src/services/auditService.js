'use strict';

const AuditLog = require('../models/AuditLog');
const logger = require('../lib/logger').createLogger({ level: 'info' }).child({ mod: 'audit' });

/**
 * Records an important action. Never throws into the request path: an audit
 * write failure is logged loudly but must not break the operation that
 * triggered it (the operation itself already succeeded).
 *
 * Never pass passwords, tokens or raw telemetry into `metadata`.
 */
async function record(entry) {
  try {
    await AuditLog.create({
      orgId: entry.orgId,
      actorType: entry.actorType,
      actorId: entry.actorId,
      actorName: entry.actorName,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId !== undefined && entry.targetId !== null ? String(entry.targetId) : undefined,
      targetName: entry.targetName,
      metadata: entry.metadata,
      ip: entry.ip,
    });
  } catch (err) {
    logger.error('audit write failed', { action: entry.action, orgId: String(entry.orgId), err });
  }
}

/** Convenience: actor for a user-authenticated request. */
function userActor(req) {
  return { actorType: 'user', actorId: req.user.id, actorName: req.user.email, ip: req.ip };
}

module.exports = { record, userActor };
