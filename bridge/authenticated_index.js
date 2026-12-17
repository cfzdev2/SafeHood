'use strict';

const fs =
  require('fs');

const path =
  require('path');

const {createHash} = require('node:crypto');
const {performance} = require('node:perf_hooks');
const {
  CameraEndpointRecovery, createRecoveringCameraResolver,
} = require('./camera_endpoint_recovery');
const endpointRecovery = new CameraEndpointRecovery();

const {
  OnvifCameraSession,
  connectionFingerprint,
} = require('./onvif_camera_session');

const {
  requireSecureEndpoint,
} = require('./secure_endpoint');

const {
  CameraAiSession,
} = require('./ai/camera_ai_session');

const {
  AiInferenceScheduler,
} = require('./ai/inference_scheduler');

const {
  YoloxDetector,
  modelIdentifier,
} = require('./ai/yolox_detector');

const {createAiEventMetadata} = require('./ai/event_metadata');

const {
  resolveOnvifStreamUri,
} = require('./onvif_stream_resolver');

const {
  captureJpegSnapshot,
} = require(
  './ai/ffmpeg_snapshot_capture',
);

const {FfmpegFrameSource} = require('./ai/ffmpeg_frame_source');
const {AiEventOutbox} = require('./ai/event_outbox');
const {ClipUploadQueue} = require('./ai/clip_upload_queue');
const {EventRecordingManager} = require('./ai/event_recording_manager');
const {buildBridgeDiagnostics} = require('./ai/bridge_diagnostics');
const {
  wantsAi, motionOwnsVideo, framesOnly: useFramesOnly, localRtspInput, localMjpegInput,
  aiConnection,
} = require('./camera_monitoring_inputs');
const {BackgroundMotionSession} = require('./background_motion_session');
const {motionDeliveryDelayMs, selectReadyCameraAlert} = require('./camera_alert_priority');
const {CameraFrameCache} = require('./camera_frame_cache');
const {DurableSnapshotQueue, CameraEvidencePipeline} = require('./camera_evidence_pipeline');
const {IncidentLivePublisher} = require('./incident_live_publisher');
const {bridgeConfigPath, cloudFunctionsBaseUrl} = require('./bridge_config');

const CONFIG_PATH = bridgeConfigPath();

const FUNCTIONS_HOST =
  process.env
    .SAFEHOOD_FUNCTIONS_HOST ||
  '127.0.0.1';

const FUNCTIONS_PORT =
  process.env
    .SAFEHOOD_FUNCTIONS_PORT ||
  '5001';

const CONFIG_POLL_INTERVAL_MS =
  10000;

const CONFIG_REFRESH_INTERVAL_MS =
  60000;

const HEARTBEAT_INTERVAL_MS =
  30000;

const AI_DIAGNOSTICS_ENABLED =
  process.env.SAFEHOOD_AI_DEBUG === 'true';

function loadBridgeConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(
      `Brak konfiguracji Bridge w ${CONFIG_PATH}. ` +
      'Najpierw sparuj Bridge.',
    );
  }

  const config =
    JSON.parse(
      fs.readFileSync(
        CONFIG_PATH,
        'utf8',
      ),
    );

  if (
    typeof config.projectId !==
      'string' ||
    typeof config.region !==
      'string' ||
    typeof config.bridgeId !==
      'string' ||
    typeof config.bridgeSecret !==
      'string'
  ) {
    throw new Error(
      `Nieprawidłowa konfiguracja Bridge w ${CONFIG_PATH}.`,
    );
  }

  return config;
}

const bridgeConfig =
  loadBridgeConfig();

const functionsBaseUrl =
  (
    process.env.SAFEHOOD_BRIDGE_MODE === 'cloud' ? cloudFunctionsBaseUrl :
      (process.env.SAFEHOOD_FUNCTIONS_BASE_URL ||
        `http://${FUNCTIONS_HOST}:${FUNCTIONS_PORT}/${bridgeConfig.projectId}/${bridgeConfig.region}`)
  ).replace(
    /\/+$/,
    '',
  );

requireSecureEndpoint(
  functionsBaseUrl,
  'Bazowy adres Firebase Functions',
);

const sessions =
  new Map();

const aiSessions =
  new Map();

let desiredAiSessionCount = 0;

let desiredAiSessionsFingerprint =
  null;

let desiredAiSessionsStartedAtMillis =
  null;

let aiScheduler = null;

let aiInitializationPromise =
  null;

const cameraStatuses =
  new Map();

