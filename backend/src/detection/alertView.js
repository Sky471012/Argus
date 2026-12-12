'use strict';

/** API shape for an Alert (works with mongoose docs and lean() objects). */
function alertView(a) {
  return {
    id: String(a._id),
    deviceId: String(a.deviceId),
    deviceName: a.deviceName,
    ruleId: String(a.ruleId),
    ruleName: a.ruleName,
    type: a.type,
    severity: a.severity,
    status: a.status,
    title: a.title,
    message: a.message,
    evidence: a.evidence ?? null,
    count: a.count,
    firstSeenAt: a.firstSeenAt,
    lastSeenAt: a.lastSeenAt,
    acknowledgedBy: a.acknowledgedBy ? String(a.acknowledgedBy) : null,
    acknowledgedAt: a.acknowledgedAt || null,
    resolvedBy: a.resolvedBy ? String(a.resolvedBy) : null,
    resolvedAt: a.resolvedAt || null,
    resolvedReason: a.resolvedReason || null,
    aiSummary: a.aiSummary || null,
    aiModel: a.aiModel || null,
    aiAnalyzedAt: a.aiAnalyzedAt || null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

module.exports = { alertView };
