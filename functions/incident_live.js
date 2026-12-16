"use strict";

const {hasBridgeInput, bridgeMotionEnabled} = require("./bridge_mjpeg");
const {randomBytes} = require("node:crypto");
const {decodeJpegBase64, normalizeDocumentId} =
  require("./camera_event_snapshot");
const {normalizeCameraAiZoneConfiguration} = require("./camera_ai_zones");

const leaseMillis = 12000;
const maximumLiveSessionMillis = 10 * 60 * 1000;
const minimumFrameInterval = 500;
const phoneStartupLeaseMillis = 35000;
const maximumFrameBytes = 128 * 1024;
const maximumFrameEdge = 640;
const validSessionId = /^[a-f0-9]{32}$/;

/**
 * Removes the current frame and its Bridge grant, if present.
 * @param {Object} db Firestore.
 * @param {Object} transaction Active transaction.
 * @param {Object} previewRef Current preview reference.
 * @param {Object|undefined} preview Stored preview.
 */
function removeLivePreview(db, transaction, previewRef, preview) {
  if (!preview) return;
  transaction.delete(previewRef);
  if (preview.publisher === "bridge" &&
      typeof preview.sessionId === "string" &&
      validSessionId.test(preview.sessionId)) {
    transaction.delete(db.collection("incidentLiveGrants")
        .doc(preview.sessionId));
  }
}

/**
 * Validate the dimensions of the first frame header without decoding pixels.
 * @param {Buffer} bytes The bounded JPEG.
 * @return {boolean} Whether a small baseline or progressive frame is present.
 */
function smallJpeg(bytes) {
  for (let offset = 2; offset + 3 < bytes.length;) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) {
      return false;
    }
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 8) return false;
      const height = bytes.readUInt16BE(offset + 3);
      const width = bytes.readUInt16BE(offset + 5);
      return width > 0 && width <= maximumFrameEdge &&
          height > 0 && height <= maximumFrameEdge;
    }
    offset += length;
  }
  return false;
}

const cameraHasBridgeFrames = (camera, profile) => {
  if (!camera || camera.deletionPending || !hasBridgeInput(camera) ||
      (camera.monitoringMode && camera.monitoringMode !== "bridge")) {
    return false;
  }
  const ai = camera.connectionType === "onvif" &&
    profile?.localAiEnabled === true && camera.aiEnabled === true &&
    (camera.aiPersonEnabled !== false || camera.aiVehicleEnabled !== false) &&
    normalizeCameraAiZoneConfiguration(camera).valid;
  return bridgeMotionEnabled(camera) ||
    (ai && camera.aiRecordingEnabled === true);
};

const cameraBridgeIsReady = async (transaction, owner, bridgeId, now) => {
  if (typeof bridgeId !== "string" || !bridgeId || bridgeId.includes("/")) {
    return false;
  }
  const [bridge, credential] = (await transaction.getAll(
      owner.collection("bridges").doc(bridgeId),
      owner.firestore.collection("bridgeCredentials").doc(bridgeId),
  )).map((snapshot) => snapshot.data());
  const age = now - bridge?.lastSeenAt?.toMillis?.();
  return bridge?.status === "online" && age >= -5000 && age <= 90000 &&
    credential?.status === "active" && credential.ownerId === owner.id;
};

/**
 * One transient, silent preview per incident. Only its reporter can publish.
 * @param {Object} dependencies Firestore, timestamp and error factories.
 * @return {Function} Callable handler.
 */