const eventOutbox = new AiEventOutbox({
  directory: path.join(__dirname, 'data', 'ai-events', createHash('sha256')
    .update(JSON.stringify([bridgeConfig.projectId, bridgeConfig.region,
      bridgeConfig.bridgeId, functionsBaseUrl])).digest('hex')),
  deliver: (payload, signal) => callBridgeEndpoint('ingestBridgeCameraEvent', payload, 20000, signal),
  selectReady: selectReadyCameraAlert,
  onRestored: (count) => {
    if (count > 0 || AI_DIAGNOSTICS_ENABLED) {
      console.log(`[BRIDGE AI OUTBOX] odtworzono zdarzeń = ${count}`);
    }
  },
  onDelivered: ({payload, result, attempts}) => {
    console.log(`[BRIDGE INGEST][${payload.cameraId}] id=${result.eventId}, ` +
      `type=${result.type}, merged=${result.merged}, count=${result.occurrenceCount}, ` +
      `externalEventId=${payload.externalEventId}, duplicate=${result.duplicate}, attempt=${attempts}`);
  },
  onError: ({phase, payload, error, willRetry, retryInMs}) => {
    console.error(`[BRIDGE AI OUTBOX] ${payload?.externalEventId ?? phase}: ` +
      `${safeAiErrorMessage(error)} ` + (willRetry ? `Ponowienie za ${retryInMs ?? '-'} ms.` :
        'Plik zachowano do sprawdzenia; nie będzie automatycznie wysyłany.'));
  },
});

const recordingDirectory = path.join(__dirname, 'data', 'ai-clips', createHash('sha256')
  .update(JSON.stringify([bridgeConfig.projectId, bridgeConfig.region,
    bridgeConfig.bridgeId, functionsBaseUrl])).digest('hex'));

const clipQueue = new ClipUploadQueue({
  directory: path.join(recordingDirectory, 'uploads'),
  upload: (payload, signal) => callBridgeEndpoint('uploadBridgeCameraEventClip', payload, 60000, signal),
  onRestored: (count) => {
    if (count || AI_DIAGNOSTICS_ENABLED) console.log(`[BRIDGE AI CLIP] odtworzono nagrań = ${count}`);
  },
  onSaved: ({cameraId, result, attempts}) => {
    console.log(`[BRIDGE AI CLIP][${cameraId}] event=${result.eventId}, bytes=${result.size}, ` +
      `durationMs=${result.durationMillis}, prebufferMs=${result.prebufferMillis}, attempt=${attempts}`);
  },
  onError: ({payload, error, willRetry, retryInMs}) => {
    console.error(`[BRIDGE AI CLIP][${payload?.cameraId ?? '-'}] ${safeAiErrorMessage(error)} ` +
      (willRetry ? `Ponowienie za ${retryInMs ?? '-'} ms.` : 'Zakończono wysyłkę tego zadania.'));
  },
});

const frameCache = new CameraFrameCache();
const recordingManager = new EventRecordingManager({directory: recordingDirectory, uploadQueue: clipQueue,
  onSample: (id, frame, jpeg) => frameCache.sample(id, frame, jpeg),
  onSnapshot: (id, jpeg) => frameCache.snapshot(id, jpeg),
  onPreview: (id, jpeg) => frameCache.preview(id, jpeg),
  onSourceExit: (id) => frameCache.lost(id),
  onStatus: ({cameraId, status}) => console.log(`[BRIDGE AI BUFFER][${cameraId}] status=${status}`),
  onError: ({cameraId, error}) => console.error(`[BRIDGE AI BUFFER][${cameraId}] ${safeAiErrorMessage(error)}`),
});

const evidenceSnapshots = new DurableSnapshotQueue({
  directory: path.join(recordingDirectory, 'snapshots'),
  upload: (payload, signal) => callBridgeEndpoint('uploadBridgeCameraEventSnapshot', payload, 30000, signal),
  onSaved: ({cameraId, eventId, attempts, elapsedMs}) => console.log(
    `[BRIDGE SNAPSHOT][${cameraId}] event=${eventId}, savedAfterMs=${elapsedMs}, attempt=${attempts}`),
  onError: ({payload, error, retryInMs}) => console.error(
    `[BRIDGE SNAPSHOT][${payload?.cameraId ?? '-'}] ${safeAiErrorMessage(error)}` +
    (retryInMs ? ` Ponowienie za ${retryInMs} ms.` : '')),
});
const evidencePipeline = new CameraEvidencePipeline({eventOutbox, frameCache,
  snapshotQueue: evidenceSnapshots, recordingManager,
  onError: ({cameraId, error}) => console.error(`[BRIDGE MEDIA][${cameraId}] ${safeAiErrorMessage(error)}`),
});
const incidentLive = new IncidentLivePublisher({frameCache,
  publish: (payload, signal) => callBridgeEndpoint('publishBridgeIncidentLive', payload, 8000, signal),
});

