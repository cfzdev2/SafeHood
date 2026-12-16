'use strict';

const fs = require('node:fs');
const path = require('node:path');

const cloudProjectId = 'safehood-security-app';
const cloudRegion = 'europe-central2';
const cloudFunctionsBaseUrl = `https://${cloudRegion}-${cloudProjectId}.cloudfunctions.net`;

function bridgeConfigPath(directory = __dirname, mode = process.env.SAFEHOOD_BRIDGE_MODE) {
  return path.join(directory, mode === 'cloud' ? 'cloud-config.json' : 'config.json');
}

function writeBridgeConfig(target, update) {
  const temporary = `${target}.tmp`;
  const descriptor = fs.openSync(temporary, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(descriptor, `${JSON.stringify(update(), null, 2)}\n`);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, target);
  } catch (error) {
    fs.rmSync(temporary, {force: true});
    throw error;
  }
}

module.exports = {
  bridgeConfigPath, writeBridgeConfig, cloudProjectId, cloudRegion, cloudFunctionsBaseUrl,
};
