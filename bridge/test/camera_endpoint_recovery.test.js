'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {CameraEndpointRecovery, createRecoveringCameraResolver,
  deviceIdentity, privateEndpoint, matchingEndpoints} =
  require('../camera_endpoint_recovery');
const id = '12345678-1234-1234-1234-123456789abc';
const reply = (identity, address, message = 'probe') => `<Envelope><RelatesTo>uuid:${message}</RelatesTo><ProbeMatch><EndpointReference><Address>urn:uuid:${identity}</Address></EndpointReference><XAddrs>${address}</XAddrs></ProbeMatch></Envelope>`;

test('endpoint recovery matches a stable device and its probe, never its name or nearest IP', () => {
  assert.equal(deviceIdentity('NVT'), null);
  assert.equal(deviceIdentity('onvif-192.168.1.9'), null);
  assert.equal(deviceIdentity(`urn:uuid:${id}`), id);
  assert.equal(privateEndpoint('https://example.com/onvif'), null);
  assert.equal(privateEndpoint('http://user:pass@192.168.1.12/onvif'), null);
  const endpoint = 'http://192.168.1.12:8899/onvif/device_service';
  assert.deepEqual(matchingEndpoints(reply(id, endpoint), id, 'probe'), [endpoint]);
  assert.deepEqual(matchingEndpoints(reply(id, endpoint), id, 'probe', '192.168.1.12'), [endpoint]);
  assert.deepEqual(matchingEndpoints(reply(id, endpoint), id, 'probe', '192.168.1.13'), []);
  assert.deepEqual(matchingEndpoints(reply(id, endpoint), id, 'different-probe'), []);
  assert.deepEqual(matchingEndpoints(reply('aaaaaaaa-1234-1234-1234-123456789abc',
    endpoint), id, 'probe'), []);
});

test('unknown cameras do not trigger discovery and failed recovery is rate limited', async () => {
  let calls = 0;
  let now = 100000;
  const recovery = new CameraEndpointRecovery({now: () => now,
    discover: async () => { calls++; return 'http://192.168.1.12:8899/onvif/device_service'; }});
  const camera = {id: 'robot', ipAddress: '192.168.1.9'};
  assert.equal(await recovery.recover(camera), null);
  assert.equal(calls, 0);
  camera.onvifDeviceId = id;
  assert.equal((await recovery.recover(camera)).ipAddress, '192.168.1.12');
  assert.equal(await recovery.recover(camera), null);
  assert.equal(calls, 1);
  now += 31000;
  assert.equal(await recovery.recover(camera, AbortSignal.abort()), null);
  assert.equal(calls, 1);
});

const saved = {id: 'robot', onvifDeviceId: id, ipAddress: '192.168.1.9'};
const replacement = {
  ipAddress: '192.168.1.12',
  onvifServiceUrl: 'http://192.168.1.12:8899/onvif/device_service',
};
const stream = 'rtsp://192.168.1.12/live';

test('recovery negotiates the candidate before saving and returns the verified endpoint to AI', async () => {
  const calls = [];
  const resolver = createRecoveringCameraResolver({
    resolveStream: async (camera) => {
      calls.push(camera.ipAddress);
      if (camera.ipAddress === saved.ipAddress) throw new Error('timeout');
      assert.equal(camera.onvifServiceUrl, replacement.onvifServiceUrl);
      return stream;
    },
    recoverEndpoint: async () => { calls.push('discover'); return replacement; },
    reportEndpoint: async (request) => {
      calls.push('persist');
      assert.deepEqual(request, {cameraId: saved.id, onvifDeviceId: id,
        previousIpAddress: saved.ipAddress, ...replacement});
      return {ok: true};
    },
  });
  assert.deepEqual(await resolver(saved), {input: stream, endpoint: replacement});
  assert.deepEqual(calls, ['192.168.1.9', 'discover', '192.168.1.12', 'persist']);
});

test('wrong login and a camera without a stable identity do not trigger recovery', async () => {
  const resolver = createRecoveringCameraResolver({
    resolveStream: async (camera) => {
      throw new Error(camera.onvifDeviceId === id ? 'HTTP 403' : 'timeout');
    },
    recoverEndpoint: async () => { assert.fail('unexpected discovery'); },
    reportEndpoint: async () => { assert.fail('unexpected update'); },
  });
  await assert.rejects(resolver(saved), /403/);
  await assert.rejects(resolver({...saved, onvifDeviceId: 'NVT'}), /timeout/);
});

test('a candidate is not usable when its setup is cancelled or the backend refuses it', async () => {
  const controller = new AbortController();
  let reports = 0;
  const resolver = createRecoveringCameraResolver({
    resolveStream: async (camera, {signal}) => {
      if (camera.ipAddress === saved.ipAddress) throw new Error('timeout');
      if (signal) controller.abort();
      return stream;
    },
    recoverEndpoint: async () => replacement,
    reportEndpoint: async () => { reports++; return {ok: false}; },
  });
  await assert.rejects(resolver(saved, {signal: controller.signal}), {name: 'AbortError'});
  assert.equal(reports, 0);
  await assert.rejects(resolver(saved), /nie potwierdził/);
  assert.equal(reports, 1);
});
