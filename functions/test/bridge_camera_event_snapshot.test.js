"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const bridgeInput = require("../bridge_mjpeg");
const {createHash} = require("node:crypto");
const {Timestamp, FieldValue} = require("firebase-admin/firestore");
const {HttpsError} = require("firebase-functions/v2/https");
const snapshotHelpers = require("../camera_event_snapshot");
const aiMetadataHelpers = require("../camera_event_ai_metadata");
const {updateLinkedIncidentMedia} = require("../incident_event_media");

const source = fs.readFileSync(path.join(__dirname, "..", "index.js"), "utf8");
const readBlock = (startMarker, endMarker = "\n/**") => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
};
const uploadCode = readBlock(
    "exports.uploadBridgeCameraEventSnapshot =",
    "\nexports.ingestCameraEvent =",
);
const aggregationCode = [
  readBlock(
      "const allowedCameraEventTypes =",
      "\nconst allowedBridgeMonitoringStatuses",
  ),
  readBlock("const cameraEventPriority =", "\nconst bridgePairingLifetimeMs"),
  ...[
    "normalizeCameraEventType", "normalizeCameraEventSource",
    "normalizeConfidence",
    "normalizeOptionalUrl", "normalizeOccurredAt", "isDetectionCameraEvent",
    "getCameraEventAggregationGroup", "getCameraEventStateFields",
    "canMergeCameraEventTimeline",
    "selectCameraEventType", "mergeConfidence",
    "isCameraEventNotificationEnabled",
    "normalizeCameraNotificationCooldownSeconds",
    "shouldSendCameraEventNotification",
    "normalizeBridgeExternalEventId",
    "ingestCameraEventInternal",
  ].map((name) => {
    const prefix = name === "ingestCameraEventInternal" ? "async " : "";
    return readBlock(`${prefix}function ${name}(`);
  }),
  "ingestCameraEventInternal;",
].join("\n");

const ownerId = "test-owner";
const cameraId = "test-camera";
const eventId = "test-event";
const cameraPath = `users/${ownerId}/cameras/${cameraId}`;
const eventPath = `cameraEvents/${eventId}`;
const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]);
const anotherJpeg = Buffer.from([0xff, 0xd8, 3, 0xff, 0xd9]);

