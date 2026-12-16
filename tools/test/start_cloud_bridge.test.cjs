'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const test = require('node:test');
const {main} = require('../start_cloud_bridge.cjs');

const projectId = 'safehood-security-app';
const region = 'europe-central2';
const baseUrl = `https://${region}-${projectId}.cloudfunctions.net`;
const local = JSON.stringify({projectId, region, bridgeId: 'local-bridge',
  bridgeSecret: 'local-test-secret',
  cameraRtspUrls: {camera: 'rtsp://192.168.10.11:554/stream'}});

function workspace(t, androidProject = projectId) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehood-cloud-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const androidApp = path.join(root, 'android', 'app');
  fs.mkdirSync(androidApp, {recursive: true});
  fs.mkdirSync(path.join(root, 'bridge'));
  fs.writeFileSync(path.join(root, '.firebaserc'),
    JSON.stringify({projects: {default: projectId}}));
  fs.writeFileSync(path.join(androidApp, 'google-services.json'), JSON.stringify({
    project_info: {project_id: androidProject},
    client: [{client_info: {android_client_info: {package_name: 'com.safehood.securityapp'}}}],
  }));
  fs.writeFileSync(path.join(root, 'bridge', 'config.json'), local);
  return root;
}

test('requires a separate cloud pairing in the configured Android project', (t) => {
  const root = workspace(t);
  const run = () => assert.fail('Bridge should not start');
  const logs = [];
  assert.equal(main(['check'], {root, run, log: message => logs.push(message)}), 0);
  assert.match(logs[0], /do sparowania/);
  assert.throws(() => main(['start'], {root, run}), /Najpierw sparuj/);
  assert.throws(() => main(['pair', 'old-code'], {root, run}), /ośmiocyfrowy/);
  assert.throws(() => main(['pair', '1234-5678'], {
    root: workspace(t, 'different-project'), run,
  }), /Konfiguracja projektu/);
});

test('cloud pairing and RTSP retain the local configuration', (t) => {
  const root = workspace(t);
  const files = [
    'bridge/bridge_config.js', 'bridge/pair.js', 'bridge/verify_pairing.js',
    'bridge/secure_endpoint.js', 'bridge/camera_monitoring_inputs.js',
    'bridge/camera_endpoint_recovery.js', 'tools/start_cloud_bridge.cjs',
    'tools/start_dev_bridge.cjs',
  ];
  for (const file of files) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(path.resolve(__dirname, '../..', file), target);
  }
  const stub = path.join(root, 'firebase-stub.cjs');
  fs.writeFileSync(stub, `
const assert = require('node:assert/strict');
globalThis.fetch = async (url, request) => {
  if (url === '${baseUrl}/claimBridgePairing') {
    assert.equal(JSON.parse(request.body).code, '1234-5678');
    return Response.json({bridgeId: 'cloud-bridge', bridgeSecret: 'cloud-test-secret'});
  }
  assert.equal(url, '${baseUrl}/getBridgeConfiguration');
  assert.equal(request.headers['x-safehood-bridge-id'], 'cloud-bridge');
  assert.equal(request.headers.Authorization, 'Bearer cloud-test-secret');
  return Response.json({ok: true, bridgeId: 'cloud-bridge', cameraCount: 0});
};
`);
  const run = (node, args, options) => {
    assert.equal(options.env.SAFEHOOD_BRIDGE_MODE, 'cloud');
    const result = spawnSync(node, ['--require', stub, ...args], {
      ...options, stdio: 'pipe', encoding: 'utf8',
      env: {...options.env,
        SAFEHOOD_PAIR_ENDPOINT: 'http://127.0.0.1:5001/claimBridgePairing',
        SAFEHOOD_CONFIGURATION_ENDPOINT: 'http://127.0.0.1:5001/getBridgeConfiguration'},
    });
    assert.equal(result.status, 0, result.stderr);
    return result;
  };
  assert.equal(main(['pair', '1234-5678'], {root, run}), 0);
  assert.equal(main(['verify'], {root, run}), 0);
  assert.equal(main(['start'], {root, run: (node, args, options) => {
    assert.equal(node, process.execPath);
    assert.deepEqual(args, [path.join(root, 'bridge', 'supervisor.js')]);
    assert.equal(options.env.SAFEHOOD_BRIDGE_MODE, 'cloud');
    return {status: 0};
  }}), 0);

  const rtsp = 'rtsp://192.168.100.11:554/stream';
  const result = spawnSync(process.execPath, [
    path.join(root, 'tools', 'start_cloud_bridge.cjs'), 'set-rtsp', 'cloud-camera',
  ], {cwd: root, input: rtsp, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(fs.readFileSync(path.join(root, 'bridge', 'cloud-config.json')));
  assert.equal(config.projectId, projectId);
  assert.equal(config.region, region);
  assert.equal(config.bridgeId, 'cloud-bridge');
  assert.equal(config.cameraRtspUrls['cloud-camera'], rtsp);
  assert.equal(fs.readFileSync(path.join(root, 'bridge', 'config.json'), 'utf8'), local);
});
