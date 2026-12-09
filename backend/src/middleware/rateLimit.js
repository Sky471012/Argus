'use strict';

const { rateLimit } = require('express-rate-limit');

/**
 * Named limiters so auth, enrollment and ingestion can be tuned separately
 * via environment variables. All return the standard error envelope.
 */
function makeLimiter({ windowMs, max, name }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    // Skip rate limiting inside the test suite unless a test opts in.
    skip: (req) => process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_IN_TESTS !== '1',
    handler: (req, res) => {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: `Too many ${name} requests, retry later` },
      });
    },
  });
}

module.exports = { makeLimiter };
