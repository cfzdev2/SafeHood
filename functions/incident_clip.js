"use strict";

const {maximumClipBytes} = require("./camera_event_clip");

const validId = (v) => typeof v === "string" && v.length > 0 &&
    v.length <= 1500 && !v.includes("/") && v !== "." && v !== "..";

const canonical = (uid, eventId) =>
  `users/${uid}/cameraEvents/${eventId}/clip.mp4`;

// Only server-created event attachments can become incident attachments.
const checkSource = (event, uid, eventId, cameraId, HttpsError) => {
  if (!validId(uid) || !validId(eventId) || !validId(cameraId) ||
      event.ownerId !== uid || event.cameraId !== cameraId ||
      event.clipPath !== canonical(uid, eventId)) {
    throw new HttpsError("failed-precondition", "Nagranie jest niedostępne.");
  }
};

const inspect = async (file, uid, eventId, cameraId, HttpsError) => {
  let meta;
  try {
    [meta] = await file.getMetadata();
  } catch (err) {
    if (Number(err.code) !== 404) throw err;
  }
  const size = Number(meta && meta.size);
  const tags = meta && meta.metadata;
  if (!tags || meta.contentType !== "video/mp4" || tags.ownerId !== uid ||
      tags.cameraId !== cameraId || tags.eventId !== eventId ||
      !Number.isSafeInteger(size) || size < 100 || size > maximumClipBytes ||
      !/^\d+$/.test(String(meta.generation || ""))) {
    throw new HttpsError("failed-precondition", "Nagranie jest niedostępne.");
  }
  return {size, generation: String(meta.generation)};
};

const prepareGrant = async (request, event, eventId, bucket, HttpsError) => {
  const uid = request.auth.uid;
  if (!request.auth.token || request.auth.token.email_verified !== true) {
    throw new HttpsError("permission-denied", "Potwierdź adres e-mail.");
  }
  checkSource(event, uid, eventId, event.cameraId, HttpsError);
  const {generation} = await inspect(bucket.file(event.clipPath),
      uid, eventId, event.cameraId, HttpsError);
  return generation;
};

const createIncidentClipHandler = ({db, getBucket, HttpsError}) =>
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Zaloguj się.");
    }
    const {uid, token} = request.auth;
    const id = (request.data || {}).incidentId;
    if (!validId(id)) {
      throw new HttpsError("invalid-argument", "Brak identyfikatora.");
    }
    const ref = db.collection("incidents").doc(id);
    const denied = () =>
      new HttpsError("permission-denied", "Nagranie jest niedostępne.");
    const authorize = async () => {
      const i = (await ref.get()).data();
      if (!token || token.email_verified !== true || !i ||
          i.eventClipShared !== true || i.status !== "active" ||
          !i.expiresAt || !(i.expiresAt.toMillis() > Date.now()) ||
          !Array.isArray(i.participantIds) || !i.participantIds.includes(uid) ||
          !validId(i.cameraEventId) || !validId(i.reporterId) ||
          !/^\d+$/.test(i.eventClipGeneration || "")) throw denied();
      const event = (await db.collection("cameraEvents")
          .doc(i.cameraEventId).get()).data();
      if (!event || event.incidentId !== id || event.status !== "escalated") {
        throw denied();
      }
      checkSource(event, i.reporterId, i.cameraEventId, i.cameraId, HttpsError);
      return i;
    };
    const i = await authorize();
    const bucket = getBucket();
    const path = canonical(i.reporterId, i.cameraEventId);
    const {generation, size} = await inspect(bucket.file(path),
        i.reporterId, i.cameraEventId, i.cameraId, HttpsError);
    if (generation !== i.eventClipGeneration) throw denied();
    const [bytes] = await bucket.file(path, {generation}).download();
    if (bytes.length !== size) throw denied();
    const current = await authorize();
    if (current.eventClipGeneration !== generation ||
        current.reporterId !== i.reporterId ||
        current.cameraId !== i.cameraId ||
        current.cameraEventId !== i.cameraEventId) throw denied();
    return {mp4Base64: bytes.toString("base64")};
  };

module.exports = {prepareGrant, checkSource, createIncidentClipHandler};
