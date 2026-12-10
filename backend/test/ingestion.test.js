'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const {
  connectTestDb,
  dropTestDb,
  closeTestDbs,
  startApiServer,
  jsonFetch,
} = require('./helpers/testServer');
const { generateKeyPair, signedFetch } = require('./helpers/deviceClient');
const { Worker } = require('../src/worker/worker');
const { makeHandlers } = require('../src/worker/handlers');
const { enqueue } = require('../src/queue/jobQueue');
const Job = require('../src/models/Job');
const Metric = require('../src/models/Metric');
const ProcessEvent = require('../src/models/ProcessEvent');
const SystemProfile = require('../src/models/SystemProfile');

const DB = 'argus_test_ingest';
let s;
const env = require('./helpers/testServer').makeTestEnv();
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function quietWorker(handlers) {
  return new Worker({
    env,
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    handlers,
    pollMs: 60_000,
    leaseMs: 30_000,
    batchSize: 10,
  });
}

function metricItem(overrides = {}, dataOverrides = {}) {
  return {
    type: 'metrics',
    collectedAt: new Date().toISOString(),
    data: { cpuPct: 42.5, memUsedPct: 61, memUsedBytes: 1024, memTotalBytes: 2048, ...dataOverrides },
    ...overrides,
  };
}

function processItem(processes, overrides = {}) {
  return {
    type: 'processes',
    collectedAt: new Date().toISOString(),
    data: { count: processes.length, processes },
    ...overrides,
  };
}

function systemItem(overrides = {}) {
  return {
    type: 'system',
    collectedAt: new Date().toISOString(),
    data: { platform: 'win32', hostname: 'ws-1', cpuCount: 8 },
    ...overrides,
  };
}

/** Registers an org, enrolls a device and approves it. */
async function setupActiveDevice(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const reg = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} Org`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const adminToken = reg.body.token;

  const invite = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: adminToken });
  const keyPair = generateKeyPair();
  const enrolled = await jsonFetch(s.baseUrl, '/api/agent/enroll', {
    method: 'POST',
    body: {
      token: invite.body.token,
      publicKey: keyPair.publicKeyPem,
      name: `${prefix} device`,
      os: 'Windows 11',
      hostname: `${prefix}-ws`,
    },
  });
  assert.equal(enrolled.status, 201, JSON.stringify(enrolled.body));
  const deviceId = enrolled.body.deviceId;
  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/approve`, { method: 'POST', token: adminToken });

  return { adminToken, deviceId, keyPair, email };
}

async function sendTelemetry(deviceId, keyPair, items, agentTime = Date.now()) {
  return signedFetch(s.baseUrl, '/api/agent/telemetry', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: { agentTime, items },
  });
}

async function addRole(orgEmail, orgPassword, role) {
  // Register flow returns the admin; create a second user with `role`.
  const login = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: orgEmail, password: orgPassword },
  });
  const adminToken = login.body.token;
  const email = `${role}-${unique()}@example.com`;
  const created = await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token: adminToken,
    body: { name: role, email, password: 'strong-pass-1', role },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const roleLogin = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email, password: 'strong-pass-1' },
  });
  return { token: roleLogin.body.token, adminToken };
}

test.before(async () => {
  await connectTestDb(DB);
  await dropTestDb(DB);
  s = await startApiServer();
});

test.after(async () => {
  await s.close();
  await closeTestDbs();
});

test('valid telemetry batch is accepted with 202 and enqueued as a job', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('ing1');
  const items = [metricItem(), processItem([{ pid: 1, name: 'x', memBytes: 10 }]), systemItem()];

  const res = await sendTelemetry(deviceId, keyPair, items);
  assert.equal(res.status, 202, JSON.stringify(res.body));
  assert.equal(res.body.ok, true);
  assert.equal(res.body.accepted, 3);
  assert.ok(res.body.jobId);

  const job = await Job.findById(res.body.jobId).lean();
  assert.ok(job, 'job persisted');
  assert.equal(job.status, 'pending');
  assert.equal(job.type, 'ingest.batch');
  assert.equal(String(job.deviceId), deviceId);
  assert.equal(job.payload.items.length, 3);
});

