'use strict';

const mongoose = require('mongoose');

/**
 * Durable job queue backed by MongoDB (no Redis in the MVP).
 *
 * Workers claim jobs atomically with findOneAndUpdate — exactly one worker
 * gets each job. Failed jobs go back to pending with exponential backoff
 * until maxAttempts, then settle as failed. Abandoned leases (worker crash)
 * are reclaimed by the same claim query via leasedUntil.
 */
const jobSchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'done', 'failed'],
      default: 'pending',
      required: true,
    },
    attempts: { type: Number, default: 0, required: true },
    maxAttempts: { type: Number, required: true },
    runAt: { type: Date, default: () => new Date(), required: true },
    leasedUntil: { type: Date, default: null },
    lastError: { type: String, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Poll: due pending jobs. Reclaim: expired leases.
jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ status: 1, leasedUntil: 1 });
jobSchema.index({ deviceId: 1, createdAt: -1 });

module.exports = mongoose.model('Job', jobSchema);