const createHarness = ({
  camera = {}, event = {}, authenticated = true,
  updateFailures = 0, storageFailures = 0,
  receiptWriteFailures = 0,
} = {}) => {
  const documents = new Map();
  documents.set(cameraPath, {
    bridgeId: "test-bridge", connectionType: "onvif", name: "Kamera",
    motionDetectionEnabled: false, aiEnabled: true, ...camera,
  });
  if (event !== null) {
    documents.set(eventPath, {ownerId, cameraId, source: "local-ai", ...event});
  }
  let nextId = 0;
  let stored = null;
  const saves = [];
  const updates = [];
  const notifications = [];
  let transactionTail = Promise.resolve();
  const makeRef = (documentPath) => ({
    path: documentPath,
    firestore: db,
    id: documentPath.split("/").pop(),
    collection: (name) => makeCollection(`${documentPath}/${name}`),
    get: async () => ({
      exists: documents.has(documentPath),
      ref: makeRef(documentPath),
      data: () => ({...documents.get(documentPath)}),
    }),
    update: async (data) => {
      updates.push(data);
      if (updateFailures > 0) {
        updateFailures -= 1;
        throw new Error("Firestore niedostępny.");
      }
      documents.set(documentPath, {...documents.get(documentPath), ...data});
    },
  });
  const makeCollection = (collectionPath) => ({
    doc: (id) => makeRef(`${collectionPath}/${id || `auto-${++nextId}`}`),
  });
  const db = {
    collection: makeCollection,
    getAll: (...refs) => Promise.all(refs.map((ref) => ref.get())),
    runTransaction: (handler) => {
      const operation = transactionTail.then(async () => {
        const writes = [];
        const result = await handler({
          get: (ref) => {
            assert.equal(writes.length, 0, "Odczyt po zapisie transakcji.");
            return ref.get();
          },
          update: (ref, data) => {
            updates.push(data);
            if (updateFailures > 0) {
              updateFailures--;
              throw new Error("Firestore niedostępny.");
            }
            writes.push({ref, data, merge: true});
          },
          set: (ref, data, options) => {
            if (ref.path.startsWith("bridgeCameraEventReceipts/") &&
                receiptWriteFailures > 0) {
              receiptWriteFailures -= 1;
              throw new Error("Błąd potwierdzenia.");
            }
            writes.push({ref, data, merge: options && options.merge});
          },
        });
        for (const {ref, data, merge} of writes) {
          const previous = merge ? documents.get(ref.path) : {};
          documents.set(ref.path, {...previous, ...data});
        }
        return result;
      });
      transactionTail = operation.catch(() => {});
      return operation;
    },
  };
  const files = new Map();
  const fileFor = (filePath) => ({
    save: async (buffer, options) => {
      saves.push(options);
      assert.equal(options.preconditionOpts.ifGenerationMatch, 0);
      if (storageFailures > 0) {
        storageFailures -= 1;
        throw Object.assign(new Error("Storage niedostępny."), {code: 500});
      }
      if (files.has(filePath)) {
        throw Object.assign(new Error("Precondition failed."), {code: 412});
      }
      stored = {
        buffer: Buffer.from(buffer),
        metadata: {...options.metadata, size: String(buffer.length)},
      };
      files.set(filePath, stored);
    },
    getMetadata: async () => {
      if (!files.has(filePath)) {
        throw Object.assign(new Error("Not found"), {code: 404});
      }
      return [files.get(filePath).metadata];
    },
  });
  const exported = {};
  vm.runInNewContext(uploadCode, {
    ...bridgeInput,
    ...snapshotHelpers, createHash, normalizeBridgeExternalEventId: (id) => id,
    exports: exported, db, FieldValue, updateLinkedIncidentMedia,
    onRequest: (_options, handler) => handler,
    authenticateBridgeRequest: async () => authenticated ?
      {ownerId, bridgeId: "test-bridge"} : null,
    getStorage: () => ({bucket: () => ({
      file: fileFor,
    })}),
    console: {log: () => {}, error: () => {}},
  });
  const aggregate = vm.runInNewContext(aggregationCode, {
    ...bridgeInput,
    db, Timestamp, HttpsError, createHash,
    ...aiMetadataHelpers,
    sendCameraEventNotification: async (data) => notifications.push(data),
    console: {error: () => {}},
  });

  return {
    documents, saves, updates, notifications,
    stored: () => stored,
    aggregate: (input = {}) => aggregate({
      ownerId, cameraId, source: "local-ai", type: "person", ...input,
    }),
    send: async (buffer = jpeg, method = "POST", extra = {}) => {
      const response = {
        statusCode: null, body: null,
        status: (code) => {
          response.statusCode = code; return response;
        },
        json: (body) => {
          response.body = body; return response;
        },
      };
      await exported.uploadBridgeCameraEventSnapshot({
        method,
        body: {cameraId, eventId,
          jpegBase64: buffer.toString("base64"), ...extra},
      }, response);
      return response;
    },
  };
};

test("ponowny upload zachowuje pierwszy JPEG i czas jego zapisu", async () => {
  const harness = createHarness();
  const first = await harness.send();
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.alreadyExists, false);
  const savedTimestamp = harness.documents.get(eventPath).snapshotUpdatedAt;
  const repeated = await harness.send(anotherJpeg);
  assert.equal(repeated.statusCode, 200);
  assert.equal(repeated.body.alreadyExists, true);
  assert.equal(repeated.body.size, jpeg.length);
  assert.deepEqual(harness.stored().buffer, jpeg);
  assert.strictEqual(
      harness.documents.get(eventPath).snapshotUpdatedAt, savedTimestamp,
  );
  assert.equal(harness.updates.length, 1);
  assert.equal(
      harness.stored().metadata.cacheControl, "private, max-age=3600",
  );
});

