#!/usr/bin/env node
'use strict';

const os = require('os');
const { loadConfig, ConfigError, USAGE } = require('./config');
const { generateKeyPair } = require('./identity/signing');
const { saveIdentity, loadIdentity, loadState, activeKeychainKind } = require('./identity/store');
const { Client, TransportError } = require('./transport/client');
const { Agent, describeOs } = require('./agent');
const pkg = require('../package.json');

async function cmdEnroll(config) {
  const keyPair = generateKeyPair();
  const client = new Client({ baseUrl: config.serverUrl });
  const name = config.name || os.hostname();

  const res = await client.enroll({
    token: config.token,
    publicKey: keyPair.publicKeyPem,
    name,
    os: describeOs(),
    hostname: os.hostname(),
    agentVersion: pkg.version,
  });

  saveIdentity(config.dataDir, {
    deviceId: res.deviceId,
    publicKeyPem: keyPair.publicKeyPem,
    privateKeyPem: keyPair.privateKeyPem,
    serverUrl: config.serverUrl,
    name,
  });

  console.log(`enrolled device ${res.deviceId} as "${name}"`);
  console.log(`keychain: ${activeKeychainKind()} (state: ${config.dataDir})`);
  console.log('status: pending — an administrator must approve it before telemetry flows');
}

async function cmdRun(config) {
  const identity = loadIdentity(config.dataDir);
  if (!identity) {
    throw new ConfigError(['not enrolled yet — run "enroll" first']);
  }

  const agent = new Agent({ config, identity, logger: console });
  agent.start();
  console.log(`running against ${identity.serverUrl} as device ${identity.deviceId}`);

  const shutdown = () => {
    console.log('shutting down…');
    agent.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // Keep the process alive; timers drive the work.
  return new Promise(() => {});
}

function cmdStatus(config) {
  const state = loadState(config.dataDir);
  if (!state) {
    console.log('not enrolled');
    return;
  }
  const queuePath = require('path').join(config.dataDir, 'queue.json');
  let queueSize = 0;
  try {
    queueSize = (JSON.parse(require('fs').readFileSync(queuePath, 'utf8')).items || []).length;
  } catch {
    /* empty/absent queue */
  }
  console.log(`device:   ${state.deviceId}`);
  console.log(`name:     ${state.name || '-'}`);
  console.log(`server:   ${state.serverUrl}`);
  console.log(`keychain: ${state.keychain}`);
  console.log(`enrolled: ${state.enrolledAt}`);
  console.log(`queue:    ${queueSize} item(s) pending`);
}

async function main(argv) {
  let config;
  try {
    config = loadConfig({ argv });
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      if (!argv.length || argv.includes('--help') || argv.includes('-h')) console.error('\n' + USAGE);
      process.exitCode = 2;
      return;
    }
    throw err;
  }

  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }

  try {
    if (config.command === 'enroll') await cmdEnroll(config);
    else if (config.command === 'run') await cmdRun(config);
    else cmdStatus(config);
  } catch (err) {
    if (err instanceof TransportError) {
      const details = Array.isArray(err.details) ? `: ${err.details.join('; ')}` : '';
      console.error(`request failed (${err.code}${err.status ? ` ${err.status}` : ''}): ${err.message}${details}`);
    } else if (err instanceof ConfigError) {
      console.error(err.message);
    } else {
      console.error(err.stack || err.message);
    }
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = { main };
