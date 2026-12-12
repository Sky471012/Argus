'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  connectTestDb,
  dropTestDb,
  closeTestDbs,
  startApiServer,
  jsonFetch,
} = require('./helpers/testServer');
const { generateKeyPair, signedFetch } = require('./helpers/deviceClient');
const { Evaluator } = require('../src/detection/evaluator');
const { Worker } = require('../src/worker/worker');
const { makeHandlers } = require('../src/worker/handlers');
const { enqueue } = require('../src/queue/jobQueue');
const { subscribe } = require('../src/realtime/bus');
const Alert = require('../src/models/Alert');
const Device = require('../src/models/Device');
const { io: ioClient } = require('socket.io-client');

const DB = 'argus_test_detect';
let s;
const env = require('./helpers/testServer').makeTestEnv();
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function quietLogger() {
  return { error() {}, warn() {}, debug() {}, info() {} };
}

function newEvaluator() {
  return new Evaluator({ logger: quietLogger() });
}

async function register(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} ${unique()}`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

/** Registers an org, enrolls a device and approves it. */
async function setupActiveDevice(prefix) {
  const { token: adminToken, user, org } = await register(prefix);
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
  const approved = await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/approve`, {
    method: 'POST',
    token: adminToken,
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  return { adminToken, deviceId, keyPair, orgId: String(org.id), userId: user.id };
}

function metricPoint(cpuPct, memUsedPct = 40) {
  return { at: new Date().toISOString(), cpuPct, memUsedPct };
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

test('threshold rule fires after N consecutive samples and dedupes repeats', async () => {
  const { adminToken, deviceId, orgId } = await setupActiveDevice('thr');
  const created = await jsonFetch(s.baseUrl, '/api/rules', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'My CPU rule',
      type: 'threshold',
      severity: 'high',
      config: { metric: 'cpuPct', threshold: 85, forSamples: 3 },
    },
  });
  assert.equal(created.status, 201);
  const ev = newEvaluator();

  // Two samples over threshold: not sustained yet.
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(95)] });
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(97)] });
  assert.equal(await Alert.countDocuments({ ruleId: created.body.rule.id }), 0);

  // Third consecutive sample → alert.
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(99)] });
  let alerts = await Alert.find({ ruleId: created.body.rule.id }).lean();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].status, 'open');
  assert.equal(alerts[0].count, 1);
  assert.equal(alerts[0].evidence.value, 99);

  // Fourth sample: bump the same alert, no duplicate.
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(98)] });
  alerts = await Alert.find({ ruleId: created.body.rule.id }).lean();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].count, 2);
});

test('threshold streak resets when a sample dips below the limit', async () => {
  const { adminToken, deviceId, orgId } = await setupActiveDevice('reset');
  const created = await jsonFetch(s.baseUrl, '/api/rules', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Reset rule',
      type: 'threshold',
      severity: 'medium',
      config: { metric: 'cpuPct', threshold: 80, forSamples: 3 },
    },
  });
  const ev = newEvaluator();

  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(90)] });
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(91)] });
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(92)] }); // fires
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(10)] }); // dip → reset
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(93)] }); // streak 1
  await ev.evaluateMetrics({ orgId, deviceId, points: [metricPoint(94)] }); // streak 2

  const alerts = await Alert.find({ ruleId: created.body.rule.id }).lean();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].count, 1); // no bump — streak never reached 3 again
});

test('process_match rule fires on suspicious process and bumps on repeats', async () => {
  const { deviceId, orgId } = await setupActiveDevice('proc');
  const ev = newEvaluator();

  await ev.evaluateProcesses({
    orgId,
    deviceId,
    processes: [
      { pid: 100, name: 'chrome.exe', memBytes: 1000 },
      { pid: 200, name: 'Mimikatz.EXE', memBytes: 2000 },
    ],
  });

  let alerts = await Alert.find({ orgId, type: 'process_match' }).lean();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].ruleName, 'Suspicious process'); // seeded default
  assert.equal(alerts[0].status, 'open');
  assert.equal(alerts[0].evidence.matched.length, 1);
  assert.equal(alerts[0].evidence.matched[0].pid, 200);

  await ev.evaluateProcesses({
    orgId,
    deviceId,
    processes: [{ pid: 300, name: 'mimikatz.exe', memBytes: 500 }],
  });
  alerts = await Alert.find({ orgId, type: 'process_match' }).lean();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].count, 2);
});

