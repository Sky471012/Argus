'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const {
  connectTestDb,
  dropTestDb,
  closeTestDbs,
} = require('./helpers/testServer');
const { enqueue, claim, complete, fail } = require('../src/queue/jobQueue');
const Job = require('../src/models/Job');

const DB = 'argus_test_jobs';

async function seedJobs(n, overrides = {}) {
  const orgId = new mongoose.Types.ObjectId();
  const deviceId = new mongoose.Types.ObjectId();
  const jobs = [];
  for (let i = 0; i < n; i++) {
    jobs.push(
      await enqueue({
        type: 'ingest.batch',
        orgId,
        deviceId,
        payload: { items: [{ seq: i }] },
        maxAttempts: 3,
        ...overrides,
      })
    );
  }
  return jobs;
}

test.before(async () => {
  await connectTestDb(DB);
  await dropTestDb(DB);
});

test.after(async () => {
  await closeTestDbs();
});

test.beforeEach(async () => {
  await Job.deleteMany({});
});

test('enqueue creates a pending job with attempts zeroed', async () => {
  const [job] = await seedJobs(1);
  assert.equal(job.status, 'pending');
  assert.equal(job.attempts, 0);
  assert.equal(job.maxAttempts, 3);
  assert.ok(job.runAt instanceof Date);
});

test('claim returns due jobs, sets lease and increments attempts', async () => {
  await seedJobs(2);
  const claimed = await claim({ limit: 10, leaseMs: 30_000 });
  assert.equal(claimed.length, 2);
  for (const job of claimed) {
    assert.equal(job.status, 'processing');
    assert.equal(job.attempts, 1);
    assert.ok(job.leasedUntil.getTime() > Date.now(), 'lease is in the future');
  }
});

test('claim skips jobs scheduled in the future', async () => {
  await seedJobs(1, { runAt: new Date(Date.now() + 60_000) });
  const claimed = await claim({ limit: 10, leaseMs: 30_000 });
  assert.equal(claimed.length, 0);
});

test('claim respects the batch limit', async () => {
  await seedJobs(5);
  const claimed = await claim({ limit: 2, leaseMs: 30_000 });
  assert.equal(claimed.length, 2);
});

test('two concurrent claims never receive the same job', async () => {
  await seedJobs(4);
  const [a, b] = await Promise.all([
    claim({ limit: 10, leaseMs: 30_000 }),
    claim({ limit: 10, leaseMs: 30_000 }),
  ]);
  const idsA = new Set(a.map((j) => String(j._id)));
  const idsB = new Set(b.map((j) => String(j._id)));
  assert.equal(a.length + b.length, 4, 'all jobs claimed');
  for (const id of idsA) assert.ok(!idsB.has(id), `job ${id} claimed twice`);
});

test('an active lease prevents other workers from claiming', async () => {
  await seedJobs(1);
  const [first] = await claim({ limit: 1, leaseMs: 60_000 });
  assert.ok(first);
  const again = await claim({ limit: 10, leaseMs: 60_000 });
  assert.equal(again.length, 0, 'fresh lease is not stealable');
});

test('an expired lease is reclaimed by the next claim', async () => {
  const [job] = await seedJobs(1);
  await Job.updateOne(
    { _id: job._id },
    { $set: { status: 'processing', leasedUntil: new Date(Date.now() - 1000), attempts: 1 } }
  );
  const reclaimed = await claim({ limit: 10, leaseMs: 30_000 });
  assert.equal(reclaimed.length, 1);
  assert.equal(reclaimed[0].attempts, 2, 'reclaim counts as another attempt');
});

test('complete marks the job done and releases the lease', async () => {
  await seedJobs(1);
  const [job] = await claim({ limit: 1, leaseMs: 30_000 });
  await complete(job);
  const stored = await Job.findById(job._id).lean();
  assert.equal(stored.status, 'done');
  assert.equal(stored.leasedUntil, null);
  assert.ok(stored.finishedAt);
  // done jobs are never claimable again
  assert.equal((await claim({ limit: 10 })).length, 0);
});

test('fail schedules a retry with exponential backoff', async () => {
  await seedJobs(1);
  const [job] = await claim({ limit: 1, leaseMs: 30_000 });

  const outcome = await fail(job, new Error('boom'), { baseBackoffMs: 1000, maxBackoffMs: 60_000 });
  assert.equal(outcome, 'pending');

  const stored = await Job.findById(job._id).lean();
  assert.equal(stored.status, 'pending');
  assert.equal(stored.attempts, 1, 'attempts already counted at claim time');
  assert.match(stored.lastError, /boom/);
  const delay = stored.runAt.getTime() - Date.now();
  assert.ok(delay > 500 && delay <= 1500, `first backoff ≈1s, got ${delay}ms`);

  // Second failure backs off twice as far.
  const [retry] = await claim({ limit: 1, leaseMs: 30_000, now: stored.runAt });
  assert.ok(retry, 'claimable once runAt passes');
  await fail(retry, new Error('boom2'), { baseBackoffMs: 1000, maxBackoffMs: 60_000 });
  const second = await Job.findById(job._id).lean();
  const delay2 = second.runAt.getTime() - Date.now();
  assert.ok(delay2 > 1500 && delay2 <= 2500, `second backoff ≈2s, got ${delay2}ms`);
});

test('fail settles as failed once maxAttempts is reached', async () => {
  await seedJobs(1, { maxAttempts: 2 });
  const [job] = await claim({ limit: 1, leaseMs: 30_000 });
  assert.equal(await fail(job, new Error('first')), 'pending');

  const [retry] = await claim({ limit: 1, leaseMs: 30_000, now: new Date(Date.now() + 10_000) });
  assert.ok(retry);
  assert.equal(retry.attempts, 2);
  assert.equal(await fail(retry, new Error('second')), 'failed');

  const stored = await Job.findById(job._id).lean();
  assert.equal(stored.status, 'failed');
  assert.match(stored.lastError, /second/);
  assert.ok(stored.finishedAt);
  assert.equal((await claim({ limit: 10 })).length, 0, 'failed jobs are not retried');
});

test('claim marks over-attempted crashed jobs failed instead of re-running them', async () => {
  const [job] = await seedJobs(1, { maxAttempts: 1 });
  // Simulate a crash that burned the only attempt without settling the job.
  await Job.updateOne(
    { _id: job._id },
    { $set: { status: 'processing', leasedUntil: new Date(Date.now() - 1000), attempts: 1 } }
  );
  const claimed = await claim({ limit: 10, leaseMs: 30_000 });
  assert.equal(claimed.length, 0, 'over-attempted job is not handed out');
  const stored = await Job.findById(job._id).lean();
  assert.equal(stored.status, 'failed');
  assert.match(stored.lastError, /max attempts/);
});

test('queue indexes support the claim and TTL queries', async () => {
  await seedJobs(1);
  const indexes = await Job.collection.indexes();
  const names = indexes.map((i) => i.key).map((k) => Object.keys(k).join('_'));
  assert.ok(names.some((n) => n === 'status_runAt'), 'poll index');
  assert.ok(names.some((n) => n === 'status_leasedUntil'), 'reclaim index');
});