test('orgId on stored data comes from the device, not the client', async () => {
  const { deviceId, keyPair, adminToken } = await setupActiveDevice('ing2');
  await sendTelemetry(deviceId, keyPair, [metricItem()]);

  const orgInfo = await jsonFetch(s.baseUrl, '/api/org', { token: adminToken });
  const expectedOrgId = orgInfo.body.org.id;

  const worker = quietWorker(makeHandlers({ env }));
  await worker.tickOnce();

  const metrics = await Metric.find({ deviceId: new mongoose.Types.ObjectId(deviceId) }).lean();
  assert.equal(metrics.length, 1);
  assert.equal(String(metrics[0].orgId), expectedOrgId, 'metric stamped with the owning org');
});

test('invalid telemetry envelopes are rejected with field errors', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('ing3');

  const cases = [
    { body: {}, expect: /items must be a non-empty array/ },
    { body: { items: [] }, expect: /items must be a non-empty array/ },
    { body: { items: [{ type: 'bogus', collectedAt: new Date().toISOString(), data: {} }] }, expect: /type must be one of/ },
    { body: { items: [{ type: 'metrics', collectedAt: 'not-a-date', data: {} }] }, expect: /ISO-8601/ },
    { body: { items: [{ type: 'metrics', collectedAt: new Date().toISOString(), data: [] }] }, expect: /data must be an object/ },
    { body: { agentTime: 'soon', items: [metricItem()] }, expect: /agentTime must be an integer/ },
    { body: { items: Array.from({ length: 101 }, () => metricItem()) }, expect: /at most 100/ },
  ];

  for (const c of cases) {
    const r = await signedFetch(s.baseUrl, '/api/agent/telemetry', {
      deviceId,
      privateKey: keyPair.privateKey,
      body: c.body,
    });
    assert.equal(r.status, 400, `expected 400 for ${JSON.stringify(c.body).slice(0, 60)}`);
    assert.equal(r.body.error.code, 'VALIDATION_ERROR');
    assert.ok(
      r.body.error.details.some((d) => c.expect.test(d)),
      `details ${JSON.stringify(r.body.error.details)} should match ${c.expect}`
    );
  }

  // Nothing was enqueued for any invalid case.
  const count = await Job.countDocuments({ deviceId: new mongoose.Types.ObjectId(deviceId) });
  assert.equal(count, 0);
});

