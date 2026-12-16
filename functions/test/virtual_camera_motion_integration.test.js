"use strict";

const assert = require("node:assert/strict");
const {execFileSync, spawn} = require("node:child_process");
const {createHash, randomUUID} = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {setTimeout: delay} = require("node:timers/promises");
const {deleteApp, getApp} = require("firebase-admin/app");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {getMessaging} = require("firebase-admin/messaging");
const {getStorage} = require("firebase-admin/storage");
const {resolveOnvifStreamUri} = require("../../bridge/onvif_stream_resolver");
const {inspectMp4} = require("../camera_event_clip");

const root = path.resolve(__dirname, "../..");
const project = "demo-safehood-virtual-motion";
const ffmpeg = process.env.SAFEHOOD_FFMPEG || process.env.FFMPEG_PATH ||
  "ffmpeg";

const until = async (read, {ms, label, check} = {}) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    check?.();
    const result = await read();
    if (result) return result;
    await delay(250);
  }
  throw new Error(`Timeout: ${label}`);
};

const startChild = (entry, args, env, preload) => {
  // An IPC shutdown works on Windows, where child.kill() terminates Node
  // without running the SIGTERM handler that stops its FFmpeg children.
  const bootstrap = "process.on('message', data => {" +
      " if (data === 'stop') process.disconnect();" +
      "}); process.on('disconnect', () => process.emit('SIGTERM'));" +
      "require(process.argv[1]);";
  const requireArgs = preload ? ["--require", preload] : [];
  const child = spawn(process.execPath,
      [...requireArgs, "-e", bootstrap, entry, ...args], {
        env, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true,
      });
  const result = {child, log: "", exited: false, error: null};
  const append = (data) => {
    result.log = (result.log + data.toString()).slice(-12000);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  child.on("message", (value) => {
    if (value?.endpoint) result.endpoint = value.endpoint;
  });
  child.on("error", (error) => {
    result.error = error;
  });
  result.closed = new Promise((resolve) => child.once("close", (code) => {
    result.exited = true;
    resolve(code);
  }));
  return result;
};

const stopChild = async (result) => {
  if (!result || result.exited) return;
  if (result.child.connected) result.child.send("stop", () => {});
  const timer = setTimeout(() => result.child.kill(), 8000);
  try {
    await result.closed;
  } finally {
    clearTimeout(timer);
  }
};

const serveBridgeHandlers = async (functions) => {
  const names = new Set(["getBridgeConfiguration", "getBridgeIncidentLive",
    "publishBridgeIncidentLive",
    "reportBridgeState", "ingestBridgeCameraEvent",
    "uploadBridgeCameraEventSnapshot", "uploadBridgeCameraEventClip"]);
  const polls = {compact: 0, separateLive: 0};
  const server = http.createServer(async (req, res) => {
    try {
      const endpoint = req.url.slice(1);
      if (req.method !== "POST" || !names.has(endpoint)) {
        res.writeHead(404).end();
        return;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 9 * 1024 * 1024) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      req.body = JSON.parse(Buffer.concat(chunks).toString());
      if (endpoint === "getBridgeIncidentLive") polls.separateLive++;
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (value) => {
        if (endpoint === "getBridgeConfiguration" &&
            value.previewHoldsVersion && !value.cameras) polls.compact++;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(value));
      };
      await functions[endpoint](req, res);
    } catch (error) {
      if (!res.headersSent) res.statusCode = 500;
      if (!res.writableEnded) res.end(JSON.stringify({error: error.message}));
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {server, polls};
};

const runFfmpeg = (args, options) => {
  return execFileSync(ffmpeg, ["-nostdin", "-hide_banner", "-loglevel",
    "error", ...args], {timeout: 10000, ...options});
};

const imageHasSubject = (bytes) => {
  const width = 64;
  const height = 36;
  assert.equal(bytes.length, width * height, "Brak zdekodowanej klatki.");
  return bytes[18 * width + 32] > bytes[2 * width + 2] + 50;
};

test("Bridge saves motion and relays a private LIVE", async (suite) => {
  for (const key of ["FIRESTORE_EMULATOR_HOST",
    "FIREBASE_STORAGE_EMULATOR_HOST"]) {
    assert.match(process.env[key] || "", /^(127\.0\.0\.1|localhost):\d+$/,
        `Wymagany jest lokalny emulator: ${key}`);
  }
  assert.equal(process.env.GCLOUD_PROJECT, project);
  process.env.FIREBASE_CONFIG = JSON.stringify({projectId: project,
    storageBucket: `${project}.appspot.com`});
  const functions = require("../index");
  suite.after(() => deleteApp(getApp()));
  const db = getFirestore();
  const bucket = getStorage().bucket();

  for (const protocol of [
    "ONVIF/RTSP", "MJPEG", "ONVIF z lokalnym RTSP", "Samodzielny RTSP",
  ]) {
    const mjpeg = protocol === "MJPEG";
    const rtspOnly = protocol === "Samodzielny RTSP";
    const directRtsp = rtspOnly || protocol === "ONVIF z lokalnym RTSP";
    await suite.test(protocol, {timeout: 125000}, async (t) => {
      const pushes = [];
      t.mock.method(getMessaging(), "sendEach", async (messages) => {
        pushes.push(...messages);
        return {successCount: messages.length, failureCount: 0,
          responses: messages.map(() => ({success: true}))};
      });
      const uid = `motion-owner-${randomUUID()}`;
      const bridgeId = `motion-bridge-${randomUUID()}`;
      const bridgeSecret = randomUUID();
      const cameraId = "virtual-motion-camera";
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "sh-motion-"));
      let camera;
      let bridge;
      let api;
      try {
        const tool = mjpeg ? "start_virtual_mjpeg.cjs" :
            "start_virtual_camera.cjs";
        camera = startChild(path.join(root, "tools", tool),
            ["--fixture-motion"], {...process.env, SAFEHOOD_FFMPEG: ffmpeg});
        const checkChildren = () => {
          for (const child of [camera, bridge].filter(Boolean)) {
            if (child.error) throw child.error;
            assert.equal(child.exited, false, "Proces testowy się zakończył.");
          }
        };
        const endpoint = await until(() => camera.endpoint, {ms: 20000,
          label: "kamera", check: checkChildren});
        const address = new URL(endpoint);
        assert.equal(address.hostname, "127.0.0.1");
        assert.equal(address.pathname, mjpeg ? "/live/video.mjpg" :
          "/onvif/device_service");
        const cameraIp = mjpeg || directRtsp ? "192.168.10.77" : "127.0.0.1";
        const route = {path: address.pathname, port: Number(address.port)};
        const fixtureRtsp = directRtsp ? await resolveOnvifStreamUri({
          onvifServiceUrl: endpoint,
        }) : null;
        const configuredRtsp = fixtureRtsp?.replace("127.0.0.1", cameraIp);
        const onvifEndpoint = directRtsp ?
          `http://${cameraIp}:${route.port}${route.path}` : endpoint;

        const owner = db.doc(`users/${uid}`);
        const seed = db.batch();
        seed.set(owner, {activeBridgeId: bridgeId, localAiEnabled: false});
        seed.set(owner.collection("devices").doc("test-phone"), {
          notificationsAllowed: true, fcmToken: "test-owner-token",
        });
        seed.set(owner.collection("bridges").doc(bridgeId),
            {status: "online", lastSeenAt: Timestamp.now()});
        seed.set(db.doc(`bridgeCredentials/${bridgeId}`), {
          ownerId: uid, status: "active",
          secretHash: createHash("sha256").update(bridgeSecret).digest("hex"),
        });
        seed.set(owner.collection("cameras").doc(cameraId), {
          name: "Wirtualna kamera",
          connectionType: mjpeg ? "mjpeg" : rtspOnly ? "rtsp" : "onvif",
          ipAddress: cameraIp, openPorts: [route.port],
          ...(mjpeg || rtspOnly ? {} : {onvifServiceUrl: onvifEndpoint}),
          motionDetectionEnabled: !mjpeg && !rtspOnly, aiEnabled: false,
          liveMotionEnabled: true, notificationSettings: {motionAlert: true},
        });
        await seed.commit();
        const assign = (data) => functions.assignCameraToOnlineBridge.run({
          auth: {uid, token: {email_verified: true}}, data: {cameraId, ...data},
        });
        if (mjpeg) {
          await assert.rejects(() => assign({mjpegRoute:
            {...route, path: route.path + "?password=test"}}),
          {code: "failed-precondition"});
        }
        const assignment = await assign(mjpeg ? {mjpegRoute: route} : {});
        assert.equal(assignment.bridgeId, bridgeId);
        const {server, polls} = await serveBridgeHandlers(functions);
        api = server;

        // Run the real Bridge with private temporary config and storage. Never
        // try its local developer configuration or the real Functions host.
        const worker = path.join(directory, "bridge");
        const bridgeSource = path.join(root, "bridge");
        await fs.mkdir(path.join(worker, "ai"), {recursive: true});
        for (const scope of ["", "ai"]) {
          const files = await fs.readdir(path.join(bridgeSource, scope),
              {withFileTypes: true});
          for (const file of files.filter((f) =>
            f.isFile() && f.name.endsWith(".js"))) {
            await fs.copyFile(path.join(bridgeSource, scope, file.name),
                path.join(worker, scope, file.name));
          }
        }
        const configFile = path.join(worker, "config.json");
        const bridgeConfig = {
          projectId: project, region: "europe-central2", bridgeId, bridgeSecret,
          ...(directRtsp && !rtspOnly ?
            {cameraRtspUrls: {[cameraId]: configuredRtsp}} : {}),
        };
        await fs.writeFile(configFile, JSON.stringify(bridgeConfig));
        let preload;
        if (mjpeg) {
          // Route only the fixture address to loopback. This keeps the camera
          // process local even on CI machines without a LAN interface.
          preload = path.join(directory, "fixture-transport.cjs");
          const url = `http://${cameraIp}:${route.port}${route.path}`;
          await fs.writeFile(preload, [
            "const http = require('node:http');",
            "const get = http.get;",
            "http.get = (uri, ...args) => get(",
            `  uri.href === ${JSON.stringify(url)} ?`,
            `    new URL(${JSON.stringify(endpoint)}) : uri, ...args);`,
          ].join("\n"));
        } else if (directRtsp) {
          // Feed FFmpeg the loopback fixture for the configured LAN stream.
          // ONVIF at the recorded camera address remains unavailable.
          preload = path.join(directory, "fixture-transport.cjs");
          await fs.writeFile(preload, [
            "const fetch = globalThis.fetch;",
            "globalThis.fetch = (uri, ...args) => {",
            `  if (new URL(uri).hostname === ${JSON.stringify(cameraIp)}) {`,
            "    return Promise.reject(",
            "        new Error('Fixture ONVIF unavailable'));",
            "  }",
            "  return fetch(uri, ...args);",
            "};",
            "const cp = require('node:child_process');",
            "const spawn = cp.spawn;",
            "cp.spawn = (command, args, ...rest) => spawn(command,",
            `  args.map(arg => arg === ${JSON.stringify(configuredRtsp)} ?`,
            `    ${JSON.stringify(fixtureRtsp)} : arg), ...rest);`,
          ].join("\n"));
        }
        const startBridge = () => startChild(
            path.join(worker, "authenticated_index.js"), [], {
              ...process.env,
              NODE_PATH: path.join(bridgeSource, "node_modules"),
              SAFEHOOD_FUNCTIONS_BASE_URL:
                `http://127.0.0.1:${api.address().port}`,
              SAFEHOOD_FFMPEG_PATH: ffmpeg,
              FFMPEG_PATH: ffmpeg,
            }, preload,
        );
        bridge = startBridge();

        if (rtspOnly) {
          await until(async () => {
            const state = (await owner.collection("cameras").doc(cameraId)
                .get()).data();
            return state.bridgeMonitoringReason === "rtsp_not_configured" &&
              state.bridgeMonitoringStatus === "reconnecting" &&
              state.bridgeMonitoringSource === "none";
          }, {ms: 15000, label: "brak lokalnego adresu RTSP",
            check: checkChildren});
          assert.doesNotMatch(bridge.log, /\[BRIDGE ONVIF\]/);
          await stopChild(bridge);
          await fs.writeFile(configFile, JSON.stringify({...bridgeConfig,
            cameraRtspUrls: {[cameraId]: configuredRtsp}}));
          bridge = startBridge();
        }

        await until(async () => {
          const state = (await owner.collection("cameras").doc(cameraId)
              .get()).data();
          return ["frames", "events_and_frames"]
              .includes(state.bridgeMonitoringSource);
        }, {ms: 40000, label: "odbiór klatek Bridge", check: checkChildren});
        const controlLive = (data) => functions.updateCameraLive.run({
          auth: {uid, token: {email_verified: true}}, data: {cameraId, ...data},
        });
        const {sessionId} = await controlLive({action: "start"});
        const preview = owner.collection("cameras").doc(cameraId)
            .collection("live").doc("current");
        // Accumulate pre-event footage before moving the subject into view.
        await delay(7000);
        const firstFrame = await until(async () => {
          const current = (await preview.get()).data();
          return current?.sessionId === sessionId ? current.jpeg : null;
        }, {ms: 20000, label: "prywatny obraz z Bridge’a",
          check: checkChildren});
        assert.ok(Buffer.isBuffer(firstFrame));
        assert.ok(firstFrame.length > 4);
        await controlLive({action: "stop", sessionId});
        assert.equal((await preview.get()).exists, false);
        camera.child.send("motion");
        const saved = await until(async () => {
          const events = await db.collection("cameraEvents")
              .where("ownerId", "==", uid).get();
          assert.ok(events.size <= 1, "Jeden ruch utworzył kilka zdarzeń.");
          const doc = events.docs[0];
          const data = doc?.data();
          return data?.snapshotPath && data.clipPath ? {id: doc.id, ...data} :
            null;
        }, {ms: 45000, label: "zdjęcie i klip na zdarzeniu",
          check: checkChildren});
        assert.equal(saved.source, "bridge-motion");
        assert.equal(saved.type, "motion");
        assert.equal(saved.cameraId, cameraId);
        assert.equal(saved.snapshotPath,
            `users/${uid}/cameraEvents/${saved.id}/snapshot.jpg`);
        assert.equal(saved.clipPath,
            `users/${uid}/cameraEvents/${saved.id}/clip.mp4`);
        const [photo] = await bucket.file(saved.snapshotPath).download();
        const [movie] = await bucket.file(saved.clipPath).download();
        const info = inspectMp4(movie);
        assert.ok(info.durationMillis >= 5000);
        console.log("Virtual motion evidence:", JSON.stringify({
          protocol, snapshotBytes: photo.length, clipBytes: movie.length,
          clipDurationMillis: info.durationMillis,
        }));
        const jpeg = path.join(directory, "snapshot.jpg");
        const mp4 = path.join(directory, "clip.mp4");
        await fs.writeFile(jpeg, photo);
        await fs.writeFile(mp4, movie);
        const frame = (filename, seconds) => runFfmpeg(["-ss", String(seconds),
          "-i", filename, "-frames:v", "1", "-vf", "scale=64:36,format=gray",
          "-threads:v", "1", "-f", "rawvideo", "pipe:1"]);
        assert.ok(imageHasSubject(frame(jpeg, 0)), "Zdjęcie pomija ruch.");
        assert.ok(!imageHasSubject(frame(mp4, 0)), "Klip nie zawiera tła.");
        assert.ok(imageHasSubject(frame(mp4, 7)), "Klip pomija ruch.");
        assert.deepEqual(pushes.map(({token, data}) =>
          [token, data.eventId, data.cameraEventType]),
        [["test-owner-token", saved.id, "motion"]]);
        assert.ok(polls.compact > 0, "Bridge pobierał pełną konfigurację.");
        assert.equal(polls.separateLive, 0,
            "Bridge wysyłał osobne zapytania o podgląd.");
        if (directRtsp) assert.doesNotMatch(bridge.log, /\[BRIDGE ONVIF\]/);
      } catch (error) {
        throw new Error(`${error.message}\nKamera:\n${camera?.log || "-"}\n` +
          `Bridge:\n${bridge?.log || "-"}`, {cause: error});
      } finally {
        await stopChild(bridge);
        await stopChild(camera);
        if (api) await new Promise((resolve) => api.close(resolve));
        await fs.rm(directory, {force: true, recursive: true,
          maxRetries: 5, retryDelay: 100});
      }
    });
  }
});
