"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  after,
  before,
  beforeEach,
  test,
} = require("node:test");

const {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} = require("@firebase/rules-unit-testing");

const {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} = require("firebase/firestore");

const projectId = "demo-safehood-rules-test";
const ownerId = "rules-owner";
const strangerId = "rules-stranger";
const cameraId = "rules-camera";
const eventId = "rules-event";

const rulesPath = path.resolve(
    __dirname,
    "..",
    "..",
    "firestore.rules",
);

const initialTimestamp = Timestamp.fromMillis(
    1700000000000,
);
const validNotificationSettings = {
  enabled: true,
  motion: true,
  person: true,
  vehicle: true,
  sound: true,
  cooldownSeconds: 60,
};

let testEnvironment;

/**
 * Zwraca Firestore wskazanego użytkownika.
 * @param {string} userId Identyfikator użytkownika.
 * @param {boolean} emailVerified Stan weryfikacji e-maila.
 * @return {Object} Klient Firestore.
 */
function firestoreFor(userId, emailVerified = true) {
  return testEnvironment
      .authenticatedContext(
          userId,
          {email_verified: emailVerified},
      )
      .firestore();
}

before(async () => {
  testEnvironment =
      await initializeTestEnvironment({
        projectId,
        firestore: {
          rules: fs.readFileSync(
              rulesPath,
              "utf8",
          ),
        },
      });
});

beforeEach(async () => {
  await testEnvironment.clearFirestore();

  await testEnvironment.withSecurityRulesDisabled(
      async (context) => {
        const db = context.firestore();

        await setDoc(
            doc(
                db,
                "users",
                ownerId,
                "cameras",
                cameraId,
            ),
            {
              name: "Kamera testowa",
              locationName: "Podjazd",
              motionDetectionEnabled: true,
              notificationSettings: {},
              isOnline: true,
              availabilityCheckedAt:
                  initialTimestamp,
              updatedAt: initialTimestamp,
            },
        );

        await setDoc(
            doc(
                db,
                "cameraEvents",
                eventId,
            ),
            {
              ownerId,
              cameraId,
              status: "new",
              updatedAt: initialTimestamp,
            },
        );
      },
  );
});

after(async () => {
  if (testEnvironment != null) {
    await testEnvironment.cleanup();
  }
});

test("właściciel włącza i wyłącza nagrywanie starszej kamery", async () => {
  const reference = doc(firestoreFor(ownerId),
      "users", ownerId, "cameras", cameraId);
  for (const enabled of [true, false]) {
    await assertSucceeds(updateDoc(reference, {
      aiRecordingEnabled: enabled, updatedAt: serverTimestamp(),
    }));
    assert.equal((await getDoc(reference)).data().aiRecordingEnabled, enabled);
  }
});

test("nagrywanie wymaga bool i właściciela kamery", async () => {
  const owner = doc(firestoreFor(ownerId),
      "users", ownerId, "cameras", cameraId);
  await assertFails(updateDoc(owner, {
    aiRecordingEnabled: "true", updatedAt: serverTimestamp(),
  }));
  const stranger = doc(firestoreFor(strangerId),
      "users", ownerId, "cameras", cameraId);
  await assertFails(updateDoc(stranger, {
    aiRecordingEnabled: true, updatedAt: serverTimestamp(),
  }));
});

test("właściciel ustawia dozwolony odstęp między alertami", async () => {
  const reference = doc(firestoreFor(ownerId),
      "users", ownerId, "cameras", cameraId);

  for (const cooldownSeconds of [0, 30, 60, 300, 900]) {
    await assertSucceeds(updateDoc(reference, {
      notificationSettings: {
        ...validNotificationSettings,
        cooldownSeconds,
      },
      updatedAt: serverTimestamp(),
    }));
  }

  assert.equal(
      (await getDoc(reference)).data().notificationSettings.cooldownSeconds,
      900,
  );
});

test("starszy klient zapisuje ustawienia bez cooldownu", async () => {
  const reference = doc(firestoreFor(ownerId),
      "users", ownerId, "cameras", cameraId);
  const legacySettings = {
    enabled: true,
    motion: true,
    person: true,
    vehicle: true,
    sound: true,
  };

  await assertSucceeds(updateDoc(reference, {
    notificationSettings: legacySettings,
    updatedAt: serverTimestamp(),
  }));
});

test("kamera odrzuca nieprawidłowe reguły alertów", async () => {
  const reference = doc(firestoreFor(ownerId),
      "users", ownerId, "cameras", cameraId);

  for (const notificationSettings of [
    {...validNotificationSettings, cooldownSeconds: 31},
    {...validNotificationSettings, cooldownSeconds: "60"},
    {...validNotificationSettings, motion: "true"},
    {...validNotificationSettings, unknown: true},
  ]) {
    await assertFails(updateDoc(reference, {
      notificationSettings,
      updatedAt: serverTimestamp(),
    }));
  }
});