let shuttingDown = false;
const bridgeLifetime = new AbortController();

let configurationTimer = null;
let heartbeatTimer = null;

let configurationQueue = null;
let nextConfigurationRefreshAt = 0;
let previewHoldsVersion = null;

let stateQueue =
  Promise.resolve();

function trackerOptionsForSensitivity(
  sensitivity,
) {
  switch (sensitivity) {
    case 'low':
      return {
        highScoreThreshold: 0.65,
        lowScoreThreshold: 0.25,
        minimumConfirmedFrames: 4,
      };

    case 'high':
      return {
        highScoreThreshold: 0.4,
        lowScoreThreshold: 0.1,
        minimumConfirmedFrames: 2,
      };

    case 'standard':
    default:
      return {
        highScoreThreshold: 0.5,
        lowScoreThreshold: 0.15,
        minimumConfirmedFrames: 3,
      };
  }
}

async function getAiScheduler() {
  if (aiScheduler) {
    return aiScheduler;
  }

  if (!aiInitializationPromise) {
    aiInitializationPromise =
      (async () => {
        console.log(
          '[BRIDGE AI] ładuję model YOLOX...',
        );

        const detector =
          new YoloxDetector();

        await detector.initialize();

        const scheduler =
          new AiInferenceScheduler({
            detector,
          });

        aiScheduler =
          scheduler;

        console.log(
          '[BRIDGE AI] model YOLOX gotowy',
        );

        return scheduler;
      })();
  }

  try {
    return await aiInitializationPromise;
  } catch (error) {
    aiInitializationPromise = null;
    aiScheduler = null;

    throw error;
  }
}

async function callBridgeEndpoint(
  functionName,
  body,
  timeoutMs = 15000,
  signal,
) {
  const controller =
    new AbortController();

  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, {once: true});
  if (signal?.aborted) controller.abort();

  const timeout =
    setTimeout(
      () => {
        controller.abort();
      },
      timeoutMs,
    );

  try {
    const response =
      await fetch(
        `${functionsBaseUrl}/${functionName}`,
        {
          method:
            'POST',

          headers: {
            'Content-Type':
              'application/json',

            'x-safehood-bridge-id':
              bridgeConfig.bridgeId,

            Authorization:
              `Bearer ${bridgeConfig.bridgeSecret}`,
          },

          body:
            JSON.stringify(
              body,
            ),

          signal:
            controller.signal,
        },
      );

    const responseText =
      await response.text();

    let result;

    try {
      result =
        JSON.parse(
          responseText,
        );
    } catch (_) {
      result = {
        error:
          responseText,
      };
    }

    if (!response.ok) {
      const error = new Error(
        result.error ||
        `HTTP ${response.status}`,
      );
      error.statusCode = response.status;
      if (result.retryable === false) error.retryable = false;
      throw error;
    }

    return result;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    clearTimeout(
      timeout,
    );
  }
}

const cameraHealth = new Map();

function cameraStatusPayload() {
  return [
    ...cameraStatuses.entries(),
  ].map(
    ([cameraId, status]) => {
      return {
        cameraId,
        status,
        ...(cameraHealth.get(cameraId) || {}),
      };
    },
  );
}

function queueStateReport(
  status = 'online',
) {
  stateQueue = stateQueue
    .catch(
      () => {},
    )
    .then(
      async () => {
        if (
          shuttingDown &&
          status !== 'offline'
        ) {
          return;
        }

        const result =
          await callBridgeEndpoint(
            'reportBridgeState',
            {
              status,
              cameraStatuses:
                cameraStatusPayload(),
              ...(status === 'online' ? {
                diagnostics:
                  buildBridgeDiagnostics({
                    sessions: aiSessions,
                    expectedSessions:
                      desiredAiSessionCount,
                    expectedSessionsStartedAtMillis:
                      desiredAiSessionsStartedAtMillis,
                    scheduler: aiScheduler,
                    eventOutbox,
                    snapshotQueue: evidenceSnapshots,
                    clipQueue,
                    recordingManager,
                  }),
              } : {}),
            },
          );

        console.log(
          '[BRIDGE API] heartbeat: ' +
          `${result.status}, ` +
          `aktywnych kamer = ` +
          `${result.activeCameraCount}`,
        );
      },
    )
    .catch(
      (error) => {
        console.error(
          '[BRIDGE API] heartbeat: ' +
          `${error.message}`,
        );
      },
    );

  return stateQueue;
}

