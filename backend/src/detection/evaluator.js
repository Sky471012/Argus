'use strict';

const DetectionRule = require('../models/DetectionRule');
const Alert = require('../models/Alert');
const Device = require('../models/Device');
const { publish } = require('../realtime/bus');
const { alertView } = require('./alertView');

const LIVE = ['open', 'acknowledged'];

/**
 * Closes any live device_offline alert for a device — called from the
 * heartbeat route when a device checks back in.
 */
async function resolveOfflineAlerts({ orgId, deviceId }) {
  const open = await Alert.find({
    orgId,
    deviceId,
    type: 'device_offline',
    status: { $in: LIVE },
  });
  for (const alert of open) {
    alert.status = 'resolved';
    alert.resolvedAt = new Date();
    alert.resolvedReason = 'device back online';
    await alert.save();
    publish('alert:updated', { orgId: String(alert.orgId), alert: alertView(alert) });
  }
  return open.length;
}

/**
 * Detection engine. Runs in the backend process alongside the job worker:
 *   - evaluateMetrics / evaluateProcesses: called by the ingest handler
 *   - checkOffline: called on a timer (startOfflineWatch)
 *
 * Threshold "sustained" state lives in an in-memory Map keyed by
 * rule+device — a backend restart simply starts the streak over, which is
 * acceptable for a consecutive-sample counter.
 */
class Evaluator {
  constructor({ logger, investigator } = {}) {
    this.log = logger;
    this.investigator = investigator || null;
    this._counters = new Map();
    this._offlineTimer = null;
  }

  async evaluateMetrics({ orgId, deviceId, points }) {
    if (!Array.isArray(points) || !points.length) return;
    const rules = await DetectionRule.find({ orgId, enabled: true, type: 'threshold' }).lean();
    if (!rules.length) return;
    const deviceName = await deviceNameOf(orgId, deviceId);

    for (const rule of rules) {
      const metric = rule.config && rule.config.metric;
      const limit = Number(rule.config && rule.config.threshold);
      const need = Math.max(1, Number(rule.config && rule.config.forSamples) || 1);

      for (const p of points) {
        const value = Number(p[metric]);
        const key = `${orgId}:${deviceId}:${rule._id}`;
        if (Number.isFinite(value) && value > limit) {
          const streak = (this._counters.get(key) || 0) + 1;
          this._counters.set(key, streak);
          if (streak >= need) {
            await this._raise({
              orgId,
              deviceId,
              deviceName,
              rule,
              title: `${rule.name}: ${metric} at ${value}%`,
              message:
                `${metric} reached ${value}% (threshold ${limit}%) on ${deviceName}` +
                (need > 1 ? ` for ${streak} consecutive samples` : '') + '.',
              evidence: { metric, value, threshold: limit, streak, at: p.at },
              at: new Date(p.at),
            });
          }
        } else {
          this._counters.set(key, 0);
        }
      }
    }
  }

  async evaluateProcesses({ orgId, deviceId, processes }) {
    if (!Array.isArray(processes) || !processes.length) return;
    const rules = await DetectionRule.find({ orgId, enabled: true, type: 'process_match' }).lean();
    if (!rules.length) return;
    const deviceName = await deviceNameOf(orgId, deviceId);

    for (const rule of rules) {
      const names = Array.isArray(rule.config && rule.config.names) ? rule.config.names : [];
      if (!names.length) continue;
      const exact = rule.config.match === 'exact';

      const matched = processes.filter((p) => {
        const name = String((p && p.name) || '').toLowerCase();
        if (!name) return false;
        return exact ? names.includes(name) : names.some((n) => name.includes(n));
      });
      if (!matched.length) continue;

      const shown = matched.slice(0, 5).map((p) => `${p.name} (PID ${p.pid})`).join(', ');
      await this._raise({
        orgId,
        deviceId,
        deviceName,
        rule,
        title: `${rule.name}: ${matched.length} matching process(es)`,
        message: `Detected on ${deviceName}: ${shown}${matched.length > 5 ? '…' : ''}.`,
        evidence: { matched: matched.slice(0, 20), snapshotCount: processes.length },
        at: new Date(),
      });
    }
  }

  /**
   * Scans every org's enabled device_offline rules for active devices that
   * missed their heartbeat window (including approved devices that never
   * checked in). Safe to call repeatedly — live alerts are deduped.
   */
  async checkOffline({ now = Date.now() } = {}) {
    const rules = await DetectionRule.find({ enabled: true, type: 'device_offline' }).lean();
    for (const rule of rules) {
      const minutes = Number(rule.config && rule.config.minutes) || 15;
      const cutoff = new Date(now - minutes * 60_000);
      const devices = await Device.find({
        orgId: rule.orgId,
        status: 'active',
        $or: [{ lastSeenAt: { $lt: cutoff } }, { lastSeenAt: null, approvedAt: { $lt: cutoff } }],
      }).lean();

      for (const d of devices) {
        const lastSeen = d.lastSeenAt ? new Date(d.lastSeenAt).toISOString() : 'never';
        await this._raise({
          orgId: rule.orgId,
          deviceId: d._id,
          deviceName: d.name,
          rule,
          title: `${rule.name}: ${d.name} is offline`,
          message: `No heartbeat from ${d.name} for over ${minutes} minutes (last seen ${lastSeen}).`,
          evidence: { lastSeenAt: d.lastSeenAt || null, cutoffMinutes: minutes },
          at: new Date(now),
        });
      }
    }
  }

  startOfflineWatch(intervalMs = 15_000) {
    if (this._offlineTimer) return;
    this._offlineTimer = setInterval(() => {
      this.checkOffline().catch((err) => {
        if (this.log) this.log.error('offline check failed', { err });
      });
    }, intervalMs);
    if (this._offlineTimer.unref) this._offlineTimer.unref();
  }

  stopOfflineWatch() {
    if (this._offlineTimer) clearInterval(this._offlineTimer);
    this._offlineTimer = null;
  }

  /**
   * Creates an alert, or bumps the existing live one for the same
   * rule+device (repeated hits are evidence of an ongoing condition, not
   * new findings). Publishes alert:new only on creation.
   */
  async _raise({ orgId, deviceId, deviceName, rule, title, message, evidence, at }) {
    const seenAt = at || new Date();
    const existing = await Alert.findOne({
      ruleId: rule._id,
      deviceId,
      status: { $in: LIVE },
    });

    if (existing) {
      existing.count += 1;
      existing.lastSeenAt = seenAt;
      existing.message = message;
      existing.evidence = evidence;
      await existing.save();
      return existing;
    }

    const alert = await Alert.create({
      orgId,
      deviceId,
      ruleId: rule._id,
      ruleName: rule.name,
      deviceName,
      type: rule.type,
      severity: rule.severity,
      status: 'open',
      title,
      message,
      evidence,
      count: 1,
      firstSeenAt: seenAt,
      lastSeenAt: seenAt,
    });

    publish('alert:new', { orgId: String(orgId), alert: alertView(alert) });
    if (this.log) this.log.info('alert raised', { alertId: String(alert._id), rule: rule.name, deviceName });
    // AI investigation is fire-and-forget: a slow/absent model must never
    // delay detection. schedule() no-ops when AI is not configured.
    if (this.investigator) this.investigator.schedule(alert);
    return alert;
  }
}

async function deviceNameOf(orgId, deviceId) {
  const d = await Device.findOne({ _id: deviceId, orgId }).lean();
  return d ? d.name : 'device';
}

module.exports = { Evaluator, resolveOfflineAlerts };
