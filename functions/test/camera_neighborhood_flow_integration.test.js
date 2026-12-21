"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {createHash, randomUUID} = require("node:crypto");
const {deleteApp, getApp} = require("firebase-admin/app");
const {getFirestore, FieldValue, GeoPoint, Timestamp} =
  require("firebase-admin/firestore");
const {getMessaging} = require("firebase-admin/messaging");
const {initializeTestEnvironment, assertFails} =
  require("@firebase/rules-unit-testing");
const {doc, getDoc, onSnapshot, serverTimestamp, updateDoc} =
  require("firebase/firestore");
const {ref, getBytes} = require("firebase/storage");
const {geohashForLocation} = require("geofire-common");

const projectId = "demo-safehood-neighbor-flow";
const bucket = `${projectId}.appspot.com`;
// JPEG szarego kwadratu 4 × 4, wygenerowany do tego testu.
const jpeg = Buffer.from([
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkS",
  "Ew8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAE",
  "AAQBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAv/EABQQAQAAAAAAAAAAAAAAAAAA",
  "AAD/2gAIAQEAAD8AL//Z",
].join(""), "base64");

test("prywatne wykrycie i jedno zgłoszenie do sąsiada", {
  timeout: 45000,
}, async (t) => {
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "";
  const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST || "";
  const loopback = /^(127\.0\.0\.1|localhost):\d+$/;
  for (const host of [firestoreHost, storageHost]) {
    assert.match(host, loopback, "Uruchom npm run test:free-flow.");
  }
  process.env.FIREBASE_CONFIG = JSON.stringify({
    projectId, storageBucket: bucket,
  });
  process.env.GCLOUD_PROJECT = projectId;
  process.env.STORAGE_EMULATOR_HOST = `http://${storageHost}`;

  const functions = require("../index");
  const db = getFirestore();
  t.after(() => deleteApp(getApp()));
  const pushes = [];
  t.mock.method(getMessaging(), "sendEach", async (messages) => {
    pushes.push(...messages);
    return {
      successCount: messages.length,
      failureCount: 0,
      responses: messages.map(() => ({success: true})),
    };
  });

  const readRules = (file) =>
    readFileSync(join(__dirname, "..", "..", file), "utf8");
  const environment = await initializeTestEnvironment({
    projectId,
    firestore: {rules: readRules("firestore.rules")},
    storage: {rules: readRules("storage.rules")},
  });
  t.after(() => environment.cleanup());

  const runId = randomUUID();
  const ownerId = `owner-${runId}`;
  const neighborId = `neighbor-${runId}`;
  const mutedId = `muted-${runId}`;
  const farId = `far-${runId}`;
  const cameraId = "camera";
  const bridgeId = `bridge-${runId}`;
  const testSecret = randomUUID();
  const tokenFor = (uid) => `token-${uid}`;
  const batch = db.batch();
  for (const [uid, latitude] of [
    [ownerId, 52], [neighborId, 52.0005], [mutedId, 52.001], [farId, 53],
  ]) {
    batch.set(db.doc(`users/${uid}`), {
      firstName: "Test",
      localAiEnabled: uid === ownerId,
      geo: {
        geopoint: new GeoPoint(latitude, 19),
        geohash: geohashForLocation([latitude, 19]),
      },
    });
    batch.set(db.doc(`communityProfiles/${uid}`), {
      firstName: "Test",
      notificationsEnabled: uid !== mutedId,
    });
    batch.set(db.doc(`users/${uid}/devices/phone`), {
      notificationsAllowed: true,
      fcmToken: tokenFor(uid),
    });
  }
  batch.set(db.doc(`users/${ownerId}/cameras/${cameraId}`), {
    name: "Kamera testowa",
    bridgeId,
    connectionType: "onvif",
    aiEnabled: true,
    aiPersonEnabled: true,
    aiRecordingEnabled: true,
    notificationSettings: {enabled: true, personEnabled: true},
  });
  batch.set(db.doc(`bridgeCredentials/${bridgeId}`), {
    ownerId,
    status: "active",
    secretHash: createHash("sha256").update(testSecret).digest("hex"),
  });
  for (const phoneCameraId of ["phone-shared", "phone-private"]) {
    batch.set(db.doc(`users/${ownerId}/cameras/${phoneCameraId}`), {
      name: "Kamera telefonu",
      connectionType: "onvif",
      monitoringMode: "app",
      motionDetectionEnabled: true,
      liveMotionEnabled: true,
      notificationSettings: {enabled: false, motionAlert: true},
    });
  }
  await batch.commit();

  const sendFromBridge = async (handler, body) => {
    let status;
    let result;
    const response = {
      status: (value) => {
        status = value;
        return response;
      },
      json: (value) => {
        result = value;
      },
    };
    await handler({
      method: "POST",
      headers: {
        "x-safehood-bridge-id": bridgeId,
        "authorization": `Bearer ${testSecret}`,
      },
      body,
    }, response);
    assert.equal(status, 200, JSON.stringify(result));
    return result;
  };

  const detection = {
    cameraId, type: "person", source: "local-ai",
    externalEventId: randomUUID(), occurredAt: new Date().toISOString(),
  };
  const {eventId} = await sendFromBridge(
      functions.ingestBridgeCameraEvent, detection);
  assert.deepEqual(pushes.map((p) => [p.token, p.data.type, p.data.eventId]),
      [[tokenFor(ownerId), "camera_event", eventId]]);
  assert.equal(pushes[0].data.cameraEventType, "person");
  assert.equal((await db.collection("incidents")
      .where("reporterId", "==", ownerId).get()).size, 0);

  const snapshot = await sendFromBridge(
      functions.uploadBridgeCameraEventSnapshot,
      {cameraId, eventId, jpegBase64: jpeg.toString("base64")});
  const retry = await sendFromBridge(
      functions.ingestBridgeCameraEvent, detection);
  assert.equal(retry.duplicate, true);
  assert.equal(pushes.length, 1);

  const signedIn = (uid) =>
    environment.authenticatedContext(uid, {email_verified: true});
  const owner = signedIn(ownerId);
  const neighbor = signedIn(neighborId);
  const ownerEvent = doc(owner.firestore(), "cameraEvents", eventId);
  const photoFor = (user) =>
    ref(user.storage(`gs://${bucket}`), snapshot.snapshotPath);
  assert.equal((await getDoc(ownerEvent)).data().snapshotPath,
      snapshot.snapshotPath);
  assert.deepEqual(Buffer.from(await getBytes(photoFor(owner))), jpeg);
  await updateDoc(ownerEvent, {status: "viewed", updatedAt: serverTimestamp()});
  assert.equal(pushes.length, 1);

  const escalate = (uid) => functions.escalateCameraEvent.run({
    auth: {uid, token: {email_verified: true}},
    data: {eventId, title: "Nietypowa aktywność", description: "Test."},
  });
  await assert.rejects(escalate(neighborId), {code: "permission-denied"});
  const reports = await Promise.all([escalate(ownerId), escalate(ownerId)]);
  const incidentId = reports[0].id;
  assert.equal(reports[1].id, incidentId);
  assert.equal(reports.filter((item) => !item.alreadyEscalated).length, 1);
  assert.deepEqual(pushes.slice(1).map((p) => [
    p.token, p.data.type, p.data.incidentId,
  ]), [[tokenFor(neighborId), "incident", incidentId]]);

  const incidentRef = (user) => doc(user.firestore(), "incidents", incidentId);
  const incident = (await getDoc(incidentRef(neighbor))).data();
  assert.deepEqual(new Set(incident.participantIds),
      new Set([ownerId, neighborId, mutedId]));
  assert.equal((await getDoc(incidentRef(signedIn(mutedId)))).exists(), true);
  await assertFails(getDoc(incidentRef(signedIn(farId))));
  await assertFails(getDoc(doc(neighbor.firestore(), "cameraEvents", eventId)));
  await assertFails(getBytes(photoFor(neighbor)));
  const fetchClip = (uid, id) => functions.getIncidentClip.run({
    auth: {uid, token: {email_verified: true}}, data: {incidentId: id},
  });
  await assert.rejects(fetchClip(neighborId, incidentId),
      {code: "permission-denied"});
  // A duplicate call cannot silently widen the original consent.
  await functions.escalateCameraEvent.run({auth: {uid: ownerId,
    token: {email_verified: true}}, data: {eventId, attachClip: true,
    title: "Nietypowa aktywność"}});
  await assert.rejects(fetchClip(neighborId, incidentId),
      {code: "permission-denied"});

  const bytes = Buffer.from(readFileSync(join(__dirname,
      "fixtures/camera_hd_h264.mp4.b64"), "utf8"), "base64");
  const callAs = (fn, uid, data) =>
    fn.run({auth: {uid, token: {email_verified: true}}, data});
  for (const shareClip of [true, false]) {
    await t.test(shareClip ? "ruch, klip, zgłoszenie i reakcja sąsiada" :
      "bez zgody klip pozostaje prywatny mimo zgłoszenia", async () => {
      const phoneCameraId = shareClip ? "phone-shared" : "phone-private";
      const pushStart = pushes.length;
      const {id: phoneEventId} = await callAs(
          functions.ingestCameraEvent, ownerId, {
            cameraId: phoneCameraId, type: "motion", source: "phone-motion",
            occurredAt: new Date().toISOString(), recordingStarted: true,
            phoneSnapshot: jpeg.toString("base64"),
          });
      const [ownerAlert] = pushes.slice(pushStart);
      assert.equal(pushes.length, pushStart + 1);
      assert.equal(ownerAlert.token, tokenFor(ownerId));
      assert.equal(ownerAlert.data.type, "camera_event");
      assert.equal(ownerAlert.data.eventId, phoneEventId);
      assert.equal(ownerAlert.data.cameraEventType, "motion");

      // Open the event identified by the push and keep it open during upload.
      const eventDoc = (user) => doc(user.firestore(),
          "cameraEvents", ownerAlert.data.eventId);
      const privatePath =
        `users/${ownerId}/cameraEvents/${phoneEventId}/clip.mp4`;
      const arrivals = [];
      let stopWatching;
      try {
        let reportPending;
        let reportReady;
        let reportError;
        const pending = new Promise((resolve) => {
          reportPending = resolve;
        });
        const ready = new Promise((resolve) => {
          reportReady = resolve;
        });
        const failure = new Promise((_, reject) => {
          reportError = reject;
        });
        const signal = AbortSignal.timeout(10000);
        const timeout = () => reportError(new Error("No clip update received"));
        signal.addEventListener("abort", timeout, {once: true});
        stopWatching = () => signal.removeEventListener("abort", timeout);
        const unsubscribe = onSnapshot(eventDoc(owner), (snapshot) => {
          const event = snapshot.data();
          if (!event) return;
          if (event.clipPath) {
            arrivals.push("ready");
            reportReady(event);
          } else if (event.clipPendingUntil) {
            arrivals.push("pending");
            reportPending(event);
          }
        }, reportError);
        stopWatching = () => {
          unsubscribe();
          signal.removeEventListener("abort", timeout);
        };
        const first = await Promise.race([pending, failure]);
        assert.ok(first.clipPendingUntil.toMillis() > Date.now());
        assert.equal(first.clipPath, undefined);
        await assertFails(getDoc(eventDoc(neighbor)));
        await callAs(functions.uploadPhoneMotionClip, ownerId, {
          cameraId: phoneCameraId, eventId: phoneEventId,
          mp4Base64: bytes.toString("base64"),
        });
        const next = await Promise.race([ready, failure]);
        assert.equal(next.clipPendingUntil, null);
        assert.equal(next.clipPath, privatePath);
        assert.deepEqual(arrivals, ["pending", "ready"]);
      } finally {
        stopWatching?.();
      }

      const {id: reportId} = await callAs(
          functions.escalateCameraEvent, ownerId, {
            eventId: phoneEventId, title: "Nietypowa aktywność",
            ...(shareClip ? {attachClip: true} : {}),
          });
      const [neighborAlert] = pushes.slice(pushStart + 1);
      assert.equal(pushes.length, pushStart + 2);
      assert.equal(neighborAlert.token, tokenFor(neighborId));
      assert.equal(neighborAlert.data.type, "incident");
      assert.equal(neighborAlert.data.incidentId, reportId);
      assert.equal("eventId" in neighborAlert.data, false);
      assert.equal("clipPath" in neighborAlert.data, false);

      // The neighbor follows the actual push ID, not the private event ID.
      const alertedReport = doc(neighbor.firestore(),
          "incidents", neighborAlert.data.incidentId);
      const report = (await getDoc(alertedReport)).data();
      assert.equal(report.eventClipShared === true, shareClip);
      assert.equal(report.hasRecording, shareClip);
      const original = (user) => ref(user.storage(`gs://${bucket}`), privatePath);
      assert.deepEqual(Buffer.from(await getBytes(original(owner))), bytes);
      await assertFails(getBytes(original(neighbor)));
      await assert.rejects(fetchClip(farId, alertedReport.id),
          {code: "permission-denied"});
      if (shareClip) {
        const response = await fetchClip(neighborId, alertedReport.id);
        assert.deepEqual(Buffer.from(response.mp4Base64, "base64"), bytes);
        await callAs(functions.setIncidentResponse, neighborId, {
          incidentId: alertedReport.id, status: "watching",
        });
        const [reaction] = pushes.slice(pushStart + 2);
        assert.equal(reaction.token, tokenFor(ownerId));
        assert.equal(reaction.data.type, "incident_response");
        assert.equal(reaction.data.incidentId, alertedReport.id);
        const responseDoc = doc(owner.firestore(),
            "incidents", reportId, "responses", neighborId);
        assert.equal((await getDoc(responseDoc)).data().status, "watching");
        await db.doc(`incidents/${reportId}`).update({status: "resolved"});
        await assert.rejects(fetchClip(neighborId, alertedReport.id),
            {code: "permission-denied"});
      } else {
        await assert.rejects(fetchClip(neighborId, alertedReport.id),
            {code: "permission-denied"});
        const duplicate = await callAs(
            functions.escalateCameraEvent, ownerId, {
              eventId: phoneEventId, title: "Nietypowa aktywność",
              attachClip: true,
            });
        assert.equal(duplicate.id, reportId);
        assert.equal(pushes.length, pushStart + 2);
        await assert.rejects(fetchClip(neighborId, alertedReport.id),
            {code: "permission-denied"});
      }
    });
  }
  await t.test("nowe zgłoszenie dostaje zdjęcie i film po ich zapisaniu",
      async () => {
        const pending = {...detection, externalEventId: randomUUID(),
          occurredAt: new Date().toISOString()};
        const {eventId} = await sendFromBridge(
            functions.ingestBridgeCameraEvent, pending);
        const {id} = await callAs(functions.escalateCameraEvent, ownerId, {
          eventId, title: "Nietypowa aktywność", shareEventMedia: true,
        });
        const reportRef = doc(neighbor.firestore(), "incidents", id);
        let report = (await getDoc(reportRef)).data();
        assert.equal(report.eventMediaShared, true);
        assert.equal(report.eventSnapshotAvailable, false);
        assert.equal(report.hasRecording, false);
        const getPhoto = (uid) =>
          callAs(functions.getIncidentSnapshot, uid, {incidentId: id});
        await assert.rejects(getPhoto(neighborId), {code: "not-found"});
        const occurredAtMillis = Date.parse(pending.occurredAt);
        const photo = await sendFromBridge(
            functions.uploadBridgeCameraEventSnapshot, {
              cameraId, externalEventId: pending.externalEventId,
              occurredAtMillis, capturedAtMillis: occurredAtMillis,
              jpegBase64: jpeg.toString("base64"),
            });
        const bridgeClip = readFileSync(join(__dirname,
            "../../tools/fake_clip.mp4"));
        await sendFromBridge(functions.uploadBridgeCameraEventClip, {
          cameraId, externalEventId: pending.externalEventId, occurredAtMillis,
          prebufferMillis: 0, mp4Base64: bridgeClip.toString("base64"),
        });
        report = (await getDoc(reportRef)).data();
        assert.equal(report.eventSnapshotAvailable, true);
        assert.equal(report.hasRecording, true);
        assert.equal(report.snapshotPath, undefined);
        assert.equal(report.clipPath, undefined);
        assert.deepEqual(Buffer.from(
            (await getPhoto(neighborId)).jpegBase64, "base64",
        ), jpeg);
        assert.deepEqual(Buffer.from(
            (await fetchClip(neighborId, id)).mp4Base64, "base64",
        ), bridgeClip);
        await assertFails(getBytes(ref(neighbor.storage(`gs://${bucket}`),
            photo.snapshotPath)));
        await assert.rejects(getPhoto(farId), {code: "permission-denied"});
        await assert.rejects(fetchClip(farId, id), {code: "permission-denied"});
        await db.doc(`users/${ownerId}/bridges/${bridgeId}`).set({
          status: "online", lastSeenAt: Timestamp.now(),
        });
        const live = await callAs(functions.updateIncidentLive, ownerId, {
          incidentId: id, action: "start",
        });
        assert.equal(live.publisher, "bridge");
        const grantRef = db.doc(`incidentLiveGrants/${live.sessionId}`);
        assert.equal((await grantRef.get()).exists, true);
        const previewRef = doc(neighbor.firestore(), "incidents", id,
            "live", "current");
        assert.equal((await getDoc(previewRef)).exists(), true);

        const close = (uid) =>
          callAs(functions.resolveIncident, uid, {incidentId: id});
        await assert.rejects(close(neighborId), {code: "permission-denied"});
        await assert.rejects(functions.resolveIncident.run({
          auth: {uid: ownerId, token: {email_verified: false}},
          data: {incidentId: id},
        }), {code: "permission-denied"});
        const message = await callAs(functions.sendIncidentMessage, neighborId,
            {incidentId: id, text: "Już sprawdzam."});
        assert.deepEqual(await close(ownerId), {ok: true});
        const closed = (await getDoc(reportRef)).data();
        assert.equal(closed.status, "resolved");
        assert.ok(closed.resolvedAt.toMillis() > 0);
        assert.deepEqual(await close(ownerId), {ok: true});
        const retried = (await getDoc(reportRef)).data();
        assert.equal(retried.resolvedAt.toMillis(),
            closed.resolvedAt.toMillis());
        assert.equal((await grantRef.get()).exists, false);
        const adminPreview = db.doc(`incidents/${id}/live/current`);
        assert.equal((await adminPreview.get()).exists, false);
        await assertFails(getDoc(previewRef));
        const oldMessage = doc(neighbor.firestore(), "incidents", id,
            "messages", message.id);
        assert.equal((await getDoc(oldMessage)).data().text, "Już sprawdzam.");
        await assert.rejects(callAs(functions.sendIncidentMessage, neighborId,
            {incidentId: id, text: "Nowa wiadomość."}),
        {code: "failed-precondition"});
        await assert.rejects(callAs(functions.setIncidentResponse, neighborId,
            {incidentId: id, status: "going"}), {code: "failed-precondition"});
        await assert.rejects(getPhoto(neighborId), {code: "permission-denied"});
        await assert.rejects(fetchClip(neighborId, id),
            {code: "permission-denied"});
      });

  await t.test("sąsiad bez kamery tworzy zgłoszenie i wysyła jeden alert",
      async () => {
        assert.equal((await db.collection(`users/${neighborId}/cameras`)
            .get()).empty, true);
        const draft = {
          title: "Podejrzany pojazd",
          description: "  Auto stoi przy wjeździe.  ",
          requestId: randomUUID(),
        };
        await assert.rejects(functions.createIncident.run({data: draft}),
            {code: "unauthenticated"});
        await assert.rejects(functions.createIncident.run({
          auth: {uid: neighborId, token: {email_verified: false}},
          data: draft,
        }), {code: "permission-denied"});

        const pushStart = pushes.length;
        const create = (data) =>
          callAs(functions.createIncident, neighborId, data);
        const [first, retry] = await Promise.all([
          create(draft), create(draft),
        ]);
        assert.deepEqual(retry, first);
        assert.equal(first.cameraId, null);
        assert.equal(first.cameraName, null);
        assert.equal(first.description, "Auto stoi przy wjeździe.");
        assert.deepEqual(new Set(first.participantIds),
            new Set([neighborId, ownerId, mutedId]));
        assert.deepEqual(pushes.slice(pushStart).map((push) => [
          push.token, push.data.type, push.data.incidentId,
        ]), [[tokenFor(ownerId), "incident", first.id]]);

        const reportRef = (user) =>
          doc(user.firestore(), "incidents", first.id);
        const report = (await getDoc(reportRef(owner))).data();
        assert.equal(report.reporterId, neighborId);
        assert.equal(report.hasRecording, false);
        assert.equal(report.eventMediaShared, undefined);
        assert.equal(report.cameraId, null);
        const mutedReport = await getDoc(reportRef(signedIn(mutedId)));
        assert.equal(mutedReport.exists(), true);
        await assertFails(getDoc(reportRef(signedIn(farId))));
        await assert.rejects(fetchClip(ownerId, first.id),
            {code: "permission-denied"});
        await assert.rejects(callAs(functions.updateIncidentLive, neighborId, {
          action: "start", incidentId: first.id,
        }), {code: "failed-precondition"});
        await assert.rejects(create({...draft, title: "Kradzież"}),
            {code: "already-exists"});
        assert.equal(pushes.length, pushStart + 1);
        await callAs(functions.resolveIncident, neighborId, {
          incidentId: first.id,
        });
        const archived = await getDoc(reportRef(owner));
        assert.equal(archived.data().status, "resolved");
      });

  await t.test("zgłoszenie z kamery nadal wymaga własnego urządzenia",
      async () => {
        const draft = {title: "Nietypowa aktywność", cameraId};
        await assert.rejects(
            callAs(functions.createIncident, neighborId, draft),
            {code: "not-found"});
        await assert.rejects(callAs(functions.createIncident, ownerId, {
          ...draft, cameraId: "",
        }), {code: "invalid-argument"});
        const original = await callAs(functions.createIncident, ownerId, draft);
        assert.equal(original.cameraId, cameraId);
        assert.equal(original.cameraName, "Kamera testowa");
      });

  await t.test("o odbiorze nowego zgłoszenia decyduje promień sąsiada",
      async () => {
        const widerId = `wider-${runId}`;
        const limitedId = `limited-${runId}`;
        const legacyId = `legacy-${runId}`;
        const within25Id = `within25-${runId}`;
        const beyond25Id = `beyond25-${runId}`;
        const profiles = db.batch();
        profiles.update(db.doc(`users/${ownerId}`), {incidentRadiusKm: 25});
        profiles.update(db.doc(`users/${neighborId}`), {incidentRadiusKm: 25});
        for (const [uid, latitude, radius] of [
          [widerId, 52.09, 15],
          [limitedId, 52.08, 3],
          [legacyId, 52.04, null],
          [within25Id, 52.224, 25],
          [beyond25Id, 52.225, 25],
        ]) {
          profiles.set(db.doc(`users/${uid}`), {
            firstName: "Test",
            geo: {
              geopoint: new GeoPoint(latitude, 19),
              geohash: geohashForLocation([latitude, 19]),
            },
            ...(radius === null ? {} : {incidentRadiusKm: radius}),
          });
          profiles.set(db.doc(`communityProfiles/${uid}`), {
            firstName: "Test", notificationsEnabled: true,
          });
          profiles.set(db.doc(`users/${uid}/devices/phone`), {
            notificationsAllowed: true, fcmToken: tokenFor(uid),
          });
        }
        await profiles.commit();

        const defaultParticipants = [ownerId, neighborId, mutedId];
        const {users} = await callAs(functions.getNearbyUsers, ownerId);
        assert.deepEqual(users.map((user) => user.id), [neighborId, mutedId]);
        const create = (data) =>
          callAs(functions.createIncident, ownerId, data);
        const title = "Nietypowa aktywność";
        const legacy = await create({title});
        assert.deepEqual(legacy.participantIds, defaultParticipants);

        const pushStart = pushes.length;
        const draft = {
          title, requestId: randomUUID(), useRecipientRadius: true,
        };
        const report = await create(draft);
        const participantIds = [...defaultParticipants, widerId, within25Id];
        const alertTokens = [neighborId, widerId, within25Id].map(tokenFor);
        assert.deepEqual(report.participantIds, participantIds);
        assert.deepEqual(pushes.slice(pushStart).map((push) => push.token),
            alertTokens);
        assert.equal((await getDoc(doc(signedIn(widerId).firestore(),
            "incidents", report.id))).exists(), true);
        for (const uid of [limitedId, legacyId, beyond25Id]) {
          await assertFails(getDoc(doc(signedIn(uid).firestore(),
              "incidents", report.id)));
        }

        const eventId = `radius-event-${runId}`;
        await db.doc(`cameraEvents/${eventId}`).set({
          ownerId, cameraId, status: "new", type: "motion",
          createdAt: Timestamp.now(),
        });
        const escalationStart = pushes.length;
        const cameraReport = await callAs(functions.escalateCameraEvent,
            ownerId, {eventId, title, useRecipientRadius: true});
        assert.deepEqual(cameraReport.participantIds, participantIds);
        const cameraAlertTokens = pushes.slice(escalationStart)
            .map((push) => push.token);
        assert.deepEqual(cameraAlertTokens, alertTokens);
        await assertFails(getDoc(doc(signedIn(widerId).firestore(),
            "cameraEvents", eventId)));

        await db.doc(`users/${widerId}`).update({
          incidentRadiusKm: FieldValue.delete(),
        });
        const retry = await create(draft);
        assert.equal(retry.id, report.id);
        assert.deepEqual(retry.participantIds, participantIds);
        assert.equal(pushes.length, escalationStart + alertTokens.length);
        const next = await create({...draft, requestId: randomUUID()});
        assert.deepEqual(next.participantIds,
            [...defaultParticipants, within25Id]);
      });
});
