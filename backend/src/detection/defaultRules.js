'use strict';

const DetectionRule = require('../models/DetectionRule');

/**
 * Default rules for every new org. Thresholds come from env so operators
 * can tune the defaults without code changes (DETECT_* vars).
 */
async function seedDefaultRules({ orgId, userId, env }) {
  const rules = [
    {
      name: 'High CPU',
      description: `CPU above ${env.detectHighCpuPct}% for ${env.detectHighCpuSustainedMin} consecutive samples`,
      type: 'threshold',
      severity: 'medium',
      config: {
        metric: 'cpuPct',
        threshold: env.detectHighCpuPct,
        forSamples: env.detectHighCpuSustainedMin,
      },
    },
    {
      name: 'High memory',
      description: `Memory above ${env.detectHighMemPct}% for 2 consecutive samples`,
      type: 'threshold',
      severity: 'medium',
      config: { metric: 'memUsedPct', threshold: env.detectHighMemPct, forSamples: 2 },
    },
    {
      name: 'Suspicious process',
      description: 'Known offensive-security tooling detected in a process list',
      type: 'process_match',
      severity: 'high',
      config: {
        names: ['mimikatz.exe', 'psexec.exe', 'procdump.exe', 'pwdump.exe', 'nc.exe', 'ncat.exe'],
        match: 'contains',
      },
    },
    {
      name: 'Device offline',
      description: 'No heartbeat received for 15 minutes',
      type: 'device_offline',
      severity: 'low',
      config: { minutes: 15 },
    },
  ];

  await DetectionRule.insertMany(
    rules.map((r) => ({ ...r, orgId, createdBy: userId })),
    { ordered: false }
  );
}

module.exports = { seedDefaultRules };