test('offline rule fires for a silent device and closes on heartbeat', async () => {
  const { adminToken, deviceId, keyPair, orgId } = await setupActiveDevice('off');
  const created = await jsonFetch(s.baseUrl, '/api/rules', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Quick offline', type: 'device_offline', severity: 'medium', config: { minutes: 1 } },
  });
  assert.equal(created.status, 201);

  // Device last checked in 2 minutes ago.
  await Device.updateOne({ _id: deviceId }, { $set: { lastSeenAt: new Date(Date.now() - 120_000) } });

  const ev = newEvaluator();
  await ev.checkOffline();

  let alerts = await Alert.find({ ruleId: created.body.rule.id }).lean();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].status, 'open');

  // Repeated scan does not duplicate.
  await ev.checkOffline();
  alerts = await Alert.find({ ruleId: created.body.rule.id }).lean();
  assert.equal(alerts.length, 1);

  // Heartbeat auto-resolves it.
  const hb = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: { agentTime: Date.now() },
  });
  assert.equal(hb.status, 200, JSON.stringify(hb.body));
  alerts = await Alert.find({ ruleId: created.body.rule.id }).lean();
  assert.equal(alerts[0].status, 'resolved');
  assert.equal(alerts[0].resolvedReason, 'device back online');
});

test('alert lifecycle API: list filters, counts, transitions and invalid moves', async () => {
  const { adminToken, deviceId, orgId } = await setupActiveDevice('life');
  const ev = newEvaluator();
  await ev.evaluateProcesses({
    orgId,
    deviceId,
    processes: [{ pid: 1, name: 'nc.exe', memBytes: 10 }],
  });

  const list = await jsonFetch(s.baseUrl, '/api/alerts?status=open', { token: adminToken });
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 1);
  assert.ok(list.body.counts.open >= 1);
  assert.equal(list.body.items[0].severity, 'high');
  const id = list.body.items[0].id;

  // Filters that must not match return nothing.
  const wrong = await jsonFetch(s.baseUrl, '/api/alerts?severity=low', { token: adminToken });
  assert.ok(!wrong.body.items.some((a) => a.id === id));

  // open → acknowledged → resolved.
  const ack = await jsonFetch(s.baseUrl, `/api/alerts/${id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'acknowledged' },
  });
  assert.equal(ack.status, 200, JSON.stringify(ack.body));
  assert.equal(ack.body.alert.status, 'acknowledged');
  assert.ok(ack.body.alert.acknowledgedAt);

  const res = await jsonFetch(s.baseUrl, `/api/alerts/${id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'resolved', note: 'false positive' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.alert.status, 'resolved');
  assert.equal(res.body.alert.resolvedReason, 'false positive');

  // resolved is terminal.
  const back = await jsonFetch(s.baseUrl, `/api/alerts/${id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'acknowledged' },
  });
  assert.equal(back.status, 409);

  // Unknown status value → 400.
  const bad = await jsonFetch(s.baseUrl, `/api/alerts/${id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'dismissed' },
  });
  assert.equal(bad.status, 400);
});