function updateCameraMonitoringStatus(
  camera,
  status,
) {
  cameraStatuses.set(
    camera.id,
    status,
  );

  console.log(
    `[BRIDGE CAMERA][${camera.id}] ` +
    `monitoring = ${status}`,
  );

  if (!shuttingDown) {
    void queueStateReport(
      'online',
    );
  }
}

async function ingestDetection(
  camera,
  detection,
  signal,
) {
  signal?.throwIfAborted();
  const aiSession = aiSessions.get(camera.id)?.session;
  const initialDelayMs = motionDeliveryDelayMs(detection, aiSession);
  return evidencePipeline.ingest(camera, detection, {initialDelayMs});
}

function aiSessionFingerprint(camera) {
  return JSON.stringify({
    connection:
      connectionFingerprint(camera),

    sharedVideo: usesSharedVideo(camera),
    motionOwner: motionOwnsVideo(camera),
    device: camera.onvifDeviceId ?? null,

    person:
      camera.aiPersonEnabled === true,

    vehicle:
      camera.aiVehicleEnabled === true,

    sensitivity:
      camera.aiSensitivity || 'standard',

    detectionZones:
      camera.aiDetectionZones || [],

    ignoreZones:
      camera.aiIgnoreZones || [],
  });
}

async function ingestAiDetection(
  camera,
  frame,
  event,
) {
  const occurredAtMillis =
    Number.isFinite(
      event.occurredAtMillis,
    ) ?
      event.occurredAtMillis :
      Date.now();

  const aiMetadata = createAiEventMetadata(event, {
    occurredAtMillis,
    modelId: modelIdentifier,
  });
  const result = await eventOutbox.enqueue({
    cameraId: camera.id,
    type: event.type,
    source: 'local-ai',
    confidence: event.confidence ?? null,
    occurredAt: new Date(occurredAtMillis).toISOString(),
    ...(aiMetadata === null ? {} : {aiMetadata}),
  });
  if (camera.aiRecordingEnabled === true) {
    try {
      const status = recordingManager.capture(camera.id, {externalEventId: result.externalEventId, occurredAtMillis});
      console.log(`[BRIDGE AI CLIP][${camera.id}] ${result.externalEventId}: ${status}`);
    } catch (error) {
      console.error(`[BRIDGE AI BUFFER][${camera.id}] ${safeAiErrorMessage(error)}`);
    }
  }
  if (camera.aiRecordingEnabled !== true) {
    console.log(`[BRIDGE AI CLIP][${camera.id}] Nagrywanie zdarzeń AI wyłączone.`);
  }
  try {
    const jpeg = await captureJpegSnapshot({confirmedFrame: frame});
    await evidenceSnapshots.enqueue({cameraId: camera.id, externalEventId: result.externalEventId,
      occurredAtMillis, capturedAtMillis: occurredAtMillis, jpeg});
  } catch (error) {
    console.error(`[BRIDGE AI SNAPSHOT][${camera.id}] ${safeAiErrorMessage(error)}`);
  }
  if (AI_DIAGNOSTICS_ENABLED) {
    console.log(`[BRIDGE AI OUTBOX][${camera.id}] zapisano ${result.externalEventId}, ` +
      `oczekuje=${eventOutbox.pendingCount}`);
  }
  return result;
}

function usesSharedVideo(camera) {
  return camera.aiRecordingEnabled === true || camera.motionDetectionEnabled === true;
}

