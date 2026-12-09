'use strict';

/**
 * Application error with an HTTP status and a stable machine-readable code.
 * Routes throw these; the central error handler serializes them.
 */
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const badRequest = (code, message, details) => new ApiError(400, code, message, details);
const unauthorized = (message = 'Authentication required', code = 'UNAUTHENTICATED') =>
  new ApiError(401, code, message);
const forbidden = (message = 'Insufficient permissions', code = 'FORBIDDEN') =>
  new ApiError(403, code, message);
const notFound = (message = 'Resource not found', code = 'NOT_FOUND') =>
  new ApiError(404, code, message);
const conflict = (message, code = 'CONFLICT', details) => new ApiError(409, code, message, details);
const payloadTooLarge = (message = 'Payload too large') =>
  new ApiError(413, 'PAYLOAD_TOO_LARGE', message);
const tooManyRequests = (message = 'Too many requests') =>
  new ApiError(429, 'RATE_LIMITED', message);
const serviceUnavailable = (message = 'Service temporarily unavailable', code = 'UNAVAILABLE') =>
  new ApiError(503, code, message);
const internal = (message = 'Internal server error', code = 'INTERNAL_ERROR') =>
  new ApiError(500, code, message);

/** Wraps an async route handler so rejections reach the error middleware. */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = {
  ApiError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  payloadTooLarge,
  tooManyRequests,
  serviceUnavailable,
  internal,
  asyncHandler,
};
