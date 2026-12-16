'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {
  bridgeConfigPath, cloudProjectId, cloudRegion, cloudFunctionsBaseUrl,
} = require('../bridge/bridge_config');
const {readConfig, saveRtsp} = require('./start_dev_bridge.cjs');

const usage = 'Użycie: node tools/start_cloud_bridge.cjs check | pair KOD | verify | start | set-rtsp ID_KAMERY';

function main([action = 'check', ...args], {
  root = path.join(__dirname, '..'),
  run = spawnSync,
  log = console.log,
} = {}) {
  const requiredArgs = ['pair', 'set-rtsp'].includes(action) ? 1 : 0;
  if (!['check', 'pair', 'verify', 'start', 'set-rtsp'].includes(action) ||
      args.length !== requiredArgs) {
    throw new Error(usage);
  }
  if (action === 'pair' && !/^\d{4}-?\d{4}$/.test(args[0])) {
    throw new Error('Podaj ośmiocyfrowy kod parowania z aplikacji.');
  }

  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const android = read('android/app/google-services.json');
  if (read('.firebaserc').projects?.default !== cloudProjectId ||
      android?.project_info?.project_id !== cloudProjectId ||
      !Array.isArray(android.client) ||
      !android.client.some((app) =>
        app?.client_info?.android_client_info?.package_name === 'com.safehood.securityapp')) {
    throw new Error(`Konfiguracja projektu i aplikacji Android musi wskazywać ${cloudProjectId}.`);
  }

  const directory = path.join(root, 'bridge');
  const target = bridgeConfigPath(directory, 'cloud');
  const paired = fs.existsSync(target);
  if (paired && action !== 'pair') {
    const config = readConfig(target);
    if (config.projectId !== cloudProjectId || config.region !== cloudRegion) {
      throw new Error(`Sparuj Bridge kodem z projektu ${cloudProjectId}.`);
    }
  }
  if (action === 'check') {
    log(`Projekt: ${cloudProjectId}\nFunctions: ${cloudFunctionsBaseUrl}\nBridge: ${paired ? 'sparowany' : 'do sparowania'}`);
    return 0;
  }
  if (!paired && action !== 'pair') {
    throw new Error('Najpierw sparuj Bridge poleceniem node tools/start_cloud_bridge.cjs pair KOD.');
  }
  if (action === 'set-rtsp') {
    saveRtsp(args[0], target);
    return 0;
  }

  const scripts = {pair: 'pair.js', verify: 'verify_pairing.js', start: 'supervisor.js'};
  const env = {...process.env, SAFEHOOD_BRIDGE_MODE: 'cloud'};
  const result = run(process.execPath, [path.join(directory, scripts[action]), ...args],
    {cwd: directory, env, stdio: 'inherit'});
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`[SafeHood] ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {main};
