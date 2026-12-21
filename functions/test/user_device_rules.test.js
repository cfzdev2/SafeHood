"use strict";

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
  deleteDoc,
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
const deviceId = "rules-device";

const rulesPath = path.resolve(
    __dirname,
    "..",
    "..",
    "firestore.rules",
);

const initialTimestamp = Timestamp.fromMillis(
    1700000000000,
);

let testEnvironment;

/**
 * Zwraca bazę działającą jako wskazany użytkownik.
 *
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

        await Promise.all([
          setDoc(
              doc(db, "users", ownerId),
              {
                firstName: "Maciej",
                phoneNumber: "123456789",
                address: "Adres testowy",
                latitude: 50,
                longitude: 20,
                notificationsEnabled: true,
                email: "owner@example.com",
                geo: {
                  geohash: "test",
                },
                updatedAt: initialTimestamp,
              },
          ),
          setDoc(
              doc(
                  db,
                  "communityProfiles",
                  ownerId,
              ),
              {
                firstName: "Maciej",
                notificationsEnabled: true,
                updatedAt: initialTimestamp,
              },
          ),
          setDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
              {
                fid: deviceId,
                fcmToken: "test-token",
                platform: "android",
                notificationsAllowed: true,
                updatedAt: initialTimestamp,
              },
          ),
        ]);
      },
  );
});

after(async () => {
  if (testEnvironment != null) {
    await testEnvironment.cleanup();
  }
});

test(
    "właściciel odczytuje swój profil",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          getDoc(
              doc(db, "users", ownerId),
          ),
      );
    },
);

test(
    "niezweryfikowany właściciel nie odczytuje profilu",
    async () => {
      const db = firestoreFor(ownerId, false);

      await assertFails(
          getDoc(
              doc(db, "users", ownerId),
          ),
      );
    },
);

test(
    "obcy użytkownik nie odczytuje profilu",
    async () => {
      const db = firestoreFor(strangerId);

      await assertFails(
          getDoc(
              doc(db, "users", ownerId),
          ),
      );
    },
);

test(
    "użytkownik tworzy poprawny profil",
    async () => {
      const newUserId = "rules-new-user";

      const db = firestoreFor(newUserId);

      await assertSucceeds(
          setDoc(
              doc(db, "users", newUserId),
              {
                firstName: "Nowy",
                phoneNumber: "",
                address: "",
                latitude: null,
                longitude: null,
                notificationsEnabled: true,
                email: null,
                geo: null,
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel aktualizuje swój profil",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          updateDoc(
              doc(db, "users", ownerId),
              {
                firstName: "Karol",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel zmienia globalne ustawienie AI",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          updateDoc(
              doc(db, "users", ownerId),
              {
                localAiEnabled: true,
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test("właściciel zapisuje promień zgłoszeń i wraca do domyślnego 1 km",
    async () => {
      const owner = doc(firestoreFor(ownerId), "users", ownerId);
      for (const radius of [2, 25]) {
        await assertSucceeds(updateDoc(owner, {
          incidentRadiusKm: radius, updatedAt: serverTimestamp(),
        }));
      }
      await assertSucceeds(updateDoc(owner, {
        incidentRadiusKm: deleteField(), updatedAt: serverTimestamp(),
      }));
    });

test("reguły odrzucają niepoprawne promienie i zapis cudzego ustawienia",
    async () => {
      const owner = doc(firestoreFor(ownerId), "users", ownerId);
      for (const radius of [0, 1, 2.5, 26, "12", null]) {
        await assertFails(updateDoc(owner, {
          incidentRadiusKm: radius, updatedAt: serverTimestamp(),
        }));
      }
      const other = doc(firestoreFor(strangerId), "users", ownerId);
      await assertFails(updateDoc(other, {
        incidentRadiusKm: 12, updatedAt: serverTimestamp(),
      }));
    });

test(
    "profil odrzuca nieprawidłowy typ ustawienia AI",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          updateDoc(
              doc(db, "users", ownerId),
              {
                localAiEnabled: "true",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel nie zapisuje pola backendu",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          updateDoc(
              doc(db, "users", ownerId),
              {
                activeBridgeId: "bridge-1",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel nie usuwa profilu bez backendu",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          deleteDoc(
              doc(db, "users", ownerId),
          ),
      );
    },
);

test(
    "właściciel odczytuje profil społecznościowy",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          getDoc(
              doc(
                  db,
                  "communityProfiles",
                  ownerId,
              ),
          ),
      );
    },
);

test(
    "obcy nie odczytuje profilu społecznościowego",
    async () => {
      const db = firestoreFor(strangerId);

      await assertFails(
          getDoc(
              doc(
                  db,
                  "communityProfiles",
                  ownerId,
              ),
          ),
      );
    },
);

test(
    "użytkownik tworzy profil społecznościowy",
    async () => {
      const newUserId = "rules-community-user";

      const db = firestoreFor(newUserId);

      await assertSucceeds(
          setDoc(
              doc(
                  db,
                  "communityProfiles",
                  newUserId,
              ),
              {
                firstName: "Nowy",
                notificationsEnabled: true,
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel aktualizuje profil społecznościowy",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          updateDoc(
              doc(
                  db,
                  "communityProfiles",
                  ownerId,
              ),
              {
                notificationsEnabled: false,
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "profil społecznościowy odrzuca prywatne pole",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          updateDoc(
              doc(
                  db,
                  "communityProfiles",
                  ownerId,
              ),
              {
                phoneNumber: "123456789",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel nie usuwa profilu społecznościowego",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          deleteDoc(
              doc(
                  db,
                  "communityProfiles",
                  ownerId,
              ),
          ),
      );
    },
);

test(
    "właściciel odczytuje swoje urządzenie",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          getDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
          ),
      );
    },
);

test(
    "obcy użytkownik nie odczytuje urządzenia",
    async () => {
      const db = firestoreFor(strangerId);

      await assertFails(
          getDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
          ),
      );
    },
);

test(
    "właściciel rejestruje nowe urządzenie",
    async () => {
      const newDeviceId = "rules-new-device";

      const db = firestoreFor(ownerId);

      await assertSucceeds(
          setDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  newDeviceId,
              ),
              {
                fid: newDeviceId,
                fcmToken: "new-token",
                platform: "android",
                notificationsAllowed: true,
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "właściciel aktualizuje token urządzenia",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          updateDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
              {
                fcmToken: "updated-token",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "urządzenie odrzuca nieobsługiwaną platformę",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          updateDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
              {
                platform: "windows",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "urządzenie odrzuca niezgodny fid",
    async () => {
      const db = firestoreFor(ownerId);

      await assertFails(
          updateDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
              {
                fid: "inne-urzadzenie",
                updatedAt: serverTimestamp(),
              },
          ),
      );
    },
);

test(
    "obcy użytkownik nie usuwa urządzenia",
    async () => {
      const db = firestoreFor(strangerId);

      await assertFails(
          deleteDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
          ),
      );
    },
);

test(
    "właściciel usuwa swoje urządzenie",
    async () => {
      const db = firestoreFor(ownerId);

      await assertSucceeds(
          deleteDoc(
              doc(
                  db,
                  "users",
                  ownerId,
                  "devices",
                  deviceId,
              ),
          ),
      );
    },
);
