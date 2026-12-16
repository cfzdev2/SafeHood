"use strict";

const {randomBytes} = require("node:crypto");
const {normalizeDocumentId} = require("./camera_event_snapshot");
const {cameraBridgeIsReady, cameraHasBridgeFrames, removeLivePreview,
  maximumLiveSessionMillis, validSessionId} = require("./incident_live");

const viewerMillis = 45000;
const cameraLiveUntil = (grant) => Math.min(
    grant.expiresAt.toMillis(), grant.viewerUntil.toMillis(),
);

/**
 * Opens a short preview on a verified owner's own paired Bridge.
 * @param {Object} dependencies Firestore, timestamp and error factories.
 * @return {Function} Callable handler.
 */
function createCameraLiveHandler({db, Timestamp, HttpsError, now = Date.now}) {
  return async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError("unauthenticated", "Zaloguj się.");
    if (auth.token?.email_verified !== true) {
      throw new HttpsError("permission-denied", "Zweryfikuj adres e-mail.");
    }

    const data = request.data || {};
    let cameraId;
    try {
      cameraId = normalizeDocumentId(data.cameraId, "cameraId");
    } catch (_) {
      throw new HttpsError("invalid-argument", "Nieprawidłowa kamera.");
    }
    const action = data.action;
    if (!["start", "renew", "stop"].includes(action)) {
      throw new HttpsError("invalid-argument", "Nieprawidłowa operacja LIVE.");
    }
    const sessionId = action === "start" ?
      randomBytes(16).toString("hex") : data.sessionId;
    if (typeof sessionId !== "string" || !validSessionId.test(sessionId)) {
      throw new HttpsError("invalid-argument", "Nieprawidłowa sesja LIVE.");
    }
    const owner = db.collection("users").doc(auth.uid);
    const cameraRef = owner.collection("cameras").doc(cameraId);
    const previewRef = cameraRef.collection("live").doc("current");
    const grantRef = db.collection("incidentLiveGrants").doc(sessionId);

    return db.runTransaction(async (transaction) => {
      const preview = (await transaction.get(previewRef)).data();
      if (action === "stop") {
        if (preview?.sessionId === sessionId) {
          removeLivePreview(db, transaction, previewRef, preview);
        }
        return {ok: true};
      }

      const timestamp = now();
      const camera = (await transaction.get(cameraRef)).data();
      if (!camera || camera.deletionPending) {
        throw new HttpsError("not-found", "Kamera jest niedostępna.");
      }
      if (action === "renew") {
        const grant = (await transaction.get(grantRef)).data();
        if (preview?.sessionId !== sessionId || !grant?.cameraPreview ||
            grant.ownerId !== auth.uid || grant.cameraId !== cameraId ||
            grant.bridgeId !== camera.bridgeId ||
            cameraLiveUntil(grant) <= timestamp) {
          throw new HttpsError(
              "failed-precondition", "Sesja podglądu wygasła.",
          );
        }
        transaction.update(grantRef, {viewerUntil: Timestamp.fromMillis(
            Math.min(timestamp + viewerMillis, grant.expiresAt.toMillis()),
        )});
        return {ok: true};
      }

      const profile = (await transaction.get(owner)).data();
      if (!cameraHasBridgeFrames(camera, profile)) {
        throw new HttpsError("failed-precondition",
            "Włącz monitoring tej kamery przez Bridge.");
      }
      const bridgeId = camera.bridgeId;
      if (!await cameraBridgeIsReady(transaction, owner, bridgeId, timestamp)) {
        throw new HttpsError("failed-precondition",
            "Uruchom Bridge przypisany do tej kamery.");
      }

      const expiresAtMillis = timestamp + maximumLiveSessionMillis;
      const viewerUntil = Timestamp.fromMillis(timestamp + viewerMillis);
      removeLivePreview(db, transaction, previewRef, preview);
      transaction.set(grantRef, {
        cameraPreview: true, ownerId: owner.id, bridgeId, cameraId, sessionId,
        expiresAt: Timestamp.fromMillis(expiresAtMillis), viewerUntil,
      });
      transaction.update(db.collection("bridgeCredentials").doc(bridgeId), {
        lastLiveRequestedAt: Timestamp.fromMillis(timestamp),
      });
      transaction.set(previewRef, {
        sessionId, bridgeId, publisher: "bridge", leaseUntil: viewerUntil,
      });
      return {sessionId, expiresAtMillis};
    });
  };
}

module.exports = {createCameraLiveHandler, cameraLiveUntil};
