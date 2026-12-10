'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { collectSystem } = require('../src/collectors/system');
const { collectMetrics } = require('../src/collectors/metrics');
const { collectProcesses, parseTaskList, parsePsOutput } = require('../src/collectors/processes');

test('collectSystem returns the expected profile shape', () => {
  const sys = collectSystem();
  assert.equal(typeof sys.platform, 'string');
  assert.equal(typeof sys.hostname, 'string');
  assert.ok(sys.hostname.length > 0);
  assert.ok(Number.isInteger(sys.cpuCount) && sys.cpuCount >= 1);
  assert.equal(typeof sys.cpuModel, 'string');
  assert.ok(sys.totalMemBytes > 0);
  assert.ok(Array.isArray(sys.networkInterfaces));
  for (const iface of sys.networkInterfaces) {
    assert.ok(iface.name && iface.address && iface.mac);
    assert.ok(!iface.internal, 'internal loopback excluded');
  }
});

test('collectMetrics samples CPU and memory within sane bounds', async () => {
  const m = await collectMetrics({ sampleMs: 200 });
  assert.ok(m.cpuPct >= 0 && m.cpuPct <= 100, `cpuPct ${m.cpuPct}`);
  assert.ok(m.memUsedPct >= 0 && m.memUsedPct <= 100, `memUsedPct ${m.memUsedPct}`);
  assert.ok(m.memUsedBytes > 0 && m.memUsedBytes <= m.memTotalBytes);
  assert.equal(m.sampledForMs, 200);
  assert.ok(m.memTotalBytes > 0);
});

test('collectMetrics respects the sampling window', async () => {
  const start = Date.now();
  await collectMetrics({ sampleMs: 300 });
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 280, `expected >=280ms, got ${elapsed}ms`);
});

test('collectProcesses returns an array of {pid, name, memBytes}', async () => {
  const procs = await collectProcesses({ timeoutMs: 5000 });
  assert.ok(Array.isArray(procs));
  if (procs.length > 0) {
    const p = procs[0];
    assert.ok(Number.isInteger(p.pid) && p.pid >= 0);
    assert.equal(typeof p.name, 'string');
    assert.ok(p.name.length > 0);
    assert.ok(Number.isFinite(p.memBytes) && p.memBytes >= 0);
  }
});

test('collectProcesses returns [] when the command fails', async () => {
  const procs = await collectProcesses({ timeoutMs: -1 }); // invalid timeout → error → []
  assert.deepEqual(procs, []);
});

test('parseTaskList handles quoted CSV with comma thousands separators', () => {
  const csv = [
    '"System Idle Process","0","Services","0","8 K"',
    '"chrome.exe","1234","Console","1","1,234,567 K"',
    '"weird,""quoted"".exe","99","Console","1","512 K"',
    'INFO: No tasks are running which match the specified criteria.',
    '',
  ].join('\r\n');
  const out = parseTaskList(csv);
  assert.equal(out.length, 3, 'INFO line skipped');
  assert.deepEqual(out[0], { pid: 0, name: 'System Idle Process', memBytes: 8 * 1024 });
  assert.equal(out[1].name, 'chrome.exe');
  assert.equal(out[1].memBytes, 1234567 * 1024, 'comma-separated KB parsed');
  assert.equal(out[2].name, 'weird,"quoted".exe');
});

test('parsePsOutput parses pid/comm/rss rows', () => {
  const out = parsePsOutput('  1 systemd 1024\n  423 node 2048\n9999 my-app 512\n');
  assert.equal(out.length, 3);
  assert.deepEqual(out[0], { pid: 1, name: 'systemd', memBytes: 1024 * 1024 });
  assert.deepEqual(out[1], { pid: 423, name: 'node', memBytes: 2048 * 1024 });
  assert.deepEqual(out[2], { pid: 9999, name: 'my-app', memBytes: 512 * 1024 });
});