test("retry naprawia ścieżkę po błędzie Firestore", async () => {
  const harness = createHarness({updateFailures: 1});
  assert.equal((await harness.send()).statusCode, 500);
  assert.deepEqual(harness.stored().buffer, jpeg);
  assert.equal(harness.documents.get(eventPath).snapshotPath, undefined);
  const retry = await harness.send(anotherJpeg);
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.body.alreadyExists, true);
  assert.deepEqual(harness.stored().buffer, jpeg);
  assert.equal(
      harness.documents.get(eventPath).snapshotPath, retry.body.snapshotPath,
  );
});

test("równoległe uploady tworzą jeden JPEG", async () => {
  const harness = createHarness();
  const results = await Promise.all([
    harness.send(jpeg), harness.send(anotherJpeg),
  ]);
  assert.equal(results[0].statusCode, 200);
  assert.equal(results[1].statusCode, 200);
  assert.equal(
      results.filter((result) => !result.body.alreadyExists).length, 1,
  );
  assert.deepEqual(harness.stored().buffer, jpeg);
});

test("błąd Storage nie zapisuje nieistniejącej ścieżki", async () => {
  const harness = createHarness({storageFailures: 1});
  assert.equal((await harness.send()).statusCode, 500);
  assert.equal(harness.documents.get(eventPath).snapshotPath, undefined);
  assert.equal(harness.stored(), null);
  assert.equal((await harness.send()).statusCode, 200);
});

test("mieszane zdarzenie z potwierdzonym AI przyjmuje zdjęcie", async () => {
  const harness = createHarness({
    event: {source: "multiple", hasLocalAiDetection: true},
  });
  assert.equal((await harness.send()).statusCode, 200);
});

for (const scenario of [
  {label: "czyste ONVIF", event: {source: "onvif"}},
  {label: "multiple bez potwierdzonego AI", event: {source: "multiple"}},
  {label: "zdarzenie innego użytkownika", event: {ownerId: "someone-else"}},
  {label: "zdarzenie innej kamery", event: {cameraId: "another-camera"}},
  {label: "kamera innego Bridge", camera: {bridgeId: "another-bridge"}},
]) {
  test(`upload odrzuca ${scenario.label}`, async () => {
    const harness = createHarness(scenario);
    assert.equal((await harness.send()).statusCode, 403);
    assert.equal(harness.saves.length, 0);
  });
}

test("upload wymaga uwierzytelnienia i POST", async () => {
  const harness = createHarness({authenticated: false});
  assert.equal((await harness.send()).statusCode, 401);
  assert.equal((await harness.send(jpeg, "GET")).statusCode, 405);
  assert.equal(harness.saves.length, 0);
});

test("nie podpina istniejącego pliku z cudzymi metadanymi", async () => {
  const harness = createHarness({updateFailures: 1});
  await harness.send();
  harness.stored().metadata.metadata.ownerId = "someone-else";
  assert.equal((await harness.send()).statusCode, 500);
  assert.equal(harness.documents.get(eventPath).snapshotPath, undefined);
});

test("nowe i scalone AI wymagają zdjęcia do jego zapisu", async () => {
  const harness = createHarness({event: null});
  const created = await harness.aggregate();
  assert.equal(created.merged, false);
  assert.equal(created.snapshotRequired, true);
  const merged = await harness.aggregate();
  assert.equal(merged.merged, true);
  assert.equal(merged.snapshotRequired, true);
  const document = harness.documents.get(`cameraEvents/${created.eventId}`);
  document.snapshotPath = snapshotHelpers.buildSnapshotPath(
      ownerId, created.eventId,
  );
  assert.equal((await harness.aggregate()).snapshotRequired, false);
});

