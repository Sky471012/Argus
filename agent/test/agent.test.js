'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Agent, describeOs } = require('../src/agent');
const { Client } = require('../src/transport/client');
const { generateKeyPair } = require('../src/identity/signing');
const { saveIdentity, loadIdentity } = require('../src/identity/store');
const { QueueStore } = require('../src/queue/store');
const { startMockServer } = require('./helpers/mockServer');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'argus-agent-'));
}

function testConfig(dataDir, overrides = {}) {
  return {
    dataDir,
    serverUrl: '',
    heartbeatMs: 60_000,
    metricsMs: 60_000,
    flushMs: 60_000,
    flushBatch: 10,
    queueMax: 100,
    sampleMs: 50,
    ...overrides,
  };
}

/** Silent logger so test output stays clean. */
const quiet = { info() {}, warn() {}, error() {} };

let mock;

test.before(async () => {
  mock = await startMockServer();
});

test.after(async () => {
  await mock.close();
});

async function enrollAndActivate(dir) {
  const { publicKeyPem, privateKeyPem } = generateKeyPair();
  const client = new Client({ baseUrl: mock.baseUrl });
  const res = await client.enroll({
    token: 'integration-token-'.repeat(2),
    publicKey: publicKeyPem,
    name: 'Integration WS',
    os: describeOs(),
    hostname: os.hostname(),
    agentVersion: '0.1.0',
  });
  saveIdentity(dir, {
    deviceId: res.deviceId,
    publicKeyPem,
    privateKeyPem,
    serverUrl: mock.baseUrl,
    name: 'Integration WS',
  });
  mock.setDeviceStatus(res.deviceId, 'active');
  return loadIdentity(dir);
}

test('full lifecycle: enroll → start → heartbeat + collect → flush', async () => {
  const dir = tmpDir();
  const agent = new Agent({ config: testConfig(dir), identity: await enrollAndActivate(dir), logger: quiet });
  try {
    const hbBefore = mock.state.heartbeats.length;
    const telBefore = mock.state.telemetryBatches.length;

    agent.start();
    await new Promise((r) => setTimeout(r, 400));
    agent.stop();

    // Immediate heartbeat on start, verified by the mock with the backend lib.
    assert.ok(mock.state.heartbeats.length > hbBefore, 'heartbeat received');
    assert.equal(mock.state.heartbeats.at(-1).deviceId, agent.identity.deviceId);

    // Collection queued metrics/processes/system into the durable queue.
    assert.ok(agent.queue.size >= 3, `expected >=3 queued items, got ${agent.queue.size}`);
    const types = agent.queue.peek(agent.queue.size).map((i) => i.type);
    assert.ok(types.includes('metrics'));
    assert.ok(types.includes('processes'));
    assert.ok(types.includes('system'));

    // Flush sends the batch; mock accepts it (202) and records it.
    const sent = await agent.flush();
    assert.ok(sent.sent >= 3, `flushed ${sent.sent}`);
    assert.equal(agent.queue.size, 0, 'queue drained after ack');
    assert.ok(mock.state.telemetryBatches.length > telBefore);

    const batch = mock.state.telemetryBatches.at(-1);
    assert.equal(batch.deviceId, agent.identity.deviceId);
    const batchTypes = batch.items.map((i) => i.type);
    assert.ok(batchTypes.includes('metrics'));
    assert.ok(batch.items.every((i) => typeof i.collectedAt === 'string'));
    assert.equal(mock.state.badSignatures, 0, 'all signatures valid');
  } finally {
    agent.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('telemetry keeps queueing while the endpoint is missing (404)', async () => {
  const dir = tmpDir();
  const identity = await enrollAndActivate(dir);
  const agent = new Agent({ config: testConfig(dir), identity, logger: quiet });
  mock.state.telemetry404 = true;
  try {
    agent.queue.enqueue({ type: 'metrics', collectedAt: new Date().toISOString(), data: { cpuPct: 1 } });
    await assert.rejects(() => agent.flush(), (err) => err.status === 404);
    assert.equal(agent.queue.size, 1, 'items retained on 404');
    assert.equal(agent.stats.flushFailures, 1);

    // Endpoint comes back → next flush succeeds.
    mock.state.telemetry404 = false;
    const sent = await agent.flush();
    assert.equal(sent.sent, 1);
    assert.equal(agent.queue.size, 0);
  } finally {
    mock.state.telemetry404 = false;
    agent.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('offline server: heartbeat and flush fail soft, queue never loses data', async () => {
  const dir = tmpDir();
  const identity = await enrollAndActivate(dir);
  // Point at a dead port — connection refused.
  const dead = new Client({ baseUrl: 'http://127.0.0.1:9', timeoutMs: 500 });
  const agent = new Agent({ config: testConfig(dir), identity, logger: quiet, client: dead });
  try {
    agent.queue.enqueue({ type: 'metrics', collectedAt: new Date().toISOString(), data: { cpuPct: 2 } });

    await assert.rejects(() => agent.heartbeat(), (err) => err.code === 'NETWORK_ERROR');
    await assert.rejects(() => agent.flush(), (err) => err.code === 'NETWORK_ERROR');
    assert.equal(agent.queue.size, 1, 'item survives network failure');

    // Simulated restart picks the item back up from disk.
    const reopened = new QueueStore({ filePath: path.join(dir, 'queue.json'), max: 100 });
    assert.equal(reopened.size, 1);
  } finally {
    agent.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('start/stop drives the loop without leaking timers', async () => {
  const dir = tmpDir();
  const identity = await enrollAndActivate(dir);
  const agent = new Agent({
    config: testConfig(dir, { heartbeatMs: 1000, metricsMs: 1000, flushMs: 1000 }),
    identity,
    logger: quiet,
  });
  try {
    agent.start();
    assert.equal(agent.running, true);
    assert.equal(agent.timers.length, 3, 'heartbeat + metrics + flush timers');
    agent.start(); // idempotent
    assert.equal(agent.timers.length, 3, 'second start does not double timers');

    agent.stop();
    assert.equal(agent.running, false);
    assert.equal(agent.timers.length, 0, 'all timers cleared');
  } finally {
    agent.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pending device: heartbeats rejected until approved', async () => {
  const dir = tmpDir();
  const identity = await enrollAndActivate(dir);
  mock.setDeviceStatus(identity.deviceId, 'pending');
  const agent = new Agent({ config: testConfig(dir), identity, logger: quiet });
  try {
    await assert.rejects(() => agent.heartbeat(), (err) => err.code === 'DEVICE_PENDING');
    mock.setDeviceStatus(identity.deviceId, 'active');
    const res = await agent.heartbeat();
    assert.equal(res.ok, true);
  } finally {
    agent.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('describeOs produces a non-empty OS description', () => {
  const s = describeOs();
  assert.equal(typeof s, 'string');
  assert.ok(s.length > 0);
  assert.ok(s.includes(' '), 'includes release: ' + s);
});
