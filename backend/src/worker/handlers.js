'use strict';

const Metric = require('../models/Metric');
const ProcessEvent = require('../models/ProcessEvent');
const SystemProfile = require('../models/SystemProfile');
const { publish } = require('../realtime/bus');

const DAY_MS = 86_400_000;
const MAX_PROCESSES_PER_SNAPSHOT = 500;

function asObjectId(v) {
  // Job payload Mixed fields come back as strings — normalize for queries.
  const mongoose = require('mongoose');
  return mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : v;
}

function finiteNumber(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeProcesses(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_PROCESSES_PER_SNAPSHOT).map((p) => ({
    pid: finiteNumber(p && p.pid, 0),
    name: String((p && p.name) || 'unknown').slice(0, 200),
    memBytes: finiteNumber(p && p.memBytes, 0),
  }));
}

/**
 * Handler registry. Each handler receives (job, { env }) and must be
 * idempotent — jobs can be retried after partial failure.
 *
 * Detection (Phase 7): after telemetry is stored, the evaluator checks it
 * against the org's enabled rules. Detection failures are isolated — a
 * rule bug must never block telemetry ingestion.
 */
function makeHandlers({ env, evaluator: evaluatorArg, logger } = {}) {
  const { Evaluator } = require('../detection/evaluator');
  const evaluator = evaluatorArg || new Evaluator({ logger });
  const guard = (err) => {
    if (logger) logger.error('detection evaluation failed', { err });
  };

  return {
    'ingest.batch': async (job) => {
      // orgId/deviceId are top-level job fields; only the envelope is payload.
      const { orgId, deviceId } = job;
      const { items } = job.payload || {};
      const org = asObjectId(orgId);
      const device = asObjectId(deviceId);
      const storedPoints = [];
      let storedProcesses = null;

      for (const item of items || []) {
        const at = new Date(item.collectedAt);
        if (Number.isNaN(at.getTime())) continue;

        if (item.type === 'metrics') {
          const d = item.data || {};
          const cpuPct = Number(d.cpuPct);
          const memUsedPct = Number(d.memUsedPct);
          if (!Number.isFinite(cpuPct) || !Number.isFinite(memUsedPct)) continue;
          await Metric.updateOne(
            { deviceId: device, at },
            {
              $set: {
                orgId: org,
                cpuPct,
                memUsedPct,
                memUsedBytes: finiteNumber(d.memUsedBytes),
                memTotalBytes: finiteNumber(d.memTotalBytes),
                expiresAt: new Date(at.getTime() + env.metricsRetentionDays * DAY_MS),
              },
            },
            { upsert: true }
          );
          storedPoints.push({ at: at.toISOString(), cpuPct, memUsedPct });
        } else if (item.type === 'processes') {
          const d = item.data || {};
          const processes = sanitizeProcesses(d.processes);
          await ProcessEvent.updateOne(
            { deviceId: device, at },
            {
              $set: {
                orgId: org,
                count: finiteNumber(d.count, processes.length),
                processes,
                expiresAt: new Date(at.getTime() + env.processEventRetentionDays * DAY_MS),
              },
            },
            { upsert: true }
          );
          storedProcesses = processes;
        } else if (item.type === 'system') {
          await SystemProfile.updateOne(
            { deviceId: device },
            {
              $set: { orgId: org, profile: item.data || {}, updatedAt: new Date() },
              $setOnInsert: { createdAt: new Date() },
            },
            { upsert: true }
          );
        }
      }

      if (storedPoints.length) {
        publish('metrics:new', { orgId: String(orgId), deviceId: String(deviceId), points: storedPoints });
        await evaluator
          .evaluateMetrics({ orgId: String(orgId), deviceId: String(deviceId), points: storedPoints })
          .catch(guard);
      }
      if (storedProcesses) {
        await evaluator
          .evaluateProcesses({ orgId: String(orgId), deviceId: String(deviceId), processes: storedProcesses })
          .catch(guard);
      }
    },
  };
}

module.exports = { makeHandlers };