function createIncidentLiveHandler({
  db, Timestamp, HttpsError, now = Date.now,
}) {
  return async (request) => {
    const auth = request.auth;
    if (!auth) throw new HttpsError("unauthenticated", "Zaloguj się.");
    if (auth.token.email_verified !== true) {
      throw new HttpsError("permission-denied", "Zweryfikuj adres e-mail.");
    }

    const data = request.data || {};
    let incidentId;
    try {
      incidentId = normalizeDocumentId(data.incidentId, "incidentId");
    } catch (_) {
      throw new HttpsError("invalid-argument", "Nieprawidłowe zgłoszenie.");
    }
    const action = data.action;
    if (!["start", "frame", "stop", "status"].includes(action)) {
      throw new HttpsError("invalid-argument", "Nieprawidłowa operacja LIVE.");
    }
    const sessionId = action === "start" ?
      randomBytes(16).toString("hex") : data.sessionId;
    if (action !== "status" &&
        (typeof sessionId !== "string" || !validSessionId.test(sessionId))) {
      throw new HttpsError("invalid-argument", "Nieprawidłowa sesja LIVE.");
    }
    let jpeg;
    if (action === "frame") {
      try {
        jpeg = decodeJpegBase64(data.jpeg, {maximumBytes: maximumFrameBytes});
        if (!smallJpeg(jpeg)) throw new Error("Nieprawidłowe wymiary JPEG.");
      } catch (_) {
        throw new HttpsError("invalid-argument", "Nieprawidłowa klatka LIVE.");
      }
    }

    const incidentRef = db.collection("incidents").doc(incidentId);
    const previewRef = incidentRef.collection("live").doc("current");
    return db.runTransaction(async (transaction) => {
      const incident = (await transaction.get(incidentRef)).data();
      if (!incident || incident.reporterId !== auth.uid) {
        throw new HttpsError(
            "permission-denied", "Brak dostępu do transmisji.",
        );
      }
      const preview = (await transaction.get(previewRef)).data();
      if (action === "status") {
        if (!preview || preview.publisher !== "bridge" ||
            incident.status !== "active" ||
            !(incident.expiresAt?.toMillis() > now()) ||
            !incident.participantIds?.includes(auth.uid)) {
          return {sessionId: null};
        }
        const grant = (await transaction.get(
            db.collection("incidentLiveGrants").doc(preview.sessionId),
        )).data();
        return grant?.ownerId === auth.uid &&
          grant.incidentId === incidentId &&
          grant.expiresAt?.toMillis() > now() ? {
            sessionId: preview.sessionId, publisher: "bridge",
            expiresAtMillis: grant.expiresAt.toMillis(),
          } : {sessionId: null};
      }
      if (action === "stop") {
        if (preview && preview.sessionId === sessionId) {
          removeLivePreview(db, transaction, previewRef, preview);
        }
        return {ok: true};
      }

      const timestamp = now();
      const end = incident.expiresAt;
      if (incident.status !== "active" ||
          !Array.isArray(incident.participantIds) ||
          !incident.participantIds.includes(auth.uid) ||
          typeof incident.cameraId !== "string" || !incident.cameraId.trim() ||
          !end || typeof end.toMillis !== "function" ||
          end.toMillis() <= timestamp) {
        throw new HttpsError(
            "failed-precondition", "Zgłoszenie jest nieaktywne.",
        );
      }
      if (action === "start") {
        const userRef = db.collection("users").doc(auth.uid);
        const camera = (await transaction.get(userRef.collection("cameras")
            .doc(incident.cameraId))).data();
        const profile = (await transaction.get(userRef)).data();
        if (camera?.deletionPending) {
          throw new HttpsError(
              "failed-precondition", "Kamera jest niedostępna.",
          );
        }
        // Camera status can be offline while the phone releases a local
        // preview. Pick the paired receiver from its own heartbeat instead.
        const independent = cameraHasBridgeFrames(camera, profile) &&
          await cameraBridgeIsReady(
              transaction, userRef, camera.bridgeId, timestamp,
          );
        const publisher = independent ? "bridge" : "phone";
        const expiresAtMillis = Math.min(
            end.toMillis(), timestamp + maximumLiveSessionMillis,
        );
        removeLivePreview(db, transaction, previewRef, preview);
        if (independent) {
          transaction.set(db.collection("incidentLiveGrants").doc(sessionId), {
            ownerId: auth.uid, cameraId: incident.cameraId,
            incidentId, sessionId, bridgeId: camera.bridgeId,
            expiresAt: Timestamp.fromMillis(expiresAtMillis),
          });
          transaction.update(db.collection("bridgeCredentials")
              .doc(camera.bridgeId), {
            lastLiveRequestedAt: Timestamp.fromMillis(timestamp),
          });
        }
        const shareUntil = Timestamp.fromMillis(expiresAtMillis);
        const leaseUntil = Timestamp.fromMillis(Math.min(expiresAtMillis,
            timestamp + (independent ? leaseMillis : phoneStartupLeaseMillis)));
        transaction.set(previewRef, {
          sessionId, leaseUntil, publisher, shareUntil,
        });
        return {sessionId, publisher, expiresAtMillis};
      }
      if (!preview || preview.sessionId !== sessionId ||
          preview.publisher === "bridge" ||
          preview.leaseUntil.toMillis() <= timestamp ||
          preview.shareUntil?.toMillis() <= timestamp) {
        throw new HttpsError("failed-precondition", "Transmisja zakończona.");
      }
      if (preview.lastFrameAt &&
          timestamp - preview.lastFrameAt.toMillis() < minimumFrameInterval) {
        return {ok: true, accepted: false};
      }
      const shareUntil = preview.shareUntil || end;
      const leaseUntil = Timestamp.fromMillis(Math.min(
          timestamp + leaseMillis, end.toMillis(), shareUntil.toMillis(),
      ));
      transaction.set(previewRef, {
        sessionId, leaseUntil, jpeg, publisher: "phone", shareUntil,
        lastFrameAt: Timestamp.fromMillis(timestamp),
      });
      return {ok: true, accepted: true};
    });
  };
}

module.exports = {
  createIncidentLiveHandler, smallJpeg, maximumFrameBytes, minimumFrameInterval,
  removeLivePreview, cameraHasBridgeFrames, cameraBridgeIsReady,
  leaseMillis, maximumLiveSessionMillis, validSessionId,
};