test("scalenie ONVIF i AI zachowuje możliwość uploadu", async () => {
  const harness = createHarness({event: null});
  const initial = await harness.aggregate({source: "onvif", type: "motion"});
  assert.equal(initial.snapshotRequired, false);
  const mixed = await harness.aggregate();
  const document = harness.documents.get(`cameraEvents/${mixed.eventId}`);
  assert.equal(mixed.eventId, initial.eventId);
  assert.equal(mixed.snapshotRequired, true);
  assert.equal(document.source, "multiple");
  assert.equal(document.hasLocalAiDetection, true);
  const subsequent = await harness.aggregate({source: "onvif", type: "motion"});
  assert.equal(subsequent.snapshotRequired, false);
  const afterOnvif = harness.documents.get(`cameraEvents/${mixed.eventId}`);
  assert.equal(afterOnvif.hasLocalAiDetection, true);
});

test("osobno agreguje obraz, dźwięk i sabotaż", async () => {
  const harness = createHarness({event: null});
  const visual = await harness.aggregate({source: "onvif", type: "motion"});
  const sound = await harness.aggregate({source: "onvif", type: "sound"});
  const tamper = await harness.aggregate({source: "onvif", type: "tamper"});
  const person = await harness.aggregate({source: "onvif", type: "person"});

  assert.equal(person.eventId, visual.eventId);
  assert.notEqual(sound.eventId, visual.eventId);
  assert.notEqual(tamper.eventId, visual.eventId);
  assert.notEqual(tamper.eventId, sound.eventId);
  assert.equal(eventDocuments(harness).length, 3);
  assert.equal(
      harness.documents.get(`cameraEvents/${visual.eventId}`).occurrenceCount,
      2,
  );

  const state = harness.documents.get(
      `cameraEventStates/${ownerId}_${cameraId}_detection`,
  );
  assert.equal(state.activeEventId, visual.eventId);
  assert.equal(state.soundActiveEventId, sound.eventId);
  assert.equal(state.tamperActiveEventId, tamper.eventId);
  assert.equal(harness.notifications.length, 3);
});

test("starsze AI nadal przyjmuje zdjęcie po scaleniu", async () => {
  const harness = createHarness({event: {type: "person", status: "new"}});
  harness.documents.set(`cameraEventStates/${ownerId}_${cameraId}_detection`, {
    activeEventId: eventId, lastReceivedAt: Timestamp.now(),
  });
  const result = await harness.aggregate({source: "onvif", type: "motion"});
  assert.equal(result.merged, true);
  assert.equal(harness.documents.get(eventPath).hasLocalAiDetection, true);
  assert.equal((await harness.send()).statusCode, 200);
  assert.equal(harness.notifications.length, 0);
});

test("wyłączony ruch nie blokuje późniejszego alertu osoby", async () => {
  const harness = createHarness({
    event: null,
    camera: {
      notificationSettings: {
        enabled: true,
        motion: false,
        person: true,
        vehicle: true,
        sound: true,
        cooldownSeconds: 0,
      },
    },
  });

  const motion = await harness.aggregate({source: "onvif", type: "motion"});
  assert.equal(harness.notifications.length, 0);

  const person = await harness.aggregate({source: "onvif", type: "person"});
  assert.equal(person.eventId, motion.eventId);
  assert.equal(harness.notifications.length, 1);
  assert.equal(harness.notifications[0].eventType, "person");

  const stored = harness.documents.get(`cameraEvents/${motion.eventId}`);
  assert.equal(stored.notificationState.schemaVersion, 1);
  assert.equal(stored.notificationState.type, "person");
  assert.ok(stored.notificationState.sentAt instanceof Timestamp);
});

test("jedno zagregowane zdarzenie wysyła maksymalnie jeden alert", async () => {
  const harness = createHarness({event: null});
  const vehicle = await harness.aggregate({source: "onvif", type: "vehicle"});
  const person = await harness.aggregate({source: "onvif", type: "person"});

  assert.equal(person.eventId, vehicle.eventId);
  assert.equal(harness.notifications.length, 1);
  assert.equal(harness.notifications[0].eventType, "vehicle");
});

