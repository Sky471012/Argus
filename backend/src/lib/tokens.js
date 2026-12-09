'use strict';

const jwt = require('jsonwebtoken');
const { unauthorized } = require('./errors');

/**
 * Tokens carry only identity (sub) and tenant (orgId).
 * Role and status are ALWAYS read from the database on each request so
 * privilege changes and account disabling take effect immediately.
 */
function signToken(env, user) {
  return jwt.sign({ sub: String(user._id), orgId: String(user.orgId) }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

function verifyToken(env, token) {
  try {
    return jwt.verify(token, env.jwtSecret);
  } catch {
    throw unauthorized('Invalid or expired token', 'INVALID_TOKEN');
  }
}

module.exports = { signToken, verifyToken };
