'use strict';

const mongoose = require('mongoose');
const logger = require('../lib/logger').createLogger({ level: 'info' }).child({ mod: 'db' });

let listenersAttached = false;
let backoffTimer = null;

function attachListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  mongoose.connection.on('connected', () => logger.info('mongodb connected', { db: mongoose.connection.name }));
  mongoose.connection.on('disconnected', () => logger.warn('mongodb disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('mongodb reconnected'));
  mongoose.connection.on('error', (err) => logger.error('mongodb connection error', { err }));
}

function sleep(ms) {
  return new Promise((resolve) => {
    // Deliberately not unref'd: the backoff timer must keep the process alive
    // so retries are not silently abandoned if nothing else holds the loop.
    backoffTimer = setTimeout(resolve, ms);
  });
}

/**
 * Connects with exponential backoff + jitter so a temporarily unreachable
 * Atlas cluster does not crash-loop the process.
 */
async function connect(uri, { retries = 8, baseDelayMs = 1000, timeoutMs = 10000 } = {}) {
  attachListeners();
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: timeoutMs,
        connectTimeoutMS: timeoutMs,
        socketTimeoutMS: timeoutMs * 2,
        // Keep pool small for a single-node backend; Atlas free tier is modest.
        maxPoolSize: 10,
        minPoolSize: 0,
      });
      return mongoose;
    } catch (err) {
      lastErr = err;
      if (attempt === retries) break;
      const delay = Math.min(baseDelayMs * 2 ** (attempt - 1), 15000);
      const jittered = delay * (0.5 + Math.random() * 0.5);
      logger.warn('mongodb connect failed, retrying', { attempt, retries, delayMs: Math.round(jittered) });
      await sleep(jittered);
    }
  }
  throw lastErr || new Error('mongodb connection failed');
}

async function disconnect() {
  if (backoffTimer) clearTimeout(backoffTimer);
  await mongoose.disconnect();
}

function isConnected() {
  return mongoose.connection.readyState === 1;
}

module.exports = { connect, disconnect, isConnected, mongoose };