test("cooldown ogranicza alerty, ale nie zapis nowych zdarzeń", async () => {
  const harness = createHarness({
    event: null,
    camera: {
      notificationSettings: {
        enabled: true,
        motion: true,
        person: true,
        vehicle: true,
        sound: true,
        cooldownSeconds: 60,
      },
    },
  });

  const first = await harness.aggregate({source: "onvif", type: "motion"});
  const firstDocument = harness.documents.get(`cameraEvents/${first.eventId}`);
  firstDocument.lastOccurredAt = Timestamp.fromMillis(Date.now() - 60000);
  const state = harness.documents.get(
      `cameraEventStates/${ownerId}_${cameraId}_detection`,
  );
  state.lastReceivedAt = Timestamp.fromMillis(Date.now() - 60000);

  const second = await harness.aggregate({source: "onvif", type: "motion"});
  assert.notEqual(second.eventId, first.eventId);
  assert.equal(harness.notifications.length, 1);
  assert.equal(eventDocuments(harness).length, 2);

  const refreshedState = harness.documents.get(
      `cameraEventStates/${ownerId}_${cameraId}_detection`,
  );
  refreshedState.lastNotificationAt =
    Timestamp.fromMillis(Date.now() - 61000);
  refreshedState.lastReceivedAt = Timestamp.fromMillis(Date.now() - 60000);
  harness.documents.get(`cameraEvents/${second.eventId}`).lastOccurredAt =
    Timestamp.fromMillis(Date.now() - 60000);

  await harness.aggregate({source: "onvif", type: "motion"});
  assert.equal(harness.notifications.length, 2);
  assert.equal(eventDocuments(harness).length, 3);
});

test("cooldown jest niezależny dla obrazu, dźwięku i sabotażu", async () => {
  const harness = createHarness({
    event: null,
    camera: {
      notificationSettings: {
        enabled: true,
        motion: true,
        person: true,
        vehicle: true,
        sound: true,
        cooldownSeconds: 60,
      },
    },
  });

  await harness.aggregate({source: "onvif", type: "motion"});
  await harness.aggregate({source: "onvif", type: "sound"});
  await harness.aggregate({source: "onvif", type: "tamper"});

  assert.deepEqual(
      harness.notifications.map((notification) => notification.eventType),
      ["motion", "sound", "tamper"],
  );
});

const receipt = {
  bridgeId: "test-bridge",
  externalEventId: "11111111-1111-4111-8111-111111111111",
};
const receiptInput = {bridgeReceipt: receipt,
  occurredAt: "2026-10-06T19:00:00.000Z"};
const eventDocuments = (harness) => [...harness.documents]
    .filter(([name]) => name.startsWith("cameraEvents/"));
const aiMetadata = ({
  className = "person",
  detectionCount = 3,
  firstSeenAt = "2026-10-06T18:59:59.000Z",
  lastSeenAt = receiptInput.occurredAt,
} = {}) => ({
  schemaVersion: 1,
  className,
  detectionCount,
  firstSeenAt,
  lastSeenAt,
  modelId: "yolox-nano-coco-c789161e",
});

test("receipt AI zachowuje czas i źródło do powiązania prywatnego filmu",
    async () => {
      const h = createHarness({event: null});
      const result = await h.aggregate(receiptInput);
      const receipts = [...h.documents]
          .filter(([name]) => name.startsWith("bridgeCameraEventReceipts/"));
      assert.equal(receipts.length, 1);
      assert.equal(receipts[0][1].source, "local-ai");
      assert.equal(receipts[0][1].occurredAt, receiptInput.occurredAt);
      assert.equal(receipts[0][1].result.eventId, result.eventId);
    });

test("starszy Bridge zachowuje dotychczasowy hash potwierdzenia", async () => {
  const h = createHarness({event: null});
  await h.aggregate(receiptInput);
  const saved = [...h.documents]
      .find(([name]) => name.startsWith("bridgeCameraEventReceipts/"))[1];
  const previousHash = createHash("sha256")
      .update(JSON.stringify([
        "person", "local-ai", null, null, null, receiptInput.occurredAt,
      ]))
      .digest("hex");
  assert.equal(saved.payloadHash, previousHash);
});

