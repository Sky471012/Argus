'use strict';

const { execFile } = require('child_process');

function run(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });
}

/** Minimal CSV line parser (quotes + escaped quotes), enough for tasklist. */
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseTaskList(stdout) {
  const processes = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('INFO:')) continue;
    const cols = parseCsvLine(trimmed);
    // Image Name, PID, Session Name, Session#, Mem Usage
    if (cols.length < 5) continue;
    const pid = Number(cols[1]);
    if (!Number.isInteger(pid)) continue;
    const memKb = Number(String(cols[4]).replace(/[^\d]/g, ''));
    processes.push({
      pid,
      name: cols[0],
      memBytes: Number.isFinite(memKb) ? memKb * 1024 : 0,
    });
  }
  return processes;
}

function parsePsOutput(stdout) {
  const processes = [];
  for (const line of stdout.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(\d+)$/);
    if (!m) continue;
    processes.push({
      pid: Number(m[1]),
      name: m[2],
      memBytes: Number(m[3]) * 1024, // rss is in KB
    });
  }
  return processes;
}

/**
 * Snapshot of running processes. Windows: tasklist; POSIX: ps.
 * Any failure yields [] — telemetry gaps must never crash the agent.
 */
async function collectProcesses({ timeoutMs = 5000 } = {}) {
  try {
    if (process.platform === 'win32') {
      const out = await run('tasklist', ['/fo', 'csv', '/nh'], timeoutMs);
      return parseTaskList(out);
    }
    const out = await run('ps', ['-eo', 'pid=,comm=,rss='], timeoutMs);
    return parsePsOutput(out);
  } catch {
    return [];
  }
}

module.exports = { collectProcesses, parseTaskList, parsePsOutput };
