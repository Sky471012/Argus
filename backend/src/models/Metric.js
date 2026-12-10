'use strict';

const mongoose = require('mongoose');

/**
 * One CPU/memory sample from one device. Written idempotently by the ingest
 * worker (upsert on deviceId+at) so job retries never duplicate points.
 * expiresAt drives a TTL index — retention follows METRICS_RETENTION_DAYS.
 */
const metricSchema = new mongoose.Schema({
  orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
  deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
  at: { type: Date, required: true },
  cpuPct: { type: Number, required: true },
  memUsedPct: { type: Number, required: true },
  memUsedBytes: { type: Number, required: true },
  memTotalBytes: { type: Number, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

metricSchema.index({ orgId: 1, deviceId: 1, at: -1 });
metricSchema.index({ deviceId: 1, at: 1 });

module.exports = mongoose.model('Metric', metricSchema);