test('telemetry without device signatures is rejected', async () => {
  const res = await fetch(`${s.baseUrl}/api/agent/telemetry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [metricItem()] }),
  });
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, 'MISSING_DEVICE_HEADERS');
});

test('pending devices cannot send telemetry', async () => {
  const email = `pending-${unique()}@example.com`;
  const reg = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: 'P Org', name: 'A', email, password: 'strong-pass-1' },
  });
  const invite = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: reg.body.token });
  const keyPair = generateKeyPair();
  const enrolled = await jsonFetch(s.baseUrl, '/api/agent/enroll', {
    method: 'POST',
    body: { token: invite.body.token, publicKey: keyPair.publicKeyPem, name: 'P dev', os: 'Windows 11' },
  });

  const res = await sendTelemetry(enrolled.body.deviceId, keyPair, [metricItem()]);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'DEVICE_PENDING');
});

test('worker persists metrics, processes and system profile with retention', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('ing4');
  const collectedAt = new Date('2026-12-10T12:00:00.000Z');
  await sendTelemetry(deviceId, keyPair, [
    metricItem({ collectedAt: collectedAt.toISOString() }),
    processItem(
      [
        { pid: 100, name: 'chrome.exe', memBytes: 500_000_000 },
        { pid: 200, name: 'node.exe', memBytes: 120_000_000 },
      ],
      { collectedAt: collectedAt.toISOString() }
    ),
    systemItem({ collectedAt: collectedAt.toISOString() }),
  ]);

  const worker = quietWorker(makeHandlers({ env }));
  const claimed = await worker.tickOnce();
  assert.equal(claimed, 1, 'one job claimed');
  assert.equal(worker.stats.done, 1);

  const devOid = new mongoose.Types.ObjectId(deviceId);

  const metric = await Metric.findOne({ deviceId: devOid }).lean();
  assert.ok(metric, 'metric stored');
  assert.equal(metric.cpuPct, 42.5);
  assert.equal(metric.memUsedPct, 61);
  assert.ok(Math.abs(metric.at.getTime() - collectedAt.getTime()) < 1);
  const metricTtlDays = (metric.expiresAt - metric.at) / 86_400_000;
  assert.equal(metricTtlDays, env.metricsRetentionDays, 'expiresAt follows retention env');

  const proc = await ProcessEvent.findOne({ deviceId: devOid }).lean();
  assert.ok(proc, 'process snapshot stored');
  assert.equal(proc.count, 2);
  assert.equal(proc.processes[0].name, 'chrome.exe');
  const procTtlDays = (proc.expiresAt - proc.at) / 86_400_000;
  assert.equal(procTtlDays, env.processEventRetentionDays);

  const sys = await SystemProfile.findOne({ deviceId: devOid }).lean();
  assert.ok(sys, 'system profile stored');
  assert.equal(sys.profile.hostname, 'ws-1');

  const job = await Job.findOne({ deviceId: devOid }).lean();
  assert.equal(job.status, 'done');
});

test('re-running the same batch is idempotent (no duplicate points)', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('ing5');
  const collectedAt = new Date('2026-12-10T13:00:00.000Z').toISOString();
  const items = [metricItem({ collectedAt }), systemItem({ collectedAt })];

  await sendTelemetry(deviceId, keyPair, items);
  await sendTelemetry(deviceId, keyPair, items); // duplicate delivery

  const worker = quietWorker(makeHandlers({ env }));
  await worker.tickOnce();
  await worker.tickOnce();

  const devOid = new mongoose.Types.ObjectId(deviceId);
  assert.equal(await Metric.countDocuments({ deviceId: devOid }), 1, 'one metric point');
  assert.equal(await SystemProfile.countDocuments({ deviceId: devOid }), 1, 'one profile');
});

test('large process batches fit the telemetry body limit', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('ing6');
  // ~500 processes ≈ well over the global 64kb limit, under the 512kb cap.
  const processes = Array.from({ length: 500 }, (_, i) => ({
    pid: 1000 + i,
    name: `process-with-a-fairly-long-name-${i}.exe`,
    memBytes: 50_000_000 + i,
  }));
  const res = await sendTelemetry(deviceId, keyPair, [processItem(processes)]);
  assert.equal(res.status, 202, JSON.stringify(res.body).slice(0, 200));
  assert.equal(res.body.accepted, 1);

  const worker = quietWorker(makeHandlers({ env }));
  await worker.tickOnce();
  const proc = await ProcessEvent.findOne({ deviceId: new mongoose.Types.ObjectId(deviceId) }).lean();
  assert.ok(proc);
  assert.equal(proc.processes.length, 500);
});

test('failing handlers retry with backoff, then settle failed', async () => {
  const { deviceId, keyPair } = await setupActiveDevice('ing7');
  await sendTelemetry(deviceId, keyPair, [metricItem()]);

  let attempts = 0;
  const failing = {
    'ingest.batch': async () => {
      attempts++;
      throw new Error('storage unavailable');
    },
  };
  const worker = quietWorker(failing);

  await worker.tickOnce();
  let job = await Job.findOne({ deviceId: new mongoose.Types.ObjectId(deviceId) }).lean();
  assert.equal(job.status, 'pending', 'retry scheduled');
  assert.equal(job.attempts, 1);
  assert.match(job.lastError, /storage unavailable/);
  assert.ok(job.runAt.getTime() > Date.now(), 'backoff in the future');

  // Force due and burn the remaining attempts.
  for (let i = 1; i < env.jobMaxAttempts; i++) {
    await Job.updateOne({ _id: job._id }, { $set: { runAt: new Date(Date.now() - 1) } });
    await worker.tickOnce();
    job = await Job.findById(job._id).lean();
  }
  assert.equal(job.status, 'failed');
  assert.equal(job.attempts, env.jobMaxAttempts);
  assert.equal(attempts, env.jobMaxAttempts);

  // Failed jobs are not claimed again.
  await Job.updateOne({ _id: job._id }, { $set: { runAt: new Date(Date.now() - 1) } });
  assert.equal(await worker.tickOnce(), 0);
});

test('metrics read API: range, limit, newest first, org isolation and roles', async () => {
  const orgA = await setupActiveDevice('ing8');
  const orgB = await setupActiveDevice('ing9');

  // Backfill 5 metric points directly, stamped with the real owning org.
  const devOid = new mongoose.Types.ObjectId(orgA.deviceId);
  const orgInfo = await jsonFetch(s.baseUrl, '/api/org', { token: orgA.adminToken });
  const orgOid = new mongoose.Types.ObjectId(orgInfo.body.org.id);
  const base = Date.parse('2026-12-10T00:00:00.000Z');
  for (let i = 0; i < 5; i++) {
    await Metric.create({
      orgId: orgOid,
      deviceId: devOid,
      at: new Date(base + i * 60_000),
      cpuPct: i * 10,
      memUsedPct: 50,
      memUsedBytes: 1,
      memTotalBytes: 2,
      expiresAt: new Date(base + i * 60_000 + 86_400_000),
    });
  }

  const all = await jsonFetch(s.baseUrl, `/api/devices/${orgA.deviceId}/metrics`, { token: orgA.adminToken });
  assert.equal(all.status, 200);
  assert.equal(all.body.points.length, 5);
  assert.ok(all.body.points[0].at >= all.body.points[4].at, 'newest first');

  const ranged = await jsonFetch(
    s.baseUrl,
    `/api/devices/${orgA.deviceId}/metrics?from=2026-12-10T00:01:00.000Z&to=2026-12-10T00:03:00.000Z`,
    { token: orgA.adminToken }
  );
  assert.equal(ranged.body.points.length, 3);

  const limited = await jsonFetch(s.baseUrl, `/api/devices/${orgA.deviceId}/metrics?limit=2`, {
    token: orgA.adminToken,
  });
  assert.equal(limited.body.points.length, 2);

  const badLimit = await jsonFetch(s.baseUrl, `/api/devices/${orgA.deviceId}/metrics?limit=0`, {
    token: orgA.adminToken,
  });
  assert.equal(badLimit.status, 400);

  const badDate = await jsonFetch(s.baseUrl, `/api/devices/${orgA.deviceId}/metrics?from=yesterday`, {
    token: orgA.adminToken,
  });
  assert.equal(badDate.status, 400);

  // Org B cannot read org A's metrics (device 404s under B's token).
  const cross = await jsonFetch(s.baseUrl, `/api/devices/${orgA.deviceId}/metrics`, { token: orgB.adminToken });
  assert.equal(cross.status, 404);

  // Unknown device id.
  const missing = await jsonFetch(s.baseUrl, `/api/devices/aaaaaaaaaaaaaaaaaaaaaaaa/metrics`, {
    token: orgA.adminToken,
  });
  assert.equal(missing.status, 404);
});

test('read APIs: viewer denied, analyst allowed; processes and system endpoints work', async () => {
  const org = await setupActiveDevice('ing10');
  const { token: viewerToken, adminToken } = await addRole(org.email, 'strong-pass-1', 'viewer');
  const { token: analystToken } = await addRole(org.email, 'strong-pass-1', 'analyst');

  // Seed data via a worker run.
  await sendTelemetry(org.deviceId, org.keyPair, [
    metricItem(),
    processItem([{ pid: 7, name: 'svchost.exe', memBytes: 1000 }]),
    systemItem(),
  ]);
  await quietWorker(makeHandlers({ env })).tickOnce();

  // Viewer cannot read telemetry…
  assert.equal((await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/metrics`, { token: viewerToken })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/processes`, { token: viewerToken })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/system`, { token: viewerToken })).status, 403);
  // …analyst can.
  assert.equal((await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/metrics`, { token: analystToken })).status, 200);
  assert.equal((await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/processes`, { token: analystToken })).status, 200);
  assert.equal((await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/system`, { token: analystToken })).status, 200);

  const procs = await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/processes`, { token: adminToken });
  assert.equal(procs.body.snapshots.length, 1);
  assert.equal(procs.body.snapshots[0].processes[0].name, 'svchost.exe');

  const sys = await jsonFetch(s.baseUrl, `/api/devices/${org.deviceId}/system`, { token: adminToken });
  assert.equal(sys.body.profile.platform, 'win32');

  const noProfile = await setupActiveDevice('ing11');
  const empty = await jsonFetch(s.baseUrl, `/api/devices/${noProfile.deviceId}/system`, { token: noProfile.adminToken });
  assert.equal(empty.status, 404);
  assert.match(empty.body.error.message, /not yet reported/);
});
