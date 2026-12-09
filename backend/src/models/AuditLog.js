'use strict';

const mongoose = require('mongoose');

const ACTOR_TYPES = ['user', 'agent', 'system'];

const auditLogSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    actorType: { type: String, enum: ACTOR_TYPES, required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId },
    actorName: { type: String, maxlength: 120 },
    action: { type: String, required: true, maxlength: 80 },
    targetType: { type: String, maxlength: 40 },
    targetId: { type: String, maxlength: 120 },
    targetName: { type: String, maxlength: 120 },
    metadata: { type: mongoose.Schema.Types.Mixed },
    ip: { type: String, maxlength: 64 },
  },
  { timestamps: true }
);

auditLogSchema.index({ orgId: 1, createdAt: -1 });
auditLogSchema.index({ orgId: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ targetId: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
module.exports.ACTOR_TYPES = ACTOR_TYPES;
