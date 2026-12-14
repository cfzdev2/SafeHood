'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {pilotEnvironment} = require('../pilot_bridge.cjs');
const project = 'safehood-pilot-example';
function config(projectId, id = 'com.safehood.securityapp.pilot') {
  return {project_info: {project_id: projectId}, client: [
    {client_info: {android_client_info: {package_name: id}}},
  ]};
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
