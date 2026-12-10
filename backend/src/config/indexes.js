'use strict';

/**
 * Builds every application index and waits for it to be created.
 * Called at server startup and in test setup so unique/TTL indexes are
 * guaranteed to exist before we rely on them for atomicity.
 */
async function ensureIndexes() {
  await Promise.all([
    require('../models/Organization').init(),
    require('../models/User').init(),
    require('../models/AuditLog').init(),
    require('../models/Device').init(),
    require('../models/EnrollmentToken').init(),
    require('../models/DeviceNonce').init(),
  ]);
}

module.exports = { ensureIndexes };
