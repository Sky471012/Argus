'use strict';

const mongoose = require('mongoose');

const STATUSES = ['pending', 'active', 'suspended', 'revoked'];

const deviceSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    os: { type: String, required: true, trim: true, maxlength: 120 },
    hostname: { type: String, trim: true, maxlength: 120 },
    agentVersion: { type: String, trim: true, maxlength: 40 },
    status: { type: String, enum: STATUSES, default: 'pending' },
    // Ed25519 public key (PEM SPKI). Private keys never leave the agent.
    publicKey: { type: String, required: true, maxlength: 1000 },
    lastSeenAt: { type: Date },
    lastSeq: { type: Number, default: 0 },
    enrolledAt: { type: Date, required: true },
    approvedAt: { type: Date },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    suspendedAt: { type: Date },
    revokedAt: { type: Date },
    rejectionReason: { type: String, trim: true, maxlength: 200 },
  },
  { timestamps: true }
);

deviceSchema.index({ orgId: 1, status: 1 });
deviceSchema.index({ orgId: 1, lastSeenAt: -1 });
deviceSchema.index({ orgId: 1, createdAt: -1 });

module.exports = mongoose.model('Device', deviceSchema);
module.exports.STATUSES = STATUSES;
