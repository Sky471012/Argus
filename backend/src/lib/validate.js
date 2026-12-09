'use strict';

const { badRequest } = require('./errors');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function rule(opts) {
  return { required: false, trim: true, ...opts };
}

/**
 * Small declarative validator. Returns a NEW object containing only the
 * fields declared in the schema (unknown input keys are dropped) so routes
 * never accidentally persist client-supplied extras.
 *
 * Usage: validate(req.body, schema)
 */
const rules = {
  string: (opts = {}) => rule({ kind: 'string', ...opts }),
  email: (opts = {}) => rule({ kind: 'string', format: 'email', lowercase: true, max: 254, ...opts }),
  integer: (opts = {}) => rule({ kind: 'integer', ...opts }),
  boolean: (opts = {}) => rule({ kind: 'boolean', ...opts }),
  oneOf: (values, opts = {}) => rule({ kind: 'string', oneOf: values, ...opts }),
};

function validate(data, schema) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw badRequest('VALIDATION_ERROR', 'Request body must be a JSON object');
  }

  const errors = [];
  const out = {};

  for (const [field, r] of Object.entries(schema)) {
    let value = data[field];

    const isEmpty =
      value === undefined ||
      value === null ||
      (r.kind === 'string' && typeof value === 'string' && value.trim() === '');

    if (isEmpty) {
      if (r.required) errors.push(`${field} is required`);
      else if (r.default !== undefined) out[field] = r.default;
      continue;
    }

    if (r.kind === 'string') {
      if (typeof value !== 'string') {
        errors.push(`${field} must be a string`);
        continue;
      }
      if (r.trim) value = value.trim();
      if (r.lowercase) value = value.toLowerCase();
      if (r.min !== undefined && value.length < r.min) {
        errors.push(`${field} must be at least ${r.min} characters`);
        continue;
      }
      if (r.max !== undefined && value.length > r.max) {
        errors.push(`${field} must be at most ${r.max} characters`);
        continue;
      }
      if (r.format === 'email' && !EMAIL_RE.test(value)) {
        errors.push(`${field} must be a valid email address`);
        continue;
      }
      if (r.oneOf && !r.oneOf.includes(value)) {
        errors.push(`${field} must be one of: ${r.oneOf.join(', ')}`);
        continue;
      }
    } else if (r.kind === 'integer') {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      if (!Number.isInteger(n)) {
        errors.push(`${field} must be an integer`);
        continue;
      }
      if (r.min !== undefined && n < r.min) {
        errors.push(`${field} must be at least ${r.min}`);
        continue;
      }
      if (r.max !== undefined && n > r.max) {
        errors.push(`${field} must be at most ${r.max}`);
        continue;
      }
      value = n;
    } else if (r.kind === 'boolean') {
      if (typeof value !== 'boolean') {
        errors.push(`${field} must be a boolean`);
        continue;
      }
    }

    out[field] = value;
  }

  if (errors.length) throw badRequest('VALIDATION_ERROR', 'Validation failed', errors);
  return out;
}

module.exports = { validate, rules };
