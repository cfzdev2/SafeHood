'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const {AiEventOutbox} = require('../ai/event_outbox');
const {CameraAiSession} = require('../ai/camera_ai_session');
const {captureJpegSnapshot} = require('../ai/ffmpeg_snapshot_capture');
const {execFileSync} = require('node:child_process');
const {createAiEventMetadata} = require('../ai/event_metadata');
const {modelIdentifier} = require('../ai/yolox_detector');

const source = fs.readFileSync(path.join(__dirname, '..', 'authenticated_index.js'), 'utf8');
const start = source.indexOf('async function ingestAiDetection(');
const end = source.indexOf('\nfunction safeAiErrorMessage(', start);
assert.ok(start >= 0 && end > start);
const handlerCode = source.slice(start, end) + '\ningestAiDetection;';
const endpointStart = source.indexOf('async function callBridgeEndpoint(');
const endpointEnd = source.indexOf('\nconst cameraHealth =', endpointStart);
assert.ok(endpointStart >= 0 && endpointEnd > endpointStart);
const endpointCode = source.slice(endpointStart, endpointEnd) + '\ncallBridgeEndpoint;';
const camera = {id: 'camera-1'};
const input = 'rtsp://camera.local/live';
const event = {type: 'person', confidence: 0.9, occurredAtMillis: 1000};
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function createHandler(save, photos, outbox = null, recordingManager = null, encode = async () => Buffer.from([255,216,255,217])) {
  return vm.runInNewContext(handlerCode, {
    evidenceSnapshots: photos, captureJpegSnapshot: ({confirmedFrame}) => encode(confirmedFrame),
    recordingManager, AI_DIAGNOSTICS_ENABLED: false,
    createAiEventMetadata, modelIdentifier, eventOutbox: outbox ?? {enqueue: save},
    safeAiErrorMessage: (error) => error.message,
    console: {error() {}, log() {}},
  });
}

function createEndpoint(fetch) {
  return vm.runInNewContext(endpointCode, {
    fetch, AbortController, setTimeout, clearTimeout,
    functionsBaseUrl: 'http://localhost/test',
    bridgeConfig: {bridgeId: 'test-bridge', bridgeSecret: 'test-secret'},
  });
}

test('rzeczywisty klient API przekazuje HTTP 403 do decyzji o retry', async () => {
  const endpoint = createEndpoint(async () => ({
    ok: false, status: 403, text: async () => '{"error":"Forbidden"}',
  }));
  await assert.rejects(endpoint('uploadBridgeCameraEventSnapshot', {}), (error) => {
    assert.equal(error.statusCode, 403);
    return true;
  });
});

test('anulowanie zadania przerywa wysyłkę klienta API', async () => {
  let requestSignal;
  const endpoint = createEndpoint((_url, {signal}) => {
    requestSignal = signal;
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Anulowano.')), {once: true});
    });
  });
  const controller = new AbortController();
  const request = endpoint('uploadBridgeCameraEventSnapshot', {}, 30000, controller.signal);
  controller.abort();
  await assert.rejects(request, /Anulowano/);
  assert.equal(requestSignal.aborted, true);
});

test('classifier confirmation keeps its own frame even if the scene changes before the event is saved', async () => {
  let release, photo;
  const accepted = new Promise((resolve) => { release = resolve; });
  const first = Buffer.alloc(3, 10), person = Buffer.alloc(3, 90);
  let current = first, submitted;
  const ingest = createHandler(() => accepted, {enqueue: async (job) => { photo = job; }}, null, null,
    async (frame) => { assert.strictEqual(frame, person); return Buffer.from(frame); });
  let source;
  const session = new CameraAiSession({cameraId: camera.id, input,
    trackerOptions: {minimumConfirmedFrames: 1},
    scheduler: {submit: async ({frame}) => {
      submitted = frame;
      return {dropped: false, detections: frame === person ? [{
        type: 'person', classId: 0, className: 'person', score: 0.9,
        box: {left: 10, top: 10, right: 100, bottom: 200, width: 90, height: 190},
      }] : []};
    }, cancelCamera() {}},
    sourceFactory: (options) => { source = options; return {start() {}, stop() {}}; },
    onConfirmedTrack: (track, frame) => ingest(camera, frame, track),
  });
  session.start();
  try {
    await source.onFrame(current);
    current = person;
    const pending = source.onFrame(current);
    await nextTurn();
    current = first;
    release({externalEventId: 'confirmation-id'});
    await pending;
    assert.equal(submitted, person);
    assert.deepEqual(photo.jpeg, person);
    assert.notDeepEqual(photo.jpeg, current);
    assert.equal(photo.externalEventId, 'confirmation-id');
  } finally { await session.stop(); }
});