test("klient nie podpina własnego filmu do zdarzenia", async () => {
  const reference = doc(firestoreFor(ownerId), "cameraEvents", eventId);
  await assertFails(updateDoc(reference, {
    clipPath: `users/${ownerId}/cameraEvents/${eventId}/clip.mp4`,
    clipDurationMillis: 15000, updatedAt: serverTimestamp(),
  }));
});

test("klient nie może dopisać ani zmienić metadanych AI", async () => {
  const reference = doc(firestoreFor(ownerId), "cameraEvents", eventId);
  await assertFails(updateDoc(reference, {
    aiMetadata: {
      schemaVersion: 1,
      totalObjects: 999,
    },
    updatedAt: serverTimestamp(),
  }));
});

test(
    "właściciel odczytuje swoją kamerę",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          getDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "cameras",
                  cameraId,
              ),
          ),
      );
    },
);

test(
    "niezweryfikowany właściciel nie odczytuje kamery",
    async () => {
      const db = firestoreFor(ownerId, false);

      await assertFails(
          getDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "cameras",
                  cameraId,
              ),
          ),
      );
    },
);

test(
    "obcy użytkownik nie odczytuje kamery",
    async () => {
      const db = firestoreFor(strangerId);

      await assertFails(
          getDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "cameras",
                  cameraId,
              ),
          ),
      );
    },
);

test(
    "niezalogowany nie odczytuje kamery",
    async () => {
      const db = testEnvironment
          .unauthenticatedContext()
          .firestore();

      await assertFails(
          getDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "cameras",
                  cameraId,
              ),
          ),
      );
    },
);

