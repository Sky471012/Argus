'use strict';

const mongoose = require('mongoose');

const STATUSES = ['open', 'acknowledged', 'resolved'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const TYPES = ['threshold', 'process_match', 'device_offline'];

/**
 * One security finding. ruleName/deviceName are snapshots so history stays
 * meaningful after the rule is edited or the device renamed. An alert is
 * "live" while status is open/acknowledged; repeated hits bump `count` and
 * `lastSeenAt` instead of creating duplicates (evaluator dedupes on
 * ruleId+deviceId+live-status).
 */
const alertSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
    ruleId: { type: mongoose.Schema.Types.ObjectId, ref: 'DetectionRule', required: true },
    ruleName: { type: String, required: true, maxlength: 80 },
    deviceName: { type: String, required: true, maxlength: 80 },
    type: { type: String, enum: TYPES, required: true },
    severity: { type: String, enum: SEVERITIES, required: true },
    status: { type: String, enum: STATUSES, required: true, default: 'open' },
    title: { type: String, required: true, maxlength: 200 },
    message: { type: String, required: true, maxlength: 1000 },
    evidence: { type: mongoose.Schema.Types.Mixed },
    count: { type: Number, required: true, default: 1 },
    firstSeenAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    acknowledgedAt: { type: Date },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: { type: Date },
    resolvedReason: { type: String, maxlength: 200 },
    // AI investigator output (Phase 8) — absent until analyzed.
    aiSummary: { type: String, maxlength: 4000 },
    aiModel: { type: String, maxlength: 100 },
    aiAnalyzedAt: { type: Date },
  },
  { timestamps: true }
);

alertSchema.index({ orgId: 1, status: 1, createdAt: -1 });
alertSchema.index({ orgId: 1, deviceId: 1, createdAt: -1 });
// Evaluator dedupe lookup: live alert for this rule+device.
alertSchema.index({ ruleId: 1, deviceId: 1, status: 1 });

module.exports = mongoose.model('Alert', alertSchema);
module.exports.STATUSES = STATUSES;
module.exports.SEVERITIES = SEVERITIES;
module.exports.TYPES = TYPES;
