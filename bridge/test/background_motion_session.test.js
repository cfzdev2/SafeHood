'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const {spawnSync} = require('node:child_process');
const {setImmediate} = require('node:timers/promises');
const {BackgroundMotionSession, MotionDetector} = require('../background_motion_session');
const {FfmpegFrameSource} = require('../ai/ffmpeg_frame_source');

test('Bridge detects a motion episode without a phone and stops accepting frames', async () => {
  const statuses = [];
  const detections = [];
  let source;
  let stops = 0;
  const session = new BackgroundMotionSession({
    camera: {id: 'camera-1'},
    resolve: async () => 'rtsp://192.168.1.9/test',
    createSource: (options) => {
      source = options;
      return {start() {}, stop: async () => { stops++; }};
    },
    onStatusChanged: (_, status) => statuses.push(status),
    onDetection: (_, data) => detections.push(data),
  });
  session.start();
  await setImmediate();
  const normal = Buffer.alloc(64 * 36, 90);
  const changed = Buffer.from(normal);
  changed.fill(180, 53, 420);
  source.onFrame(normal);
  source.onFrame(Buffer.alloc(64 * 36, 120)); // A global exposure change.
  source.onFrame(normal);
  source.onFrame(changed);
  await setImmediate();
  assert.equal(detections.length, 0);
  source.onFrame(changed);
  source.onFrame(normal);
  source.onFrame(changed);
  await setImmediate();
  assert.deepEqual(statuses, ['connecting', 'online']);
  assert.equal(detections.length, 1);
  assert.equal(detections[0].source, 'bridge-motion');
  assert.equal(detections[0].type, 'motion');
  await session.stop();
  assert.equal(stops, 1);
  assert.equal(statuses.at(-1), 'offline');
  source.onFrame(changed);
  assert.equal(detections.length, 1);
});

test('Bridge ignores broad exposure and scene changes but detects a large central subject', () => {
  const motion = new MotionDetector();
  const baseline = Buffer.alloc(64 * 36, 100);
  const nightMode = Buffer.from(baseline);
  const subject = Buffer.from(baseline);
  const firstScene = Buffer.from(baseline);
  const otherScene = Buffer.from(baseline);
  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 64; x++) {
      const i = y * 64 + x;
      if (y % 5 < 2) nightMode[i] = 180;
      if (y >= 6 && y < 30 && x >= 10 && x < 54) subject[i] = 200;
      firstScene[i] = i % 5 < 3 ? 35 : 200;
      otherScene[i] = 235 - firstScene[i];
    }
  }
  for (const frame of [baseline, nightMode, nightMode, baseline, baseline]) {
    assert.equal(motion.add(frame), false);
  }
  assert.equal(motion.add(subject), false);
  assert.equal(motion.add(subject), true);
  motion.reset();
  for (const frame of [firstScene, otherScene, otherScene, firstScene, firstScene]) {
    assert.equal(motion.add(frame), false);
  }
});

test('native alarms suspend frame analysis until the camera event receiver is lost', async () => {
  let nativeMotion = false;
  let source;
  const detections = [];
  const session = new BackgroundMotionSession({
    camera: {id: 'camera-1'},
    resolve: async () => 'rtsp://192.168.1.9/test',
    createSource: (options) => {
      source = options;
      return {start() {}, stop: async () => {}};
    },
    shouldDetectMotion: () => !nativeMotion,
    onStatusChanged() {},
    onDetection: (_, data) => detections.push(data),
  });
  session.start();
  try {
    await setImmediate();
    const normal = Buffer.alloc(64 * 36, 90);
    const changed = Buffer.from(normal);
    changed.fill(180, 53, 420);
    for (const frame of [normal, changed, changed]) source.onFrame(frame);
    nativeMotion = true;
    await setImmediate();
    assert.equal(detections.length, 0);

    for (const frame of [normal, changed, changed]) source.onFrame(frame);
    await setImmediate();
    assert.equal(detections.length, 0);

    nativeMotion = false;
    for (const frame of [normal, changed, changed]) source.onFrame(frame);
    await setImmediate();
    assert.equal(detections.length, 1);
    assert.equal(detections[0].source, 'bridge-motion');
  } finally {
    await session.stop();
  }
});

const ffmpeg = process.env.SAFEHOOD_FFMPEG_PATH || 'ffmpeg';
const ffmpegAvailable = spawnSync(ffmpeg, ['-version'], {stdio: 'ignore'}).status === 0;

