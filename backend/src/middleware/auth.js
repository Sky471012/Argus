'use strict';

const { verifyToken } = require('../lib/tokens');
const { unauthorized, forbidden, asyncHandler } = require('../lib/errors');
const User = require('../models/User');

/**
 * Authenticates a bearer JWT and loads the user from the database so that
 * role changes and account disabling apply immediately (not at token expiry).
 *
 * Populates: req.user = { id, orgId, role, name, email }
 *            req.orgId  = string org id — the ONLY org id handlers may use.
 */
function authenticate(env) {
  return asyncHandler(async (req, res, next) => {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized('Missing bearer token');

    const payload = verifyToken(env, token);

    const user = await User.findById(payload.sub);
    if (!user) throw unauthorized('Account no longer exists');
    if (user.status !== 'active') throw unauthorized('Account is disabled');
    if (String(user.orgId) !== payload.orgId) throw unauthorized('Token organization mismatch');

    req.user = {
      id: String(user._id),
      orgId: String(user.orgId),
      role: user.role,
      name: user.name,
      email: user.email,
    };
    // Handlers must derive organization scope from here — never from the body/query.
    req.orgId = req.user.orgId;
    next();
  });
}

/** Role guard; mount AFTER authenticate(). */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) {
      return next(forbidden(`Requires role: ${roles.join(' or ')}`, 'INSUFFICIENT_ROLE'));
    }
    next();
  };
}

module.exports = { authenticate, requireRole };
