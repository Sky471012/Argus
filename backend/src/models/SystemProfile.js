'use strict';

const mongoose = require('mongoose');

/**
 * Latest static profile for a device (cpu model, interfaces, os details).
 * One document per device, upserted on each system item — cheap to read and
 * always current rather than a growing history.
 */
const systemProfileSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true, unique: true },
    profile: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SystemProfile', systemProfileSchema);
