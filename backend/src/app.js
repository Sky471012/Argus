'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { ApiError, notFound, payloadTooLarge } = require('./lib/errors');
const { makeLimiter } = require('./middleware/rateLimit');
const { createAuthRouter } = require('./routes/auth');
const { createOrgRouter } = require('./routes/org');
const { createUserRouter } = require('./routes/users');
const { createAuditRouter } = require('./routes/audit');
const { createEnrollmentRouter } = require('./routes/enrollments');
const { createAgentRouter } = require('./routes/agent');
const { createDeviceRouter } = require('./routes/devices');
const { createRuleRouter } = require('./routes/rules');
const { createAlertRouter } = require('./routes/alerts');

function requestLogger(logger) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const meta = {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
      };
      if (res.statusCode >= 500) logger.error('request failed', meta);
      else if (res.statusCode >= 400) logger.warn('request rejected', meta);
      else logger.debug('request', meta);
    });
    next();
  };
}

function corsOptions(env) {
  const allowed = new Set(env.corsOrigins);
  return {
    origin(origin, cb) {
      // Non-browser clients (agent, curl) send no Origin header.
      if (!origin) return cb(null, true);
      if (allowed.has(origin)) return cb(null, true);
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Signature', 'X-Device-Timestamp', 'X-Device-Nonce', 'X-Device-Id'],
    maxAge: 600,
  };
}

function healthHandler(db) {
  return (req, res) => {
    const up = db.isConnected();
    const body = {
      status: up ? 'ok' : 'degraded',
      db: up ? 'connected' : 'disconnected',
      uptimeSec: Math.round(process.uptime()),
      version: require('../package.json').version,
      time: new Date().toISOString(),
    };
    res.status(up ? 200 : 503).json(body);
  };
}

/**
 * Builds the Express application. Route modules are mounted here so the
 * middleware order stays explicit and testable.
 */
function createApp({ env, logger, db }) {
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxy) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors(corsOptions(env)));
  // verify keeps the raw bytes so device signatures can be checked over
  // exactly what was transmitted (JSON parsing would otherwise re-serialize).
  const captureRaw = (req, res, buf) => {
    req.rawBody = buf;
  };
  // Telemetry batches carry a full process list — allow a larger body just
  // for that path. Mounted before the global parser so it wins; body-parser
  // skips anything already parsed.
  app.use('/api/agent/telemetry', express.json({ limit: '512kb', verify: captureRaw }));
  app.use(
    express.json({
      limit: '64kb',
      verify: captureRaw,
    })
  );
  app.use(requestLogger(logger));

  app.get('/api/health', healthHandler(db));

  // Catch-all budget for every API route (auth/enroll/ingest have their own
  // stricter limiters mounted below and count against both).
  app.use(
    '/api',
    makeLimiter({ windowMs: env.rateLimitWindowMs, max: env.rateLimitApiMax, name: 'api' })
  );

  app.use('/api/auth', createAuthRouter({ env, logger }));
  app.use('/api/org', createOrgRouter({ env, logger }));
  app.use('/api/users', createUserRouter({ env, logger }));
  app.use('/api/audit-logs', createAuditRouter({ env, logger }));
  app.use('/api/enrollments', createEnrollmentRouter({ env, logger }));
  app.use('/api/agent', createAgentRouter({ env, logger }));
  app.use('/api/devices', createDeviceRouter({ env, logger }));
  app.use('/api/rules', createRuleRouter({ env, logger }));
  app.use('/api/alerts', createAlertRouter({ env, logger }));

  app.use((req, res, next) => next(notFound(`No route for ${req.method} ${req.path}`)));

  // Central error handler: everything thrown/rejected lands here.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      err = payloadTooLarge('Malformed JSON body');
      err.status = 400;
      err.code = 'INVALID_JSON';
    } else if (err.type === 'entity.too.large') {
      err = payloadTooLarge();
    }

    if (err instanceof ApiError) {
      if (err.status >= 500) logger.error('request error', { code: err.code, message: err.message, path: req.path });
      else logger.warn('client error', { code: err.code, message: err.message, path: req.path });
      const body = { error: { code: err.code, message: err.message } };
      if (err.details !== undefined) body.error.details = err.details;
      return res.status(err.status).json(body);
    }

    logger.error('unhandled error', { err, path: req.path });
    return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
  });

  return app;
}

module.exports = { createApp };
