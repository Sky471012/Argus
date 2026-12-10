'use strict';

const { claim, complete, fail } = require('../queue/jobQueue');

/**
 * Polls the MongoDB job queue and runs handlers. Uses a setTimeout chain
 * (never overlapping ticks) so a slow batch delays the next poll instead of
 * stacking concurrent runs. stop() prevents further scheduling and lets the
 * in-flight tick finish.
 */
class Worker {
  constructor({ env, logger, handlers, pollMs, leaseMs, batchSize }) {
    this.env = env;
    this.log = logger;
    this.handlers = handlers;
    this.pollMs = pollMs ?? env.workerPollMs;
    this.leaseMs = leaseMs ?? env.workerLeaseSec * 1000;
    this.batchSize = batchSize ?? env.workerBatchSize;
    this.running = false;
    this._timer = null;
    this._busy = false;
    this.stats = { claimed: 0, done: 0, failed: 0, retried: 0, handlerErrors: 0 };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._schedule(0);
  }

  stop() {
    this.running = false;
    if (this._timer) clearTimeout(this._timer);
    this._timer = null;
  }

  _schedule(delayMs) {
    if (!this.running) return;
    this._timer = setTimeout(() => this._tick(), delayMs);
    if (this._timer.unref) this._timer.unref();
  }

  async _tick() {
    if (!this.running || this._busy) return;
    this._busy = true;
    try {
      const jobs = await claim({ limit: this.batchSize, leaseMs: this.leaseMs });
      this.stats.claimed += jobs.length;
      for (const job of jobs) {
        if (!this.running) break;
        await this._run(job);
      }
    } catch (err) {
      this.log.error('worker tick failed', { err });
    } finally {
      this._busy = false;
      this._schedule(this.pollMs);
    }
  }

  async _run(job) {
    const handler = this.handlers[job.type];
    if (!handler) {
      await fail(job, new Error(`no handler registered for job type "${job.type}"`));
      this.stats.failed++;
      this.log.warn('job failed', { type: job.type, reason: 'no handler' });
      return;
    }

    try {
      await handler(job, { env: this.env });
      await complete(job);
      this.stats.done++;
      this.log.debug('job done', { type: job.type, id: String(job._id) });
    } catch (err) {
      const outcome = await fail(job, err);
      if (outcome === 'failed') {
        this.stats.failed++;
        this.log.error('job exhausted retries', { type: job.type, id: String(job._id), err });
      } else {
        this.stats.retried++;
        this.log.warn('job retry scheduled', { type: job.type, id: String(job._id), attempts: job.attempts, err: err.message });
      }
      this.stats.handlerErrors++;
    }
  }

  /** Runs a single poll cycle immediately — used by tests. */
  async tickOnce() {
    return this._tickOnce();
  }

  async _tickOnce() {
    const jobs = await claim({ limit: this.batchSize, leaseMs: this.leaseMs });
    this.stats.claimed += jobs.length;
    for (const job of jobs) await this._run(job);
    return jobs.length;
  }
}

module.exports = { Worker };
