'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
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
const User = require('../src/models/User');

const DB = 'argus_test_socket';
let s;
const env = require('./helpers/testServer').makeTestEnv();
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function quietWorker() {
  return new Worker({
    env,
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    handlers: makeHandlers({ env }),
    pollMs: 60_000,
    leaseMs: 30_000,
    batchSize: 10,
  });
}

async function registerOrg(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} Org`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.token, email };
}

async function setupActiveDevice(prefix) {
  const org = await registerOrg(prefix);
  const invite = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: org.token });
  const keyPair = generateKeyPair();
  const enrolled = await jsonFetch(s.baseUrl, '/api/agent/enroll', {
    method: 'POST',
    body: {
      token: invite.body.token,
      publicKey: keyPair.publicKeyPem,
      name: `${prefix} device`,
      os: 'Windows 11',
    },
  });
  assert.equal(enrolled.status, 201, JSON.stringify(enrolled.body));
  const deviceId = enrolled.body.deviceId;
  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/approve`, { method: 'POST', token: org.token });
  return { ...org, deviceId, keyPair };
}

/** Connects a socket.io client; rejects on connect_error. */
function connectClient(token, { timeoutMs = 3000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(s.baseUrl, {
      auth: { token },
      reconnection: false,
      timeout: timeoutMs,
      forceNew: true,
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('socket connect timeout'));
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });
  });
}

