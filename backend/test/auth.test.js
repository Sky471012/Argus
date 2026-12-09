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

const DB = 'argus_test_auth';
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

test('register creates organization, admin user and returns a token', async () => {
  const email = `admin-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: 'Acme Corp', name: 'Alice Admin', email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 201);
  assert.ok(res.body.token, 'token returned');
  assert.equal(res.body.user.role, 'admin');
  assert.equal(res.body.user.email, email);
  assert.equal(res.body.org.name, 'Acme Corp');
  assert.equal(res.body.user.passwordHash, undefined, 'password hash never serialized');

  const me = await jsonFetch(s.baseUrl, '/api/auth/me', { token: res.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, email);
  assert.equal(me.body.org.name, 'Acme Corp');
});

test('register rejects duplicate email', async () => {
  const email = `dup-${unique()}@example.com`;
  const body = { orgName: 'Org One', name: 'User One', email, password: 'strong-pass-1' };
  const first = await jsonFetch(s.baseUrl, '/api/auth/register', { method: 'POST', body });
  assert.equal(first.status, 201);
  const second = await jsonFetch(s.baseUrl, '/api/auth/register', { method: 'POST', body });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'EMAIL_TAKEN');
});

test('register validates input', async () => {
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: 'x', name: '', email: 'not-an-email', password: 'short' },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(res.body.error.details));
  assert.ok(res.body.error.details.length >= 3, 'reports multiple field errors');
});

test('register rejects unknown extra fields silently (no persistence)', async () => {
  const email = `extra-${unique()}@example.com`;
  const res = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      orgName: 'Extra Org',
      name: 'Eve',
      email,
      password: 'strong-pass-1',
      role: 'superadmin',
      isAdmin: true,
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'admin', 'role always forced to admin on register');
});

test('login succeeds with correct password', async () => {
  const email = `login-${unique()}@example.com`;
  await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: 'Login Org', name: 'Bob', email, password: 'strong-pass-1' },
  });
  const res = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email, password: 'strong-pass-1' },
  });
  assert.equal(res.status, 200);
  assert.ok(res.body.token);
  assert.equal(res.body.user.email, email);
  assert.ok(res.body.user.lastLoginAt, 'lastLoginAt recorded');
});

test('login rejects wrong password and unknown email with the same error', async () => {
  const email = `wrong-${unique()}@example.com`;
  await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: 'W Org', name: 'W', email, password: 'strong-pass-1' },
  });
  const badPw = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email, password: 'wrong-password' },
  });
  const unknown = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: `ghost-${unique()}@example.com`, password: 'wrong-password' },
  });
  assert.equal(badPw.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(badPw.body.error.code, unknown.body.error.code, 'no user enumeration via error code');
  assert.equal(badPw.body.error.message, unknown.body.error.message, 'no user enumeration via message');
});

test('disabled account cannot login', async () => {
  const email = `disabled-${unique()}@example.com`;
  const reg = await jsonFetch(s.baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { orgName: 'Dis Org', name: 'D', email, password: 'strong-pass-1' },
  });
  const token = reg.body.token;

  // Disable via admin self-update is blocked for last admin, so create a
  // second admin first, then disable the first through the users API.
  const email2 = `disabled2-${unique()}@example.com`;
  const created = await jsonFetch(s.baseUrl, '/api/users', {
    method: 'POST',
    token,
    body: { name: 'Second Admin', email: email2, password: 'strong-pass-1', role: 'admin' },
  });
  assert.equal(created.status, 201);
  const disabled = await jsonFetch(s.baseUrl, `/api/users/${created.body.user.id}`, {
    method: 'PATCH',
    token,
    body: { status: 'disabled' },
  });
  assert.equal(disabled.status, 200);

  const login = await jsonFetch(s.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: email2, password: 'strong-pass-1' },
  });
  assert.equal(login.status, 403);
  assert.equal(login.body.error.code, 'ACCOUNT_DISABLED');
});

test('requests without a token are rejected', async () => {
  const res = await jsonFetch(s.baseUrl, '/api/auth/me');
  assert.equal(res.status, 401);
  const bogus = await jsonFetch(s.baseUrl, '/api/auth/me', { token: 'not.a.jwt' });
  assert.equal(bogus.status, 401);
  const tampered = await jsonFetch(s.baseUrl, '/api/auth/me', {
    token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.signature',
  });
  assert.equal(tampered.status, 401);
});
