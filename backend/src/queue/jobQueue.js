'use strict';

const Job = require('../models/Job');

const DEFAULT_BASE_BACKOFF_MS = 5_000;
const DEFAULT_MAX_BACKOFF_MS = 300_000;

/** Appends a job to the queue. */
async function enqueue({ type, orgId, deviceId, payload, maxAttempts, runAt }) {
  return Job.create({
    type,
    orgId,
    deviceId,
    payload,
    maxAttempts,
    runAt: runAt || new Date(),
  });
}

/**
 * Atomically claims up to `limit` runnable jobs for this worker.
 *
 * Matches due pending jobs AND expired leases (a previous worker crashed
 * mid-flight). findOneAndUpdate is atomic per document, so concurrent
 * workers never claim the same job. Each claim increments attempts.
 */
async function claim({ limit = 1, leaseMs = 60_000, now = new Date() }) {
  const jobs = [];
  for (let i = 0; i < limit; i++) {
    const job = await Job.findOneAndUpdate(
      {
        $or: [
          { status: 'pending', runAt: { $lte: now } },
          { status: 'processing', leasedUntil: { $lte: now } },
        ],
      },
      {
        $set: { status: 'processing', leasedUntil: new Date(now.getTime() + leaseMs) },
        $inc: { attempts: 1 },
      },
      { sort: { runAt: 1 }, returnDocument: 'after' }
    );
    if (!job) break;

    // A crashed worker may have burned the final attempt; do not run it again.
    if (job.attempts > job.maxAttempts) {
      await Job.updateOne(
        { _id: job._id },
        { $set: { status: 'failed', lastError: 'max attempts exceeded', finishedAt: new Date(), leasedUntil: null } }
      );
      continue;
    }
    jobs.push(job);
  }
  return jobs;
}

/** Marks a claimed job done. */
async function complete(job) {
  await Job.updateOne(
    { _id: job._id, status: 'processing' },
    { $set: { status: 'done', finishedAt: new Date(), leasedUntil: null, lastError: null } }
  );
}

/**
 * Records a failed attempt: retries with exponential backoff while attempts
 * remain, otherwise settles as failed. Returns the resulting status.
 */
async function fail(job, error, { baseBackoffMs = DEFAULT_BASE_BACKOFF_MS, maxBackoffMs = DEFAULT_MAX_BACKOFF_MS } = {}) {
  const lastError = String((error && error.message) || error).slice(0, 500);

  if (job.attempts >= job.maxAttempts) {
    await Job.updateOne(
      { _id: job._id },
      { $set: { status: 'failed', lastError, finishedAt: new Date(), leasedUntil: null } }
    );
    return 'failed';
  }

  const backoffMs = Math.min(baseBackoffMs * 2 ** (job.attempts - 1), maxBackoffMs);
  await Job.updateOne(
    { _id: job._id },
    { $set: { status: 'pending', runAt: new Date(Date.now() + backoffMs), lastError, leasedUntil: null } }
  );
  return 'pending';
}

module.exports = { enqueue, claim, complete, fail, DEFAULT_BASE_BACKOFF_MS, DEFAULT_MAX_BACKOFF_MS };