function waitFor(socket, event, { timeoutMs = 2500 } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for "${event}"`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/** Resolves 'received' or 'timeout' — used to prove a client hears nothing. */
function silence(socket, event, { waitMs = 700 } = {}) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), waitMs);
    socket.once(event, () => {
      clearTimeout(timer);
      resolve('received');
    });
  });
}

function closeClient(socket) {
  return new Promise((resolve) => {
    if (!socket) return resolve();
    socket.close();
    // io-client close is synchronous-ish; give the server a beat to clean up.
    setTimeout(resolve, 50);
  });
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

test('connects with a valid JWT', async () => {
  const org = await registerOrg('sock1');
  const socket = await connectClient(org.token);
  assert.ok(socket.connected);
  await closeClient(socket);
});

test('rejects missing, malformed and foreign tokens at handshake', async () => {
  const cases = [
    undefined,
    'not-a-jwt',
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature',
  ];
  for (const token of cases) {
    await assert.rejects(
      () => connectClient(token),
      (err) => {
        assert.equal(err.message, 'UNAUTHENTICATED');
        return true;
      },
      `token ${String(token).slice(0, 20)} must be rejected`
    );
  }
});

test('rejects tokens for deleted or disabled users (DB re-read at handshake)', async () => {
  const org = await registerOrg('sock2');

  // Disable the user after the token was issued.
  await User.updateOne({ email: org.email }, { $set: { status: 'disabled' } });
  await assert.rejects(() => connectClient(org.token), (err) => err.message === 'UNAUTHENTICATED');
  await User.updateOne({ email: org.email }, { $set: { status: 'active' } });

  // Delete the user entirely.
  await User.deleteOne({ email: org.email });
  await assert.rejects(() => connectClient(org.token), (err) => err.message === 'UNAUTHENTICATED');
});

test('metrics:new streams to the owning org when the worker ingests', async () => {
  const dev = await setupActiveDevice('sock3');
  const socket = await connectClient(dev.token);
  try {
    const at = new Date().toISOString();
    const res = await signedFetch(s.baseUrl, '/api/agent/telemetry', {
      deviceId: dev.deviceId,
      privateKey: dev.keyPair.privateKey,
      body: {
        items: [
          { type: 'metrics', collectedAt: at, data: { cpuPct: 88, memUsedPct: 70, memUsedBytes: 1, memTotalBytes: 2 } },
        ],
      },
    });
    assert.equal(res.status, 202);

    const got = waitFor(socket, 'metrics:new');
    await quietWorker().tickOnce();
    const payload = await got;

    assert.equal(payload.deviceId, dev.deviceId);
    assert.equal(payload.points.length, 1);
    assert.equal(payload.points[0].cpuPct, 88);
    assert.equal(payload.points[0].memUsedPct, 70);
  } finally {
    await closeClient(socket);
  }
});

test('device:changed streams on approve, suspend and revoke', async () => {
  const org = await registerOrg('sock4');
  const invite = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token: org.token });
  const keyPair = generateKeyPair();
  const enrolled = await jsonFetch(s.baseUrl, '/api/agent/enroll', {
    method: 'POST',
    body: { token: invite.body.token, publicKey: keyPair.publicKeyPem, name: 'Changeme', os: 'Windows 11' },
  });
  const deviceId = enrolled.body.deviceId;

  const socket = await connectClient(org.token);
  try {
    // Approve (pending → active).
    const approved = waitFor(socket, 'device:changed');
    await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/approve`, { method: 'POST', token: org.token });
    let payload = await approved;
    assert.equal(payload.device.id, deviceId);
    assert.equal(payload.device.status, 'active');

    // Suspend.
    const suspended = waitFor(socket, 'device:changed');
    await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/suspend`, { method: 'POST', token: org.token });
    payload = await suspended;
    assert.equal(payload.device.status, 'suspended');

    // Revoke.
    const revoked = waitFor(socket, 'device:changed');
    await jsonFetch(s.baseUrl, `/api/devices/${deviceId}`, { method: 'DELETE', token: org.token });
    payload = await revoked;
    assert.equal(payload.device.status, 'revoked');
  } finally {
    await closeClient(socket);
  }
});

test('device:seen streams on heartbeat', async () => {
  const dev = await setupActiveDevice('sock5');
  const socket = await connectClient(dev.token);
  try {
    const got = waitFor(socket, 'device:seen');
    const res = await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
      deviceId: dev.deviceId,
      privateKey: dev.keyPair.privateKey,
      body: {},
    });
    assert.equal(res.status, 200);
    const payload = await got;
    assert.equal(payload.deviceId, dev.deviceId);
    assert.ok(payload.lastSeenAt);
    assert.ok(!Number.isNaN(Date.parse(payload.lastSeenAt)));
  } finally {
    await closeClient(socket);
  }
});

test('org isolation: another org never receives these events', async () => {
  const orgA = await setupActiveDevice('sockA');
  const orgB = await registerOrg('sockB');

  const socketA = await connectClient(orgA.token);
  const socketB = await connectClient(orgB.token);
  try {
    const heardA = waitFor(socketA, 'device:seen');
    const heardB = silence(socketB, 'device:seen');

    await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
      deviceId: orgA.deviceId,
      privateKey: orgA.keyPair.privateKey,
      body: {},
    });

    const [a, b] = await Promise.all([heardA, heardB]);
    assert.equal(a.deviceId, orgA.deviceId, 'org A hears its own event');
    assert.equal(b, 'timeout', 'org B hears nothing');
  } finally {
    await closeClient(socketA);
    await closeClient(socketB);
  }
});

test('metrics:new from org A never reaches org B', async () => {
  const orgA = await setupActiveDevice('sockC');
  const orgB = await registerOrg('sockD');

  const socketA = await connectClient(orgA.token);
  const socketB = await connectClient(orgB.token);
  try {
    await signedFetch(s.baseUrl, '/api/agent/telemetry', {
      deviceId: orgA.deviceId,
      privateKey: orgA.keyPair.privateKey,
      body: { items: [{ type: 'metrics', collectedAt: new Date().toISOString(), data: { cpuPct: 10, memUsedPct: 20 } }] },
    });

    const heardA = waitFor(socketA, 'metrics:new');
    const heardB = silence(socketB, 'metrics:new');
    await quietWorker().tickOnce();

    const [a, b] = await Promise.all([heardA, heardB]);
    assert.equal(a.deviceId, orgA.deviceId);
    assert.equal(b, 'timeout');
  } finally {
    await closeClient(socketA);
    await closeClient(socketB);
  }
});

test('multiple clients in the same org each receive the event', async () => {
  const dev = await setupActiveDevice('sockE');
  const s1 = await connectClient(dev.token);
  const s2 = await connectClient(dev.token);
  try {
    const got1 = waitFor(s1, 'device:seen');
    const got2 = waitFor(s2, 'device:seen');
    await signedFetch(s.baseUrl, '/api/agent/heartbeat', {
      deviceId: dev.deviceId,
      privateKey: dev.keyPair.privateKey,
      body: {},
    });
    const [p1, p2] = await Promise.all([got1, got2]);
    assert.equal(p1.deviceId, dev.deviceId);
    assert.equal(p2.deviceId, dev.deviceId);
  } finally {
    await closeClient(s1);
    await closeClient(s2);
  }
});
