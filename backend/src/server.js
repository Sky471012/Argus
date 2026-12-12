'use strict';

const http = require('http');
const { loadEnv } = require('./config/env');
const { connect, disconnect, isConnected } = require('./config/db');
const { createLogger } = require('./lib/logger');
const { createApp } = require('./app');

const SHUTDOWN_TIMEOUT_MS = 15000;

async function main() {
  const env = loadEnv();
  const logger = createLogger({
    level: env.logLevel,
    pretty: !env.isProduction,
  }).child({ mod: 'server' });

  logger.info('starting argus backend', { nodeEnv: env.nodeEnv, port: env.port });

  // Fail fast if the database is unreachable after bounded retries.
  await connect(env.mongoUri);
  logger.info('database ready');

  // Wait for unique/TTL indexes: nonce replay protection and single-use
  // enrollment tokens depend on them being in place.
  const { ensureIndexes } = require('./config/indexes');
  await ensureIndexes();
  logger.info('indexes ready');

  const db = require('./config/db');
  const app = createApp({ env, logger, db });
  const server = http.createServer(app);

  // Socket.IO for live dashboard updates; events fan out per-org rooms.
  const { attachSocket } = require('./realtime/socket');
  const realtime = attachSocket(server, { env, logger: logger.child({ mod: 'socket' }) });
  logger.info('socket.io attached');

  // In-process job worker: drains ingestion jobs into metrics storage.
  const { Worker } = require('./worker/worker');
  const { makeHandlers } = require('./worker/handlers');
  const { Evaluator } = require('./detection/evaluator');
  const { createInvestigator } = require('./detection/investigator');
  const investigator = createInvestigator({ env, logger: logger.child({ mod: 'ai' }) });
  const evaluator = new Evaluator({ logger: logger.child({ mod: 'detect' }), investigator });
  const worker = new Worker({
    env,
    logger: logger.child({ mod: 'worker' }),
    handlers: makeHandlers({ env, evaluator, logger: logger.child({ mod: 'detect' }) }),
  });
  worker.start();
  logger.info('job worker started', { pollMs: env.workerPollMs });

  // Detection: periodic offline scan; per-sample rules run inside ingest.
  evaluator.startOfflineWatch(15_000);
  logger.info('detection evaluator started', { offlineScanMs: 15_000 });

  // Bound request/header times so slow or stuck clients cannot pin sockets.
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 65000;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.port, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  logger.info('http server listening', { port: server.address().port });

  let shuttingDown = false;
  async function shutdown(reason, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutting down', { reason });

    // Stop claiming new jobs first; in-flight ticks finish on their own.
    worker.stop();
    evaluator.stopOfflineWatch();

    const force = setTimeout(() => {
      logger.error('shutdown timed out, forcing exit');
      process.exit(exitCode || 1);
    }, SHUTDOWN_TIMEOUT_MS);
    if (force.unref) force.unref();

    try {
      // io.close() disconnects live sockets and closes the HTTP server.
      await realtime.close();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      logger.info('http server closed');
    } catch (err) {
      logger.error('error closing http server', { err });
      exitCode = exitCode || 1;
    }

    try {
      await disconnect();
      logger.info('database connection closed');
    } catch (err) {
      logger.error('error closing database connection', { err });
      exitCode = exitCode || 1;
    }

    clearTimeout(force);
    process.exit(exitCode);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('uncaughtException', (err) => {
    logger.error('uncaught exception', { err });
    shutdown('uncaughtException', 1);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled rejection', { err: reason });
    shutdown('unhandledRejection', 1);
  });

  return { server, shutdown, isConnected };
}

if (require.main === module) {
  main().catch((err) => {
    // Configuration/startup failures are fatal and must be visible.
    // eslint-disable-next-line no-console
    console.error('[fatal] backend failed to start:', err.message);
    process.exit(1);
  });
}

module.exports = { main };
