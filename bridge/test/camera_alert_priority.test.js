'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  orderOnvifDetections, motionDeliveryDelayMs, selectReadyCameraAlert,
} = require('../camera_alert_priority');

const origin = Date.parse('2026-11-30T10:00:00Z');
const event = (type, offset, cameraId = 'c') => ({
  type, occurredAt: new Date(origin + offset).toISOString(), cameraId,
});

test('native ONVIF batch keeps older scenes first and prefers person within a scene', () => {
  const old = event('motion', 0);
  const motion = event('motion', 4000);
  const vehicle = event('vehicle', 4500);
  const person = event('person', 5000);
  assert.deepEqual(orderOnvifDetections([motion, vehicle, old, person]),
    [old, person, vehicle, motion]);
});

test('motion only waits for an AI session that is analysing recent frames', () => {
  const motion = event('motion', 0);
  const person = event('person', 0);
  const session = {status: 'running', stats: {lastFrameAtMillis: origin}};
  assert.equal(motionDeliveryDelayMs(motion, undefined, origin), 0);
  assert.equal(motionDeliveryDelayMs(motion, session, origin + 3500), 0);
  assert.equal(motionDeliveryDelayMs(motion, {...session, status: 'stopping'}, origin), 0);
  assert.equal(motionDeliveryDelayMs(person, session, origin), 0);
  assert.equal(motionDeliveryDelayMs(motion, session, origin + 500), 2000);
});

test('ready jobs prefer a nearby type for the same camera and leave retries first', () => {
  const job = (payload, attempts = 0) => ({payload, attempts, result: null});
  const motion = job(event('motion', 0));
  const person = job(event('person', 900));
  const vehicle = job(event('vehicle', 500));
  const outside = job(event('person', 900, 'other'));
  const nextScene = job(event('person', 6000));
  const retry = job(event('motion', 0), 1);
  assert.equal(selectReadyCameraAlert([motion, outside, vehicle, person]), person);
  assert.equal(selectReadyCameraAlert([motion, outside, nextScene]), motion);
  assert.equal(selectReadyCameraAlert([retry, person]), retry);
});
