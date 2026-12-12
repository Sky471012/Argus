'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  connectTestDb,
  dropTestDb,
  closeTestDbs,
  startApiServer,
  jsonFetch,
  makeTestEnv,
} = require('./helpers/testServer');
const { chatCompletion, AiError } = require('../src/services/aiClient');
const { createInvestigator } = require('../src/detection/investigator');
const { Evaluator } = require('../src/detection/evaluator');
const Alert = require('../src/models/Alert');

const DB = 'argus_test_ai';
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const NOTE = '**Assessment**\nLikely a real threat.\n\n**Recommended actions**\n- Isolate the host\n- Rotate credentials';

const aiEnv = makeTestEnv({
  aiEnabled: true,
  aiApiKey: 'test-key',
  aiBaseUrl: 'https://ai.invalid/v1',
  aiModel: 'stub-model',
  aiTimeoutMs: 5000,
});

let s;
const realFetch = global.fetch;
let fetchCalls = [];

/** Installs a stub that answers only AI URLs and delegates the rest. */
function stubAi(handler) {
  global.fetch = (url, opts) => {
    const u = String(url);
    if (u.includes('ai.invalid')) {
      fetchCalls.push({ url: u, opts });
      return Promise.resolve(handler(u, opts));
    }
    return realFetch(url, opts);
  };
}

function aiResponse(content, { status = 200, model = 'stub-model' } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ model, choices: [{ message: { content } }] }),
    text: async () => JSON.stringify({ error: 'boom' }),
  };
}

function quietLogger() {
  return { error() {}, warn() {}, debug() {}, info() {} };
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

/** Raises one open alert in the org via the seeded Suspicious process rule. */
async function raiseAlert(orgId, deviceId) {
  const ev = new Evaluator({ logger: quietLogger() });
  await ev.evaluateProcesses({
    orgId,
    deviceId,
    processes: [{ pid: 66, name: 'mimikatz.exe', memBytes: 1 }],
  });
  const alert = await Alert.findOne({ orgId, type: 'process_match' });
  assert.ok(alert, 'alert should be raised');
  return alert;
}

async function setupDevice(prefix) {
  const { token, org, user } = await register(prefix);
  const { generateKeyPair } = require('./helpers/deviceClient');
  const keyPair = generateKeyPair();
  const invite = await jsonFetch(s.baseUrl, '/api/enrollments', { method: 'POST', token });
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
  assert.equal(enrolled.status, 201);
  const deviceId = enrolled.body.deviceId;
  await jsonFetch(s.baseUrl, `/api/devices/${deviceId}/approve`, { method: 'POST', token });
  return { token, deviceId, orgId: String(org.id), userId: user.id };
}

test.before(async () => {
  await connectTestDb(DB);
  await dropTestDb(DB);
  s = await startApiServer({ env: aiEnv });
  fetchCalls = [];
});

test.after(async () => {
  global.fetch = realFetch;
  await s.close();
  await closeTestDbs();
});

test('aiClient refuses to run when AI is not configured', async () => {
  const disabled = makeTestEnv(); // aiEnabled false
  await assert.rejects(
    () => chatCompletion({ env: disabled, system: 's', user: 'u' }),
    (err) => err instanceof AiError && err.code === 'AI_DISABLED'
  );
});

test('aiClient posts chat/completions and returns the note', async () => {
  stubAi(() => aiResponse(NOTE));
  fetchCalls = [];
  const out = await chatCompletion({ env: aiEnv, system: 'sys prompt', user: '{"a":1}' });
  assert.equal(out.text, NOTE);
  assert.equal(out.model, 'stub-model');
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, 'https://ai.invalid/v1/chat/completions');
  const sent = JSON.parse(fetchCalls[0].opts.body);
  assert.equal(sent.model, 'stub-model');
  assert.equal(sent.messages[0].content, 'sys prompt');
  assert.equal(sent.messages[1].content, '{"a":1}');
  assert.equal(fetchCalls[0].opts.headers.Authorization, 'Bearer test-key');
  global.fetch = realFetch;
});

test('aiClient maps upstream failures to AiError codes', async () => {
  stubAi(() => ({ ok: false, status: 429, json: async () => ({}), text: async () => 'rate limited' }));
  await assert.rejects(
    () => chatCompletion({ env: aiEnv, system: 's', user: 'u' }),
    (err) => err instanceof AiError && err.code === 'AI_UPSTREAM_ERROR' && err.message.includes('429')
  );

  stubAi(() => aiResponse('   '));
  await assert.rejects(
    () => chatCompletion({ env: aiEnv, system: 's', user: 'u' }),
    (err) => err instanceof AiError && err.code === 'AI_UPSTREAM_ERROR'
  );
  global.fetch = realFetch;
});

