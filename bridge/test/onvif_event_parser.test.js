'use strict';

const {deepEqual, ok, rejects} = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {OnvifCameraSession} = require('../onvif_camera_session');
const {parseOnvifEvents} = require('../onvif_event_parser');

test('ONVIF separates alarms in one pull and ignores false or initial states', () => {
  const xml = readFileSync(join(__dirname, '../../test/fixtures/onvif_alarm_batch.xml'), 'utf8');
  deepEqual(parseOnvifEvents(xml).map(({type, occurredAt}) => [type, occurredAt]), [
    ['motion', '2026-11-30T10:00:01.000Z'],
    ['person', '2026-11-30T10:00:03.000Z'],
    ['vehicle', '2026-11-30T10:00:04.000Z'],
  ]);
});

test('subscription is not online until a valid pull reply, including a quiet camera', async () => {
  const xml = (body) => `<s:Envelope><s:Body>${body}</s:Body></s:Envelope>`;
  const capabilities = xml('<GetCapabilitiesResponse><Events><XAddr>http://192.168.1.9/onvif/events</XAddr></Events></GetCapabilitiesResponse>');
  const subscription = xml('<CreatePullPointSubscriptionResponse><SubscriptionReference><Address>http://192.168.1.9/pull</Address></SubscriptionReference></CreatePullPointSubscriptionResponse>');
  const validEmpty = xml('<tev:PullMessagesResponse />');
  const fault = xml('<s:Fault><s:Detail><tev:PullMessagesResponse /></s:Detail></s:Fault>');

  for (const reply of [fault, validEmpty]) {
    const statuses = [];
    const waits = [];
    const session = new OnvifCameraSession({
      camera: {id: 'camera', ipAddress: '192.168.1.9'},
      onDetection: () => { throw new Error('No detection in an empty reply'); },
      onStatusChanged: (_, status) => statuses.push(status),
    });
    let requests = 0;
    session.running = true;
    session.wait = async (delay) => waits.push(delay);
    session.sendSoap = async () => {
      requests++;
      if (requests === 1) return capabilities;
      if (requests === 2) return subscription;
      if (requests === 3) {
        deepEqual(statuses, []);
        return reply;
      }
      ok(waits[0] > 0 && waits[0] <= 1000,
          'An immediate reply must leave time before the next pull');
      session.running = false;
      return null;
    };
    if (reply === validEmpty) {
      await session.connectAndPoll();
      deepEqual(statuses, ['online']);
    } else {
      await rejects(session.connectAndPoll(), /nie potwierdziła/);
      deepEqual(statuses, []);
    }
  }
});

test('ONVIF SOAP closes its HTTP connection and keeps the socket error code', async (t) => {
  const session = new OnvifCameraSession({
    camera: {id: 'camera', ipAddress: '192.0.2.1'},
    onDetection: () => {},
    onStatusChanged: () => {},
  });
  session.running = true;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    deepEqual(options.headers.Connection, 'close');
    throw new TypeError('fetch failed', {cause: {
      code: 'ECONNRESET',
      message: 'socket details',
    }});
  });
  await rejects(session.sendSoap(
      new URL('http://192.0.2.1:8899/onvif/device_service'),
      '<GetCapabilities/>',
      100,
  ), {message: '/onvif/device_service: fetch failed (ECONNRESET)'});
});
