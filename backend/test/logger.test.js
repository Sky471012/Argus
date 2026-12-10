'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLogger, redact } = require('../src/lib/logger');

test('redact masks sensitive keys at any depth', () => {
  const input = {
    user: 'alice',
    password: 'hunter2',
    nested: { apiKey: 'sk-123', token: 'abc', ok: 1 },
    list: [{ privateKey: 'pem' }],
  };
  const out = redact(input);
  assert.equal(out.user, 'alice');
  assert.equal(out.password, '[redacted]');
  assert.equal(out.nested.apiKey, '[redacted]');
  assert.equal(out.nested.token, '[redacted]');
  assert.equal(out.nested.ok, 1);
  assert.equal(out.list[0].privateKey, '[redacted]');
});

test('logger respects level threshold', () => {
  const lines = [];
  const fake = { write: (l) => lines.push(l) };
  const origOut = process.stdout.write;
  const origErr = process.stderr.write;
  process.stdout.write = fake.write;
  process.stderr.write = fake.write;
  try {
    const logger = createLogger({ level: 'warn' });
    logger.debug('hidden');
    logger.info('hidden');
    logger.warn('visible', { path: '/x' });
    logger.error('visible-error');
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('visible'));
  assert.ok(lines[1].includes('visible-error'));
});

test('child loggers merge bindings and still redact', () => {
  const lines = [];
  const origOut = process.stdout.write;
  process.stdout.write = (l) => lines.push(l);
  try {
    const child = createLogger({ level: 'info' }).child({ mod: 'auth', jwtSecret: 'should-not-appear' });
    child.info('login', { userId: 'u1' });
  } finally {
    process.stdout.write = origOut;
  }
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.mod, 'auth');
  assert.equal(parsed.jwtSecret, '[redacted]');
  assert.equal(parsed.userId, 'u1');
});

test('child loggers are chainable — child of a child merges bindings', () => {
  const lines = [];
  const origOut = process.stdout.write;
  process.stdout.write = (l) => lines.push(l);
  try {
    const root = createLogger({ level: 'info' });
    const server = root.child({ mod: 'server' });
    const worker = server.child({ mod: 'worker' });
    worker.info('draining', { jobs: 3 });
  } finally {
    process.stdout.write = origOut;
  }
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.mod, 'worker', 'innermost binding wins');
  assert.equal(parsed.jobs, 3);
});