test('manual investigation stores the AI note on the alert', async () => {
  stubAi(() => aiResponse(NOTE));
  const { token, orgId, deviceId } = await setupDevice('manual');
  const alert = await raiseAlert(orgId, deviceId);

  const res = await jsonFetch(s.baseUrl, `/api/alerts/${alert._id}/investigate`, {
    method: 'POST',
    token,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.alert.aiSummary, NOTE);
  assert.equal(res.body.alert.aiModel, 'stub-model');
  assert.ok(res.body.alert.aiAnalyzedAt);

  const get = await jsonFetch(s.baseUrl, `/api/alerts/${alert._id}`, { token });
  assert.equal(get.body.alert.aiSummary, NOTE);
  global.fetch = realFetch;
});

test('auto-investigation runs when an alert is raised and AI is enabled', async () => {
  const { orgId, deviceId } = await setupDevice('auto');
  const investigator = createInvestigator({ env: aiEnv, logger: quietLogger() });
  const ev = new Evaluator({ logger: quietLogger(), investigator });

  stubAi(() => aiResponse(NOTE));
  await ev.evaluateProcesses({
    orgId,
    deviceId,
    processes: [{ pid: 77, name: 'psexec.exe', memBytes: 1 }],
  });

  let alert = null;
  for (let i = 0; i < 40 && !alert; i++) {
    await new Promise((r) => setTimeout(r, 50));
    alert = await Alert.findOne({ orgId, type: 'process_match', aiSummary: { $ne: null } }).lean();
  }
  assert.ok(alert, 'auto investigation should persist a note');
  assert.equal(alert.aiSummary, NOTE);
  global.fetch = realFetch;
});

test('investigate endpoint enforces RBAC and org isolation', async () => {
  const a = await setupDevice('isoA');
  const b = await setupDevice('isoB');
  const alert = await raiseAlert(a.orgId, a.deviceId);

  // Viewer cannot investigate.
  const created = await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token: a.token,
    body: { name: 'v', email: `v-${unique()}@example.com`, password: 'strong-pass-1', role: 'viewer' },
  });
  assert.equal(created.status, 201);
  const login = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: created.body.user.email, password: 'strong-pass-1' },
  });
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/alerts/${alert._id}/investigate`, { method: 'POST', token: login.body.token })).status,
    403
  );

  // Other org gets 404 — and must not trigger an AI call for it.
  fetchCalls = [];
  const other = await jsonFetch(s.baseUrl, `/api/alerts/${alert._id}/investigate`, {
    method: 'POST',
    token: b.token,
  });
  assert.equal(other.status, 404);
  assert.equal(fetchCalls.length, 0);
  global.fetch = realFetch;
});

test('investigate audits alert.investigated', async () => {
  const { token, orgId, deviceId } = await setupDevice('audit');
  const alert = await raiseAlert(orgId, deviceId);
  stubAi(() => aiResponse(NOTE));
  const res = await jsonFetch(s.baseUrl, `/api/alerts/${alert._id}/investigate`, {
    method: 'POST',
    token,
  });
  assert.equal(res.status, 200);

  const logs = await jsonFetch(s.baseUrl, '/api/audit-logs?action=alert.investigated', { token });
  assert.equal(logs.status, 200);
  assert.ok(logs.body.items.some((e) => e.targetId === String(alert._id)));
  global.fetch = realFetch;
});

test('investigate returns AI_DISABLED when the key is missing', async () => {
  // A second server bootstrapped without an AI key.
  const plain = await startApiServer({ env: makeTestEnv() });
  try {
    const email = `noai-${unique()}@example.com`;
    const reg = await jsonFetch(plain.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { orgName: `NoAI ${unique()}`, name: 'A', email, password: 'strong-pass-1' },
    });
    assert.equal(reg.status, 201);
    // We only need a well-formed id to hit the enabled-check (which runs first).
    const id = '0123456789abcdef01234567';
    const res = await jsonFetch(plain.baseUrl, `/api/alerts/${id}/investigate`, {
      method: 'POST',
      token: reg.body.token,
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'AI_DISABLED');
  } finally {
    await plain.close();
  }
});
