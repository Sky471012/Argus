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

const DB = 'argus_test_audit';
let s;
const unique = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

test.before(async () => {
  await connectTestDb(DB);
  await dropTestDb(DB);
  s = await startApiServer();
});

test.after(async () => {
  await s.close();
  await closeTestDbs();
});

async function registerOrg(prefix) {
  const email = `${prefix}-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: `${prefix} Org`, name: `${prefix} admin`, email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.token, user: res.body.user, org: res.body.org, email };
}

test('registration writes org.created and user.registered audit entries', async () => {
  const org = await registerOrg('aud1');
  const logs = await jsonFetch(s.baseUrl, '/api/audit-logs', { token: org.token, limit: 100 });
  assert.equal(logs.status, 200);
  const actions = logs.body.items.map((i) => i.action);
  assert.ok(actions.includes('org.created'), `expected org.created in ${actions.join(',')}`);
  assert.ok(actions.includes('user.registered'), `expected user.registered in ${actions.join(',')}`);

  const created = logs.body.items.find((i) => i.action === 'org.created');
  assert.equal(created.actorType, 'user');
  assert.equal(created.actorName, org.email);
  assert.equal(created.targetType, 'organization');
  assert.ok(created.createdAt, 'timestamp present');
});

test('failed and successful logins are audited', async () => {
  const org = await registerOrg('aud2');
  await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: org.email, password: 'bad-password-x' },
  });
  await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: org.email, password: 'strong-pass-1' },
  });

  const logs = await jsonFetch(s.baseUrl, '/api/audit-logs', { token: org.token, limit: 100 });
  const actions = logs.body.items.map((i) => i.action);
  assert.ok(actions.includes('user.login_failed'), `expected user.login_failed in ${actions.join(',')}`);
  assert.ok(actions.includes('user.login'), `expected user.login in ${actions.join(',')}`);
});

test('user management actions are audited with actor and target', async () => {
  const org = await registerOrg('aud3');
  const created = await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token: org.token,
    body: { name: 'Target', email: `t-${unique()}@example.com`, password: 'strong-pass-1', role: 'analyst' },
  });
  assert.equal(created.status, 201);

  await jsonFetch(s.baseUrl, `/api/users/${created.body.user.id}`, {
    method: 'PATCH',
    token: org.token,
    body: { role: 'viewer' },
  });

  const logs = await jsonFetch(s.baseUrl, '/api/audit-logs', { token: org.token, limit: 100 });
  const createEntry = logs.body.items.find((i) => i.action === 'user.created');
  assert.ok(createEntry, 'user.created present');
  assert.equal(createEntry.actorName, org.email);
  assert.equal(createEntry.targetName, created.body.user.email);
  assert.equal(createEntry.metadata.role, 'analyst');

  const updateEntry = logs.body.items.find((i) => i.action === 'user.updated');
  assert.ok(updateEntry, 'user.updated present');
  assert.equal(updateEntry.metadata.changes.role.from, 'analyst');
  assert.equal(updateEntry.metadata.changes.role.to, 'viewer');
});

test('audit list supports action filter, limit and cursor pagination', async () => {
  const org = await registerOrg('aud4');
  // Generate at least one user.login entry to filter on.
  await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: org.email, password: 'strong-pass-1' },
  });

  const onlyLogins = await jsonFetch(s.baseUrl, '/api/audit-logs?action=user.login&limit=5', {
    token: org.token,
  });
  assert.equal(onlyLogins.status, 200);
  assert.ok(onlyLogins.body.items.length >= 1);
  for (const item of onlyLogins.body.items) assert.equal(item.action, 'user.login');

  const page1 = await jsonFetch(s.baseUrl, '/api/audit-logs?limit=2', { token: org.token });
  assert.equal(page1.status, 200);
  assert.equal(page1.body.items.length, 2);
  assert.equal(page1.body.hasMore, true);
  assert.ok(page1.body.nextCursor);

  const page2 = await jsonFetch(
    s.baseUrl,
    `/api/audit-logs?limit=2&before=${encodeURIComponent(page1.body.nextCursor)}`,
    { token: org.token }
  );
  assert.equal(page2.status, 200);
  assert.ok(page2.body.items.length >= 1);
  const ids1 = page1.body.items.map((i) => i.id);
  const ids2 = page2.body.items.map((i) => i.id);
  for (const id of ids2) assert.ok(!ids1.includes(id), 'no overlap between pages');
});

test('audit list rejects bad pagination parameters', async () => {
  const org = await registerOrg('aud5');
  assert.equal((await jsonFetch(s.baseUrl, '/api/audit-logs?limit=999', { token: org.token })).status, 400);
  assert.equal((await jsonFetch(s.baseUrl, '/api/audit-logs?limit=abc', { token: org.token })).status, 400);
  assert.equal((await jsonFetch(s.baseUrl, '/api/audit-logs?from=notadate', { token: org.token })).status, 400);
  assert.equal((await jsonFetch(s.baseUrl, '/api/audit-logs?before=notadate', { token: org.token })).status, 400);
});

test('audit entries never contain password material', async () => {
  const org = await registerOrg('aud6');
  const logs = await jsonFetch(s.baseUrl, '/api/audit-logs', { token: org.token, limit: 100 });
  const serialized = JSON.stringify(logs.body);
  assert.ok(!serialized.includes('passwordHash'), 'no passwordHash in audit output');
  assert.ok(!serialized.includes('strong-pass-1'), 'no raw passwords in audit output');
  assert.ok(!serialized.includes('password":'), 'no password field in audit output');
});
