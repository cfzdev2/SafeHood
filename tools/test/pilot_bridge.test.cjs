'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {main, pilotEnvironment} = require('../pilot_bridge.cjs');
const project = 'safehood-pilot-example';
function config(projectId, id = 'com.safehood.securityapp.pilot') {
  return {project_info: {project_id: projectId}, client: [
    {client_info: {android_client_info: {package_name: id}}},
  ]};
}
function worktree(t, androidConfig = config(project)) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safehood-pilot-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const androidApp = path.join(root, 'android', 'app');
  fs.mkdirSync(androidApp, {recursive: true});
  fs.writeFileSync(path.join(androidApp, 'google-services.json'),
    JSON.stringify(androidConfig));
  return root;
}

test('pairing, verification and the worker target the same pilot', () => {
  const env = pilotEnvironment(project, config(project));
  const url = 'https://europe-central2-safehood-pilot-example.cloudfunctions.net';
  assert.equal(env.SAFEHOOD_FUNCTIONS_BASE_URL, url);
  assert.equal(env.SAFEHOOD_PAIR_ENDPOINT, url + '/claimBridgePairing');
  assert.equal(env.SAFEHOOD_CONFIGURATION_ENDPOINT, url + '/getBridgeConfiguration');
});
test('rejects dev, emulator, mismatched projects and the regular Android app', () => {
  for (const id of ['safehood-security-app', 'demo-safehood-test', 'a/b']) {
    assert.throws(() => pilotEnvironment(id, config(id)));
  }
  assert.throws(() => pilotEnvironment(project, config('other-project')));
  assert.throws(() => pilotEnvironment(project, config(project, 'com.safehood.securityapp')));
});

for (const platform of ['linux', 'win32']) {
  test(`builds an APK for the verified pilot on ${platform} before Bridge pairing`, (t) => {
    const root = worktree(t);
    const apk = path.join(root, 'build/app/outputs/flutter-apk/app-debug.apk');
    const calls = [];
    const messages = [];
    const status = main([project, 'apk'], {root, platform,
      run: (command, args, options) => {
        calls.push({command, args, options});
        fs.mkdirSync(path.dirname(apk), {recursive: true});
        fs.writeFileSync(apk, 'test artifact');
        return {status: 0};
      },
      log: (message) => messages.push(message),
    });

    const options = {cwd: root, stdio: 'inherit'};
    const args = ['build', 'apk', '--debug',
      '--dart-define=SAFEHOOD_PILOT_PROJECT=' + project];
    assert.deepEqual(calls, platform === 'win32' ? [{
      command: `flutter ${args.join(' ')}`, args: [],
      options: {...options, shell: true},
    }] : [{command: 'flutter', args, options}]);
    assert.equal(status, 0);
    assert.deepEqual(messages, [`APK pilotażu: ${apk}`]);
  });
}

test('rejects a mismatched Firebase config and extra flags before building', (t) => {
  const wrongRoot = worktree(t, config('other-project'));
  const rightRoot = worktree(t);
  const run = () => assert.fail('Flutter should not run');
  assert.throws(() => main([project, 'apk'], {root: wrongRoot, run}),
    /google-services\.json/);
  assert.throws(() => main([project, 'apk', '--debug'], {root: rightRoot, run}),
    /Użycie/);
});

test('reports an APK only after a successful build that produces a file', (t) => {
  const root = worktree(t);
  const log = () => assert.fail('No APK should be announced');
  assert.equal(main([project, 'apk'], {root, run: () => ({status: 2}), log}), 2);
  assert.throws(() => main([project, 'apk'], {
    root, run: () => ({status: 0}), log,
  }), /nie zapisał testowego APK/);
});