test("retry po aktualizacji backendu akceptuje starszy hash", async () => {
  const h = createHarness({event: null});
  const original = await h.aggregate(receiptInput);
  const retry = await h.aggregate({
    ...receiptInput,
    aiMetadata: aiMetadata(),
  });
  assert.equal(retry.eventId, original.eventId);
  assert.equal(retry.duplicate, true);
  assert.equal(eventDocuments(h).length, 1);
  assert.equal(eventDocuments(h)[0][1].aiMetadata, undefined);
});

test("retry po utracie odpowiedzi nie powiela wykryć ani push", async () => {
  const h = createHarness({event: null});
  const first = await h.aggregate(receiptInput);
  const retry = await h.aggregate(receiptInput);
  assert.equal(first.eventId, retry.eventId);
  assert.equal(retry.duplicate, true);
  assert.equal(retry.externalEventId, receipt.externalEventId);
  assert.equal(eventDocuments(h).length, 1);
  assert.equal(eventDocuments(h)[0][1].occurrenceCount, 1);
  assert.equal(h.notifications.length, 1);
});

test("scala liczbę osób, pojazdów, klasy i zakres aktywności AI", async () => {
  const h = createHarness({event: null});
  const first = await h.aggregate({
    ...receiptInput,
    type: "vehicle",
    confidence: 0.82,
    aiMetadata: aiMetadata({className: "bus"}),
  });
  await h.aggregate({
    bridgeReceipt: {
      ...receipt,
      externalEventId: "22222222-2222-4222-8222-222222222222",
    },
    occurredAt: "2026-10-06T19:00:00.500Z",
    type: "person",
    confidence: 0.94,
    aiMetadata: aiMetadata({
      detectionCount: 4,
      firstSeenAt: "2026-10-06T18:59:59.500Z",
      lastSeenAt: "2026-10-06T19:00:00.500Z",
    }),
  });
  const stored = h.documents.get(`cameraEvents/${first.eventId}`).aiMetadata;
  assert.equal(stored.totalObjects, 2);
  assert.equal(stored.personCount, 1);
  assert.equal(stored.vehicleCount, 1);
  assert.deepEqual(stored.classCounts, {bus: 1, person: 1});
  assert.equal(stored.maximumConfidence, 0.94);
  assert.equal(stored.firstSeenAt.toMillis(),
      Date.parse("2026-10-06T18:59:59.000Z"));
  assert.equal(stored.lastSeenAt.toMillis(),
      Date.parse("2026-10-06T19:00:00.500Z"));
  assert.equal(stored.detectionFrameCount, 7);
});

test("retry tego samego UUID nie podwaja metadanych AI", async () => {
  const h = createHarness({event: null});
  const input = {...receiptInput, aiMetadata: aiMetadata()};
  const result = await h.aggregate(input);
  await h.aggregate(input);
  const stored = h.documents.get(`cameraEvents/${result.eventId}`).aiMetadata;
  assert.equal(stored.totalObjects, 1);
  assert.equal(stored.personCount, 1);
  assert.deepEqual(stored.classCounts, {person: 1});
});

test("odrzuca sfałszowane lub niespójne metadane AI", async () => {
  const h = createHarness({event: null});
  await assert.rejects(h.aggregate({
    ...receiptInput,
    type: "vehicle",
    aiMetadata: aiMetadata({className: "person"}),
  }), {code: "invalid-argument"});
  await assert.rejects(h.aggregate({
    source: "onvif",
    type: "motion",
    aiMetadata: aiMetadata(),
  }), {code: "invalid-argument"});
  assert.equal(eventDocuments(h).length, 0);
});

test("starszy Bridge bez metadanych nadal tworzy zdarzenie", async () => {
  const h = createHarness({event: null});
  const result = await h.aggregate(receiptInput);
  assert.equal(
      h.documents.get(`cameraEvents/${result.eventId}`).aiMetadata,
      undefined,
  );
});

