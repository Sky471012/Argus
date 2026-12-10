'use strict';

const mongoose = require('mongoose');

/**
 * Single-use enrollment invitations. Only the SHA-256 hash of the raw token
 * is stored; the raw token is shown to the admin exactly once.
 * `expires` (TTL index) removes rows at expiry as a cleanup backstop —
 * consumption still checks expiresAt explicitly so an expired-but-not-yet-
 * TTL-deleted row can never be redeemed.
 */
const enrollmentTokenSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, expires: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

enrollmentTokenSchema.index({ orgId: 1, createdAt: -1 });

module.exports = mongoose.model('EnrollmentToken', enrollmentTokenSchema);
