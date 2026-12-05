"use strict";

const {maximumClipBytes} = require("./camera_event_clip");

const {validId, clipPathFor: canonical, makeMediaAuthorizer} =
  require("./incident_event_media");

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

const createIncidentClipHandler = ({db, getBucket, HttpsError}) => {
  const authorize = makeMediaAuthorizer({db, HttpsError, medium: "clip"});
  return async (request) => {
    const {incident: i, event, automatic} = await authorize(request);
    const denied = () =>
      new HttpsError("permission-denied", "Nagranie jest niedostępne.");
    const bucket = getBucket();
    const path = canonical(i.reporterId, i.cameraEventId);
    checkSource(event, i.reporterId, i.cameraEventId, i.cameraId, HttpsError);
    const {generation, size} = await inspect(bucket.file(path),
        i.reporterId, i.cameraEventId, i.cameraId, HttpsError);
    if (!automatic && generation !== i.eventClipGeneration) throw denied();
    const [bytes] = await bucket.file(path, {generation}).download();
    if (bytes.length !== size) throw denied();
    const fresh = await authorize(request);
    const current = fresh.incident;
    if (automatic !== fresh.automatic ||
        (!automatic && current.eventClipGeneration !== generation) ||
        current.reporterId !== i.reporterId ||
        current.cameraId !== i.cameraId ||
        current.cameraEventId !== i.cameraEventId ||
        fresh.event.clipPath !== path) throw denied();
    return {mp4Base64: bytes.toString("base64")};
  };
};

module.exports = {prepareGrant, checkSource, createIncidentClipHandler};
