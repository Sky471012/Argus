'use strict';

const mongoose = require('mongoose');

const RULE_TYPES = ['threshold', 'process_match', 'device_offline'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

/**
 * Org-scoped detection rules. `config` shape depends on `type` and is
 * validated in the routes before persisting:
 *   threshold:      { metric: 'cpuPct'|'memUsedPct', threshold: 1-100, forSamples: 1-60 }
 *   process_match:  { names: string[], match: 'contains'|'exact' }
 *   device_offline: { minutes: 1-1440 }
 */
const detectionRuleSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300 },
    type: { type: String, enum: RULE_TYPES, required: true },
    severity: { type: String, enum: SEVERITIES, required: true, default: 'medium' },
    enabled: { type: Boolean, required: true, default: true },
    config: { type: mongoose.Schema.Types.Mixed, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

detectionRuleSchema.index({ orgId: 1, enabled: 1, type: 1 });

module.exports = mongoose.model('DetectionRule', detectionRuleSchema);
module.exports.RULE_TYPES = RULE_TYPES;
module.exports.SEVERITIES = SEVERITIES;
