'use strict';

/** Strips sensitive fields before any user object leaves the API. */
function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
  };
}

module.exports = { publicUser };
