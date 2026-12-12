'use strict';

const Alert = require('../models/Alert');
const Device = require('../models/Device');
const Metric = require('../models/Metric');
const ProcessEvent = require('../models/ProcessEvent');
const SystemProfile = require('../models/SystemProfile');
const { chatCompletion, AiError } = require('../services/aiClient');
const { alertView } = require('./alertView');
const { publish } = require('../realtime/bus');

const SYSTEM_PROMPT = [
  'You are a security operations analyst at Argus, an endpoint monitoring platform.',
  'You receive one alert as JSON with device identity and recent telemetry.',
  'Write an investigation note in markdown with exactly these sections:',
  '**Assessment** — 1-2 sentences: is this likely a real threat or operational noise, and why, based on the data.',
  '**Recommended actions** — 2-5 concrete bullets an admin should take now.',
  'Be specific to the device and evidence provided. No preamble. Max 200 words.',
].join(' ');

/**
 * Gathers the operational context the model needs: the alert itself, the
 * device record, the last hour of metrics, the latest process snapshot and
 * the system profile. Everything is org-scoped and size-capped so prompts
 * stay small and no unrelated tenant data can leak in.
 */
async function buildContext({ orgId, deviceId, alert }) {
  const [device, metrics, processes, profile] = await Promise.all([
    Device.findOne({ _id: deviceId, orgId })
      .select('name hostname os status lastSeenAt agentVersion createdAt')
      .lean(),
    Metric.find({ deviceId })
      .sort({ at: -1 })
      .limit(60)
      .select('at cpuPct memUsedPct')
      .lean(),
    ProcessEvent.find({ deviceId })
      .sort({ at: -1 })
      .limit(1)
      .select('at count processes')
      .lean(),
    SystemProfile.findOne({ deviceId }).select('profile updatedAt').lean(),
  ]);

  const alertLike = alertView(alert);
  return {
    alert: {
      title: alertLike.title,
      message: alertLike.message,
      severity: alertLike.severity,
      type: alertLike.type,
      rule: alertLike.ruleName,
      hits: alertLike.count,
      firstSeenAt: alertLike.firstSeenAt,
      lastSeenAt: alertLike.lastSeenAt,
      evidence: alertLike.evidence,
    },
    device: device || null,
    recentMetrics: metrics.slice(0, 60).reverse(),
    latestProcesses: processes[0]
      ? {
          at: processes[0].at,
          count: processes[0].count,
          processes: (processes[0].processes || []).slice(0, 30),
        }
      : null,
    systemProfile: profile ? profile.profile : null,
  };
}

/**
 * Investigates one alert with the AI provider and persists the note onto
 * the alert document. Safe to call repeatedly (re-analysis overwrites).
 * Returns the updated view, or null when AI is not configured.
 */
async function investigateAlert({ env, logger, alert }) {
  if (!env.aiEnabled) return null;

  const context = await buildContext({
    orgId: alert.orgId,
    deviceId: alert.deviceId,
    alert,
  });

  const { text, model } = await chatCompletion({
    env,
    system: SYSTEM_PROMPT,
    user: JSON.stringify(context),
  });

  alert.aiSummary = text;
  alert.aiModel = model;
  alert.aiAnalyzedAt = new Date();
  await alert.save();

  if (logger) {
    logger.info('alert investigated', { alertId: String(alert._id), model });
  }
  publish('alert:updated', { orgId: String(alert.orgId), alert: alertView(alert) });
  return alertView(alert);
}

/**
 * Fire-and-forget wrapper used when an alert is raised: never throws, so
 * detection can never be blocked by the AI path.
 */
function scheduleInvestigation({ env, logger, alert }) {
  if (!env.aiEnabled) return Promise.resolve(null);
  return investigateAlert({ env, logger, alert }).catch((err) => {
    if (logger) logger.warn('auto investigation failed', { alertId: String(alert._id), err });
    return null;
  });
}

function createInvestigator({ env, logger } = {}) {
  return {
    enabled: () => env.aiEnabled,
    investigate: (alert) => investigateAlert({ env, logger, alert }),
    schedule: (alert) => scheduleInvestigation({ env, logger, alert }),
  };
}

module.exports = { createInvestigator, investigateAlert, scheduleInvestigation, buildContext, AiError };
