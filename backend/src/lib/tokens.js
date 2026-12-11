'use strict';

const jwt = require('jsonwebtoken');
const { unauthorized } = require('./errors');

/**
 * Tokens carry only identity (sub) and tenant (orgId).
 * Role and status are ALWAYS read from the database on each request so
 * privilege changes and account disabling take effect immediately.
 */
function signToken(env, user) {
  const payload = { sub: String(user._id), orgId: String(user.orgId) };
  // "never" omits the exp claim entirely → token is valid until the secret
  // changes or the user is disabled (role/status are re-checked per request).
  if (env.jwtExpiresIn === 'never') {
    return jwt.sign(payload, env.jwtSecret);
  }
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

function verifyToken(env, token) {
  try {
    return jwt.verify(token, env.jwtSecret);
  } catch {
    throw unauthorized('Invalid or expired token', 'INVALID_TOKEN');
  }
}

module.exports = { signToken, verifyToken };