test("równoległe żądania jednego UUID otrzymują jedno zdarzenie", async () => {
  const h = createHarness({event: null});
  const results = await Promise.all([
    h.aggregate(receiptInput), h.aggregate(receiptInput),
  ]);
  assert.equal(results.filter((result) => result.duplicate).length, 1);
  assert.equal(eventDocuments(h).length, 1);
  assert.equal(eventDocuments(h)[0][1].occurrenceCount, 1);
});

test("kolejne UUID zwiększa licznik, a retry wcześniejszego nie", async () => {
  const h = createHarness({event: null});
  const first = await h.aggregate(receiptInput);
  await h.aggregate({...receiptInput, bridgeReceipt: {
    ...receipt, externalEventId: "22222222-2222-4222-8222-222222222222",
  }});
  const replay = await h.aggregate(receiptInput);
  assert.equal(replay.eventId, first.eventId);
  assert.equal(replay.occurrenceCount, 1);
  assert.equal(eventDocuments(h)[0][1].occurrenceCount, 2);
});

test("UUID nie może zostać ponownie użyte z innym payloadem", async () => {
  const h = createHarness({event: null});
  await h.aggregate(receiptInput);
  await assert.rejects(h.aggregate({...receiptInput, confidence: 0.6}), {
    code: "invalid-argument",
  });
  assert.equal(eventDocuments(h)[0][1].occurrenceCount, 1);
});

test("błąd zapisu receipt wycofuje także zapis zdarzenia", async () => {
  const h = createHarness({event: null, receiptWriteFailures: 1});
  await assert.rejects(h.aggregate(receiptInput), /Błąd potwierdzenia/);
  assert.equal(eventDocuments(h).length, 0);
  assert.equal(h.notifications.length, 0);
  await h.aggregate(receiptInput);
  assert.equal(eventDocuments(h).length, 1);
  assert.equal(eventDocuments(h)[0][1].occurrenceCount, 1);
});

test("kolejka zachowuje dawny czas i rozdziela odległe wykrycia", async () => {
  const h = createHarness({event: null});
  const original = Date.now() - 60 * 60 * 1000;
  const first = await h.aggregate({...receiptInput,
    occurredAt: new Date(original).toISOString()});
  const second = await h.aggregate({
    bridgeReceipt: {...receipt,
      externalEventId: "22222222-2222-4222-8222-222222222222"},
    occurredAt: new Date(original + 30000).toISOString(),
  });
  assert.notEqual(first.eventId, second.eventId);
  assert.equal(eventDocuments(h).length, 2);
  assert.equal(h.documents.get(`cameraEvents/${first.eventId}`)
      .occurredAt.toMillis(), original);
});

test("replay po usunięciu zdarzenia nie odtwarza jego danych", async () => {
  const h = createHarness({event: null});
  const original = await h.aggregate(receiptInput);
  h.documents.delete(`cameraEvents/${original.eventId}`);
  const retry = await h.aggregate(receiptInput);
  assert.equal(retry.duplicate, true);
  assert.equal(retry.snapshotRequired, false);
  assert.equal(eventDocuments(h).length, 0);
});

test("UUID jest oddzielone dla każdej kamery Bridge", async () => {
  const h = createHarness({event: null});
  h.documents.set(
      `users/${ownerId}/cameras/second-camera`, {name: "Druga"},
  );
  const first = await h.aggregate(receiptInput);
  const second = await h.aggregate({
    ...receiptInput, cameraId: "second-camera",
  });
  assert.notEqual(first.eventId, second.eventId);
  assert.equal(eventDocuments(h).length, 2);
});

test("bieżące ONVIF nie scala się ze starym zdarzeniem z kolejki", async () => {
  const h = createHarness({event: null});
  await h.aggregate({...receiptInput,
    occurredAt: new Date(Date.now() - 60 * 60 * 1000).toISOString()});
  const current = await h.aggregate({source: "onvif", type: "motion"});
  assert.equal(current.merged, false);
  assert.equal(eventDocuments(h).length, 2);
});