test('zapisuje klasę, zakres czasu i model razem ze zdarzeniem', async () => {
  let saved;
  const ingest = createHandler(null, null, {
    enqueue: async (payload) => {
      saved = payload;
      return {queued: true, externalEventId: '497c843d-9fdb-4fde-9c08-fca465877ae9'};
    },
  });
  await ingest(camera, input, {
    type: 'vehicle',
    className: 'bus',
    confidence: 0.91,
    detectionCount: 3,
    firstSeenAtMillis: 500,
    occurredAtMillis: 1000,
  });
  assert.deepEqual(saved.aiMetadata, {
    schemaVersion: 1,
    className: 'bus',
    detectionCount: 3,
    firstSeenAt: '1970-01-01T00:00:00.500Z',
    lastSeenAt: '1970-01-01T00:00:01.000Z',
    modelId: modelIdentifier,
  });
});

test('błąd zapisu zdarzenia do kolejki nie tworzy zadania zdjęcia', async () => {
  const ingest = createHandler(async () => { throw new Error('Dysk niedostępny.'); }, {
    enqueue: () => assert.fail('Zdarzenie nie zostało zapisane.'),
  });
  await assert.rejects(ingest(camera, input, event), /Dysk niedostępny/);
});

test('nagranie uruchamia się dopiero po trwałym zapisie wykrycia, bez czekania na ingest', async () => {
  const calls = [];
  let release;
  const saved = new Promise((resolve) => { release = resolve; });
  const handler = createHandler(null, null, {enqueue: () => saved}, {
    capture: (cameraId, detection) => calls.push({cameraId, detection}),
  });
  const operation = handler({...camera, aiRecordingEnabled: true}, input, event);
  await nextTurn();
  assert.equal(calls.length, 0);
  release({queued: true, externalEventId: '497c843d-9fdb-4fde-9c08-fca465877ae9'});
  await operation;
  assert.equal(calls.length, 1);
  assert.equal(calls[0].detection.externalEventId, '497c843d-9fdb-4fde-9c08-fca465877ae9');
  assert.equal(calls[0].detection.occurredAtMillis, event.occurredAtMillis);
});

test('awaria nagrania zachowuje już zapisane zdarzenie AI', async () => {
  const result = {queued: true, externalEventId: '497c843d-9fdb-4fde-9c08-fca465877ae9'};
  const handler = createHandler(null, null, {enqueue: async () => result}, {
    capture: () => { throw new Error('Dysk nagrania jest pełny.'); },
  });
  assert.strictEqual(await handler({...camera, aiRecordingEnabled: true}, input, event), result);
});

test('awaria ingestu nie blokuje zapisu następnego wykrycia ani analizy', async (t) => {
  const directory = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'safehood-session-outbox-'));
  let drain;
  let sending = false;
  let frame = 0;
  let sourceOptions;
  const outbox = new AiEventOutbox({
    directory,
    deliver: (_payload, signal) => {
      sending = true;
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Anulowano.')));
      });
    },
    setTimer: (callback) => { drain = callback; return 1; },
    clearTimer: () => {},
  });
  const ingest = createHandler(null, {
    enqueue: async () => {},
  }, outbox);
  const session = new CameraAiSession({
    cameraId: camera.id, input, trackerOptions: {minimumConfirmedFrames: 1},
    scheduler: {
      submit: async () => {
        const left = ++frame === 1 ? 10 : 200;
        return {dropped: false, detections: [{
          type: 'person', classId: 0, className: 'person', score: 0.9,
          box: {left, top: 10, right: left + 90, bottom: 200, width: 90, height: 190},
        }]};
      },
      cancelCamera: () => {},
    },
    onConfirmedTrack: (track) => ingest(camera, input, track),
    sourceFactory: (options) => {
      sourceOptions = options;
      return {start: () => {}, stop: async () => {}};
    },
  });
  t.after(async () => {
    await outbox.close(); await session.stop();
    await fsPromises.rm(directory, {recursive: true, force: true});
  });
  session.start();
  await sourceOptions.onFrame(Buffer.from([1]));
  drain();
  while (!sending) await nextTurn();
  await sourceOptions.onFrame(Buffer.from([2]));
  assert.equal(session.stats.framesAnalyzed, 2);
  assert.equal(session.stats.confirmedEvents, 2);
  assert.equal(session.stats.eventErrors, 0);
  assert.equal(outbox.pendingCount, 2);
  assert.equal((await fsPromises.readdir(directory)).length, 2);
});

test('confirmed BGR pixels encode offline, retaining the color of the detected frame', async () => {
  const bgr = Buffer.alloc(416 * 416 * 3);
  for (let i = 2; i < bgr.length; i += 3) bgr[i] = 220;
  const jpg = await captureJpegSnapshot({confirmedFrame: bgr});
  const rgb = execFileSync('ffmpeg', ['-loglevel','error','-i','pipe:0','-vf','scale=1:1',
    '-pix_fmt','rgb24','-f','rawvideo','pipe:1'], {input: jpg});
  assert.ok(rgb[0] > 200 && rgb[1] < 15 && rgb[2] < 15);
});