test('the FFmpeg worker delivers real grayscale motion frames', {
  skip: !ffmpegAvailable, timeout: 5000,
}, async () => {
  const sizes = [];
  const ended = await new Promise((resolve) => {
    const source = new FfmpegFrameSource({
      input: path.resolve(__dirname, '../../tools/fake_clip.mp4'),
      width: 64, height: 36, pixelFormat: 'gray', framesPerSecond: 2,
      onFrame: (frame) => sizes.push(frame.length),
      onExit: resolve,
    });
    source.start();
  });
  assert.equal(ended.code, 0);
  assert.ok(sizes.length >= 2);
  assert.ok(sizes.every((size) => size === 64 * 36));
});

test('AI waits for the motion stream on startup and recovery without contacting the camera', async () => {
  const {framesOnly, aiConnection} = require('../camera_monitoring_inputs');
  const camera = {id: 'c', aiEnabled: true, aiPersonEnabled: true,
    motionDetectionEnabled: true, frameMotionEnabled: true};
  let activeInput = null, calls = 0;
  const recorders = {activeInput: () => activeInput};
  const resolve = async () => { calls++; return {input: 'direct'}; };
  assert.equal(framesOnly(camera, true), true);
  assert.equal(framesOnly(camera, false), false);
  assert.equal(framesOnly({...camera, aiPersonEnabled: false}, true), false);
  assert.equal(framesOnly({...camera, aiPersonEnabled: false, aiVehicleEnabled: true}, true), true);
  for (const input of [null, 'first stream', null, 'recovered stream']) {
    activeInput = input;
    assert.deepEqual(await aiConnection(camera, recorders, resolve), {input});
  }
  assert.equal(calls, 0);
  const eventCamera = {...camera, frameMotionEnabled: false};
  assert.equal(framesOnly(eventCamera, true), false);
  assert.deepEqual(await aiConnection(eventCamera, recorders, resolve), {input: 'direct'});
  assert.equal(calls, 1);
});

test('local RTSP configuration is limited to the assigned camera address', () => {
  const {localRtspInput} = require('../camera_monitoring_inputs');
  const camera = {connectionType: 'onvif', ipAddress: '192.168.10.77'};
  const url = 'rtsp://camera:test@192.168.10.77:554/live?channel=1';
  assert.equal(localRtspInput(camera, url), url);
  assert.equal(localRtspInput({...camera, connectionType: 'rtsp'}, url), url);
  assert.equal(localRtspInput(camera, undefined), null);
  assert.equal(localRtspInput(camera, 'rtsp://192.168.10.78/live'), null);
  assert.equal(localRtspInput(camera, 'http://192.168.10.77/live'), null);
  assert.equal(localRtspInput(camera, 'rtsp://192.168.10.77:0/live'), null);
  assert.equal(localRtspInput({...camera, connectionType: 'mjpeg'}, url), null);
  assert.equal(localRtspInput({...camera, ipAddress: '203.0.113.8'},
    'rtsp://203.0.113.8/live'), null);
});

test('Bridge accepts named go2rtc streams on the assigned local host', () => {
  const {localMjpegInput} = require('../camera_monitoring_inputs');
  const url = 'http://192.168.10.77:1984/api/stream.mjpeg?src=front-door';
  const camera = {connectionType: 'mjpeg', ipAddress: '192.168.10.77'};
  assert.equal(localMjpegInput({...camera, mjpegUrl: url}), url);
  for (const mjpegUrl of [
    url.replace('192.168.10.77', '192.168.10.78'),
    url.replace('front-door', 'rtsp%3A%2F%2F192.168.10.78%2Flive'),
    url + '&src=other',
    url.replace('api/stream.mjpeg', 'stream'),
  ]) {
    assert.equal(localMjpegInput({...camera, mjpegUrl}), null);
  }
});

test('idle stream releases its producer before retry; stopping a healthy session does not', {
  timeout: 2000,
}, async () => {
  const sequence = [];
  let ready;
  const recovered = new Promise((resolve) => { ready = resolve; });
  const session = new BackgroundMotionSession({
    camera: {id: 'c'}, idleMillis: 25, retryMillis: [1],
    resolve: async () => { sequence.push('resolve'); return 'stream'; },
    createSource: ({onFrame}) => ({
      start() {
        sequence.push('start');
        if (sequence.includes('release')) {
          onFrame(Buffer.alloc(64 * 36, 90));
          ready();
        }
      }, stop: async () => { sequence.push('unsubscribe'); },
    }),
    onInputIdle: async () => { sequence.push('release'); },
    onStatusChanged() {}, onDetection() {},
  });
  session.start();
  try { await recovered; } finally { await session.stop(); }
  assert.deepEqual(sequence, ['resolve', 'start', 'unsubscribe', 'release',
    'resolve', 'start', 'unsubscribe']);
});
