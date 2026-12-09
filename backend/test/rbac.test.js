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

const DB = 'argus_test_rbac';
let s;
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

async function registerOrg(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} Org`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.token, user: res.body.user, org: res.body.org, email };
}

async function createUser(adminToken, role, prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token: adminToken,
    body: { name: `${prefix} user`, email, password: 'strong-pass-1', role },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: null, user: res.body.user, email };
}

async function login(email) {
  const res = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.token;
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

test('role matrix: viewer and analyst cannot manage users; admin can', async () => {
  const admin = await registerOrg('matrix');
  const viewer = await createUser(admin.token, 'viewer', 'v');
  const analyst = await createUser(admin.token, 'analyst', 'a');
  const viewerToken = await login(viewer.email);
  const analystToken = await login(analyst.email);

  // list users
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { token: viewerToken })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { token: analystToken })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { token: admin.token })).status, 200);

  // create user
  const createBody = { name: 'X', email: `x-${unique()}@example.com`, password: 'strong-pass-1', role: 'viewer' };
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { method: 'POST', token: viewerToken, body: createBody })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { method: 'POST', token: analystToken, body: createBody })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { method: 'POST', token: admin.token, body: createBody })).status, 201);

  // update user
  const target = await createUser(admin.token, 'viewer', 't');
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/users/${target.user.id}`, { method: 'PATCH', token: viewerToken, body: { role: 'admin' } })).status,
    403
  );
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/users/${target.user.id}`, { method: 'PATCH', token: analystToken, body: { role: 'admin' } })).status,
    403
  );
  assert.equal(
    (await jsonFetch(s.baseUrl, `/api/users/${target.user.id}`, { method: 'PATCH', token: admin.token, body: { role: 'analyst' } })).status,
    200
  );
});

test('role matrix: only admin can rename the organization', async () => {
  const admin = await registerOrg('orgperm');
  const analyst = await createUser(admin.token, 'analyst', 'oa');
  const analystToken = await login(analyst.email);

  assert.equal((await jsonFetch(s.baseUrl, '/api/org', { token: analystToken })).status, 200, 'analyst can read org');
  const denied = await jsonFetch(s.baseUrl, '/api/org', { method: 'PATCH', token: analystToken, body: { name: 'Hacked' } });
  assert.equal(denied.status, 403);
  const ok = await jsonFetch(s.baseUrl, '/api/org', { method: 'PATCH', token: admin.token, body: { name: 'Renamed Org' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.org.name, 'Renamed Org');
});

test('audit logs: viewer denied, analyst and admin allowed', async () => {
  const admin = await registerOrg('auditperm');
  const viewer = await createUser(admin.token, 'viewer', 'av');
  const analyst = await createUser(admin.token, 'analyst', 'aa');
  const viewerToken = await login(viewer.email);
  const analystToken = await login(analyst.email);

  assert.equal((await jsonFetch(s.baseUrl, '/api/audit-logs', { token: viewerToken })).status, 403);
  assert.equal((await jsonFetch(s.baseUrl, '/api/audit-logs', { token: analystToken })).status, 200);
  assert.equal((await jsonFetch(s.baseUrl, '/api/audit-logs', { token: admin.token })).status, 200);
});

test('organization isolation: users and audit logs never cross tenants', async () => {
  const orgA = await registerOrg('isoA');
  const orgB = await registerOrg('isoB');
  const aUser = await createUser(orgA.token, 'analyst', 'ia');
  const aToken = await login(aUser.email);

  // Org A admin lists users: only org A members.
  const listA = await jsonFetch(s.baseUrl, '/api/users', { token: orgA.token });
  assert.equal(listA.status, 200);
  assert.ok(listA.body.users.length >= 2);
  for (const u of listA.body.users) {
    assert.ok(u.email.includes('@'), 'has email');
  }

  // Org B admin lists users: only org B members (no overlap with A).
  const listB = await jsonFetch(s.baseUrl, '/api/users', { token: orgB.token });
  assert.equal(listB.status, 200);
  const emailsA = new Set(listA.body.users.map((u) => u.email));
  const emailsB = new Set(listB.body.users.map((u) => u.email));
  for (const e of emailsB) assert.ok(!emailsA.has(e), `org B user ${e} must not appear in org A`);

  // Org B cannot modify org A's user (404, not 403 — existence not leaked beyond org).
  const aTarget = listA.body.users.find((u) => u.email !== orgA.email);
  const crossPatch = await jsonFetch(s.baseUrl, `/api/users/${aTarget.id}`, {
    method: 'PATCH',
    token: orgB.token,
    body: { status: 'disabled' },
  });
  assert.equal(crossPatch.status, 404);

  // Org A analyst's audit logs contain only org A entries.
  const auditA = await jsonFetch(s.baseUrl, '/api/audit-logs', { token: aToken, limit: 100 });
  assert.equal(auditA.status, 200);
  assert.ok(auditA.body.items.length > 0, 'audit has entries');
  const auditB = await jsonFetch(s.baseUrl, '/api/audit-logs', { token: orgB.token, limit: 100 });
  assert.equal(auditB.status, 200);

  // Org A's own registration entries exist; verify by action + no B emails in actor names.
  const aEmails = new Set([...listA.body.users.map((u) => u.email), orgA.email]);
  for (const item of auditA.body.items) {
    if (item.actorName && item.actorName.includes('@')) {
      assert.ok(aEmails.has(item.actorName), `actor ${item.actorName} belongs to org A`);
    }
  }
  const bEmails = new Set([...listB.body.users.map((u) => u.email), orgB.email]);
  for (const item of auditB.body.items) {
    if (item.actorName && item.actorName.includes('@')) {
      assert.ok(bEmails.has(item.actorName), `actor ${item.actorName} belongs to org B`);
    }
  }
});

test('last active admin cannot be demoted or disabled', async () => {
  const admin = await registerOrg('lastadmin');
  const self = await jsonFetch(s.baseUrl, `/api/users/${admin.user.id}`, {
    method: 'PATCH',
    token: admin.token,
    body: { role: 'viewer' },
  });
  assert.equal(self.status, 409);
  assert.equal(self.body.error.code, 'LAST_ADMIN');

  const disable = await jsonFetch(s.baseUrl, `/api/users/${admin.user.id}`, {
    method: 'PATCH',
    token: admin.token,
    body: { status: 'disabled' },
  });
  assert.equal(disable.status, 409);

  // With a second admin present, demotion of the first is allowed.
  const second = await createUser(admin.token, 'admin', 'la2');
  const demote = await jsonFetch(s.baseUrl, `/api/users/${admin.user.id}`, {
    method: 'PATCH',
    token: admin.token,
    body: { role: 'analyst' },
  });
  assert.equal(demote.status, 200);
  // ...but now org has one admin (second), so disabling them must fail.
  const secondToken = await login(second.email);
  const disableSecond = await jsonFetch(s.baseUrl, `/api/users/${second.user.id}`, {
    method: 'PATCH',
    token: secondToken,
    body: { status: 'disabled' },
  });
  assert.equal(disableSecond.status, 409);
});

test('privilege changes apply immediately (fresh DB read per request)', async () => {
  const admin = await registerOrg('immediate');
  const member = await createUser(admin.token, 'viewer', 'imm');
  const memberToken = await login(member.email);

  // Viewer blocked from listing users.
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { token: memberToken })).status, 403);

  // Promote to admin — same still-valid token must now be allowed.
  const promote = await jsonFetch(s.baseUrl, `/api/users/${member.user.id}`, {
    method: 'PATCH',
    token: admin.token,
    body: { role: 'admin' },
  });
  assert.equal(promote.status, 200);
  assert.equal((await jsonFetch(s.baseUrl, '/api/users', { token: memberToken })).status, 200);

  // Disable — same token must now be rejected.
  const disable = await jsonFetch(s.baseUrl, `/api/users/${member.user.id}`, {
    method: 'PATCH',
    token: admin.token,
    body: { status: 'disabled' },
  });
  assert.equal(disable.status, 200);
  const after = await jsonFetch(s.baseUrl, '/api/auth/me', { token: memberToken });
  assert.equal(after.status, 401);
});