test('alerts are org-isolated and RBAC-enforced', async () => {
  const a = await setupActiveDevice('isoA');
  const b = await register('isoB');
  const ev = newEvaluator();
  await ev.evaluateProcesses({
    orgId: a.orgId,
    deviceId: a.deviceId,
    processes: [{ pid: 9, name: 'pwdump.exe', memBytes: 1 }],
  });

  const myAlert = await Alert.findOne({ orgId: a.orgId }).lean();
  assert.ok(myAlert, 'alert should exist for org A');

  // Org B cannot see or touch it.
  assert.equal((await jsonFetch(s.baseUrl, `/api/alerts/${myAlert._id}`, { token: b.token })).status, 404);
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/alerts/${myAlert._id}`, { method: 'PATCH', token: b.token, body: { status: 'resolved' } })).status,
    404
  );
  const listB = await jsonFetch(s.baseUrl, '/api/alerts', { token: b.token });
  assert.ok(!listB.body.items.some((x) => x.id === String(myAlert._id)));

  // Viewer role cannot read alerts at all.
  const created = await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token: a.adminToken,
    body: { name: 'v', email: `v-${unique()}@example.com`, password: 'strong-pass-1', role: 'viewer' },
  });
  assert.equal(created.status, 201);
  const login = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: created.body.user.email, password: 'strong-pass-1' },
  });
  assert.equal((await jsonFetch(s.baseUrl, '/api/alerts', { token: login.body.token })).status, 403);
});

test('ingesting a suspicious process end-to-end produces an alert', async () => {
  const { adminToken, deviceId, keyPair } = await setupActiveDevice('e2e');

  const items = [
    {
      type: 'processes',
      collectedAt: new Date().toISOString(),
      data: {
        count: 2,
        processes: [
          { pid: 1, name: 'explorer.exe', memBytes: 100 },
          { pid: 2, name: 'mimikatz.exe', memBytes: 200 },
        ],
      },
    },
  ];
  const sent = await signedFetch(s.baseUrl, '/api/agent/telemetry', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: { agentTime: Date.now(), items },
  });
  assert.equal(sent.status, 202);

  const worker = new Worker({
    env,
    logger: quietLogger(),
    handlers: makeHandlers({ env, logger: quietLogger() }),
    pollMs: 60_000,
    leaseMs: 30_000,
    batchSize: 10,
  });
  const claimed = await worker.tickOnce();
  assert.ok(claimed >= 1, 'job should be claimed');

  const list = await jsonFetch(s.baseUrl, '/api/alerts?type=process_match', { token: adminToken });
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.items[0].deviceName, 'e2e device');
});

test('alert:new streams to the owning org over the socket', async () => {
  const { adminToken, deviceId, orgId } = await setupActiveDevice('live');
  const socket = ioClient(s.baseUrl, { auth: { token: adminToken }, transports: ['websocket'], reconnection: false });

  const got = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for alert:new')), 5000);
    socket.once('alert:new', (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });

  const ev = newEvaluator();
  await ev.evaluateProcesses({
    orgId,
    deviceId,
    processes: [{ pid: 7, name: 'procdump.exe', memBytes: 1 }],
  });

  const payload = await got;
  assert.equal(payload.alert.ruleName, 'Suspicious process');
  assert.equal(payload.alert.status, 'open');
  socket.close();
});

test('metrics telemetry flows through the worker without threshold false positives', async () => {
  // Seeded High CPU needs 5 consecutive samples — one sample must not fire.
  const { adminToken, deviceId, keyPair } = await setupActiveDevice('nofp');
  const sent = await signedFetch(s.baseUrl, '/api/agent/telemetry', {
    deviceId,
    privateKey: keyPair.privateKey,
    body: {
      agentTime: Date.now(),
      items: [
        {
          type: 'metrics',
          collectedAt: new Date().toISOString(),
          data: { cpuPct: 99, memUsedPct: 99, memUsedBytes: 1, memTotalBytes: 2 },
        },
      ],
    },
  });
  assert.equal(sent.status, 202);

  const worker = new Worker({
    env,
    logger: quietLogger(),
    handlers: makeHandlers({ env, logger: quietLogger() }),
    pollMs: 60_000,
    leaseMs: 30_000,
    batchSize: 10,
  });
  await worker.tickOnce();

  const list = await jsonFetch(s.baseUrl, '/api/alerts?type=threshold', { token: adminToken });
  assert.equal(list.body.items.length, 0);
});
