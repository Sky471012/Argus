'use strict';

const os = require('os');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readCpuTimes() {
  return os.cpus().reduce(
    (acc, c) => {
      acc.user += c.times.user;
      acc.nice += c.times.nice;
      acc.sys += c.times.sys;
      acc.idle += c.times.idle;
      acc.irq += c.times.irq;
      return acc;
    },
    { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 }
  );
}

/**
 * Samples CPU usage over `sampleMs` (os.loadavg is always 0 on Windows, so we
 * diff per-core tick counters) plus a memory snapshot.
 */
async function collectMetrics({ sampleMs = 500 } = {}) {
  const before = readCpuTimes();
  await sleep(sampleMs);
  const after = readCpuTimes();

  const idle = after.idle - before.idle;
  const total =
    idle +
    (after.user - before.user) +
    (after.nice - before.nice) +
    (after.sys - before.sys) +
    (after.irq - before.irq);

  const cpuPct = total > 0 ? Math.round(((total - idle) / total) * 1000) / 10 : 0;

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;

  return {
    cpuPct: Math.min(100, Math.max(0, cpuPct)),
    memUsedBytes: usedMem,
    memTotalBytes: totalMem,
    memUsedPct: totalMem > 0 ? Math.min(100, Math.round((usedMem / totalMem) * 1000) / 10) : 0,
    sampledForMs: sampleMs,
  };
}

module.exports = { collectMetrics };
