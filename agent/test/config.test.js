'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadConfig, parseArgs, ConfigError, USAGE } = require('../src/config');
const { saveIdentity } = require('../src/identity/store');
const { generateKeyPair } = require('../src/identity/signing');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'argus-cfg-'));
}

test('parseArgs handles --key value, --key=value, flags and positionals', () => {
  const a = parseArgs(['enroll', '--server', 'http://x:1', '--name=WS-01', '--verbose', 'extra']);
  assert.deepEqual(a._, ['enroll', 'extra']);
  assert.equal(a.server, 'http://x:1');
  assert.equal(a.name, 'WS-01');
  assert.equal(a.verbose, true);
});

test('enroll requires command, server and token', () => {
  assert.throws(() => loadConfig({ argv: [], env: {} }), (err) => {
    assert.ok(err instanceof ConfigError);
    assert.ok(err.problems.some((p) => p.includes('command is required')));
    return true;
  });

  assert.throws(
    () => loadConfig({ argv: ['enroll'], env: {} }),
    (err) => {
      assert.ok(err.problems.some((p) => p.includes('server URL')));
      assert.ok(err.problems.some((p) => p.includes('enrollment token')));
      return true;
    }
  );
});

test('rejects unknown commands and invalid URLs', () => {
  assert.throws(() => loadConfig({ argv: ['launch'], env: {} }), /unknown command/);
  assert.throws(
    () => loadConfig({ argv: ['enroll', '--server', 'not a url', '--token', 't'.repeat(30)], env: {} }),
    /valid URL/
  );
  assert.throws(
    () => loadConfig({ argv: ['enroll', '--server', 'ftp://x', '--token', 't'.repeat(30)], env: {} }),
    /http\(s\)/
  );
});

test('env vars supply server and token; flags win over env', () => {
  const cfg = loadConfig({
    argv: ['enroll', '--server', 'http://flag:1', '--token', 'from-flag'],
    env: { ARGUS_SERVER_URL: 'http://env:2', ARGUS_ENROLL_TOKEN: 'from-env' },
  });
  assert.equal(cfg.serverUrl, 'http://flag:1');
  assert.equal(cfg.token, 'from-flag');
});

test('saved state supplies server for run/status without flags', () => {
  const dir = tmpDir();
  try {
    const { publicKeyPem, privateKeyPem } = generateKeyPair();
    saveIdentity(dir, {
      deviceId: 'd1',
      publicKeyPem,
      privateKeyPem,
      serverUrl: 'http://saved:4000',
      name: 'Saved WS',
    });
    const cfg = loadConfig({ argv: ['run'], env: {}, dataDir: dir });
    assert.equal(cfg.serverUrl, 'http://saved:4000');
    assert.equal(cfg.name, 'Saved WS');

    const status = loadConfig({ argv: ['status'], env: {}, dataDir: dir });
    assert.equal(status.command, 'status');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run without enrollment fails fast with guidance', () => {
  const dir = tmpDir();
  try {
    assert.throws(() => loadConfig({ argv: ['run'], env: {}, dataDir: dir }), /run "enroll" first/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('interval flags are validated', () => {
  assert.throws(
    () => loadConfig({ argv: ['enroll', '--server', 'http://x', '--token', 't'.repeat(30), '--heartbeat-ms', '5'], env: {} }),
    /heartbeat-ms/
  );
  assert.throws(
    () => loadConfig({ argv: ['run'], env: { ARGUS_METRICS_MS: 'abc' }, dataDir: tmpDir() }),
    ConfigError
  );
});

test('USAGE documents every command', () => {
  for (const word of ['enroll', 'run', 'status', '--server', '--token', '--data-dir']) {
    assert.ok(USAGE.includes(word), `USAGE missing ${word}`);
  }
});
