'use strict';

const mongoose = require('mongoose');

/**
 * A process-list snapshot from one device at one instant. TTL follows
 * PROCESSEVENT_RETENTION_DAYS via expiresAt. Upsert on deviceId+at makes
 * ingest retries idempotent.
 */
const processSchema = new mongoose.Schema({
  pid: { type: Number, required: true },
  name: { type: String, required: true, maxlength: 200 },
  memBytes: { type: Number, default: 0 },
});

const processEventSchema = new mongoose.Schema({
  orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
  deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
  at: { type: Date, required: true },
  count: { type: Number, required: true },
  processes: { type: [processSchema], default: [] },
  expiresAt: { type: Date, required: true, expires: 0 },
});

processEventSchema.index({ orgId: 1, deviceId: 1, at: -1 });
processEventSchema.index({ deviceId: 1, at: 1 });

module.exports = mongoose.model('ProcessEvent', processEventSchema);