test(
    "właściciel odświeża dostępność kamery",
    async () => {
      const db = firestoreFor(ownerId);

      const reference = doc(
          db,
          "users",
          ownerId,
          "cameras",
          cameraId,
      );

      await assertSucceeds(
          updateDoc(reference, {
            isOnline: true,
            availabilityCheckedAt:
                serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
      );

      const snapshot = await getDoc(reference);

      assert.equal(
          snapshot.data().isOnline,
          true,
      );
    },
);

test(
    "właściciel zmienia dostępność kamery",
    async () => {
      const db = firestoreFor(ownerId);

      const reference = doc(
          db,
          "users",
          ownerId,
          "cameras",
          cameraId,
      );

      await assertSucceeds(
          updateDoc(reference, {
            isOnline: false,
            availabilityCheckedAt:
                serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
      );

      const snapshot = await getDoc(reference);

      assert.equal(
          snapshot.data().isOnline,
          false,
      );
    },
);

test(
    "właściciel zapisuje poprawne ustawienia AI kamery",
    async () => {
      const db = firestoreFor(ownerId);

      const reference = doc(
          db,
          "users",
          ownerId,
          "cameras",
          cameraId,
      );

      await assertSucceeds(
          updateDoc(reference, {
            aiEnabled: true,
            aiPersonEnabled: true,
            aiVehicleEnabled: false,
            aiSensitivity: "high",
            updatedAt: serverTimestamp(),
          }),
      );

      const snapshot = await getDoc(reference);

      assert.equal(
          snapshot.data().aiEnabled,
          true,
      );

      assert.equal(
          snapshot.data().aiSensitivity,
          "high",
      );
    },
);

test(
    "kamera odrzuca nieprawidłową czułość AI",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          updateDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "cameras",
                  cameraId,
              ),
              {
                aiEnabled: true,
                aiPersonEnabled: true,
                aiVehicleEnabled: true,
                aiSensitivity: "extreme",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "kamera odrzuca AI bez typu wykrywania",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          updateDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "cameras",
                  cameraId,
              ),
              {
                aiEnabled: true,
                aiPersonEnabled: false,
                aiVehicleEnabled: false,
                aiSensitivity: "standard",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel zapisuje poprawne strefy AI kamery",
    async () => {
      const reference = doc(
          firestoreFor(ownerId),
          "users",
          ownerId,
          "cameras",
          cameraId,
      );
      const detectionZone = {
        left: 0.1,
        top: 0.2,
        width: 0.5,
        height: 0.6,
      };
      const ignoreZone = {
        left: 0.7,
        top: 0.1,
        width: 0.2,
        height: 0.2,
      };

      await assertSucceeds(updateDoc(reference, {
        aiDetectionZones: [detectionZone],
        aiIgnoreZones: [ignoreZone],
        updatedAt: serverTimestamp(),
      }));

      const data = (await getDoc(reference)).data();
      assert.deepEqual(data.aiDetectionZones, [detectionZone]);
      assert.deepEqual(data.aiIgnoreZones, [ignoreZone]);
    },
);

test(
    "kamera odrzuca nieprawidłowe i nadmiarowe strefy AI",
    async () => {
      const reference = doc(
          firestoreFor(ownerId),
          "users",
          ownerId,
          "cameras",
          cameraId,
      );
      const validZone = {left: 0, top: 0, width: 1, height: 1};

      for (const detectionZones of [
        [{left: -0.1, top: 0, width: 0.5, height: 0.5}],
        [{left: 0.8, top: 0, width: 0.3, height: 0.5}],
        [{left: 0, top: 0, width: 0.01, height: 1}],
        [{...validZone, extra: true}],
        new Array(5).fill(validZone),
      ]) {
        await assertFails(updateDoc(reference, {
          aiDetectionZones: detectionZones,
          aiIgnoreZones: [],
          updatedAt: serverTimestamp(),
        }));
      }
    },
);

test(
    "obcy użytkownik nie zapisuje stref AI kamery",
    async () => {
      const reference = doc(
          firestoreFor(strangerId),
          "users",
          ownerId,
          "cameras",
          cameraId,
      );

      await assertFails(updateDoc(reference, {
        aiDetectionZones: [],
        aiIgnoreZones: [],
        updatedAt: serverTimestamp(),
      }));
    },
);

test(
    "nie można zmienić online bez czasu kontroli",
    async () => {
      const db = firestoreFor(ownerId);

      const reference = doc(
          db,
          "users",
          ownerId,
          "cameras",
          cameraId,
      );

      await assertFails(
          updateDoc(reference, {
            isOnline: false,
            updatedAt: serverTimestamp(),
          }),
      );
    },
);

test(
    "obcy użytkownik nie zmienia kamery",
    async () => {
      const db = firestoreFor(strangerId);

      const reference = doc(
          db,
          "users",
          ownerId,
          "cameras",
          cameraId,
      );

      await assertFails(
          updateDoc(reference, {
            isOnline: false,
            availabilityCheckedAt:
                serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
      );
    },
);

test(
    "właściciel odczytuje swoje wykrycie",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          getDoc(
              doc(
                  db,
                  "cameraEvents",
                  eventId,
              ),
          ),
      );
    },
);

test(
    "obcy użytkownik nie odczytuje wykrycia",
    async () => {
      const db = firestoreFor(strangerId);

      await assertFails(
          getDoc(
              doc(
                  db,
                  "cameraEvents",
                  eventId,
              ),
          ),
      );
    },
);

test(
    "właściciel zmienia new na viewed",
    async () => {
      const db = firestoreFor(ownerId);

      const reference = doc(
          db,
          "cameraEvents",
          eventId,
      );

      await assertSucceeds(
          updateDoc(reference, {
            status: "viewed",
            updatedAt: serverTimestamp(),
          }),
      );

      const snapshot = await getDoc(reference);

      assert.equal(
          snapshot.data().status,
          "viewed",
      );
    },
);

test(
    "właściciel zmienia viewed na dismissed",
    async () => {
      const db = firestoreFor(ownerId);

      const reference = doc(
          db,
          "cameraEvents",
          eventId,
      );

      await assertSucceeds(
          updateDoc(reference, {
            status: "viewed",
            updatedAt: serverTimestamp(),
          }),
      );

      await assertSucceeds(
          updateDoc(reference, {
            status: "dismissed",
            updatedAt: serverTimestamp(),
          }),
      );

      const snapshot = await getDoc(reference);

      assert.equal(
          snapshot.data().status,
          "dismissed",
      );
    },
);

test(
    "klient nie może ustawić escalated",
    async () => {
      const db = firestoreFor(ownerId);

      const reference = doc(
          db,
          "cameraEvents",
          eventId,
      );

      await assertFails(
          updateDoc(reference, {
            status: "escalated",
            updatedAt: serverTimestamp(),
          }),
      );
    },
);

test(
    "obcy użytkownik nie zmienia wykrycia",
    async () => {
      const db = firestoreFor(strangerId);

      const reference = doc(
          db,
          "cameraEvents",
          eventId,
      );

      await assertFails(
          updateDoc(reference, {
            status: "viewed",
            updatedAt: serverTimestamp(),
          }),
      );
    },
);

test("owner can disconnect a Bridge MJPEG route", async () => {
  const segments = ["users", ownerId, "cameras", cameraId];
  const bridgeMjpegRoute = {path: "/live/video.mjpg", port: 8000};
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), ...segments), {
      connectionType: "mjpeg", bridgeId: "bridge",
      bridgeMonitoringStatus: "online", bridgeMonitoringSource: "frames",
      bridgeMjpegRoute,
    });
  });
  const own = doc(firestoreFor(ownerId), ...segments);
  const stranger = doc(firestoreFor(strangerId), ...segments);
  const disconnect = {
    bridgeId: null, bridgeMjpegRoute: deleteField(),
    bridgeMonitoringStatus: "offline", bridgeMonitoringSource: "none",
    updatedAt: serverTimestamp(),
  };
  await assertFails(updateDoc(stranger, disconnect));
  await assertFails(updateDoc(own, {
    ...disconnect, ipAddress: "192.168.10.77",
  }));
  await assertSucceeds(updateDoc(own, disconnect));
  await assertFails(updateDoc(own, {bridgeMjpegRoute,
    updatedAt: serverTimestamp()}));
  await assertFails(setDoc(doc(firestoreFor(ownerId), "users", ownerId,
      "cameras", "new-camera"), {connectionType: "mjpeg", bridgeMjpegRoute}));
});
