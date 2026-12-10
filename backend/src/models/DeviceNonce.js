'use strict';

const mongoose = require('mongoose');

/**
 * Replay protection: every accepted device request consumes its nonce here.
 * The unique index makes insertion atomic — a duplicate insert fails with
 * E11000, which is how replays are detected. The TTL index cleans rows up
 * once the clock-skew window has fully passed.
 */
const deviceNonceSchema = new mongoose.Schema({
  deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Device', required: true },
  nonce: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

module.exports = mongoose.model('DeviceNonce', deviceNonceSchema);
