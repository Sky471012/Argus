'use strict';

const path = require('path');
const os = require('os');
const { collectSystem } = require('./collectors/system');
const { collectMetrics } = require('./collectors/metrics');
const { collectProcesses } = require('./collectors/processes');
const { QueueStore } = require('./queue/store');
const { Client, TransportError } = require('./transport/client');

/**
 * The agent runtime: keeps a signed heartbeat flowing, samples metrics and
 * process lists on an interval into a durable queue, and flushes batches to
 * the backend. Any network failure keeps queued items for the next attempt.
 */
class Agent {
  constructor({ config, identity, logger = console, client, queue }) {
    this.config = config;
    this.identity = identity;
    this.log = logger;
    this.client =
      client ||
      new Client({ baseUrl: identity.serverUrl || config.serverUrl });
    this.queue =
      queue ||
      new QueueStore({
        filePath: path.join(config.dataDir, 'queue.json'),
        max: config.queueMax,
      });
    this.timers = [];
    this.running = false;
    this._flushing = false;
    this._collecting = false;
    this.stats = { heartbeats: 0, collections: 0, flushes: 0, flushFailures: 0 };
    this._logAt = (level, msg) => {
      const fn = this.log[level];
      if (typeof fn === 'function') fn.call(this.log, msg);
      else if (level === 'warn' || level === 'error') console.error(msg);
      else console.log(msg);
    };
  }

  start() {
    if (this.running) return;
    this.running = true;

    // Immediate first pass so a fresh run has data without waiting a cycle.
    this._runSafely(() => this.heartbeat(), 'heartbeat');
    this._runSafely(() => this.collect(), 'collect');
    this._runSafely(() => this.flush(), 'flush');

    this.timers.push(setInterval(() => this._runSafely(() => this.heartbeat(), 'heartbeat'), this.config.heartbeatMs));
    this.timers.push(setInterval(() => this._runSafely(() => this.collect(), 'collect'), this.config.metricsMs));
    this.timers.push(setInterval(() => this._runSafely(() => this.flush(), 'flush'), this.config.flushMs));

    this._logAt('info', `agent started (heartbeat=${this.config.heartbeatMs}ms metrics=${this.config.metricsMs}ms flush=${this.config.flushMs}ms)`);
  }

  stop() {
    this.running = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  async _runSafely(fn, label) {
    try {
      await fn();
    } catch (err) {
      this._logAt('warn', `${label} failed: ${err.message}`);
    }
  }

  async heartbeat() {
    const res = await this.client.heartbeat(this.identity);
    this.stats.heartbeats++;
    return res;
  }

  /**
   * One collection cycle: metrics (cpu/mem sample) + process snapshot.
   * The static system profile is attached once per batch for context.
   */
  async collect() {
    if (this._collecting) return;
    this._collecting = true;
    try {
      const collectedAt = new Date().toISOString();
      const [metrics, processes] = await Promise.all([
        collectMetrics({ sampleMs: this.config.sampleMs }),
        collectProcesses(),
      ]);
      const system = collectSystem();

      this.queue.enqueue({ type: 'metrics', collectedAt, data: metrics });
      this.queue.enqueue({ type: 'processes', collectedAt, data: { count: processes.length, processes } });
      this.queue.enqueue({ type: 'system', collectedAt, data: system });
      this.stats.collections++;
      return { metrics, processes: processes.length, queued: this.queue.size };
    } finally {
      this._collecting = false;
    }
  }

  /** Sends up to flushBatch queued items; only acknowledged on HTTP 2xx. */
  async flush() {
    if (this._flushing) return;
    this._flushing = true;
    try {
      const batch = this.queue.peek(this.config.flushBatch);
      if (batch.length === 0) return { sent: 0 };
      try {
        await this.client.sendTelemetry(this.identity, batch);
        this.queue.ack(batch.length);
        this.stats.flushes++;
        return { sent: batch.length };
      } catch (err) {
        this.stats.flushFailures++;
        // Keep items at the head for the next attempt. 404 means the
        // ingestion endpoint is not deployed yet — log once, not every tick.
        if (err instanceof TransportError && err.status === 404 && !this._logged404) {
          this._logged404 = true;
          this._logAt('warn', 'telemetry endpoint unavailable (404) — queueing until it appears');
        }
        throw err;
      }
    } finally {
      this._flushing = false;
    }
  }
}

/** Describes the OS the way the enroll endpoint stores it. */
function describeOs() {
  return `${os.type()} ${os.release()}`;
}

module.exports = { Agent, describeOs };
