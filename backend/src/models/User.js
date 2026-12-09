'use strict';

const mongoose = require('mongoose');

const ROLES = ['admin', 'analyst', 'viewer'];
const STATUSES = ['active', 'disabled'];

const userSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: STATUSES, default: 'active' },
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

userSchema.index({ orgId: 1, role: 1 });
userSchema.index({ orgId: 1, status: 1 });

module.exports = mongoose.model('User', userSchema);
module.exports.ROLES = ROLES;
module.exports.STATUSES = STATUSES;