function safeAiErrorMessage(error) {
  const message =
    error instanceof Error &&
    typeof error.message === 'string' ?
      error.message :
      'nieznany błąd';

  return message
    .replace(
      /\brtsps?:\/\/[^\s'"]+/gi,
      '[adres RTSP ukryty]',
    )
    .replace(
      /([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi,
      '$1***@',
    )
    .replace(
      /\b(Bearer|Basic)\s+\S+/gi,
      '$1 ***',
    );
}

async function stopAiSession(
  cameraId,
) {
  if (!sessions.has(cameraId)) await recordingManager.stopCamera(cameraId);
  const entry =
    aiSessions.get(cameraId);

  if (!entry) {
    return false;
  }

  aiSessions.delete(cameraId);

  await entry.session.stop();

  console.log(
    `[BRIDGE AI][${cameraId}] zatrzymano`,
  );

  return true;
}

async function startAiSession(savedCamera) {
  const {input, endpoint} = await aiConnection(savedCamera, recordingManager,
    resolveCameraConnection, bridgeLifetime.signal);
  if (!input) return false;
  const camera = endpoint ? {...savedCamera, ...endpoint} : savedCamera;

  if (shuttingDown) {
    return false;
  }

  if (!motionOwnsVideo(camera)) {
    await recordingManager.syncCamera(camera.id, input, usesSharedVideo(camera));
  }

  let scheduler;
  try {
    scheduler = await getAiScheduler();
  } catch (error) {
    if (!sessions.has(camera.id)) await recordingManager.stopCamera(camera.id);
    throw error;
  }

  if (shuttingDown) {
    return false;
  }

  const entry = {
    camera,
    input,
    fingerprint:
      aiSessionFingerprint(camera),
    session: null,
  };

  let session;

  session =
    new CameraAiSession({
      cameraId:
        camera.id,

      input,

      scheduler,

      personEnabled:
        camera.aiPersonEnabled === true,

      vehicleEnabled:
        camera.aiVehicleEnabled === true,

      detectionZones:
        camera.aiDetectionZones || [],

      ignoreZones:
        camera.aiIgnoreZones || [],

      ...(usesSharedVideo(camera) ? {
        sourceFactory: (options) => new FfmpegFrameSource({...options,
          subscribeJpeg: (receive) => frameCache.subscribeJpeg(camera.id, receive)}),
      } : {}),
      framesPerSecond: 2,

      realtimeInput: true,

      trackerOptions:
        trackerOptionsForSensitivity(
          camera.aiSensitivity,
        ),

        onConfirmedTrack:
          (event, frame) =>
            ingestAiDetection(
              entry.camera,
              frame,
              event,
            ).catch((error) => {
              if (AI_DIAGNOSTICS_ENABLED) {
                console.error(
                  `[BRIDGE AI INGEST][${camera.id}] ` +
                  safeAiErrorMessage(error),
                );
              }

              throw error;
            }),

      onError: (error) => {
        const message =
          safeAiErrorMessage(error);

        console.error(
          `[BRIDGE AI][${camera.id}] ${message}`,
        );
      },

      onStatus: ({status}) => {
        console.log(
          `[BRIDGE AI][${camera.id}] ` +
          `status = ${status}`,
        );

        if (status !== 'stopped') {
          return;
        }

        const current =
          aiSessions.get(camera.id);

        if (
          current?.session ===
          session
        ) {
          aiSessions.delete(
            camera.id,
          );
        }
      },
    });

  entry.session =
    session;

  aiSessions.set(
    camera.id,
    entry,
  );

  try {
    session.start();
  } catch (error) {
    aiSessions.delete(
      camera.id,
    );

    throw error;
  }

  console.log(
    `[BRIDGE AI][${camera.id}] uruchomiono`,
  );

  return true;
}

async function syncAiSessions(
  cameras,
  localAiEnabled,
) {
  const desired =
    new Map();

  if (localAiEnabled === true) {
    for (const camera of cameras) {
      if (
        !camera ||
        typeof camera.id !==
          'string'
      ) {
        continue;
      }

      if (!wantsAi(camera, localAiEnabled)) continue;

      desired.set(
        camera.id,
        camera,
      );
    }
  }


  const desiredFingerprint =
    JSON.stringify(
      [...desired.entries()]
        .map(
          ([cameraId, camera]) => [
            cameraId,
            aiSessionFingerprint(camera),
          ],
        )
        .sort(
          ([firstCameraId], [secondCameraId]) =>
            firstCameraId.localeCompare(
              secondCameraId,
            ),
        ),
    );

  if (
    desiredFingerprint !==
      desiredAiSessionsFingerprint
  ) {
    desiredAiSessionsFingerprint =
      desiredFingerprint;

    desiredAiSessionsStartedAtMillis =
      desired.size > 0 ?
        Date.now() :
        null;
  }

  desiredAiSessionCount =
    desired.size;

  for (
    const cameraId of
    [...aiSessions.keys()]
  ) {
    if (!desired.has(cameraId)) {
      await stopAiSession(
        cameraId,
      );
    }
  }

  for (
    const [cameraId, camera] of
    desired.entries()
  ) {
    const existing =
      aiSessions.get(cameraId);

    const fingerprint =
      aiSessionFingerprint(camera);

    if (
      existing &&
      existing.fingerprint === fingerprint &&
      !existing.session.isInputStalled()
    ) {
      existing.camera = camera;
      if (!existing.reportedFirstAnalysis && existing.session.stats.framesAnalyzed > 0) {
        existing.reportedFirstAnalysis = true;
        console.log(`[BRIDGE AI][${cameraId}] przeanalizowano pierwsze klatki: ${existing.session.stats.framesAnalyzed}`);
      }

      if (!motionOwnsVideo(camera)) {
        await recordingManager.syncCamera(cameraId, existing.input, usesSharedVideo(camera));
      }

      continue;
    }

    if (existing) {
      if (existing.fingerprint === fingerprint) {
        console.warn(`[BRIDGE AI][${cameraId}] brak nowych klatek; ponawiam połączenie.`);
      }
      await stopAiSession(cameraId);
    }

    if (shuttingDown) return;
    try {
      await startAiSession(
        camera,
      );
    } catch (error) {
      const message =
        safeAiErrorMessage(error);

      console.error(
        `[BRIDGE AI][${cameraId}] ` +
        `nie udało się uruchomić: ${message}`,
      );
    }
  }

  console.log(
    '[BRIDGE AI] aktywnych sesji = ' +
    `${aiSessions.size}`,
  );

  if (AI_DIAGNOSTICS_ENABLED) {
    for (const [cameraId, entry] of aiSessions) {
      console.log(
        `[BRIDGE AI STATS][${cameraId}] ` +
        JSON.stringify(entry.session.stats),
      );
    }
  }
}

async function stopSession(
  cameraId,
  {
    removeStatus = true,
  } = {},
) {
  const entry =
    sessions.get(
      cameraId,
    );

  if (!entry) {
    return;
  }

  sessions.delete(
    cameraId,
  );

  cameraStatuses.set(
    cameraId,
    'offline',
  );

  await entry.session.stop();

  if (!aiSessions.has(cameraId)) await recordingManager.stopCamera(cameraId);

  if (!shuttingDown) {
    await queueStateReport(
      'online',
    );
  }

  if (removeStatus) {
    cameraStatuses.delete(
      cameraId,
    );
    cameraHealth.delete(cameraId);
  }

  console.log(
    `[BRIDGE] zatrzymano kamerę ${cameraId}`,
  );
}

function monitoringFingerprint(camera, framesOnly) {
  return JSON.stringify([connectionFingerprint(camera), camera.frameMotionEnabled === true,
    camera.onvifDeviceId ?? null, framesOnly]);
}

const resolveOnvifCameraConnection = createRecoveringCameraResolver({
  resolveStream: resolveOnvifStreamUri,
  recoverEndpoint: (camera, signal) => endpointRecovery.recover(camera, signal),
  reportEndpoint: (payload, signal) =>
    callBridgeEndpoint('reportBridgeCameraEndpoint', payload, 5000, signal),
});

async function resolveCameraConnection(camera, options) {
  options?.signal?.throwIfAborted();
  const input = localRtspInput(camera, bridgeConfig.cameraRtspUrls?.[camera.id]);
  if (input !== null) return {input, endpoint: null};
  if (camera.connectionType === 'rtsp') {
    const error = new Error('Zapisz lokalny adres RTSP na Bridge’u.');
    error.code = 'rtsp_not_configured';
    throw error;
  }
  return resolveOnvifCameraConnection(camera, options);
}

async function resolveMonitoredCamera(camera, options) {
  if (camera.connectionType === 'mjpeg') {
    const input = localMjpegInput(camera);
    if (!input) throw new Error('Nieprawidłowy adres kamery MJPEG.');
    return input;
  }
  return (await resolveCameraConnection(camera, options)).input;
}

function startSession(camera, framesOnly) {
  const fingerprint = monitoringFingerprint(camera, framesOnly);
  const configuredRtsp = bridgeConfig.cameraRtspUrls?.[camera.id];
  if (configuredRtsp !== undefined) {
    if (localRtspInput(camera, configuredRtsp) !== null) {
      console.log(`[BRIDGE CAMERA][${camera.id}] używam lokalnego RTSP`);
    } else {
      console.warn(`[BRIDGE CAMERA][${camera.id}] lokalny adres RTSP nie pasuje do kamery.`);
    }
  }
  cameraStatuses.set(camera.id, 'connecting');
  cameraHealth.set(camera.id, {reason: 'connecting', source: 'none'});
  let eventStatus = framesOnly ? 'offline' : 'connecting';
  let frameStatus = camera.frameMotionEnabled === true ? 'connecting' : 'offline';
  let frameReason = 'connecting';
  let nativeMotionConfirmed = false;
  const report = () => {
    if (sessions.get(camera.id)?.session !== session) return;
    const statuses = [eventStatus, frameStatus];
    const status = ['online', 'connecting', 'reconnecting'].find((s) => statuses.includes(s)) ||
      'offline';
    const health = {
      source: frameStatus === 'online' ? (eventStatus === 'online' ? 'events_and_frames' : 'frames') :
        (eventStatus === 'online' ? 'events' : 'none'),
      reason: frameStatus === 'online' ? 'receiving_frames' :
        (eventStatus === 'online' ? 'receiving_events' : frameReason),
    };
    const changed = JSON.stringify(health) !== JSON.stringify(cameraHealth.get(camera.id));
    cameraHealth.set(camera.id, health);
    if (status !== cameraStatuses.get(camera.id) || changed) {
      updateCameraMonitoringStatus(camera, status);
    }
  };

  const events = framesOnly ? null : new OnvifCameraSession({
    camera,
    async onDetection(device, detection, signal) {
      const result = await ingestDetection(device, detection, signal);
      if (eventStatus === 'online' && detection.type === 'motion') {
        nativeMotionConfirmed = true;
      }
      return result;
    },
    onStatusChanged: (_, status) => {
      eventStatus = status;
      if (status !== 'online') nativeMotionConfirmed = false;
      report();
    },
  });
  const motion = camera.frameMotionEnabled === true ? new BackgroundMotionSession({
    camera, onDetection: ingestDetection, resolve: resolveMonitoredCamera,
    shouldDetectMotion: () => !nativeMotionConfirmed,
    onInputIdle: () => recordingManager.stopCamera(camera.id),
    onReason: (reason) => {
      if (frameReason === reason) return;
      frameReason = reason;
      if (frameStatus === 'reconnecting' && reason !== 'receiving_frames') report();
    },
    createSource: ({input, onFrame, onExit}) => frameCache.motionSource(
      camera.id, input, {onFrame, onExit},
      () => recordingManager.syncCamera(camera.id, input, true)),
    onStatusChanged: (_, status) => {
      frameStatus = status;
      report();
    },
  }) : null;
  const session = {
    start() {
      if (framesOnly) console.log(`[BRIDGE CAMERA][${camera.id}] wykrywanie z obrazu`);
      events?.start();
      motion?.start();
    },
    async stop() {
      await Promise.all([events?.stop(), motion?.stop()]);
    },
  };

  sessions.set(
    camera.id,
    {
      camera,
      fingerprint,
      session,
    },
  );

  console.log(
    `[BRIDGE] dodaję kamerę ${camera.id}`,
  );

  session.start();
}

async function syncCameras(
  cameras,
  localAiEnabled,
) {
  if (shuttingDown) {
    return;
  }

  const desired =
    new Map();

  for (const camera of cameras) {
    if (
      !camera ||
      typeof camera.id !==
        'string' ||
      camera.motionDetectionEnabled !==
        true
    ) {
      continue;
    }

    desired.set(
      camera.id,
      camera,
    );
  }

  for (
    const cameraId of
    [...sessions.keys()]
  ) {
    if (!desired.has(cameraId)) {
      await stopSession(
        cameraId,
      );
    }
  }

  for (
    const [cameraId, camera] of
    desired.entries()
  ) {
    const existing =
      sessions.get(
        cameraId,
      );

    const directRtsp = localRtspInput(camera, bridgeConfig.cameraRtspUrls?.[cameraId]);
    const framesOnly = ['mjpeg', 'rtsp'].includes(camera.connectionType) || directRtsp !== null ||
      useFramesOnly(camera, localAiEnabled);
    if (!existing) {
      startSession(camera, framesOnly);

      continue;
    }

    const nextFingerprint = monitoringFingerprint(camera, framesOnly);

    if (
      existing.fingerprint !==
      nextFingerprint
    ) {
      console.log(
        `[BRIDGE] konfiguracja kamery ` +
        `${cameraId} zmieniona`,
      );

      await stopSession(
        cameraId,
      );

      startSession(camera, framesOnly);

      continue;
    }

    existing.camera =
      camera;
  }

  await syncAiSessions(
    cameras,
    localAiEnabled,
  );

  console.log(
    '[BRIDGE] skonfigurowanych kamer = ' +
    `${sessions.size}`,
  );
}

async function fetchConfiguration() {
  const request = {
    pollControls: true,
    refreshConfiguration: performance.now() >= nextConfigurationRefreshAt,
    previewHoldsVersion,
  };
  let result = await callBridgeEndpoint('getBridgeConfiguration', request,
    15000, bridgeLifetime.signal);
  if (!Array.isArray(result.cameras) && Array.isArray(result.liveSessions) &&
      result.liveSessions.some(({cameraId}) =>
        !sessions.has(cameraId) && !aiSessions.has(cameraId))) {
    // A viewing request can arrive just after the camera was assigned.
    request.refreshConfiguration = true;
    result = await callBridgeEndpoint('getBridgeConfiguration', request,
      15000, bridgeLifetime.signal);
  }

  const supportsControlPoll = typeof result.previewHoldsVersion === 'string';
  if (Array.isArray(result.cameras)) {
    console.log('[BRIDGE API] pobrano konfigurację: ' +
      `${result.cameras.length} kamer`);
    await syncCameras(result.cameras, result.localAiEnabled === true);
    if (result.pendingPreviewIds?.length) {
      // All removed motion, recording and AI sessions have now stopped.
      await callBridgeEndpoint('getBridgeConfiguration',
        {releasedPreviewIds: result.pendingPreviewIds}, 15000, bridgeLifetime.signal);
    }
    previewHoldsVersion = result.previewHoldsVersion ?? null;
    nextConfigurationRefreshAt = performance.now() + CONFIG_REFRESH_INTERVAL_MS;
  } else if (!supportsControlPoll || request.refreshConfiguration ||
      result.previewHoldsVersion !== previewHoldsVersion) {
    throw new Error(
      'Backend zwrócił nieprawidłową ' +
      'konfigurację kamer.',
    );
  }

  if (supportsControlPoll) {
    if (Array.isArray(result.liveSessions)) incidentLive.sync(result.liveSessions);
    return;
  }

  // An older backend still returns the complete configuration on every poll.
  try {
    const live = await callBridgeEndpoint('getBridgeIncidentLive', {cameraPreviews: true}, 15000, bridgeLifetime.signal);
    incidentLive.sync(live.sessions);
  } catch (_) {
    // A temporarily unavailable API cannot interrupt camera monitoring.
  }
}

function queueConfigurationSync() {
  if (shuttingDown) return Promise.resolve();
  // Slow camera recovery must not pile up configuration polls behind it.
  configurationQueue ??= fetchConfiguration()
    .catch((error) => {
      if (!shuttingDown) console.error(`[BRIDGE API] konfiguracja: ${error.message}`);
    })
    .finally(() => { configurationQueue = null; });
  return configurationQueue;
}

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  bridgeLifetime.abort();
  incidentLive.close();

  if (configurationTimer) {
    clearInterval(
      configurationTimer,
    );

    configurationTimer = null;
  }

  if (heartbeatTimer) {
    clearInterval(
      heartbeatTimer,
    );

    heartbeatTimer = null;
  }

  console.log(
    `\n[BRIDGE] zatrzymywanie: ${signal}`,
  );

  await configurationQueue;
  await stateQueue;

  for (
    const cameraId of
    [...sessions.keys()]
  ) {
    await stopSession(
      cameraId,
      {
        removeStatus:
          false,
      },
    );
  }

  for (
    const cameraId of
    [...aiSessions.keys()]
  ) {
    await stopAiSession(
      cameraId,
    );
  }

  if (aiScheduler) {
    aiScheduler.close();
    aiScheduler = null;
  }

  aiInitializationPromise = null;

  await recordingManager.close();
  await clipQueue.close();
  await eventOutbox.close();
  await evidenceSnapshots.close();

  try {
    await callBridgeEndpoint(
      'reportBridgeState',
      {
        status:
          'offline',

        cameraStatuses:
          cameraStatusPayload(),
      },
    );
  } catch (error) {
    console.error(
      '[BRIDGE API] zapis offline: ' +
      `${error.message}`,
    );
  }

  console.log(
    '[BRIDGE] zatrzymano',
  );

  process.exit(0);
}

async function main() {
  console.log('');

  console.log(
    '════════ SAFEHOOD AUTHENTICATED BRIDGE ════════',
  );

  console.log(
    `Bridge: ${bridgeConfig.bridgeId}`,
  );

  console.log(
    `Backend: ${functionsBaseUrl}`,
  );

  console.log(
    'Tryb: bezpieczne API',
  );

  console.log(
    '═══════════════════════════════════════════════',
  );

  console.log('');

  await eventOutbox.start();
  await evidenceSnapshots.start();
  try {
    await clipQueue.start();
    await recordingManager.start();
  } catch (error) {
    console.error(`[BRIDGE AI CLIP] ${safeAiErrorMessage(error)}`);
  }
  await queueConfigurationSync();
  if (shuttingDown) return;

  await queueStateReport(
    'online',
  );
  if (shuttingDown) return;

  configurationTimer =
    setInterval(
      () => {
        void queueConfigurationSync();
      },
      CONFIG_POLL_INTERVAL_MS,
    );

  heartbeatTimer =
    setInterval(
      () => {
        void queueStateReport(
          'online',
        );
      },
      HEARTBEAT_INTERVAL_MS,
    );
}

process.on(
  'SIGINT',
  () => {
    void shutdown(
      'SIGINT',
    );
  },
);

process.on(
  'SIGTERM',
  () => {
    void shutdown(
      'SIGTERM',
    );
  },
);

main().catch(
  (error) => {
    console.error(
      `[BRIDGE START ERROR] ${error.message}`,
    );

    process.exit(1);
  },
);