test("opóźnione wykrycie zachowuje zakres czasu zdarzenia", async () => {
  const h = createHarness({event: null});
  const earlier = Date.now() - 10000;
  const later = earlier + 5000;
  const first = await h.aggregate({...receiptInput,
    occurredAt: new Date(later).toISOString()});
  await h.aggregate({
    bridgeReceipt: {...receipt,
      externalEventId: "22222222-2222-4222-8222-222222222222"},
    occurredAt: new Date(earlier).toISOString(),
  });
  const data = h.documents.get(`cameraEvents/${first.eventId}`);
  assert.equal(data.occurredAt.toMillis(), earlier);
  assert.equal(data.lastOccurredAt.toMillis(), later);
  assert.equal(data.occurrenceCount, 2);
});

test("ciągła aktywność po dwóch minutach rozpoczyna nowe zdarzenie",
    async () => {
      const h = createHarness({event: null});
      const original = Date.now() - 5 * 60 * 1000;
      const first = await h.aggregate({
        ...receiptInput,
        occurredAt: new Date(original).toISOString(),
      });
      const firstDocument = h.documents.get(`cameraEvents/${first.eventId}`);
      firstDocument.lastOccurredAt = Timestamp.fromMillis(original + 119000);

      const second = await h.aggregate({
        bridgeReceipt: {
          ...receipt,
          externalEventId: "22222222-2222-4222-8222-222222222222",
        },
        occurredAt: new Date(original + 120001).toISOString(),
      });

      assert.notEqual(second.eventId, first.eventId);
      assert.equal(eventDocuments(h).length, 2);
      assert.equal(firstDocument.occurrenceCount, 1);
      assert.equal(h.notifications.length, 2);
    });

test("zdjęcie osoby ma pierwszeństwo przed ruchem", async () => {
  const h = createHarness({event: {type: "person", hasLocalAiDetection: true,
    hasBridgeDetection: true}});
  const time = Date.now();
  const send = async (id, source, type, buffer) => {
    const key = createHash("sha256").update(JSON.stringify([
      ownerId, "test-bridge", cameraId, id,
    ])).digest("hex");
    h.documents.set("bridgeCameraEventReceipts/" + key, {
      ownerId, cameraId, bridgeId: "test-bridge", externalEventId: id,
      source, detectionType: type, occurredAt: new Date(time).toISOString(),
      result: {eventId},
    });
    return h.send(buffer, "POST", {externalEventId: id,
      occurredAtMillis: time, capturedAtMillis: time});
  };
  const motion = () => send("motion-test", "bridge-motion", "motion", jpeg);
  const person = () => send("person-test", "local-ai", "person", anotherJpeg);
  assert.equal((await motion()).statusCode, 200);
  assert.equal((await person()).statusCode, 200);
  assert.deepEqual(h.stored().buffer, anotherJpeg);
  assert.equal((await motion()).statusCode, 200);
  assert.equal((await person()).body.alreadyExists, true);
  assert.equal(h.documents.get(eventPath).snapshotPath,
      `users/${ownerId}/cameraEvents/${eventId}/person.jpg`);
});

test("późne zdjęcie udostępnia się w zgłoszeniu bez ujawniania ścieżki",
    async () => {
      const h = createHarness({event: {status: "escalated",
        incidentId: "report"}});
      h.documents.set("incidents/report", {eventMediaShared: true,
        reporterId: ownerId, cameraEventId: eventId, cameraId, status: "active",
        expiresAt: Timestamp.fromMillis(Date.now() + 60000)});
      assert.equal((await h.send()).statusCode, 200);
      const report = h.documents.get("incidents/report");
      assert.equal(report.eventSnapshotAvailable, true);
      assert.equal(report.snapshotPath, undefined);
      assert.equal(report.hasRecording, false);
    });
