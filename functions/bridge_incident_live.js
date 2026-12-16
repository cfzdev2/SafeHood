"use strict";

const {hasBridgeInput} = require("./bridge_mjpeg");
const {decodeJpegBase64, normalizeDocumentId} =
  require("./camera_event_snapshot");
const {smallJpeg, maximumFrameBytes, minimumFrameInterval, leaseMillis,
  removeLivePreview, validSessionId} =
  require("./incident_live");
const {cameraLiveUntil} = require("./camera_live");

/**
 * Restricted receiver API. Clients never receive the camera URI or login.
 * @param {Object} dependencies Authenticated receiver and Firestore.
 * @return {Object} Session list and frame handlers.
 */
function createBridgeIncidentLiveApi({db, Timestamp, authenticate,
  now = Date.now}) {
  const until = (grant, report, camera, preview, identity) => {
    if (grant.ownerId !== identity.ownerId ||
        grant.bridgeId !== identity.bridgeId ||
        preview?.sessionId !== grant.sessionId ||
        preview?.publisher !== "bridge" ||
        !camera || camera.deletionPending ||
        camera.bridgeId !== identity.bridgeId || !hasBridgeInput(camera) ||
        (camera.monitoringMode && camera.monitoringMode !== "bridge")) {
      return 0;
    }
    if (grant.cameraPreview === true) return cameraLiveUntil(grant);
    if (report?.reporterId !== identity.ownerId ||
        report.cameraId !== grant.cameraId || report.status !== "active" ||
        !Array.isArray(report.participantIds) ||
        !report.participantIds.includes(identity.ownerId)) {
      return 0;
    }
    return Math.min(
        grant.expiresAt?.toMillis(), report.expiresAt?.toMillis(),
    );
  };

  const references = (grant) => {
    const camera = db.collection("users").doc(grant.ownerId)
        .collection("cameras").doc(grant.cameraId);
    const report = grant.cameraPreview === true ? null :
      db.collection("incidents").doc(grant.incidentId);
    const preview = (report || camera).collection("live").doc("current");
    return {camera, report, preview};
  };

  const removeExpiredCameraPreview = async (entry, previewRef) => {
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(entry.ref);
      // Renewal may have extended the authorization after the list query.
      if (!current.exists || !current.updateTime.isEqual(entry.updateTime)) {
        return;
      }
      const preview = (await transaction.get(previewRef)).data();
      if (preview?.sessionId === entry.id) {
        removeLivePreview(db, transaction, previewRef, preview);
      } else {
        transaction.delete(entry.ref);
      }
    });
  };

  const listSessions = async (identity, {cameraPreviews = false} = {}) => {
    const snapshot = await db.collection("incidentLiveGrants")
        .where("bridgeId", "==", identity.bridgeId).limit(100).get();
    const sessions = [];
    for (const entry of snapshot.docs) {
      const grant = entry.data();
      if (grant.ownerId !== identity.ownerId) continue;
      const privateCamera = grant.cameraPreview === true;
      if (privateCamera && !cameraPreviews) continue;
      const refs = references(grant);
      const [camera, preview, report] = await db.getAll(
          refs.camera, refs.preview, ...(refs.report ? [refs.report] : []),
      );
      const end = until(grant, report?.data(), camera.data(), preview.data(),
          identity);
      if (!(end > now())) {
        if (privateCamera) {
          await removeExpiredCameraPreview(entry, refs.preview);
        } else {
          await entry.ref.delete();
        }
        continue;
      }
      if (sessions.length < 25) {
        sessions.push({
          ...(privateCamera ? {cameraPreview: true} :
            {incidentId: grant.incidentId}),
          cameraId: grant.cameraId,
          sessionId: grant.sessionId,
          expiresAtMillis: grant.expiresAt.toMillis(),
        });
      }
    }
    return sessions;
  };

  const list = async (request, response) => {
    if (request.method !== "POST") {
      response.status(405).json({error: "POST required."});
      return;
    }
    try {
      const identity = await authenticate(request);
      if (!identity) {
        response.status(401).json({error: "Brak dostępu."});
        return;
      }
      const sessions = await listSessions(identity, {
        cameraPreviews: request.body?.cameraPreviews === true,
      });
      response.status(200).json({sessions});
    } catch (_) {
      response.status(500).json({error: "Nie udało się pobrać transmisji."});
    }
  };

  const publish = async (request, response) => {
    if (request.method !== "POST") {
      response.status(405).json({error: "POST required."});
      return;
    }
    try {
      const identity = await authenticate(request);
      if (!identity) {
        response.status(401).json({error: "Brak dostępu."});
        return;
      }
      const data = request.body || {};
      const privateCamera = data.incidentId === undefined;
      const target = normalizeDocumentId(
          privateCamera ? data.cameraId : data.incidentId,
          privateCamera ? "cameraId" : "incidentId",
      );
      const sessionId = data.sessionId;
      if (typeof sessionId !== "string" || !validSessionId.test(sessionId)) {
        throw new TypeError();
      }
      const jpeg = decodeJpegBase64(data.jpegBase64, {
        maximumBytes: maximumFrameBytes,
      });
      if (!smallJpeg(jpeg) || !Number.isSafeInteger(data.capturedAtMillis) ||
          now() - data.capturedAtMillis > 8000 ||
          data.capturedAtMillis - now() > 5000) throw new TypeError();
      const grantRef = db.collection("incidentLiveGrants").doc(sessionId);
      const accepted = await db.runTransaction(async (transaction) => {
        const grant = (await transaction.get(grantRef)).data();
        if (!grant || grant.sessionId !== sessionId ||
            grant.ownerId !== identity.ownerId ||
            grant.bridgeId !== identity.bridgeId ||
            (grant.cameraPreview === true) !== privateCamera ||
            (privateCamera ? grant.cameraId : grant.incidentId) !== target) {
          return null;
        }
        const refs = references(grant);
        const [camera, previewDocument, report] = await transaction.getAll(
            refs.camera, refs.preview, ...(refs.report ? [refs.report] : []),
        );
        const preview = previewDocument.data();
        const timestamp = now();
        const end = until(grant, report?.data(), camera.data(), preview,
            identity);
        if (!(end > timestamp)) return null;
        if (preview.lastFrameAt &&
            timestamp - preview.lastFrameAt.toMillis() < minimumFrameInterval) {
          return false;
        }
        transaction.set(refs.preview, {sessionId, publisher: "bridge", jpeg,
          ...(privateCamera ? {bridgeId: identity.bridgeId} : {}),
          lastFrameAt: Timestamp.fromMillis(timestamp),
          leaseUntil: Timestamp.fromMillis(Math.min(timestamp + leaseMillis,
              end)),
        });
        return true;
      });
      if (accepted === null) {
        response.status(403).json({error: "Transmisja zakończona."});
      } else {
        response.status(200).json({ok: true, accepted});
      }
    } catch (error) {
      const invalid = error instanceof TypeError ||
        ["invalid-id", "invalid-base64", "invalid-jpeg", "too-large"]
            .includes(error.code);
      response.status(invalid ? 400 : 500).json({
        error: invalid ? "Nieprawidłowa klatka transmisji." :
          "Nie udało się przesłać obrazu.",
      });
    }
  };
  return {list, listSessions, publish};
}

module.exports = {createBridgeIncidentLiveApi};
