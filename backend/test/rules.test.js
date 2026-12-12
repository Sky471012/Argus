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

const DB = 'argus_test_rules';
let s;
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

async function register(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} ${unique()}`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

async function addRole(adminToken, role) {
  const created = await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token: adminToken,
    body: { name: role, email: `${role}-${unique()}@example.com`, password: 'strong-pass-1', role },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const login = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: created.body.user.email, password: 'strong-pass-1' },
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return login.body.token;
}

const validThreshold = {
  name: 'Sustained CPU',
  type: 'threshold',
  severity: 'high',
  description: 'test rule',
  config: { metric: 'cpuPct', threshold: 85, forSamples: 3 },
};

test.before(async () => {
  await connectTestDb(DB);
  await dropTestDb(DB);
  s = await startApiServer();
});

test.after(async () => {
  await s.close();
  await closeTestDbs();
});

test('every new org is seeded with default detection rules', async () => {
  const { token } = await register('seed');
  const res = await jsonFetch(s.baseUrl, '/api/rules', { token });
  assert.equal(res.status, 200);
  const names = res.body.rules.map((r) => r.name).sort();
  assert.deepEqual(names, ['Device offline', 'High CPU', 'High memory', 'Suspicious process']);
  const cpu = res.body.rules.find((r) => r.name === 'High CPU');
  assert.equal(cpu.type, 'threshold');
  assert.equal(cpu.enabled, true);
});

test('admin creates a rule with type-valid config', async () => {
  const { token } = await register('create');
  const res = await jsonFetch(s.baseUrl, '/api/rules', { method: 'POST', token, body: validThreshold });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.rule.name, 'Sustained CPU');
  assert.equal(res.body.rule.enabled, true);
  assert.deepEqual(res.body.rule.config, { metric: 'cpuPct', threshold: 85, forSamples: 3 });

  const list = await jsonFetch(s.baseUrl, '/api/rules', { token });
  assert.ok(list.body.rules.some((r) => r.id === res.body.rule.id));
});

test('rule validation rejects malformed configs', async () => {
  const { token } = await register('valid');
  const cases = [
    { ...validThreshold, config: { metric: 'diskPct', threshold: 90, forSamples: 1 } },
    { ...validThreshold, config: { metric: 'cpuPct', threshold: 500, forSamples: 1 } },
    { ...validThreshold, config: { metric: 'cpuPct', threshold: 90, forSamples: 0 } },
    { ...validThreshold, config: undefined },
    { name: 'P', type: 'process_match', severity: 'low', config: { names: [] } },
    { name: 'O', type: 'device_offline', severity: 'low', config: { minutes: 0 } },
    { name: 'B', type: 'nope', severity: 'low', config: {} },
    { name: 'B', type: 'threshold', severity: 'urgent', config: { metric: 'cpuPct', threshold: 90, forSamples: 1 } },
  ];
  for (const body of cases) {
    const res = await jsonFetch(s.baseUrl, '/api/rules', { method: 'POST', token, body });
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)} got ${res.status}`);
  }
});

test('admin patches and deletes a rule', async () => {
  const { token } = await register('patch');
  const created = await jsonFetch(s.baseUrl, '/api/rules', { method: 'POST', token, body: validThreshold });
  const id = created.body.rule.id;

  const patched = await jsonFetch(s.baseUrl, `/api/rules/${id}`, {
    method: 'PATCH',
    token,
    body: { name: 'Renamed', enabled: false, config: { metric: 'memUsedPct', threshold: 70, forSamples: 2 } },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body.rule.name, 'Renamed');
  assert.equal(patched.body.rule.enabled, false);
  assert.equal(patched.body.rule.config.metric, 'memUsedPct');

  const badPatch = await jsonFetch(s.baseUrl, `/api/rules/${id}`, {
    method: 'PATCH',
    token,
    body: { config: { metric: 'nope', threshold: 90, forSamples: 1 } },
  });
  assert.equal(badPatch.status, 400);

  const deleted = await jsonFetch(s.baseUrl, `/api/rules/${id}`, { method: 'DELETE', token });
  assert.equal(deleted.status, 200);
  const list = await jsonFetch(s.baseUrl, '/api/rules', { token });
  assert.ok(!list.body.rules.some((r) => r.id === id));
});

test('analysts can read rules but not write; viewers cannot read', async () => {
  const { token: adminToken } = await register('rbac');
  const analyst = await addRole(adminToken, 'analyst');
  const viewer = await addRole(adminToken, 'viewer');

  assert.equal((await jsonFetch(s.baseUrl, '/api/rules', { token: analyst })).status, 200);
  assert.equal(
    (await jsonFetch(s.baseUrl, '/api/rules', { method: 'POST', token: analyst, body: validThreshold })).status,
    403
  );
  const created = await jsonFetch(s.baseUrl, '/api/rules', { method: 'POST', token: adminToken, body: validThreshold });
  const id = created.body.rule.id;
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/rules/${id}`, { method: 'PATCH', token: analyst, body: { enabled: false } })).status,
    403
  );
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/rules/${id}`, { method: 'DELETE', token: analyst })).status,
    403
  );
  assert.equal((await jsonFetch(s.baseUrl, '/api/rules', { token: viewer })).status, 403);
});

test('rules are org-isolated', async () => {
  const a = await register('orgA');
  const b = await register('orgB');
  const created = await jsonFetch(s.baseUrl, '/api/rules', { method: 'POST', token: a.token, body: validThreshold });
  const id = created.body.rule.id;

  const listB = await jsonFetch(s.baseUrl, '/api/rules', { token: b.token });
  assert.ok(!listB.body.rules.some((r) => r.id === id));
  assert.equal((await jsonFetch(s.baseUrl, `/api/rules/${id}`, { token: b.token })).status, 404);
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/rules/${id}`, { method: 'PATCH', token: b.token, body: { enabled: false } })).status,
    404
  );
  assert.equal((await jsonFetch(s.baseUrl, `/api/rules/${id}`, { method: 'DELETE', token: b.token })).status, 404);
});
