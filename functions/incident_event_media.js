"use strict";

const validId = (value) => typeof value === "string" && value.length > 0 &&
    value.length <= 1500 && !/[/\0]/.test(value) &&
    value !== "." && value !== "..";

const clipPathFor = (uid, eventId) =>
  `users/${uid}/cameraEvents/${eventId}/clip.mp4`;

const snapshotPathFor = (event, eventId) => {
  const base = `users/${event.ownerId}/cameraEvents/${eventId}/`;
  return ["snapshot.jpg", "person.jpg", "vehicle.jpg"].some(
      (name) => event.snapshotPath === base + name,
  ) ? event.snapshotPath : null;
};

const active = (incident) =>
  incident?.status === "active" && incident.expiresAt?.toMillis() > Date.now();

const eventMediaFields = (event, eventId) => {
  const hasRecording = event.clipPath === clipPathFor(event.ownerId, eventId);
  const eventSnapshotAvailable = snapshotPathFor(event, eventId) !== null;
  return {
    hasRecording,
    eventClipShared: hasRecording,
    recordingDurationSeconds: hasRecording &&
      Number.isFinite(event.clipDurationMillis) ?
      Math.round(event.clipDurationMillis / 1000) : null,
    eventSnapshotAvailable,
    eventSnapshotUpdatedAt: eventSnapshotAvailable ?
      event.snapshotUpdatedAt ?? null : null,
  };
};

// Update only availability and timing, in the same commit as the private
// event. Participants never get the raw Storage path or the event document.
const updateLinkedIncidentMedia = async (tx, eventRef, event, patch) => {
  if (event.status !== "escalated" || !validId(event.incidentId)) return;
  const ref = eventRef.firestore.collection("incidents").doc(event.incidentId);
  const incident = (await tx.get(ref)).data();
  if (!active(incident) || incident.eventMediaShared !== true ||
      incident.reporterId !== event.ownerId ||
      incident.cameraId !== event.cameraId ||
      incident.cameraEventId !== eventRef.id) return;
  tx.update(ref, eventMediaFields({...event, ...patch}, eventRef.id));
};

const makeMediaAuthorizer = ({db, HttpsError, medium}) => async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Zaloguj się.");
  }
  const {uid, token} = request.auth;
  const id = request.data?.incidentId;
  if (!validId(id)) {
    throw new HttpsError("invalid-argument", "Brak identyfikatora.");
  }
  const denied = () =>
    new HttpsError("permission-denied", "Materiał jest niedostępny.");
  const incident = (await db.collection("incidents").doc(id).get()).data();
  if (!token || token.email_verified !== true || !active(incident) ||
      !Array.isArray(incident.participantIds) ||
      !incident.participantIds.includes(uid) ||
      !validId(incident.cameraEventId) || !validId(incident.reporterId) ||
      !validId(incident.cameraId)) throw denied();
  const automatic = incident.eventMediaShared === true;
  if (!automatic && (medium !== "clip" || incident.eventClipShared !== true ||
      !/^\d+$/.test(incident.eventClipGeneration || ""))) throw denied();
  const event = (await db.collection("cameraEvents")
      .doc(incident.cameraEventId).get()).data();
  if (!event || event.incidentId !== id || event.status !== "escalated" ||
      event.ownerId !== incident.reporterId ||
      event.cameraId !== incident.cameraId) throw denied();
  return {incident, event, automatic};
};

const createIncidentSnapshotHandler =
  ({db, getBucket, HttpsError, maximumSnapshotBytes, isJpeg}) => {
    const authorize = makeMediaAuthorizer({db, HttpsError, medium: "snapshot"});
    return async (request) => {
      const {incident, event} = await authorize(request);
      const eventId = incident.cameraEventId;
      const path = snapshotPathFor(event, eventId);
      const missing = () =>
        new HttpsError("not-found", "Zdjęcie zdarzenia jest niedostępne.");
      if (!path) throw missing();
      const bucket = getBucket();
      let meta;
      try {
        [meta] = await bucket.file(path).getMetadata();
      } catch (error) {
        if (Number(error.code) === 404) throw missing();
        throw error;
      }
      const size = Number(meta.size);
      const generation = String(meta.generation ?? "");
      const tags = meta.metadata;
      if (meta.contentType !== "image/jpeg" ||
          tags?.ownerId !== incident.reporterId ||
          tags.cameraId !== incident.cameraId || tags.eventId !== eventId ||
          !/^\d+$/.test(generation) || !Number.isSafeInteger(size) ||
          size < 4 || size > maximumSnapshotBytes) throw missing();
      const [bytes] = await bucket.file(path, {generation}).download();
      if (bytes.length !== size || !isJpeg(bytes)) throw missing();
      const fresh = await authorize(request);
      if (fresh.incident.cameraEventId !== eventId ||
          fresh.incident.reporterId !== incident.reporterId ||
          fresh.incident.cameraId !== incident.cameraId ||
          snapshotPathFor(fresh.event, eventId) !== path) throw missing();
      return {jpegBase64: bytes.toString("base64")};
    };
  };

module.exports = {
  validId, clipPathFor, eventMediaFields, updateLinkedIncidentMedia,
  makeMediaAuthorizer, createIncidentSnapshotHandler,
};
