'use strict';

const os = require('os');

/** Static facts about the machine, collected once at enroll/first run. */
function collectSystem() {
  const cpus = os.cpus();
  const interfaces = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (!a.internal && a.family === 'IPv4') {
        interfaces.push({ name, address: a.address, mac: a.mac });
      }
    }
  }
  return {
    platform: process.platform,
    osType: os.type(),
    release: os.release(),
    arch: os.arch(),
    hostname: os.hostname(),
    cpuModel: cpus.length ? cpus[0].model : null,
    cpuCount: cpus.length,
    totalMemBytes: os.totalmem(),
    uptimeSec: Math.round(os.uptime()),
    networkInterfaces: interfaces,
  };
}

module.exports = { collectSystem };
