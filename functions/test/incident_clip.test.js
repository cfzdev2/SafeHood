"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {prepareGrant, createIncidentClipHandler} = require("../incident_clip");

/** Minimal callable error used by the handler under test. */
class HttpsError extends Error {
  /**
   * @param {string} code Callable error code.
   * @param {string} message Public message.
   */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const setup = () => {
  const movie = Buffer.from(readFileSync(join(__dirname,
      "fixtures/camera_hd_h264.mp4.b64"), "utf8"), "base64");
  const doc = {incidents: {report: {eventClipShared: true,
    eventClipGeneration: "4242", cameraId: "cam", reporterId: "owner",
    cameraEventId: "event", participantIds: ["owner", "neighbor"],
    status: "active", expiresAt: {toMillis: () => Date.now() + 60000}}},
  cameraEvents: {event: {incidentId: "report", status: "escalated",
    cameraId: "cam", ownerId: "owner",
    clipPath: "users/owner/cameraEvents/event/clip.mp4"}}};
  const db = {collection: (key) => ({doc: (id) => ({
    get: async () => ({data: () => doc[key][id]})})})};
  const meta = {size: movie.length, generation: "4242",
    contentType: "video/mp4",
    metadata: {ownerId: "owner", cameraId: "cam", eventId: "event"}};
  const hooks = {};
  let downloads = 0;
  const bucket = {file: (path, opts) => {
    assert.equal(path, "users/owner/cameraEvents/event/clip.mp4");
    return {getMetadata: async () => [meta], download: async () => {
      assert.equal(opts.generation, "4242");
      downloads++;
      if (hooks.download) hooks.download();
      return [movie];
    }};
  }};
  const req = {auth: {uid: "neighbor", token: {email_verified: true}},
    data: {incidentId: "report"}};
  const handler = createIncidentClipHandler({db, getBucket: () => bucket,
    HttpsError});
  return {req, run: () => handler(req), meta, i: doc.incidents.report,
    e: doc.cameraEvents.event, doc, movie, hooks, count: () => downloads,
    prepare: () => prepareGrant({auth: {uid: "owner",
      token: {email_verified: true}}}, doc.cameraEvents.event, "event",
    bucket, HttpsError)};
};

test("neighbor receives exactly the MP4 authorized by its owner", async () => {
  const f = setup();
  assert.equal(await f.prepare(), "4242");
  const result = await f.run();
  assert.deepEqual(Object.keys(result), ["mp4Base64"]);
  assert.deepEqual(Buffer.from(result.mp4Base64, "base64"), f.movie);
});

for (const [name, change] of Object.entries({
  anonymous: (f) => delete f.req.auth,
  stranger: (f) => f.req.auth.uid = "stranger",
  unverified: (f) => f.req.auth.token.email_verified = false,
  legacy: (f) => {
    delete f.i.eventClipShared; f.i.hasRecording = true;
  },
  expired: (f) => f.i.expiresAt = {toMillis: () => Date.now() - 1},
  closed: (f) => f.i.status = "resolved",
  unlinked: (f) => f.e.incidentId = "another",
  foreignPath: (f) => f.e.clipPath = "users/another/clip.mp4",
  foreignMetadata: (f) => f.meta.metadata.eventId = "another",
  replacement: (f) => f.meta.generation = "4243",
  oversize: (f) => f.meta.size = 6 * 1024 * 1024 + 1,
  wrongType: (f) => f.meta.contentType = "text/html",
  deletedEvent: (f) => delete f.doc.cameraEvents.event,
})) {
  test(`no bytes downloaded: ${name}`, async () => {
    const f = setup();
    change(f);
    await assert.rejects(f.run(), HttpsError);
    assert.equal(f.count(), 0);
  });
}
test("membership revoked during download prevents delivery", async () => {
  const f = setup();
  f.hooks.download = () => f.i.participantIds.pop();
  await assert.rejects(f.run(), {code: "permission-denied"});
});
