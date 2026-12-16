'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const region = 'europe-central2';
const packageName = 'com.safehood.securityapp.pilot';

function pilotEnvironment(project, androidConfig) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || '') ||
      project === 'safehood-security-app' || project.startsWith('demo-')) {
    throw new Error('Podaj identyfikator osobnego projektu Firebase pilotażu.');
  }
  if (androidConfig?.project_info?.project_id !== project ||
      !Array.isArray(androidConfig.client) ||
      !androidConfig.client.some(c =>
        c?.client_info?.android_client_info?.package_name === packageName)) {
    throw new Error('google-services.json musi pochodzić z projektu pilotażu dla ' + packageName);
  }
  const base = `https://${region}-${project}.cloudfunctions.net`;
  return {SAFEHOOD_PROJECT_ID: project, SAFEHOOD_REGION: region,
    SAFEHOOD_BRIDGE_MODE: 'pilot',
    SAFEHOOD_PAIR_ENDPOINT: base + '/claimBridgePairing',
    SAFEHOOD_CONFIGURATION_ENDPOINT: base + '/getBridgeConfiguration',
    SAFEHOOD_FUNCTIONS_BASE_URL: base};
}

function main([project, action = 'check', ...args], {
  root = path.join(__dirname, '..'),
  platform = process.platform,
  run = spawnSync,
  log = console.log,
} = {}) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const env = pilotEnvironment(project, read('android/app/google-services.json'));
  const config = fs.existsSync(path.join(root, 'bridge/config.json')) ? read('bridge/config.json') : null;
  if (config && (config.projectId !== project || config.region !== region)) {
    throw new Error('Użyj osobnego katalogu roboczego pilotażu. Ten Bridge jest sparowany z innym backendem.');
  }
  if (action === 'check' && !args.length) {
    log(`Projekt: ${project}\nFunctions: ${env.SAFEHOOD_FUNCTIONS_BASE_URL}\nBridge: ${config ? 'skonfigurowany' : 'do sparowania'}`);
    return 0;
  }
  if (action === 'apk' && !args.length) {
    const buildArgs = ['build', 'apk', '--debug',
      `--dart-define=SAFEHOOD_PILOT_PROJECT=${project}`];
    const options = {cwd: root, stdio: 'inherit'};
    // On Windows Flutter on PATH is a batch file. The project ID is validated above.
    const result = platform === 'win32' ?
      run(`flutter ${buildArgs.join(' ')}`, [], {...options, shell: true}) :
      run('flutter', buildArgs, options);
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;

    const apk = path.join(root, 'build/app/outputs/flutter-apk/app-debug.apk');
    const artifact = fs.statSync(apk, {throwIfNoEntry: false});
    if (!artifact?.isFile() || artifact.size === 0) {
      throw new Error('Flutter nie zapisał testowego APK pilotażu.');
    }
    log(`APK pilotażu: ${apk}`);
    return 0;
  }
  const scripts = {pair: 'pair.js', verify: 'verify_pairing.js', start: 'supervisor.js'};
  if (!Object.hasOwn(scripts, action) || (action === 'pair' ? args.length !== 1 : args.length !== 0)) {
    throw new Error('Użycie: node tools/pilot_bridge.cjs PROJECT_ID check|apk|pair KOD|verify|start');
  }
  if (action !== 'pair' && !config) throw new Error('Najpierw sparuj Bridge kodem z aplikacji pilotażowej.');
  const result = run(process.execPath, [path.join(root, 'bridge', scripts[action]), ...args],
    {cwd: path.join(root, 'bridge'), env: {...process.env, ...env}, stdio: 'inherit'});
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = {main, pilotEnvironment};
