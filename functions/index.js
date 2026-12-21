const {bridgeMotionEnabled, bridgeUsesOnlyFrames, hasBridgeInput,
  mjpegEndpoint} =
  require("./bridge_mjpeg");
const {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} = require("node:crypto");

const {
  onCall,
  onRequest,
  HttpsError,
} = require("firebase-functions/v2/https");
const {defineSecret} = require("firebase-functions/params");

const {
  runManufacturerEventOnce,
} = require(
    "./manufacturer_event_deduplicator",
);

const {
  deleteAccountData,
} = require(
    "./account_deletion",
);

const {
  initializeApp,
} = require("firebase-admin/app");

const {
  getAuth,
} = require("firebase-admin/auth");

const {
  FieldValue,
  getFirestore,
  Timestamp,
} = require("firebase-admin/firestore");

const {
  getMessaging,
} = require("firebase-admin/messaging");

const {
  getStorage,
} = require("firebase-admin/storage");

const {
  CameraEventSnapshotError,
  buildSnapshotPath,
  decodeJpegBase64,
  isJpeg,
  maximumSnapshotBytes,
  normalizeDocumentId,
  savePhoneMotionSnapshot,
} = require(
    "./camera_event_snapshot",
);

const geofire =
    require("geofire-common");

const {createClipUploadHandler, savePhoneMotionClip} =
  require("./camera_event_clip");
const {prepareGrant, checkSource, createIncidentClipHandler} =
  require("./incident_clip");
const {createIncidentSnapshotHandler, eventMediaFields,
  updateLinkedIncidentMedia} = require("./incident_event_media");
const phoneClipWaitMillis = 2 * 60 * 1000;
const {createIncidentLiveHandler, removeLivePreview, maximumLiveSessionMillis,
  leaseMillis} =
  require("./incident_live");
const {createCameraLiveHandler} = require("./camera_live");
const {createBridgeIncidentLiveApi} = require("./bridge_incident_live");
const {createXmCameraApi} = require("./xm_camera");
const {createCameraEndpointRecoveryHandler} =
  require("./camera_endpoint_recovery");

const {
  mergeCameraEventAiMetadata,
  normalizeBridgeAiMetadata,
} = require("./camera_event_ai_metadata");

const {
  normalizeCameraAiZoneConfiguration,
} = require("./camera_ai_zones");

const {
  BridgeDiagnosticsError,
  normalizeBridgeDiagnostics,
} = require("./bridge_diagnostics");

initializeApp();

const db = getFirestore();

const defaultIncidentRadiusKm = 1;
const maxIncidentRadiusKm = 25;

const allowedIncidentTypes =
    new Set([
      "Podejrzana osoba",
      "Próba włamania",
      "Kradzież",
      "Podejrzany pojazd",
      "Nietypowa aktywność",
      "Inne",
    ]);

const allowedCameraEventTypes = new Set([
  "motion",
  "person",
  "vehicle",
  "sound",
  "tamper",
  "camera_offline",
  "camera_online",
]);

const allowedBridgeMonitoringStatuses =
    new Set([
      "unknown",
      "connecting",
      "online",
      "reconnecting",
      "offline",
    ]);

const cameraEventPriority = {
  motion: 10,
  sound: 20,
  vehicle: 30,
  person: 40,
  tamper: 50,
};

const cameraEventMergeWindowMs =
        15 * 1000;

const cameraEventMaximumDurationMs =
        2 * 60 * 1000;

const allowedCameraNotificationCooldownSeconds =
    new Set([
      0,
      30,
      60,
      5 * 60,
      15 * 60,
    ]);

const cameraEventAggregationGroups =
    Object.freeze({
      motion: "visual",
      person: "visual",
      vehicle: "visual",
      sound: "sound",
      tamper: "tamper",
    });

const cameraEventStateFields =
    Object.freeze({
      visual: Object.freeze({
        activeEventId: "activeEventId",
        lastReceivedAt: "lastReceivedAt",
        lastNotificationAt: "lastNotificationAt",
      }),
      sound: Object.freeze({
        activeEventId: "soundActiveEventId",
        lastReceivedAt: "soundLastReceivedAt",
        lastNotificationAt: "soundLastNotificationAt",
      }),
      tamper: Object.freeze({
        activeEventId: "tamperActiveEventId",
        lastReceivedAt: "tamperLastReceivedAt",
        lastNotificationAt: "tamperLastNotificationAt",
      }),
    });

const bridgePairingLifetimeMs =
    10 * 60 * 1000;

const allowedResponseStatuses =
    new Set([
      "watching",
      "going",
      "onSite",
    ]);

/**
 * Usuwa z kodu parowania wszystkie
 * znaki poza cyframi.
 *
 * @param {unknown} value Kod otrzymany od klienta.
 * @return {string} Oczyszczony kod.
 */
function normalizeBridgePairingCode(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.replace(
      /[^0-9]/g,
      "",
  );
}

/**
 * Tworzy skrót wartości poufnej.
 *
 * @param {string} value Wartość do zabezpieczenia.
 * @return {string} Skrót SHA-256.
 */
function hashBridgeValue(value) {
  return createHash("sha256")
      .update(value, "utf8")
      .digest("hex");
}
/**
 * Porównuje dwa skróty bez ujawniania,
 * w którym miejscu się różnią.
 *
 * @param {string} first Pierwszy skrót.
 * @param {string} second Drugi skrót.
 * @return {boolean} Czy skróty są identyczne.
 */
function bridgeHashesAreEqual(
    first,
    second,
) {
  if (
    typeof first !== "string" ||
    typeof second !== "string" ||
    first.length !== second.length
  ) {
    return false;
  }

  const firstBuffer =
      Buffer.from(
          first,
          "utf8",
      );

  const secondBuffer =
      Buffer.from(
          second,
          "utf8",
      );

  return timingSafeEqual(
      firstBuffer,
      secondBuffer,
  );
}

/**
 * Sprawdza dane uwierzytelniające Bridge.
 *
 * @param {Object} request Żądanie HTTP.
 * @return {Promise<Object|null>} Tożsamość Bridge
 * lub null.
 */
async function authenticateBridgeRequest(
    request,
) {
  const bridgeIdHeader =
      request.headers[
          "x-safehood-bridge-id"
      ];

  const authorizationHeader =
      request.headers.authorization;

  const bridgeId =
      typeof bridgeIdHeader === "string" ?
        bridgeIdHeader.trim() :
        "";

  const authorization =
      typeof authorizationHeader === "string" ?
        authorizationHeader.trim() :
        "";

  if (
    !bridgeId ||
    !authorization.startsWith(
        "Bearer ",
    )
  ) {
    return null;
  }

  const bridgeSecret =
      authorization
          .substring(
              "Bearer ".length,
          )
          .trim();

  if (!bridgeSecret) {
    return null;
  }

  const credentialsSnapshot =
      await db
          .collection(
              "bridgeCredentials",
          )
          .doc(bridgeId)
          .get();

  if (!credentialsSnapshot.exists) {
    return null;
  }

  const credentials =
      credentialsSnapshot.data();

  if (
    credentials.status !== "active" ||
    typeof credentials.ownerId !==
      "string" ||
    typeof credentials.secretHash !==
      "string"
  ) {
    return null;
  }

  const receivedHash =
      hashBridgeValue(
          bridgeSecret,
      );

  if (
    !bridgeHashesAreEqual(
        credentials.secretHash,
        receivedHash,
    )
  ) {
    return null;
  }

  return {
    bridgeId,
    ownerId:
        credentials.ownerId,
    lastLiveRequestedAtMillis:
        credentials.lastLiveRequestedAt?.toMillis?.() ?? 0,
  };
}
/**
 * Generuje ośmiocyfrowy kod parowania.
 *
 * @return {string} Kod bez separatora.
 */
function generateBridgePairingCode() {
  return randomInt(
      0,
      100000000,
  )
      .toString()
      .padStart(8, "0");
}

/**
 * Formatuje kod do postaci 1234-5678.
 *
 * @param {string} code Kod bez separatora.
 * @return {string} Kod do pokazania użytkownikowi.
 */
function formatBridgePairingCode(code) {
  return (
    `${code.substring(0, 4)}-` +
    `${code.substring(4)}`
  );
}
/**
 * Sprawdza współrzędne zapisanej okolicy.
 * @param {Object} profile Prywatny profil użytkownika.
 * @return {?Array<number>} Współrzędne do zapytania geograficznego.
 */
function profileCoordinates(profile) {
  const {latitude, longitude} = profile.geo?.geopoint || {};
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    return null;
  }
  return [latitude, longitude];
}

/**
 * Ogranicza zapytanie do przedziałów geohasha.
 * @param {Object} query Zapytanie sortowane według geohasha.
 * @param {number[]} center Środek w kolejności szerokość, długość.
 * @param {number} radiusKm Promień w kilometrach.
 * @return {Object[]} Zapytania do sąsiednich obszarów.
 */
function nearbyQueries(query, center, radiusKm) {
  return geofire.geohashQueryBounds(center, radiusKm * 1000)
      .map(([start, end]) => query.startAt(start).endAt(end));
}

/**
 * Pobiera sąsiadów z okolicy lub odbiorców nowego zgłoszenia.
 *
 * @param {string} uid UID użytkownika.
 * @param {Object} [options] Parametry doboru odbiorców.
 * @param {boolean} [options.useRecipientRadius] Stosuj promień odbiorcy.
 * @return {Promise<Object>} Profil autora i uprawnieni sąsiedzi.
 */
async function getNearbyContext(uid, {useRecipientRadius = false} = {}) {
  const currentUserSnapshot =
      await db
          .collection("users")
          .doc(uid)
          .get();

  if (!currentUserSnapshot.exists) {
    throw new HttpsError(
        "not-found",
        "Nie znaleziono profilu użytkownika.",
    );
  }

  const currentUser =
      currentUserSnapshot.data();

  const center = profileCoordinates(currentUser);
  if (center === null) {
    throw new HttpsError(
        "failed-precondition",
        "Profil nie ma zapisanej lokalizacji.",
    );
  }

  const usersByGeohash = db.collection("users").orderBy("geo.geohash");
  const queries = nearbyQueries(
      usersByGeohash, center, defaultIncidentRadiusKm);
  if (useRecipientRadius) {
    // Ordering by the optional field selects only accounts with a wider range.
    queries.push(...nearbyQueries(usersByGeohash.orderBy("incidentRadiusKm"),
        center, maxIncidentRadiusKm));
  }
  const snapshots = await Promise.all(queries.map((query) => query.get()));

  const nearbyDistances =
      new Map();

  for (const snapshot of snapshots) {
    for (const document of
      snapshot.docs) {
      if (document.id === uid || nearbyDistances.has(document.id)) {
        continue;
      }

      const userData = document.data();
      const point = profileCoordinates(userData);
      if (point === null) {
        continue;
      }

      const configuredRadius = userData.incidentRadiusKm;
      const radius = useRecipientRadius && Number.isInteger(configuredRadius) &&
          configuredRadius > defaultIncidentRadiusKm &&
          configuredRadius <= maxIncidentRadiusKm ?
          configuredRadius : defaultIncidentRadiusKm;
      const distance = geofire.distanceBetween(point, center);
      if (distance <= radius) {
        nearbyDistances.set(document.id, Math.round(distance * 1000));
      }
    }
  }

  const nearbyUsers = [];

  for (const [
    userId,
    distanceMeters,
  ] of nearbyDistances.entries()) {
    const profileSnapshot =
        await db
            .collection(
                "communityProfiles",
            )
            .doc(userId)
            .get();

    if (!profileSnapshot.exists) {
      continue;
    }

    const profile =
        profileSnapshot.data();

    nearbyUsers.push({
      id: userId,
      firstName:
          profile.firstName ||
          "Użytkownik",
      distanceMeters,
      notificationsEnabled: profile.notificationsEnabled !== false,
    });
  }

  nearbyUsers.sort(
      (a, b) =>
        a.distanceMeters -
        b.distanceMeters,
  );

  return {
    currentUser,
    nearbyUsers,
  };
}

/**
 * Wysyła gotowe wiadomości FCM.
 *
 * @param {Array<Object>} messages
 * Wiadomości do wysłania.
 * @return {Promise<void>}
 */
async function sendPushMessages(
    messages,
) {
  if (messages.length === 0) {
    console.log(
        "PUSH: brak urządzeń do powiadomienia",
    );

    return;
  }

  for (
    let index = 0;
    index < messages.length;
    index += 500
  ) {
    const batch =
        messages.slice(
            index,
            index + 500,
        );

    const result =
        await getMessaging()
            .sendEach(batch);

    console.log(
        "PUSH: wysłano =",
        result.successCount,
    );

    console.log(
        "PUSH: błędy =",
        result.failureCount,
    );

    result.responses.forEach(
        (
            response,
            responseIndex,
        ) => {
          if (response.success) {
            return;
          }

          console.error(
              "PUSH ERROR:",
              batch[responseIndex]
                  .token,
              response.error,
          );
        },
    );
  }
}

/**
 * Pobiera urządzenia użytkownika.
 *
 * @param {string} uid UID użytkownika.
 * @return {Promise<Array<string>>}
 * Tokeny FCM.
 */
async function getUserFcmTokens(uid) {
  const devicesSnapshot =
      await db
          .collection("users")
          .doc(uid)
          .collection("devices")
          .where(
              "notificationsAllowed",
              "==",
              true,
          )
          .get();

  const tokens = [];

  for (const document of
    devicesSnapshot.docs) {
    const device =
        document.data();

    const token =
        typeof device.fcmToken ===
        "string" ?
          device.fcmToken.trim() :
          "";

    if (token) {
      tokens.push(token);
    }
  }

  return tokens;
}

/**
 * Wysyła jedno powiadomienie
 * wskazanym użytkownikom.
 *
 * @param {Object} options Opcje.
 * @param {Array<string>} options.userIds
 * UID odbiorców.
 * @param {string} options.title Tytuł.
 * @param {string} options.body Treść.
 * @param {Object<string, string>} options.data
 * Dane deep-linku.
 * @return {Promise<void>}
 */
async function sendNotificationToUsers({
  userIds,
  title,
  body,
  data,
}) {
  const uniqueUserIds = [
    ...new Set(
        userIds.filter(
            (id) => Boolean(id),
        ),
    ),
  ];

  const messages = [];

  for (const userId of
    uniqueUserIds) {
    const tokens =
        await getUserFcmTokens(
            userId,
        );

    for (const token of tokens) {
      messages.push({
        notification: {
          title,
          body,
        },
        data,
        android: {
          priority: "high",
        },
        token,
      });
    }
  }

  await sendPushMessages(
      messages,
  );
}

/**
 * Wysyła alarm nowego zgłoszenia
 * pobliskim użytkownikom.
 *
 * @param {Object} options Opcje.
 * @param {string} options.reporterId
 * UID zgłaszającego.
 * @param {string} options.reporterName
 * Imię zgłaszającego.
 * @param {string} options.incidentId
 * ID zgłoszenia.
 * @param {string} options.title
 * Rodzaj zdarzenia.
 * @param {Array<Object>} options.nearbyUsers
 * Pobliskie osoby.
 * @return {Promise<void>}
 */
async function sendIncidentNotifications({
  reporterId,
  reporterName,
  incidentId,
  title,
  nearbyUsers,
}) {
  const messages = [];

  for (const nearbyUser of
    nearbyUsers) {
    if (nearbyUser.notificationsEnabled === false) {
      continue;
    }

    const tokens =
        await getUserFcmTokens(
            nearbyUser.id,
        );

    for (const token of tokens) {
      messages.push({
        notification: {
          title:
              `${reporterName} potrzebuje pomocy`,
          body:
              `${title} • ` +
              `${nearbyUser.distanceMeters} m ` +
              "od Ciebie",
        },
        data: {
          type: "incident",
          incidentId,
          reporterId,
        },
        android: {
          priority: "high",
        },
        token,
      });
    }
  }

  await sendPushMessages(
      messages,
  );
}

/**
 * Sprawdza, czy zgłoszenie nadal
 * jest aktywne.
 *
 * @param {Object} incident Dane zgłoszenia.
 * @return {boolean} Czy jest aktywne.
 */
function isIncidentActive(incident) {
  if (incident.status !== "active") {
    return false;
  }

  const expiresAt =
      incident.expiresAt;

  if (!expiresAt ||
      typeof expiresAt.toMillis !==
      "function") {
    return false;
  }

  return expiresAt.toMillis() >
      Date.now();
}

/**
 * Pobiera zgłoszenie i sprawdza,
 * czy użytkownik jest uczestnikiem.
 *
 * @param {string} incidentId ID zgłoszenia.
 * @param {string} uid UID użytkownika.
 * @param {Object=} transaction Transakcja dla operacji zapisu.
 * @return {Promise<Object>} Referencja
 * i dane zgłoszenia.
 */
async function getIncidentForParticipant(
    incidentId,
    uid,
    transaction,
) {
  const reference =
      db.collection("incidents")
          .doc(incidentId);

  const snapshot = transaction ?
    await transaction.get(reference) : await reference.get();

  if (!snapshot.exists) {
    throw new HttpsError(
        "not-found",
        "Nie znaleziono zgłoszenia.",
    );
  }

  const incident =
      snapshot.data();

  const participantIds =
      Array.isArray(
          incident.participantIds,
      ) ?
        incident.participantIds :
        [];

  if (!participantIds.includes(uid)) {
    throw new HttpsError(
        "permission-denied",
        "Nie masz dostępu do tego zgłoszenia.",
    );
  }

  return {
    reference,
    incident,
    participantIds,
  };
}

exports.getIncidentClip = onCall(
    {region: "europe-central2", concurrency: 4},
    createIncidentClipHandler({db, getBucket: () => getStorage().bucket(),
      HttpsError}),
);

exports.getIncidentSnapshot = onCall(
    {region: "europe-central2"},
    createIncidentSnapshotHandler({db, getBucket: () => getStorage().bucket(),
      HttpsError, maximumSnapshotBytes, isJpeg}),
);

exports.updateIncidentLive = onCall(
    {region: "europe-central2", timeoutSeconds: 10, maxInstances: 4},
    createIncidentLiveHandler({db, Timestamp, HttpsError}),
);

exports.updateCameraLive = onCall(
    {region: "europe-central2", timeoutSeconds: 10, maxInstances: 4},
    createCameraLiveHandler({db, Timestamp, HttpsError}),
);

exports.resolveIncident = onCall(
    {region: "europe-central2"},
    async (request) => {
      const auth = request.auth;
      if (!auth) {
        throw new HttpsError("unauthenticated", "Musisz być zalogowany.");
      }
      if (auth.token?.email_verified !== true) {
        throw new HttpsError("permission-denied", "Zweryfikuj adres e-mail.");
      }

      let incidentId;
      try {
        incidentId = normalizeDocumentId(request.data?.incidentId,
            "Identyfikator zgłoszenia");
      } catch (error) {
        throw new HttpsError("invalid-argument", error.message);
      }

      return db.runTransaction(async (transaction) => {
        const {reference, incident} = await getIncidentForParticipant(
            incidentId, auth.uid, transaction,
        );
        if (incident.reporterId !== auth.uid) {
          throw new HttpsError("permission-denied",
              "Zgłoszenie może zakończyć tylko jego autor.");
        }
        if (incident.status === "resolved") return {ok: true};

        const previewRef = reference.collection("live").doc("current");
        const preview = (await transaction.get(previewRef)).data();
        removeLivePreview(db, transaction, previewRef, preview);
        transaction.update(reference, {
          status: "resolved",
          resolvedAt: FieldValue.serverTimestamp(),
        });
        return {ok: true};
      });
    },
);

const bridgeIncidentLive = createBridgeIncidentLiveApi({
  db, Timestamp, authenticate: authenticateBridgeRequest,
});
exports.getBridgeIncidentLive = onRequest(
    {region: "europe-central2"}, bridgeIncidentLive.list,
);
exports.publishBridgeIncidentLive = onRequest(
    {region: "europe-central2", timeoutSeconds: 10, maxInstances: 4},
    bridgeIncidentLive.publish,
);

exports.reportBridgeCameraEndpoint = onRequest(
    {region: "europe-central2", timeoutSeconds: 10},
    createCameraEndpointRecoveryHandler({db, Timestamp,
      authenticate: authenticateBridgeRequest}),
);

exports.getNearbyUsers = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const uid =
          request.auth.uid;

      const context =
          await getNearbyContext(
              uid,
          );

      return {
        users:
            context.nearbyUsers,
      };
    },
);

exports.createIncident = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError("unauthenticated", "Musisz być zalogowany.");
      }

      const {uid, token} = request.auth;
      const data = request.data || {};
      const hasCamera = data.cameraId !== undefined;
      let cameraId = null;
      if (hasCamera) {
        try {
          cameraId = normalizeDocumentId(data.cameraId, "Identyfikator kamery");
        } catch (error) {
          throw new HttpsError("invalid-argument", error.message);
        }
      } else if (token?.email_verified !== true) {
        throw new HttpsError("permission-denied",
            "Potwierdź adres e-mail, aby dodać zgłoszenie.");
      }

      const title = typeof data.title === "string" ? data.title.trim() : "";
      const description = typeof data.description === "string" ?
        data.description.trim() : "";
      const requestId = data.requestId ?? null;

      if (!allowedIncidentTypes.has(title)) {
        throw new HttpsError("invalid-argument",
            "Nieprawidłowy rodzaj zgłoszenia.");
      }

      if (description.length > 500) {
        throw new HttpsError("invalid-argument",
            "Opis może mieć maksymalnie 500 znaków.",
        );
      }

      if (requestId !== null && (typeof requestId !== "string" ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId))) {
        throw new HttpsError("invalid-argument",
            "Nieprawidłowy identyfikator zgłoszenia.");
      }

      let cameraName = null;
      if (cameraId !== null) {
        const camera = (await db.collection("users").doc(uid)
            .collection("cameras").doc(cameraId).get()).data();
        if (!camera) {
          throw new HttpsError("not-found", "Nie znaleziono kamery.");
        }
        cameraName = camera.name || "Kamera";
      }

      const {currentUser, nearbyUsers} = await getNearbyContext(uid, {
        useRecipientRadius: data.useRecipientRadius === true &&
            token?.email_verified === true,
      });
      const reporterName = currentUser.firstName || "Użytkownik";
      const nowMillis = Date.now();
      const incidents = db.collection("incidents");
      const document = requestId === null ? incidents.doc() : incidents.doc(
          createHash("sha256").update(JSON.stringify([uid, requestId]))
              .digest("hex"),
      );
      const draft = {
        reporterId: uid,
        reporterName,
        cameraId,
        cameraName,
        title,
        description: description || null,
        createdAt: Timestamp.fromMillis(nowMillis),
        expiresAt: Timestamp.fromMillis(nowMillis + 60 * 60 * 1000),
        status: "active",
        hasRecording: false,
        recordingDurationSeconds: null,
        participantIds: [uid, ...nearbyUsers.map((user) => user.id)],
      };

      const {incident, created} = await db.runTransaction(async (tx) => {
        if (requestId !== null) {
          const previous = (await tx.get(document)).data();
          if (previous) {
            if (previous.reporterId !== uid || previous.cameraId !== cameraId ||
                previous.title !== title ||
                previous.description !== draft.description) {
              throw new HttpsError("already-exists",
                  "Zgłoszenie zostało już wysłane. Sprawdź listę zgłoszeń.");
            }
            return {incident: previous, created: false};
          }
        }
        tx.create(document, draft);
        return {incident: draft, created: true};
      });

      if (created) {
        try {
          await sendIncidentNotifications({
            reporterId: uid,
            reporterName,
            incidentId: document.id,
            title,
            nearbyUsers,
          });
        } catch (error) {
          console.error("PUSH: nie udało się wysłać powiadomień o zgłoszeniu",
              error);
        }
      }

      return {
        id: document.id,
        reporterId: uid,
        reporterName: incident.reporterName,
        cameraId: incident.cameraId,
        cameraName: incident.cameraName,
        title: incident.title,
        description: incident.description,
        createdAtMillis: incident.createdAt.toMillis(),
        expiresAtMillis: incident.expiresAt.toMillis(),
        status: incident.status,
        participantIds: incident.participantIds,
        participantCount: incident.participantIds.length,
      };
    },
);
/**
 * Eskaluje CameraEvent do zgłoszenia społeczności.
 *
 * Tworzenie Incident i powiązanie eventu
 * odbywa się atomowo w jednej transakcji.
 */
exports.escalateCameraEvent = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const uid =
          request.auth.uid;

      const data =
          request.data || {};

      const eventId =
          typeof data.eventId ===
          "string" ?
            data.eventId.trim() :
            "";

      const title =
          typeof data.title ===
          "string" ?
            data.title.trim() :
            "";

      const description =
          typeof data.description ===
          "string" ?
            data.description.trim() :
            "";

      if (!eventId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora wykrycia.",
        );
      }

      if (!allowedIncidentTypes
          .has(title)) {
        throw new HttpsError(
            "invalid-argument",
            "Nieprawidłowy rodzaj zgłoszenia.",
        );
      }

      if (description.length > 500) {
        throw new HttpsError(
            "invalid-argument",
            "Opis może mieć maksymalnie 500 znaków.",
        );
      }

      const eventReference =
          db.collection("cameraEvents")
              .doc(eventId);

      const initialEventSnapshot =
          await eventReference.get();

      if (!initialEventSnapshot.exists) {
        throw new HttpsError(
            "not-found",
            "Nie znaleziono wykrycia.",
        );
      }

      const initialEvent =
          initialEventSnapshot.data();

      if (initialEvent.ownerId !== uid) {
        throw new HttpsError(
            "permission-denied",
            "To wykrycie nie należy do Ciebie.",
        );
      }

      if (initialEvent.status ===
          "dismissed") {
        throw new HttpsError(
            "failed-precondition",
            "To wykrycie zostało już " +
            "oznaczone jako niegroźne.",
        );
      }

      const existingIncidentId =
          typeof initialEvent.incidentId ===
                  "string" &&
              initialEvent.incidentId.trim() ?
            initialEvent.incidentId.trim() :
            "";

      if (initialEvent.status ===
              "escalated" &&
          existingIncidentId) {
        return {
          id: existingIncidentId,
          eventId,
          alreadyEscalated: true,
        };
      }

      const cameraId =
          typeof initialEvent.cameraId ===
                  "string" ?
            initialEvent.cameraId.trim() :
            "";

      if (!cameraId) {
        throw new HttpsError(
            "failed-precondition",
            "Wykrycie nie ma " +
            "przypisanej kamery.",
        );
      }

      // Updated clients disclose automatic sharing before sending the report.
      // Keep older clients' explicit choice and existing grants intact.
      const shareEventMedia = data.shareEventMedia === true;
      if (shareEventMedia && request.auth.token?.email_verified !== true) {
        throw new HttpsError("permission-denied", "Potwierdź adres e-mail.");
      }
      const generation = !shareEventMedia && data.attachClip === true ?
        await prepareGrant(request, initialEvent, eventId,
            getStorage().bucket(), HttpsError) : null;

      const nearbyContext = await getNearbyContext(uid, {
        useRecipientRadius: data.useRecipientRadius === true &&
            request.auth.token?.email_verified === true,
      });

      const currentUser =
          nearbyContext.currentUser;

      const nearbyUsers =
          nearbyContext.nearbyUsers;

      const reporterName =
          currentUser.firstName ||
          "Użytkownik";

      const participantIds = [
        uid,
        ...nearbyUsers.map(
            (user) => user.id,
        ),
      ];

      const nowMillis =
          Date.now();

      const expiresAtMillis =
          nowMillis +
          60 * 60 * 1000;

      const nowTimestamp =
          Timestamp.fromMillis(
              nowMillis,
          );

      const expiresAtTimestamp =
          Timestamp.fromMillis(
              expiresAtMillis,
          );

      const cameraReference =
          db.collection("users")
              .doc(uid)
              .collection("cameras")
              .doc(cameraId);

      const incidentReference =
          db.collection("incidents")
              .doc();

      const result =
          await db.runTransaction(
              async (transaction) => {
                const eventSnapshot =
                    await transaction.get(
                        eventReference,
                    );

                if (!eventSnapshot.exists) {
                  throw new HttpsError(
                      "not-found",
                      "Nie znaleziono wykrycia.",
                  );
                }

                const event =
                    eventSnapshot.data();

                if (event.ownerId !== uid) {
                  throw new HttpsError(
                      "permission-denied",
                      "To wykrycie nie " +
                      "należy do Ciebie.",
                  );
                }

                const status =
                    typeof event.status ===
                            "string" ?
                      event.status :
                      "new";

                const linkedIncidentId =
                    typeof event.incidentId ===
                            "string" &&
                        event.incidentId.trim() ?
                      event.incidentId.trim() :
                      "";

                if (status === "escalated" &&
                    linkedIncidentId) {
                  return {
                    incidentId:
                        linkedIncidentId,
                    created: false,
                    cameraName: null,
                  };
                }

                if (status === "dismissed") {
                  throw new HttpsError(
                      "failed-precondition",
                      "To wykrycie zostało już " +
                      "oznaczone jako niegroźne.",
                  );
                }

                if (status !== "new" &&
                    status !== "viewed") {
                  throw new HttpsError(
                      "failed-precondition",
                      "Tego wykrycia nie można " +
                      "już zgłosić.",
                  );
                }

                if (event.cameraId !==
                    cameraId) {
                  throw new HttpsError(
                      "failed-precondition",
                      "Kamera wykrycia " +
                      "uległa zmianie.",
                  );
                }

                const cameraSnapshot =
                    await transaction.get(
                        cameraReference,
                    );

                if (!cameraSnapshot.exists) {
                  throw new HttpsError(
                      "not-found",
                      "Nie znaleziono kamery.",
                  );
                }

                const camera =
                    cameraSnapshot.data();

                const cameraName =
                    typeof camera.name ===
                            "string" &&
                        camera.name.trim() ?
                      camera.name.trim() :
                      "Kamera";

                if (generation) {
                  checkSource(event, uid, eventId, cameraId, HttpsError);
                }
                transaction.set(
                    incidentReference,
                    {
                      reporterId: uid,
                      reporterName,
                      cameraId,
                      cameraName,
                      cameraEventId:
                          eventId,
                      title,
                      description:
                          description.length > 0 ?
                            description :
                            null,
                      createdAt:
                          nowTimestamp,
                      expiresAt:
                          expiresAtTimestamp,
                      status: "active",
                      ...(shareEventMedia ? {
                        eventMediaShared: true,
                        ...eventMediaFields(event, eventId),
                      } : {
                        hasRecording: Boolean(generation),
                        eventClipShared: Boolean(generation),
                        ...(generation ?
                          {eventClipGeneration: generation} : {}),
                        recordingDurationSeconds: generation &&
                            Number.isFinite(event.clipDurationMillis) ?
                          Math.round(event.clipDurationMillis / 1000) : null,
                      }),
                      participantIds,
                    },
                );

                transaction.update(
                    eventReference,
                    {
                      status: "escalated",
                      incidentId:
                          incidentReference.id,
                      updatedAt:
                          nowTimestamp,
                    },
                );

                return {
                  incidentId:
                      incidentReference.id,
                  created: true,
                  cameraName,
                };
              },
          );

      if (result.created) {
        try {
          await sendIncidentNotifications({
            reporterId: uid,
            reporterName,
            incidentId:
                result.incidentId,
            title,
            nearbyUsers,
          });
        } catch (error) {
          console.error(
              "PUSH: nie udało się wysłać " +
              "powiadomień o eskalacji eventu",
              error,
          );
        }
      }

      return {
        id: result.incidentId,
        eventId,
        cameraId,
        cameraName:
            result.cameraName,
        title,
        description:
            description.length > 0 ?
              description :
              null,
        createdAtMillis:
            nowMillis,
        expiresAtMillis,
        participantIds,
        participantCount:
            participantIds.length,
        alreadyEscalated:
            !result.created,
      };
    },
);

exports.sendIncidentMessage = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const uid =
          request.auth.uid;

      const data =
          request.data || {};

      const incidentId =
          typeof data.incidentId ===
          "string" ?
            data.incidentId.trim() :
            "";

      const text =
          typeof data.text ===
          "string" ?
            data.text.trim() :
            "";

      if (!incidentId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora zgłoszenia.",
        );
      }

      if (!text) {
        throw new HttpsError(
            "invalid-argument",
            "Wiadomość nie może być pusta.",
        );
      }

      if (text.length > 500) {
        throw new HttpsError(
            "invalid-argument",
            "Wiadomość może mieć maksymalnie 500 znaków.",
        );
      }

      const {messageId, firstName, recipients, createdAt} =
          await db.runTransaction(async (transaction) => {
            const {reference, incident, participantIds} =
                await getIncidentForParticipant(incidentId, uid, transaction);
            if (!isIncidentActive(incident)) {
              throw new HttpsError("failed-precondition",
                  "Zgłoszenie nie jest już aktywne.");
            }

            const profileRef = db.collection("communityProfiles").doc(uid);
            const profile = (await transaction.get(profileRef)).data();
            if (!profile) {
              throw new HttpsError("not-found",
                  "Nie znaleziono profilu użytkownika.");
            }

            const firstName = typeof profile.firstName === "string" ?
              profile.firstName.trim() || "Użytkownik" : "Użytkownik";
            const message = reference.collection("messages").doc();
            const createdAt = Timestamp.now();
            transaction.create(message, {userId: uid, firstName, text,
              createdAt});
            return {messageId: message.id, firstName, createdAt,
              recipients: participantIds.filter((id) => id !== uid)};
          });

      const pushBody =
          text.length > 120 ?
            `${text.slice(0, 117)}...` :
            text;

      try {
        await sendNotificationToUsers({
          userIds: recipients,
          title:
              `${firstName} napisał na czacie`,
          body: pushBody,
          data: {
            type:
                "incident_chat",
            incidentId,
            messageId,
            senderId: uid,
          },
        });
      } catch (error) {
        console.error(
            "PUSH: nie udało się wysłać " +
            "powiadomienia o wiadomości",
            error,
        );
      }

      return {
        id: messageId,
        createdAtMillis: createdAt.toMillis(),
      };
    },
);

exports.setIncidentResponse = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const uid =
          request.auth.uid;

      const data =
          request.data || {};

      const incidentId =
          typeof data.incidentId ===
          "string" ?
            data.incidentId.trim() :
            "";

      const status =
          typeof data.status ===
          "string" ?
            data.status.trim() :
            "";

      if (!incidentId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora zgłoszenia.",
        );
      }

      if (!allowedResponseStatuses
          .has(status)) {
        throw new HttpsError(
            "invalid-argument",
            "Nieprawidłowy status reakcji.",
        );
      }

      const {firstName, previousStatus, reporterId} =
          await db.runTransaction(async (transaction) => {
            const {reference, incident} =
                await getIncidentForParticipant(incidentId, uid, transaction);
            if (incident.reporterId === uid) {
              throw new HttpsError("failed-precondition",
                  "Zgłaszający nie ustawia reakcji na własne zgłoszenie.");
            }
            if (!isIncidentActive(incident)) {
              throw new HttpsError("failed-precondition",
                  "Zgłoszenie nie jest już aktywne.");
            }

            const profileRef = db.collection("communityProfiles").doc(uid);
            const profile = (await transaction.get(profileRef)).data();
            if (!profile) {
              throw new HttpsError("not-found",
                  "Nie znaleziono profilu użytkownika.");
            }

            const response = reference.collection("responses").doc(uid);
            const previous = (await transaction.get(response)).data();
            const firstName = typeof profile.firstName === "string" ?
              profile.firstName.trim() || "Użytkownik" : "Użytkownik";
            transaction.set(response, {userId: uid, firstName, status,
              updatedAt: Timestamp.now()});
            return {firstName, previousStatus: previous?.status,
              reporterId: incident.reporterId};
          });

      const statusLabels = {
        watching:
            "Obserwuje sytuację",
        going:
            "Idzie sprawdzić",
        onSite:
            "Jest na miejscu",
      };

      if (previousStatus !== status && reporterId) {
        try {
          await sendNotificationToUsers({
            userIds: [
              reporterId,
            ],
            title:
                `${firstName} reaguje na Twoje zgłoszenie`,
            body:
                statusLabels[status],
            data: {
              type:
                  "incident_response",
              incidentId,
              responderId: uid,
              responseStatus:
                  status,
            },
          });
        } catch (error) {
          console.error(
              "PUSH: nie udało się wysłać " +
              "powiadomienia o reakcji",
              error,
          );
        }
      }

      return {
        status,
      };
    },
);

exports.getIncidentContact = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const uid =
          request.auth.uid;

      const data =
          request.data || {};

      const incidentId =
          typeof data.incidentId ===
          "string" ?
            data.incidentId.trim() :
            "";

      if (!incidentId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora zgłoszenia.",
        );
      }

      const result =
          await getIncidentForParticipant(
              incidentId,
              uid,
          );

      const incident =
          result.incident;

      if (!isIncidentActive(
          incident,
      )) {
        throw new HttpsError(
            "failed-precondition",
            "Zgłoszenie wygasło.",
        );
      }

      const reporterId =
          incident.reporterId;

      if (!reporterId) {
        throw new HttpsError(
            "not-found",
            "Brak danych zgłaszającego.",
        );
      }

      const reporterSnapshot =
          await db
              .collection("users")
              .doc(reporterId)
              .get();

      if (!reporterSnapshot.exists) {
        throw new HttpsError(
            "not-found",
            "Nie znaleziono profilu zgłaszającego.",
        );
      }

      const reporter =
          reporterSnapshot.data();

      const phoneNumber =
          typeof reporter.phoneNumber ===
          "string" ?
            reporter.phoneNumber.trim() :
            "";

      if (!phoneNumber) {
        throw new HttpsError(
            "failed-precondition",
            "Zgłaszający nie ma zapisanego numeru telefonu.",
        );
      }

      return {
        reporterName:
            incident.reporterName ||
            reporter.firstName ||
            "Użytkownik",
        phoneNumber,
      };
    },
);

/**
 * Normalizuje typ zdarzenia kamery.
 *
 * @param {*} value Surowa wartość.
 * @return {string} Typ zdarzenia.
 */
function normalizeCameraEventType(value) {
  if (typeof value !== "string") {
    throw new HttpsError(
        "invalid-argument",
        "Brak typu wykrycia.",
    );
  }

  const type =
      value.trim().toLowerCase();

  if (!allowedCameraEventTypes.has(type)) {
    throw new HttpsError(
        "invalid-argument",
        "Nieprawidłowy typ wykrycia.",
    );
  }

  return type;
}

/**
 * Normalizuje nazwę źródła zdarzenia.
 *
 * @param {*} value Surowe źródło.
 * @return {string} Źródło.
 */
function normalizeCameraEventSource(value) {
  if (typeof value !== "string") {
    return "unknown";
  }

  const source =
      value.trim().toLowerCase();

  if (!source) {
    return "unknown";
  }

  return source.substring(0, 40);
}

/**
 * Normalizuje confidence 0.0 - 1.0.
 *
 * @param {*} value Surowa wartość.
 * @return {number|null} Confidence.
 */
function normalizeConfidence(value) {
  if (typeof value !== "number" ||
      !Number.isFinite(value)) {
    return null;
  }

  return Math.min(
      1,
      Math.max(
          0,
          value,
      ),
  );
}

/**
 * Normalizuje opcjonalny URL.
 *
 * @param {*} value Surowa wartość.
 * @return {string|null} URL.
 */
function normalizeOptionalUrl(value) {
  if (typeof value !== "string") {
    return null;
  }

  const url = value.trim();

  if (!url) {
    return null;
  }

  return url.substring(0, 2048);
}

/**
 * Pobiera bezpieczny czas zdarzenia.
 *
 * Jeśli zegar kamery jest mocno
 * rozjechany, używamy czasu serwera.
 *
 * @param {*} value Czas z urządzenia.
 * @param {number} nowMillis Czas serwera.
 * @return {number} Timestamp millis.
 */
function normalizeOccurredAt(
    value,
    nowMillis,
) {
  let millis = null;

  if (typeof value === "number" &&
      Number.isFinite(value)) {
    millis = value;
  }

  if (typeof value === "string") {
    const parsed =
        Date.parse(value);

    if (!Number.isNaN(parsed)) {
      millis = parsed;
    }
  }

  if (millis === null) {
    return nowMillis;
  }

  const maxClockDifferenceMs =
      10 * 60 * 1000;

  if (Math.abs(
      millis - nowMillis,
  ) > maxClockDifferenceMs) {
    return nowMillis;
  }

  return millis;
}

/**
 * Czy ten typ bierze udział
 * w agregowaniu detekcji.
 *
 * Offline/online będą później miały
 * osobny mechanizm stabilizacji.
 *
 * @param {string} type Typ.
 * @return {boolean} Wynik.
 */
function isDetectionCameraEvent(type) {
  return getCameraEventAggregationGroup(type) !== null;
}

/**
 * Zwraca grupę agregacji zdarzenia.
 *
 * Ruch, osoba i pojazd opisują tę samą aktywność obrazu. Dźwięk
 * i sabotaż zachowują osobne osie czasu, żeby nie znikały
 * w zdarzeniu wizualnym.
 *
 * @param {string} type Typ zdarzenia.
 * @return {string|null} Grupa albo null.
 */
function getCameraEventAggregationGroup(type) {
  return cameraEventAggregationGroups[type] || null;
}

/**
 * Zwraca pola stanu przypisane do grupy zdarzenia.
 *
 * Grupa wizualna używa dotychczasowych nazw, dzięki czemu aktualizacja nie
 * zrywa aktywnego zdarzenia utworzonego przez starszą wersję backendu.
 *
 * @param {string} type Typ zdarzenia.
 * @return {Object|null} Nazwy pól albo null.
 */
function getCameraEventStateFields(type) {
  const group = getCameraEventAggregationGroup(type);
  return group === null ? null : cameraEventStateFields[group];
}

/**
 * Sprawdza, czy dwa czasy należą jeszcze do jednego zdarzenia.
 *
 * Oprócz krótkiej przerwy ograniczamy cały zakres zdarzenia. Dzięki temu
 * ciągła aktywność co pewien czas tworzy nowy zapis, zdjęcie i nagranie.
 *
 * @param {Object} input Czasy agregacji w milisekundach.
 * @return {boolean} Czy można scalać.
 */
function canMergeCameraEventTimeline({
  nowMillis,
  lastReceivedMillis,
  occurredAtMillis,
  activeOccurredAtMillis,
  activeLastOccurredAtMillis,
}) {
  const values = [
    nowMillis,
    lastReceivedMillis,
    occurredAtMillis,
    activeOccurredAtMillis,
    activeLastOccurredAtMillis,
  ];

  if (values.some((value) => !Number.isFinite(value))) {
    return false;
  }

  const receivedGap =
      Math.abs(nowMillis - lastReceivedMillis);
  const occurrenceGap =
      Math.abs(occurredAtMillis - activeLastOccurredAtMillis);
  const firstOccurrence =
      Math.min(occurredAtMillis, activeOccurredAtMillis);
  const lastOccurrence =
      Math.max(occurredAtMillis, activeLastOccurredAtMillis);

  return receivedGap <= cameraEventMergeWindowMs &&
      occurrenceGap <= cameraEventMergeWindowMs &&
      lastOccurrence - firstOccurrence <= cameraEventMaximumDurationMs;
}

/**
 * Wybiera ważniejszy typ w obrębie
 * jednego zagregowanego wykrycia.
 *
 * @param {string} currentType Stary typ.
 * @param {string} newType Nowy typ.
 * @return {string} Wybrany typ.
 */
function selectCameraEventType(
    currentType,
    newType,
) {
  const currentPriority =
      cameraEventPriority[currentType] || 0;

  const newPriority =
      cameraEventPriority[newType] || 0;

  if (newPriority > currentPriority) {
    return newType;
  }

  return currentType;
}

/**
 * Łączy confidence.
 *
 * Zachowujemy najwyższą pewność
 * wykrytą w obrębie eventu.
 *
 * @param {*} currentValue Stara wartość.
 * @param {*} newValue Nowa wartość.
 * @return {number|null} Wynik.
 */
function mergeConfidence(
    currentValue,
    newValue,
) {
  const current =
      normalizeConfidence(currentValue);

  const incoming =
      normalizeConfidence(newValue);

  if (current === null) {
    return incoming;
  }

  if (incoming === null) {
    return current;
  }

  return Math.max(
      current,
      incoming,
  );
}

/**
 * Główny silnik przyjmowania
 * zdarzeń z kamery.
 *
 * To jest funkcja wewnętrzna.
 * Później będą ją wywoływały:
 *
 * - ONVIF adapter
 * - webhook producenta
 * - SafeHood Hub
 * - fake camera
 *
 * @param {Object} input Dane zdarzenia.
 * @return {Promise<Object>} Wynik.
 */

/**
 * Wysyła powiadomienie o wykryciu
 * tylko do właściciela kamery.
 *
 * @param {string} ownerId UID właściciela.
 * @param {string} cameraId ID kamery.
 * @param {string} cameraName Nazwa kamery.
 * @param {string} eventId ID CameraEvent.
 * @param {string} eventType Typ zdarzenia.
 * @return {Promise<void>}
 */

/**
 * Sprawdza, czy dla danego typu
 * zdarzenia należy wysłać push.
 *
 * Brak ustawień oznacza zgodę,
 * żeby zachować zgodność ze
 * starszymi kamerami.
 *
 * @param {Object|undefined} settings Ustawienia kamery.
 * @param {string} eventType Typ zdarzenia.
 * @return {boolean}
 */
function isCameraEventNotificationEnabled(
    settings,
    eventType,
) {
  if (!settings ||
      typeof settings !== "object") {
    return true;
  }

  if (eventType === "motion" && typeof settings.motionAlert === "boolean") {
    return settings.motionAlert;
  }

  if (settings.enabled === false) {
    return false;
  }

  const settingKeyByType = {
    motion: "motion",
    person: "person",
    vehicle: "vehicle",
    sound: "sound",
  };

  const settingKey =
      settingKeyByType[eventType];

  if (!settingKey) {
    return true;
  }

  return settings[settingKey] !== false;
}

/**
 * Odczytuje dozwolony odstęp pomiędzy alertami jednej grupy.
 *
 * Brak pola oznacza dotychczasowe zachowanie bez dodatkowego cooldownu.
 * Nieprawidłowa wartość również nie może trwale zablokować alertów.
 *
 * @param {Object|undefined} settings Ustawienia kamery.
 * @return {number} Liczba sekund.
 */
function normalizeCameraNotificationCooldownSeconds(settings) {
  if (!settings || typeof settings !== "object") {
    return 0;
  }

  const value = settings.cooldownSeconds;
  return allowedCameraNotificationCooldownSeconds.has(value) ? value : 0;
}

/**
 * Decyduje, czy bieżące zdarzenie ma wysłać jeden alert.
 *
 * Nowe zdarzenia zawsze mają jawny stan wersji 1. Brak tego stanu w starszym
 * aktywnym zdarzeniu uznajemy za obsłużony, żeby wdrożenie nie wysłało
 * powtórnego powiadomienia. Stan z `sentAt: null` pozwala natomiast wysłać
 * alert później, gdy wyłączony ruch zostanie podniesiony do włączonej
 * osoby.
 *
 * @param {Object} input Dane decyzji.
 * @return {boolean} Czy należy wysłać alert.
 */
function shouldSendCameraEventNotification({
  settings,
  eventType,
  nowMillis,
  lastNotificationAt,
  notificationState,
  isNewEvent,
}) {
  const knownState =
      notificationState &&
      typeof notificationState === "object" &&
      notificationState.schemaVersion === 1;

  if (!isNewEvent && !knownState) {
    return false;
  }

  if (knownState && notificationState.sentAt !== null) {
    return false;
  }

  if (!isCameraEventNotificationEnabled(settings, eventType)) {
    return false;
  }

  const cooldownMillis =
      normalizeCameraNotificationCooldownSeconds(settings) * 1000;

  if (cooldownMillis === 0) {
    return true;
  }

  const lastNotificationMillis =
      lastNotificationAt &&
      typeof lastNotificationAt.toMillis === "function" ?
        lastNotificationAt.toMillis() :
        null;

  if (!Number.isFinite(lastNotificationMillis)) {
    return true;
  }

  return nowMillis - lastNotificationMillis >= cooldownMillis;
}
/**
 * Wysyła powiadomienie o wykryciu
 * tylko do właściciela kamery.
 *
 * @param {string} ownerId UID właściciela.
 * @param {string} cameraId ID kamery.
 * @param {string} cameraName Nazwa kamery.
 * @param {string} eventId ID zdarzenia.
 * @param {string} eventType Typ zdarzenia.
 * @return {Promise<void>}
 */
/**
 * Zwraca tytuł powiadomienia
 * odpowiedni dla typu zdarzenia.
 *
 * @param {string} eventType Typ zdarzenia.
 * @return {string}
 */
function getCameraEventNotificationTitle(
    eventType,
) {
  switch (eventType) {
    case "person":
      return "Wykryto osobę";

    case "motion":
      return "Wykryto ruch";

    case "vehicle":
      return "Wykryto pojazd";

    case "sound":
      return "Wykryto dźwięk";

    default:
      return "Wykryto aktywność";
  }
}
/**
 * Wysyła powiadomienie o wykryciu
 * tylko do właściciela kamery.
 *
 * @param {string} ownerId UID właściciela.
 * @param {string} cameraId ID kamery.
 * @param {string} cameraName Nazwa kamery.
 * @param {string} eventId ID zdarzenia.
 * @param {string} eventType Typ zdarzenia.
 * @param {string=} skipDeviceId Telefon, który pokaże powiadomienie lokalnie.
 * @return {Promise<void>}
 */
async function sendCameraEventNotification({
  ownerId,
  cameraId,
  cameraName,
  eventId,
  eventType,
  skipDeviceId,
}) {
  const cameraDocument =
      await db
          .collection("users")
          .doc(ownerId)
          .collection("cameras")
          .doc(cameraId)
          .get();

  const cameraData =
      cameraDocument.data() || {};

  const notificationSettings =
      cameraData.notificationSettings;
  const notificationTitle =
    getCameraEventNotificationTitle(
        eventType,
    );
  if (!isCameraEventNotificationEnabled(
      notificationSettings,
      eventType,
  )) {
    console.log(
        "CAMERA PUSH: wyłączone dla typu",
        eventType,
    );

    return;
  }
  const devicesSnapshot =
      await db
          .collection("users")
          .doc(ownerId)
          .collection("devices")
          .where(
              "notificationsAllowed",
              "==",
              true,
          )
          .get();

  const messages = [];

  for (const deviceDocument of
    devicesSnapshot.docs) {
    if (deviceDocument.id === skipDeviceId) continue;
    const device =
        deviceDocument.data();

    const fcmToken =
        typeof device.fcmToken ===
        "string" ?
          device.fcmToken.trim() :
          "";

    if (!fcmToken) {
      continue;
    }

    messages.push({
      notification: {
        title: notificationTitle,
        body:
            `${cameraName} • ` +
            "sprawdź, co się dzieje",
      },

      data: {
        type: "camera_event",
        eventId,
        cameraId,
        cameraEventType: eventType,
      },

      android: {
        priority: "high",

        notification: {
          tag:
              `camera_event_${eventId}`,
        },
      },

      token: fcmToken,
    });
  }

  if (messages.length === 0) {
    console.log(
        "CAMERA PUSH: " +
        "brak urządzeń właściciela",
    );

    return;
  }

  for (let index = 0;
    index < messages.length;
    index += 500) {
    const batch =
        messages.slice(
            index,
            index + 500,
        );

    const result =
        await getMessaging()
            .sendEach(batch);

    console.log(
        "CAMERA PUSH: wysłano =",
        result.successCount,
    );

    console.log(
        "CAMERA PUSH: błędy =",
        result.failureCount,
    );

    result.responses.forEach(
        (item, responseIndex) => {
          if (item.success) {
            return;
          }

          console.error(
              "CAMERA PUSH ERROR:",
              batch[responseIndex]
                  .token,
              item.error,
          );
        },
    );
  }
}
/**
 * Waliduje stały identyfikator wysyłki Bridge.
 * @param {*} value Identyfikator UUID.
 * @return {string} Poprawny identyfikator.
 */
function normalizeBridgeExternalEventId(value) {
  const id = typeof value === "string" ? value.trim().toLowerCase() : "";
  const pattern = new RegExp(
      "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-" +
      "[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
  );
  if (!pattern.test(id)) {
    throw new HttpsError("invalid-argument", "Nieprawidłowy externalEventId.");
  }
  return id;
}

/**
 * Przyjmuje i agreguje zdarzenie wraz z potwierdzeniem Bridge.
 * @param {Object} input Dane zdarzenia.
 * @return {Promise<Object>} Wynik przetwarzania.
 */
async function ingestCameraEventInternal(
    input,
) {
  const ownerId =
      typeof input.ownerId === "string" ?
        input.ownerId.trim() :
        "";

  const cameraId =
      typeof input.cameraId === "string" ?
        input.cameraId.trim() :
        "";

  if (!ownerId) {
    throw new HttpsError(
        "invalid-argument",
        "Brak ownerId.",
    );
  }

  if (!cameraId) {
    throw new HttpsError(
        "invalid-argument",
        "Brak cameraId.",
    );
  }

  const type =
      normalizeCameraEventType(
          input.type,
      );

  const source =
      normalizeCameraEventSource(
          input.source,
      );
  if (source === "xm-cloud" && input.fromXmCloud !== true) {
    throw new HttpsError("permission-denied", "Nieprawidłowe źródło alarmu.");
  }

  const phoneMotion = source === "phone-motion";
  if (phoneMotion && (input.phoneMotion !== true || type !== "motion")) {
    throw new HttpsError(
        "invalid-argument", "Nieprawidłowe wykrycie ruchu z telefonu.");
  }
  const bridgeMotion = source === "bridge-motion";
  if (bridgeMotion && (input.fromBridge !== true || type !== "motion")) {
    throw new HttpsError(
        "invalid-argument", "Nieprawidłowe wykrycie ruchu z Bridge.",
    );
  }

  const confidence =
      normalizeConfidence(
          input.confidence,
      );

  const snapshotUrl =
      normalizeOptionalUrl(
          input.snapshotUrl,
      );

  const clipUrl =
      normalizeOptionalUrl(
          input.clipUrl,
      );

  const nowMillis =
      Date.now();

  let occurredAtMillis =
      normalizeOccurredAt(
          input.occurredAt,
          nowMillis,
      );
  if (input.bridgeReceipt &&
      (input.fromBridge === true || source === "local-ai")) {
    const originalTime = typeof input.occurredAt === "string" ?
      Date.parse(input.occurredAt) : NaN;
    if (Number.isFinite(originalTime) && originalTime > 0 &&
      originalTime <= nowMillis + 10 * 60 * 1000) {
      occurredAtMillis = originalTime;
    }
  }

  if (input.aiMetadata != null &&
      (!input.bridgeReceipt || source !== "local-ai")) {
    throw new HttpsError(
        "invalid-argument",
        "Metadane AI wymagają uwierzytelnionego Bridge.",
    );
  }

  let aiMetadata = null;
  if (input.bridgeReceipt && source === "local-ai") {
    try {
      aiMetadata = normalizeBridgeAiMetadata(
          input.aiMetadata,
          {
            type,
            occurredAtMillis,
          },
      );
    } catch (_) {
      throw new HttpsError(
          "invalid-argument",
          "Nieprawidłowe metadane AI.",
      );
    }
  }

  const cameraRef =
      db.collection("users")
          .doc(ownerId)
          .collection("cameras")
          .doc(cameraId);

  const eventsCollection =
      db.collection("cameraEvents");

  const canMerge =
      isDetectionCameraEvent(type);

  const aggregationGroup =
      getCameraEventAggregationGroup(type);

  const aggregationStateFields =
      getCameraEventStateFields(type);

  const activeEventIdStateField =
      aggregationStateFields === null ?
        null :
        aggregationStateFields.activeEventId;

  const lastReceivedAtStateField =
      aggregationStateFields === null ?
        null :
        aggregationStateFields.lastReceivedAt;

  const lastNotificationAtStateField =
      aggregationStateFields === null ?
        null :
        aggregationStateFields.lastNotificationAt;

  const stateId =
      `${ownerId}_${cameraId}_detection`;

  const stateRef =
      db.collection("cameraEventStates")
          .doc(stateId);

  const receipt = input.bridgeReceipt;
  const externalEventId = receipt ?
    normalizeBridgeExternalEventId(receipt.externalEventId) : null;
  const receiptId = receipt ? createHash("sha256")
      .update(JSON.stringify([
        ownerId, receipt.bridgeId, cameraId, externalEventId,
      ])).digest("hex") : null;
  const receiptRef = receipt ?
    db.collection("bridgeCameraEventReceipts").doc(receiptId) : null;
  const payloadParts = [
    type, source, confidence, snapshotUrl, clipUrl, input.occurredAt,
  ];
  const legacyPayloadHash = receipt ? createHash("sha256")
      .update(JSON.stringify(payloadParts)).digest("hex") : null;
  if (aiMetadata !== null) {
    payloadParts.push(aiMetadata);
  }
  const payloadHash = receipt ? createHash("sha256")
      .update(JSON.stringify(payloadParts)).digest("hex") : null;

  const result =
    await db.runTransaction(
        async (transaction) => {
          const cameraSnapshot =
            await transaction.get(
                cameraRef,
            );

          if (!cameraSnapshot.exists) {
            throw new HttpsError(
                "not-found",
                "Nie znaleziono kamery.",
            );
          }

          const cameraData =
            cameraSnapshot.data();
          if (
            cameraData.deletionPending ===
            true
          ) {
            throw new HttpsError(
                "failed-precondition",
                "Kamera jest usuwana.",
            );
          }
          if (phoneMotion && (
            cameraData.liveMotionEnabled !== true ||
            !["onvif", "rtsp", "mjpeg"].includes(cameraData.connectionType)
          )) {
            throw new HttpsError(
                "failed-precondition",
                "Wykrywanie ruchu podczas podglądu jest wyłączone.",
            );
          }
          if (input.fromXmCloud === true) {
            const route = (await transaction.get(db.collection("xmAlarmRoutes")
                .doc(input.xmRouteId))).data();
            if (source !== "xm-cloud" || !route || route.state !== "active" ||
                route.ownerId !== ownerId ||
                cameraData.xmAlarmRouteId !== input.xmRouteId ||
                cameraData.xmSerialNumber !== input.xmSerial ||
                (cameraData.motionDetectionEnabled !== true &&
                  cameraData.liveMotionEnabled !== true)) {
              throw new HttpsError("failed-precondition",
                  "Monitoring kamery jest nieaktywny.");
            }
          }
          if (bridgeMotion && (
            !bridgeMotionEnabled(cameraData) ||
            !hasBridgeInput(cameraData) ||
            cameraData.bridgeId !== input.bridgeId
          )) {
            throw new HttpsError(
                "failed-precondition", "Wykrywanie ruchu jest wyłączone.",
            );
          }
          if (input.fromCameraApp && source === "onvif" && type === "motion" &&
              cameraData.motionDetectionEnabled === false) {
            throw new HttpsError(
                "failed-precondition", "Wykrywanie ruchu jest wyłączone.",
            );
          }
          const cameraName =
            typeof cameraData.name ===
                "string" &&
            cameraData.name.trim() ?
            cameraData.name.trim() :
            "Kamera";

          if (receiptRef) {
            const saved = await transaction.get(receiptRef);
            if (saved.exists) {
              const data = saved.data();
              const legacyMetadataRetry = aiMetadata !== null &&
                data.payloadHash === legacyPayloadHash;
              if (data.payloadHash !== payloadHash && !legacyMetadataRetry) {
                throw new HttpsError(
                    "invalid-argument", "externalEventId ma inne dane.",
                );
              }
              if (!data.result || !data.result.eventId ||
                typeof data.result.eventId !== "string" ||
                !Number.isInteger(data.result.occurrenceCount) ||
                data.result.occurrenceCount < 1 ||
                data.ownerId !== ownerId || data.cameraId !== cameraId ||
                data.bridgeId !== receipt.bridgeId) {
                throw new HttpsError("internal", "Uszkodzone potwierdzenie.");
              }
              const original = await transaction.get(
                  eventsCollection.doc(data.result.eventId),
              );
              const originalData = original.exists ? original.data() : {};
              return {
                ...data.result,
                duplicate: true,
                externalEventId,
                snapshotRequired: original.exists &&
                  (source === "local-ai" || input.fromBridge === true) &&
                  !(typeof originalData.snapshotPath === "string" &&
                    originalData.snapshotPath.trim()),
              };
            }
          }

          const complete = (eventResult) => {
            if (!receiptRef) {
              return {
                ...eventResult,
                showLocalMotionAlert: phoneMotion &&
                  cameraData.connectionType === "mjpeg" &&
                  input.localMotionAlert === true &&
                  eventResult.notificationRequired,
              };
            }
            transaction.set(receiptRef, {
              ownerId, cameraId, bridgeId: receipt.bridgeId,
              externalEventId, payloadHash, result: eventResult,
              source, detectionType: type,
              occurredAt: typeof input.occurredAt === "string" ?
                input.occurredAt : null,
              createdAt: Timestamp.fromMillis(nowMillis),
            });
            return {...eventResult, externalEventId, duplicate: false};
          };

          let stateSnapshot = null;
          let activeEventSnapshot = null;

          if (canMerge) {
            stateSnapshot =
              await transaction.get(
                  stateRef,
              );

            if (stateSnapshot.exists) {
              const state =
                stateSnapshot.data();

              const activeEventId =
                typeof state[activeEventIdStateField] === "string" ?
                  state[activeEventIdStateField] :
                  "";

              if (activeEventId) {
                activeEventSnapshot =
                  await transaction.get(
                      eventsCollection
                          .doc(activeEventId),
                  );
              }
            }
          }

          const nowTimestamp =
            Timestamp.fromMillis(
                nowMillis,
            );

          const occurredAtTimestamp =
            Timestamp.fromMillis(
                occurredAtMillis,
            );

          let lastNotificationAt = null;

          if (canMerge &&
              stateSnapshot !== null &&
              stateSnapshot.exists) {
            lastNotificationAt =
              stateSnapshot.data()[lastNotificationAtStateField] || null;
          }

          if (canMerge &&
            stateSnapshot !== null &&
            stateSnapshot.exists &&
            activeEventSnapshot !== null &&
            activeEventSnapshot.exists) {
            const state =
              stateSnapshot.data();

            const lastReceivedAt =
              state[lastReceivedAtStateField];

            const lastReceivedMillis =
              lastReceivedAt instanceof
              Timestamp ?
                lastReceivedAt.toMillis() :
                0;

            const activeEvent =
              activeEventSnapshot.data();
            const previousTime = activeEvent.lastOccurredAt;

            const activeOccurredAtMillis =
              activeEvent.occurredAt instanceof Timestamp ?
                activeEvent.occurredAt.toMillis() :
                previousTime instanceof Timestamp ?
                  previousTime.toMillis() :
                  !receipt ?
                    lastReceivedMillis :
                    NaN;

            const activeLastOccurredAtMillis =
              previousTime instanceof Timestamp ?
                previousTime.toMillis() :
                activeOccurredAtMillis;

            const sameAggregationGroup =
              getCameraEventAggregationGroup(
                  activeEvent.type,
              ) === aggregationGroup;

            const withinTimeline =
              canMergeCameraEventTimeline({
                nowMillis,
                lastReceivedMillis,
                occurredAtMillis,
                activeOccurredAtMillis,
                activeLastOccurredAtMillis,
              });

            const currentStatus =
              typeof activeEvent.status ===
              "string" ?
                activeEvent.status :
                "new";

            const canUpdateEvent =
              currentStatus === "new" ||
              currentStatus === "viewed";

            if (sameAggregationGroup && withinTimeline &&
              canUpdateEvent) {
              const currentType =
                typeof activeEvent.type ===
                "string" ?
                  activeEvent.type :
                  "motion";

              const mergedType =
                selectCameraEventType(
                    currentType,
                    type,
                );

              const notificationRequired =
                shouldSendCameraEventNotification({
                  settings: cameraData.notificationSettings,
                  eventType: type,
                  nowMillis,
                  lastNotificationAt,
                  notificationState:
                    activeEvent.notificationState,
                  isNewEvent: false,
                });

              const currentCount =
                typeof activeEvent
                    .occurrenceCount ===
                "number" ?
                  activeEvent
                      .occurrenceCount :
                  1;

              const eventRef =
                activeEventSnapshot.ref;

              const updatedEventData = {
                type: mergedType,
                occurredAt: activeEvent.occurredAt instanceof Timestamp ?
                  Timestamp.fromMillis(Math.min(occurredAtMillis,
                      activeEvent.occurredAt.toMillis())) :
                  occurredAtTimestamp,
                lastOccurredAt:
                  Timestamp.fromMillis(Math.max(occurredAtMillis,
                      activeLastOccurredAtMillis)),
                occurrenceCount:
                  currentCount + 1,
                source:
                  activeEvent.source ===
                  source ?
                    source :
                    "multiple",
                hasBridgeDetection:
                  activeEvent.hasBridgeDetection === true ||
                  input.fromBridge === true,
                hasLocalAiDetection:
                  activeEvent.hasLocalAiDetection === true ||
                  activeEvent.source === "local-ai" ||
                  source === "local-ai",
                confidence:
                  mergeConfidence(
                      activeEvent
                          .confidence,
                      confidence,
                  ),
                snapshotUrl:
                  snapshotUrl ||
                  activeEvent
                      .snapshotUrl ||
                  null,
                clipUrl:
                  clipUrl ||
                  activeEvent
                      .clipUrl ||
                  null,
                updatedAt:
                  nowTimestamp,
              };

              if (aiMetadata !== null) {
                updatedEventData.aiMetadata =
                  mergeCameraEventAiMetadata(
                      activeEvent.aiMetadata,
                      aiMetadata,
                      {
                        type,
                        confidence,
                        Timestamp,
                      },
                  );
              }

              if (phoneMotion) {
                updatedEventData.lastPhoneMotionAt = nowTimestamp;
                // A photo-only signal must not cancel an earlier recording.
                if (input.recordingStarted && !activeEvent.clipPath &&
                    !updatedEventData.clipUrl) {
                  updatedEventData.clipPendingUntil =
                    Timestamp.fromMillis(nowMillis + phoneClipWaitMillis);
                }
              }

              if (notificationRequired) {
                updatedEventData.notificationState = {
                  schemaVersion: 1,
                  sentAt: nowTimestamp,
                  type,
                };
              }

              transaction.update(
                  eventRef,
                  updatedEventData,
              );

              const updatedStateData = {
                [activeEventIdStateField]:
                  eventRef.id,
                [lastReceivedAtStateField]:
                  nowTimestamp,
              };

              if (notificationRequired) {
                updatedStateData[lastNotificationAtStateField] =
                  nowTimestamp;
              }

              transaction.set(
                  stateRef,
                  updatedStateData,
                  {
                    merge: true,
                  },
              );

              return complete({
                eventId: eventRef.id,
                merged: true,
                type: mergedType,
                occurrenceCount:
                    currentCount + 1,
                cameraName,
                notificationRequired,
                notificationType:
                  notificationRequired ? type : null,
                snapshotRequired:
                  (source === "local-ai" || input.fromBridge === true) &&
                  !(typeof activeEvent.snapshotPath === "string" &&
                    activeEvent.snapshotPath.trim()),
              });
            }
          }

          const eventRef =
            eventsCollection.doc();

          const eventAiMetadata = aiMetadata === null ? null :
            mergeCameraEventAiMetadata(
                null,
                aiMetadata,
                {
                  type,
                  confidence,
                  Timestamp,
                },
            );

          const notificationRequired =
            shouldSendCameraEventNotification({
              settings: cameraData.notificationSettings,
              eventType: type,
              nowMillis,
              lastNotificationAt,
              notificationState: null,
              isNewEvent: true,
            });

          const eventData = {
            cameraId,
            ownerId,
            type,
            status: "new",
            occurredAt:
              occurredAtTimestamp,
            lastOccurredAt:
              occurredAtTimestamp,
            occurrenceCount: 1,
            source,
            hasLocalAiDetection: source === "local-ai",
            hasBridgeDetection: input.fromBridge === true,
            confidence,
            snapshotUrl,
            clipUrl,
            notificationState: {
              schemaVersion: 1,
              sentAt:
                notificationRequired ?
                  nowTimestamp :
                  null,
              type:
                notificationRequired ?
                  type :
                  null,
            },
            ...(eventAiMetadata === null ? {} : {
              aiMetadata: eventAiMetadata,
            }),
            ...(phoneMotion ? {lastPhoneMotionAt: nowTimestamp} : {}),
            ...(phoneMotion && input.recordingStarted ? {
              clipPendingUntil: Timestamp.fromMillis(
                  nowMillis + phoneClipWaitMillis),
            } : {}),
            incidentId: null,
            createdAt:
              nowTimestamp,
            updatedAt:
              nowTimestamp,
          };

          transaction.set(
              eventRef,
              eventData,
          );

          if (canMerge) {
            const newStateData = {
              [activeEventIdStateField]:
                eventRef.id,
              [lastReceivedAtStateField]:
                nowTimestamp,
            };

            if (notificationRequired) {
              newStateData[lastNotificationAtStateField] =
                nowTimestamp;
            }

            transaction.set(
                stateRef,
                newStateData,
                {
                  merge: true,
                },
            );
          }

          return complete({
            eventId: eventRef.id,
            merged: false,
            type,
            occurrenceCount: 1,
            cameraName,
            notificationRequired,
            notificationType:
              notificationRequired ? type : null,
            snapshotRequired:
              source === "local-ai" || input.fromBridge === true,
          });
        },
    );
  if (phoneMotion && input.phoneSnapshot) {
    try {
      await savePhoneMotionSnapshot({
        bucket: getStorage().bucket(),
        eventRef: eventsCollection.doc(result.eventId),
        ownerId,
        cameraId,
        eventId: result.eventId,
        jpeg: input.phoneSnapshot,
        timestamp: FieldValue.serverTimestamp(),
      });
    } catch (error) {
      // The motion event and owner alert still work if storage is unavailable.
      console.warn("PHONE MOTION SNAPSHOT:", error.code || "storage-error");
    }
  }

  if (result.notificationRequired && !result.duplicate &&
      !(result.showLocalMotionAlert &&
      process.env.FUNCTIONS_EMULATOR === "true")) {
    try {
      await sendCameraEventNotification({
        ownerId,
        cameraId,
        cameraName:
    result.cameraName,
        eventId:
    result.eventId,
        eventType:
    result.notificationType,
        skipDeviceId: result.showLocalMotionAlert ? input.localMotionDeviceId :
          undefined,
      });
    } catch (error) {
      console.error(
          "CAMERA PUSH: " +
        "nie udało się wysłać",
          error,
      );
    }
  }

  return result;
}

/**
 * TYLKO DEVELOPMENT.
 *
 * Pozwala naszej fake kamerze
 * na komputerze wysłać event do
 * lokalnego Functions Emulator.
 *
 * Funkcja odrzuca każde żądanie poza
 * Firebase Emulator Suite.
 */

/**
 * Przyjmuje zdarzenie kamery od
 * zalogowanej aplikacji SafeHood.
 *
 * ownerId NIE pochodzi od klienta.
 * Bierzemy go wyłącznie z Firebase Auth.
 */

/**
 * Tworzy jednorazowy kod parowania
 * dla zalogowanego użytkownika.
 */
/**
 * Przypisuje kamery użytkownika do
 * wybranego, sparowanego Bridge’a.
 */
/**
 * Bezpiecznie usuwa kamerę zalogowanego
 * użytkownika i jej dane robocze.
 *
 * Zdarzenia połączone ze zgłoszeniami
 * pozostają zachowane jako dowody.
 */
exports.deleteCamera = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const ownerId =
          request.auth.uid;

      const data =
          request.data || {};

      const cameraId =
          typeof data.cameraId ===
          "string" ?
            data.cameraId.trim() :
            "";

      if (!cameraId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora kamery.",
        );
      }

      const cameraRef =
          db
              .collection("users")
              .doc(ownerId)
              .collection("cameras")
              .doc(cameraId);

      const stateRef =
          db
              .collection(
                  "cameraEventStates",
              )
              .doc(
                  `${ownerId}_${cameraId}_detection`,
              );

      const deletionTimestamp =
          Timestamp.now();

      const cameraName =
          await db.runTransaction(
              async (transaction) => {
                const cameraSnapshot =
                    await transaction.get(
                        cameraRef,
                    );

                if (!cameraSnapshot.exists) {
                  throw new HttpsError(
                      "not-found",
                      "Nie znaleziono kamery.",
                  );
                }

                const cameraData =
                    cameraSnapshot.data() ||
                    {};

                const name =
                    typeof cameraData.name ===
                        "string" &&
                    cameraData.name.trim() ?
                      cameraData.name.trim() :
                      "Usunięta kamera";

                const previewRef = cameraRef.collection("live").doc("current");
                const preview = (await transaction.get(previewRef)).data();
                removeLivePreview(db, transaction, previewRef, preview);
                transaction.update(
                    cameraRef,
                    {
                      deletionPending:
                          true,
                      motionDetectionEnabled:
                          false,
                      updatedAt:
                          deletionTimestamp,
                    },
                );

                return name;
              },
          );

      const eventsQuery =
          db
              .collection("cameraEvents")
              .where(
                  "ownerId",
                  "==",
                  ownerId,
              )
              .where(
                  "cameraId",
                  "==",
                  cameraId,
              );

      const batchSize = 400;

      let lastEventDocument = null;
      let removedEventCount = 0;
      let preservedEventCount = 0;
      let hasMoreEvents = true;

      while (hasMoreEvents) {
        const pageQuery =
            lastEventDocument === null ?
              eventsQuery.limit(
                  batchSize,
              ) :
              eventsQuery
                  .startAfter(
                      lastEventDocument,
                  )
                  .limit(
                      batchSize,
                  );

        const eventsSnapshot =
            await pageQuery.get();

        if (eventsSnapshot.empty) {
          break;
        }

        lastEventDocument =
            eventsSnapshot.docs[
                eventsSnapshot.docs.length -
                1
            ];

        const batch =
            db.batch();

        for (const eventDocument of
          eventsSnapshot.docs) {
          const eventData =
              eventDocument.data();

          const incidentId =
              typeof eventData.incidentId ===
                  "string" &&
              eventData.incidentId.trim() ?
                eventData.incidentId.trim() :
                null;

          if (incidentId !== null) {
            batch.update(
                eventDocument.ref,
                {
                  cameraDeleted:
                      true,
                  cameraDeletedAt:
                      deletionTimestamp,
                  cameraName,
                  updatedAt:
                      deletionTimestamp,
                },
            );

            preservedEventCount += 1;
          } else {
            batch.delete(
                eventDocument.ref,
            );

            removedEventCount += 1;
          }
        }

        await batch.commit();

        hasMoreEvents =
            eventsSnapshot.size ===
            batchSize;
      }

      const finalBatch =
          db.batch();

      finalBatch.delete(
          stateRef,
      );

      finalBatch.delete(
          cameraRef,
      );

      await finalBatch.commit();

      console.log(
          "CAMERA REMOVED:",
          {
            ownerId,
            cameraId,
            removedEventCount,
            preservedEventCount,
          },
      );

      return {
        cameraId,
        removedEventCount,
        preservedEventCount,
      };
    },
);
/**
 * Usuwa Bridge należący do użytkownika.
 *
 * Najpierw unieważnia jego sekret, następnie
 * odpina kamery, a na końcu usuwa dokument.
 */
exports.removeBridge = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const ownerId =
          request.auth.uid;

      const data =
          request.data || {};

      const bridgeId =
          typeof data.bridgeId === "string" ?
            data.bridgeId.trim() :
            "";

      if (!bridgeId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora Bridge.",
        );
      }

      const userRef =
          db
              .collection("users")
              .doc(ownerId);

      const bridgeRef =
          userRef
              .collection("bridges")
              .doc(bridgeId);

      const credentialsRef =
          db
              .collection("bridgeCredentials")
              .doc(bridgeId);

      const camerasQuery =
          userRef
              .collection("cameras")
              .where(
                  "bridgeId",
                  "==",
                  bridgeId,
              );

      const [
        userSnapshot,
        bridgeSnapshot,
        credentialsSnapshot,
        camerasSnapshot,
      ] = await Promise.all([
        userRef.get(),
        bridgeRef.get(),
        credentialsRef.get(),
        camerasQuery.get(),
      ]);

      if (!bridgeSnapshot.exists) {
        throw new HttpsError(
            "not-found",
            "Nie znaleziono Bridge.",
        );
      }

      if (credentialsSnapshot.exists) {
        const credentials =
            credentialsSnapshot.data();

        if (
          credentials.ownerId !==
          ownerId
        ) {
          throw new HttpsError(
              "permission-denied",
              "Bridge nie należy do użytkownika.",
          );
        }

        await credentialsRef.update({
          status:
              "revoked",
          secretHash:
              FieldValue.delete(),
          revokedAt:
              Timestamp.now(),
          updatedAt:
              Timestamp.now(),
        });
      }

      const timestamp =
          Timestamp.now();

      const batchSize = 400;

      for (
        let start = 0;
        start < camerasSnapshot.docs.length;
        start += batchSize
      ) {
        const batch =
            db.batch();

        const documents =
            camerasSnapshot.docs.slice(
                start,
                start + batchSize,
            );

        for (const document of documents) {
          batch.update(
              document.ref,
              {
                bridgeId:
                    FieldValue.delete(),
                bridgeAssignedAt:
                    FieldValue.delete(),
                bridgeMonitoringStatus:
                    "offline",
                bridgeMonitoringUpdatedAt:
                    timestamp,
                updatedAt:
                    timestamp,
              },
          );
        }

        await batch.commit();
      }

      const userData =
          userSnapshot.data() || {};

      const bridgeData =
          bridgeSnapshot.data() || {};

      const wasActive =
          userData.activeBridgeId ===
            bridgeId ||
          bridgeData.isActive ===
            true;

      if (wasActive) {
        await userRef.set(
            {
              activeBridgeId:
                  FieldValue.delete(),
              activeBridgeUpdatedAt:
                  timestamp,
            },
            {
              merge: true,
            },
        );
      }

      await bridgeRef.delete();

      console.log(
          "BRIDGE REMOVED:",
          {
            ownerId,
            bridgeId,
            removedCameraCount:
                camerasSnapshot.docs.length,
            credentialsRevoked:
                credentialsSnapshot.exists,
            wasActive,
          },
      );

      return {
        bridgeId,
        removedCameraCount:
            camerasSnapshot.docs.length,
        credentialsRevoked:
            credentialsSnapshot.exists,
        wasActive,
      };
    },
);
exports.assignCameraToOnlineBridge = onCall(
    {region: "europe-central2"},
    async (request) => {
      const auth = request.auth;
      if (!auth || auth.token.email_verified !== true) {
        throw new HttpsError(
            "permission-denied", "Zweryfikuj adres e-mail.",
        );
      }
      let cameraId;
      try {
        cameraId = normalizeDocumentId(
            (request.data || {}).cameraId, "cameraId",
        );
      } catch (_) {
        throw new HttpsError("invalid-argument", "Nieprawidłowa kamera.");
      }
      const owner = db.collection("users").doc(auth.uid);
      const cameraRef = owner.collection("cameras").doc(cameraId);
      const [profile, bridges] = await Promise.all([
        owner.get(), owner.collection("bridges").get(),
      ]);
      const isOnline = (status) => status && status.status === "online" &&
        status.lastSeenAt && typeof status.lastSeenAt.toMillis === "function" &&
        Date.now() - status.lastSeenAt.toMillis() <= 90000;
      const online = bridges.docs.filter((entry) => isOnline(entry.data()));
      const activeId = (profile.data() || {}).activeBridgeId;
      const selected = online.find((entry) => entry.id === activeId) ||
        (online.length === 1 ? online[0] : null);
      if (!selected) {
        throw new HttpsError(
            "failed-precondition", online.length > 1 ?
              "Wybierz aktywny Bridge." :
              "Uruchom sparowany Bridge na komputerze.",
        );
      }
      const credentials = db.collection("bridgeCredentials").doc(selected.id);
      return db.runTransaction(async (transaction) => {
        const camera = (await transaction.get(cameraRef)).data();
        const bridge = (await transaction.get(selected.ref)).data();
        const identity = (await transaction.get(credentials)).data();
        const route = request.data?.mjpegRoute;
        const endpoint = mjpegEndpoint(camera ?? {}, route);
        const mjpeg = camera?.connectionType === "mjpeg";
        if (!camera || camera.deletionPending ||
            (mjpeg ? !endpoint : !hasBridgeInput(camera)) ||
            !bridgeMotionEnabled(camera)) {
          throw new HttpsError(
              "failed-precondition",
              "Sprawdź połączenie z kamerą i włącz wykrywanie ruchu.",
          );
        }
        if (camera.monitoringMode === "cloud" &&
            camera.xmMonitoringStatus === "confirmed") {
          throw new HttpsError(
              "failed-precondition",
              "Alarmy tej kamery odbiera usługa producenta.",
          );
        }
        if (!isOnline(bridge) || !identity || identity.ownerId !== auth.uid ||
            identity.status !== "active") {
          throw new HttpsError(
              "failed-precondition", "Bridge nie jest gotowy.",
          );
        }
        if (camera.bridgeId !== selected.id ||
            camera.monitoringMode !== "bridge" || (mjpeg &&
            (camera.bridgeMjpegRoute?.port !== route.port ||
            camera.bridgeMjpegRoute?.path !== route.path ||
            camera.bridgeMjpegRoute?.src !== route.src))) {
          transaction.update(cameraRef, {
            bridgeId: selected.id, monitoringMode: "bridge",
            ...(mjpeg ? {bridgeMjpegRoute: {
              path: route.path,
              port: route.port,
              ...(route.src === undefined ? {} : {src: route.src}),
            }} : {}),
            bridgeMonitoringStatus: "connecting",
            bridgeAssignedAt: FieldValue.serverTimestamp(),
            bridgeMonitoringUpdatedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        return {bridgeId: selected.id};
      });
    },
);

exports.assignCamerasToBridge = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const ownerId =
          request.auth.uid;

      const data =
          request.data || {};

      const bridgeId =
          typeof data.bridgeId === "string" ?
            data.bridgeId.trim() :
            "";

      if (!bridgeId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora Bridge.",
        );
      }

      const bridgeRef =
          db
              .collection("users")
              .doc(ownerId)
              .collection("bridges")
              .doc(bridgeId);

      const credentialsRef =
          db
              .collection(
                  "bridgeCredentials",
              )
              .doc(bridgeId);

      const [
        bridgeSnapshot,
        credentialsSnapshot,
      ] = await Promise.all([
        bridgeRef.get(),
        credentialsRef.get(),
      ]);

      if (!bridgeSnapshot.exists) {
        throw new HttpsError(
            "not-found",
            "Nie znaleziono Bridge.",
        );
      }

      if (!credentialsSnapshot.exists) {
        throw new HttpsError(
            "failed-precondition",
            "Bridge nie jest poprawnie sparowany.",
        );
      }

      const credentials =
          credentialsSnapshot.data();

      if (
        credentials.ownerId !== ownerId ||
        credentials.status !== "active"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Bridge nie należy do użytkownika.",
        );
      }

      const [
        camerasSnapshot,
        bridgesSnapshot,
      ] = await Promise.all([
        db
            .collection("users")
            .doc(ownerId)
            .collection("cameras")
            .get(),

        db
            .collection("users")
            .doc(ownerId)
            .collection("bridges")
            .get(),
      ]);

      const onvifCameras =
          camerasSnapshot.docs.filter(
              (document) => {
                return (
                  document.data()
                      .connectionType ===
                    "onvif"
                );
              },
          );

      const timestamp =
          Timestamp.now();

      const batchSize = 400;

      for (
        let start = 0;
        start < onvifCameras.length;
        start += batchSize
      ) {
        const batch =
            db.batch();

        const documents =
            onvifCameras.slice(
                start,
                start + batchSize,
            );

        for (const document of documents) {
          const camera =
              document.data();

          batch.update(
              document.ref,
              {
                monitoringMode:
                    "bridge",
                bridgeId,
                bridgeAssignedAt:
                    timestamp,
                bridgeMonitoringStatus:
                    camera
                        .motionDetectionEnabled ===
                      false ?
                      "offline" :
                      "connecting",
                bridgeMonitoringUpdatedAt:
                    timestamp,
                updatedAt:
                    timestamp,
              },
          );
        }

        await batch.commit();
      }
      const bridgeSelectionBatch =
    db.batch();

      bridgeSelectionBatch.set(
          db
              .collection("users")
              .doc(ownerId),
          {
            activeBridgeId:
          bridgeId,
            activeBridgeUpdatedAt:
          timestamp,
          },
          {
            merge: true,
          },
      );

      for (
        const bridgeDocument of
        bridgesSnapshot.docs
      ) {
        bridgeSelectionBatch.update(
            bridgeDocument.ref,
            {
              isActive:
            bridgeDocument.id ===
            bridgeId,
              updatedAt:
            timestamp,
            },
        );
      }

      await bridgeSelectionBatch.commit();
      console.log(
          "BRIDGE CAMERAS ASSIGNED:",
          {
            ownerId,
            bridgeId,
            cameraCount:
                onvifCameras.length,
          },
      );

      return {
        bridgeId,
        assignedCameraCount:
            onvifCameras.length,
      };
    },
);
exports.createBridgePairingCode = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const ownerId =
          request.auth.uid;

      const code =
          generateBridgePairingCode();

      const codeHash =
          hashBridgeValue(code);

      const createdAt =
          Timestamp.now();

      const expiresAt =
          Timestamp.fromMillis(
              createdAt.toMillis() +
              bridgePairingLifetimeMs,
          );

      const pairingRef =
          db
              .collection(
                  "bridgePairingCodes",
              )
              .doc(codeHash);

      await pairingRef.create({
        ownerId,
        status: "pending",
        createdAt,
        updatedAt: createdAt,
        expiresAt,
      });

      console.log(
          "BRIDGE PAIRING CODE CREATED:",
          {
            ownerId,
            expiresAt:
                expiresAt.toDate()
                    .toISOString(),
          },
      );

      return {
        code:
            formatBridgePairingCode(
                code,
            ),
        expiresAt:
            expiresAt.toMillis(),
      };
    },
);

/**
 * Pozwala urządzeniu Bridge odebrać
 * jednorazowy kod parowania.
 */
exports.claimBridgePairing = onRequest(
    {
      region: "europe-central2",
    },
    async (request, response) => {
      if (request.method !== "POST") {
        response.status(405).json({
          error: "POST required.",
        });

        return;
      }

      const body =
          request.body || {};

      const code =
          normalizeBridgePairingCode(
              body.code,
          );

      if (code.length !== 8) {
        response.status(400).json({
          error:
              "Nieprawidłowy lub wygasły kod.",
        });

        return;
      }

      const bridgeName =
          typeof body.name === "string" &&
          body.name.trim() ?
            body.name.trim().substring(0, 80) :
            "SafeHood Bridge";

      const platform =
          typeof body.platform === "string" &&
          body.platform.trim() ?
            body.platform.trim().substring(0, 40) :
            "unknown";

      const version =
          typeof body.version === "string" &&
          body.version.trim() ?
            body.version.trim().substring(0, 40) :
            "1.0.0";

      const codeHash =
          hashBridgeValue(code);

      const bridgeSecret =
          randomBytes(32)
              .toString("base64url");

      const secretHash =
          hashBridgeValue(
              bridgeSecret,
          );

      const pairingRef =
          db
              .collection(
                  "bridgePairingCodes",
              )
              .doc(codeHash);

      try {
        const result =
            await db.runTransaction(
                async (transaction) => {
                  const pairingSnapshot =
                      await transaction.get(
                          pairingRef,
                      );

                  if (!pairingSnapshot.exists) {
                    throw new Error(
                        "invalid-pairing-code",
                    );
                  }

                  const pairing =
                      pairingSnapshot.data();

                  const expiresAt =
                      pairing.expiresAt;

                  if (
                    pairing.status !== "pending" ||
                    !(expiresAt instanceof Timestamp) ||
                    expiresAt.toMillis() <=
                      Date.now()
                  ) {
                    throw new Error(
                        "invalid-pairing-code",
                    );
                  }

                  const ownerId =
                      typeof pairing.ownerId ===
                      "string" ?
                        pairing.ownerId :
                        "";

                  if (!ownerId) {
                    throw new Error(
                        "invalid-pairing-code",
                    );
                  }

                  const bridgeRef =
                      db
                          .collection("users")
                          .doc(ownerId)
                          .collection("bridges")
                          .doc();

                  const credentialsRef =
                      db
                          .collection(
                              "bridgeCredentials",
                          )
                          .doc(bridgeRef.id);

                  const timestamp =
                      Timestamp.now();

                  transaction.set(
                      bridgeRef,
                      {
                        bridgeId:
                            bridgeRef.id,
                        ownerId,
                        name:
                            bridgeName,
                        status:
                            "offline",
                        platform,
                        version,
                        activeCameraCount:
    0,
                        isActive:
    false,
                        capabilities: [
                          "onvif-events",
                        ],
                        pairedAt:
                            timestamp,
                        updatedAt:
                            timestamp,
                        lastSeenAt:
                            null,
                      },
                  );

                  transaction.set(
                      credentialsRef,
                      {
                        bridgeId:
                            bridgeRef.id,
                        ownerId,
                        secretHash,
                        status:
                            "active",
                        createdAt:
                            timestamp,
                        updatedAt:
                            timestamp,
                      },
                  );

                  transaction.update(
                      pairingRef,
                      {
                        status:
                            "claimed",
                        bridgeId:
                            bridgeRef.id,
                        claimedAt:
                            timestamp,
                        updatedAt:
                            timestamp,
                      },
                  );

                  return {
                    bridgeId:
                        bridgeRef.id,
                  };
                },
            );

        console.log(
            "BRIDGE PAIRED:",
            {
              bridgeId:
                  result.bridgeId,
              platform,
            },
        );

        response.status(200).json({
          ok: true,
          bridgeId:
              result.bridgeId,
          bridgeSecret,
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message ===
            "invalid-pairing-code"
        ) {
          response.status(400).json({
            error:
                "Nieprawidłowy lub wygasły kod.",
          });

          return;
        }

        console.error(
            "BRIDGE PAIRING ERROR:",
            error,
        );

        response.status(500).json({
          error:
              "Nie udało się sparować Bridge.",
        });
      }
    },
);
/**
 * Zwraca konfigurację kamer przypisanych
 * do uwierzytelnionego Bridge’a.
 */
const {reconcileHolds} = require("./bridge_preview_holds");
exports.getBridgeConfiguration = onRequest(
    {
      region: "europe-central2",
    },
    async (request, response) => {
      if (request.method !== "POST") {
        response.status(405).json({
          error: "POST required.",
        });

        return;
      }

      try {
        const bridgeIdentity =
            await authenticateBridgeRequest(
                request,
            );

        if (!bridgeIdentity) {
          response.status(401).json({
            error:
                "Nieprawidłowe dane Bridge.",
          });

          return;
        }

        const userRef =
            db
                .collection("users")
                .doc(
                    bridgeIdentity.ownerId,
                );

        const now = Date.now();
        const body = request.body || {};
        const pollControls = body.pollControls === true;
        const holdCutoff = Timestamp.fromMillis(now - 45000);
        const holds = await userRef.collection("previewHolds")
            .where("refreshedAt", ">", holdCutoff)
            .get();
        // Renewing an existing phone hold leaves its camera assignment intact.
        const previewHoldsVersion = pollControls ? hashBridgeValue(
            JSON.stringify(holds.docs
                .map((doc) => [doc.id, doc.get("cameraId")])
                .sort(([first], [second]) => first.localeCompare(second))),
        ) : null;
        const readConfiguration = !pollControls ||
          body.refreshConfiguration !== false ||
          body.previewHoldsVersion !== previewHoldsVersion ||
          (Array.isArray(body.releasedPreviewIds) &&
            body.releasedPreviewIds.length > 0);

        const configurationRead = readConfiguration ? Promise.all([
          userRef.get(),
          userRef.collection("cameras")
              .where("bridgeId", "==", bridgeIdentity.bridgeId).get(),
        ]) : null;
        const liveRecentlyRequested = bridgeIdentity.lastLiveRequestedAtMillis >
          now - maximumLiveSessionMillis - leaseMillis;
        // A full refresh also discovers grants created by older functions.
        const liveRead = pollControls &&
          (readConfiguration || liveRecentlyRequested) ?
          bridgeIncidentLive
              .listSessions(bridgeIdentity, {cameraPreviews: true})
              .catch(() => null) : [];
        const [configuration, liveSessions] = await Promise.all([
          configurationRead, liveRead,
        ]);
        const controls = pollControls ?
          {previewHoldsVersion, liveSessions} : {};
        if (!configuration) {
          response.status(200).json({ok: true, ...controls});
          return;
        }
        const [userSnapshot, snapshot] = configuration;

        const userData =
            userSnapshot.data() || {};

        const localAiEnabled =
            userData.localAiEnabled === true;

        const validAiSensitivities =
          new Set([
            "low",
            "standard",
            "high",
          ]);

        const {held, pending} = await reconcileHolds({
          bridgeId: bridgeIdentity.bridgeId, cameras: snapshot.docs,
          holds: holds.docs, releasedIds: body.releasedPreviewIds,
        });
        const cameras = [];

        for (
          const document of
          snapshot.docs
        ) {
          const camera =
              document.data();

          const motionDetectionEnabled =
              bridgeMotionEnabled(camera);

          const aiEnabled =
              camera.connectionType === "onvif" && camera.aiEnabled === true;

          const aiPersonEnabled =
              camera.aiPersonEnabled !== false;

          const aiVehicleEnabled =
              camera.aiVehicleEnabled !== false;

          const aiSensitivity =
              validAiSensitivities.has(
                  camera.aiSensitivity,
              ) ?
                camera.aiSensitivity :
                "standard";

          const aiZones =
              normalizeCameraAiZoneConfiguration(
                  camera,
              );

          const effectiveAiEnabled =
              localAiEnabled &&
              aiEnabled &&
              aiZones.valid &&
              (
                aiPersonEnabled ||
                aiVehicleEnabled
              );

          if (
            held.has(document.id) ||
            camera.deletionPending === true ||
            !hasBridgeInput(camera) ||
            (
              !motionDetectionEnabled &&
              !effectiveAiEnabled
            ) ||
            (
              camera.monitoringMode &&
              camera.monitoringMode !==
                "bridge"
            ) ||
            camera.bridgeId !==
              bridgeIdentity.bridgeId
          ) {
            continue;
          }

          cameras.push({
            id:
                document.id,

            name:
                typeof camera.name ===
                "string" ?
                  camera.name :
                  "",

            brand:
    typeof camera.brand ===
      "string" ?
        camera.brand :
        "",

            model:
    typeof camera.model ===
      "string" ?
        camera.model :
        "",

            discoverySources:
    Array.isArray(
        camera.discoverySources,
    ) ?
      camera.discoverySources :
      [],

            locationName:
                typeof camera.locationName ===
                "string" ?
                  camera.locationName :
                  "",

            ipAddress:
                typeof camera.ipAddress ===
                "string" ?
                  camera.ipAddress :
                  null,

            onvifDeviceId: typeof camera.onvifDeviceId === "string" ?
              camera.onvifDeviceId : null,
            onvifServiceUrl:
                typeof camera.onvifServiceUrl ===
                "string" ?
                  camera.onvifServiceUrl :
                  null,

            openPorts:
                Array.isArray(
                    camera.openPorts,
                ) ?
                  camera.openPorts :
                  [],

            connectionType: camera.connectionType,
            ...(camera.connectionType === "mjpeg" ? {mjpegUrl:
              mjpegEndpoint(camera, camera.bridgeMjpegRoute)} : {}),

            monitoringMode:
                "bridge",

            bridgeId:
                bridgeIdentity.bridgeId,

            motionDetectionEnabled,
            frameMotionEnabled: motionDetectionEnabled,

            aiEnabled:
                aiEnabled &&
                aiZones.valid,

            aiPersonEnabled,

            aiVehicleEnabled,

            aiRecordingEnabled: camera.aiRecordingEnabled === true,

            aiSensitivity,

            aiDetectionZones:
                aiZones.detectionZones,

            aiIgnoreZones:
                aiZones.ignoreZones,
          });
        }

        response.status(200).json({
          ok: true,
          ...controls,
          bridgeId:
              bridgeIdentity.bridgeId,
          localAiEnabled,
          pendingPreviewIds: pending.slice(0, 100),
          cameraCount:
              cameras.length,
          cameras,
        });
      } catch (error) {
        console.error(
            "BRIDGE CONFIGURATION ERROR:",
            error,
        );

        response.status(500).json({
          error:
              "Nie udało się pobrać konfiguracji.",
        });
      }
    },
);
/**
 * Aktualizuje heartbeat Bridge’a oraz
 * stany przypisanych kamer.
 */
exports.reportBridgeState = onRequest(
    {
      region: "europe-central2",
    },
    async (request, response) => {
      if (request.method !== "POST") {
        response.status(405).json({
          error: "POST required.",
        });

        return;
      }

      try {
        const bridgeIdentity =
            await authenticateBridgeRequest(
                request,
            );

        if (!bridgeIdentity) {
          response.status(401).json({
            error:
                "Nieprawidłowe dane Bridge.",
          });

          return;
        }

        const body =
            request.body || {};

        const bridgeDiagnostics =
            body.diagnostics == null ?
              null :
              normalizeBridgeDiagnostics(
                  body.diagnostics,
              );

        const bridgeStatus =
            body.status === "offline" ?
              "offline" :
              "online";

        const receivedStatuses =
            Array.isArray(
                body.cameraStatuses,
            ) ?
              body.cameraStatuses
                  .slice(0, 100) :
              [];

        const normalizedStatuses =
            new Map();
        const health = new Map();

        for (
          const receivedStatus of
          receivedStatuses
        ) {
          if (
            !receivedStatus ||
            typeof receivedStatus !==
              "object"
          ) {
            continue;
          }

          const cameraId =
              typeof receivedStatus.cameraId ===
                "string" ?
                receivedStatus.cameraId.trim() :
                "";

          const status =
              typeof receivedStatus.status ===
                "string" ?
                receivedStatus.status.trim() :
                "";

          if (
            !cameraId ||
            !allowedBridgeMonitoringStatuses
                .has(status)
          ) {
            continue;
          }

          normalizedStatuses.set(cameraId, status);
          health.set(cameraId, {
            reason: ["receiving_frames", "receiving_events", "connecting",
              "camera_unreachable", "camera_auth_required",
              "stream_unavailable", "rtsp_not_configured",
              "offline"].includes(receivedStatus.reason) ?
              receivedStatus.reason : null,
            source: ["frames", "events", "events_and_frames", "none"]
                .includes(receivedStatus.source) ? receivedStatus.source : null,
          });
        }

        const statusEntries = [
          ...normalizedStatuses.entries(),
        ];

        const cameraRefs =
            statusEntries.map(
                ([cameraId]) => {
                  return db
                      .collection("users")
                      .doc(
                          bridgeIdentity.ownerId,
                      )
                      .collection("cameras")
                      .doc(cameraId);
                },
            );

        const cameraSnapshots =
            cameraRefs.length > 0 ?
              await db.getAll(
                  ...cameraRefs,
              ) :
              [];

        const timestamp =
            Timestamp.now();

        const batch =
            db.batch();

        let activeCameraCount = 0;
        let acceptedCameraCount = 0;

        for (
          let index = 0;
          index < cameraSnapshots.length;
          index += 1
        ) {
          const cameraSnapshot =
              cameraSnapshots[index];

          if (!cameraSnapshot.exists) {
            continue;
          }

          const camera =
              cameraSnapshot.data();

          if (
            camera.bridgeId !==
              bridgeIdentity.bridgeId
          ) {
            continue;
          }

          const receivedStatus =
              statusEntries[index][1];

          const cameraStatus =
              bridgeStatus === "offline" ?
                "offline" :
                receivedStatus;

          if (cameraStatus === "online") {
            activeCameraCount += 1;
          }

          acceptedCameraCount += 1;

          batch.update(
              cameraSnapshot.ref,
              {
                bridgeMonitoringStatus: cameraStatus,
                bridgeMonitoringReason: bridgeStatus === "offline" ?
                  "offline" : health.get(cameraSnapshot.id).reason,
                bridgeMonitoringSource: bridgeStatus === "offline" ?
                  "none" : health.get(cameraSnapshot.id).source,
                bridgeMonitoringUpdatedAt: timestamp,
              },
          );
        }

        const bridgeRef =
            db
                .collection("users")
                .doc(
                    bridgeIdentity.ownerId,
                )
                .collection("bridges")
                .doc(
                    bridgeIdentity.bridgeId,
                );

        batch.set(
            bridgeRef,
            {
              bridgeId:
                  bridgeIdentity.bridgeId,
              ownerId:
                  bridgeIdentity.ownerId,
              status:
                  bridgeStatus,
              activeCameraCount:
                  bridgeStatus === "online" ?
                    activeCameraCount :
                    0,
              lastSeenAt:
                  timestamp,
              updatedAt:
                  timestamp,
              ...(bridgeDiagnostics ? {
                diagnostics: {
                  ...bridgeDiagnostics,
                  updatedAt:
                      timestamp,
                },
              } : {}),
            },
            {
              merge: true,
            },
        );

        await batch.commit();

        response.status(200).json({
          ok: true,
          bridgeId:
              bridgeIdentity.bridgeId,
          status:
              bridgeStatus,
          activeCameraCount:
              bridgeStatus === "online" ?
                activeCameraCount :
                0,
          acceptedCameraCount,
          diagnosticsAccepted:
              bridgeDiagnostics !== null,
        });
      } catch (error) {
        if (
          error instanceof
            BridgeDiagnosticsError
        ) {
          response.status(400).json({
            error: error.message,
          });

          return;
        }

        console.error(
            "BRIDGE STATE ERROR:",
            error,
        );

        response.status(500).json({
          error:
              "Nie udało się zapisać stanu Bridge.",
        });
      }
    },
);
/**
 * Przyjmuje zdarzenie wyłącznie od
 * uwierzytelnionego Bridge’a.
 */
exports.ingestBridgeCameraEvent =
    onRequest(
        {
          region: "europe-central2",
        },
        async (request, response) => {
          if (request.method !== "POST") {
            response.status(405).json({
              error:
                  "POST required.",
            });

            return;
          }

          try {
            const bridgeIdentity =
                await authenticateBridgeRequest(
                    request,
                );

            if (!bridgeIdentity) {
              response.status(401).json({
                error:
                    "Nieprawidłowe dane Bridge.",
              });

              return;
            }

            const data =
                request.body || {};

            const cameraId =
                typeof data.cameraId ===
                  "string" ?
                  data.cameraId.trim() :
                  "";

            if (!cameraId) {
              response.status(400).json({
                error:
                    "Brak identyfikatora kamery.",
              });

              return;
            }

            const cameraSnapshot =
                await db
                    .collection("users")
                    .doc(
                        bridgeIdentity.ownerId,
                    )
                    .collection("cameras")
                    .doc(cameraId)
                    .get();

            if (!cameraSnapshot.exists) {
              response.status(404).json({
                error:
                    "Nie znaleziono kamery.",
              });

              return;
            }

            const camera =
                cameraSnapshot.data();

            if (
              camera.bridgeId !==
                bridgeIdentity.bridgeId ||
              !hasBridgeInput(camera)
            ) {
              response.status(403).json({
                error:
                    "Kamera nie jest przypisana " +
                    "do tego Bridge.",
              });

              return;
            }

            const type =
                normalizeCameraEventType(data.type);

            const source =
                normalizeCameraEventSource(data.source);

            if (bridgeUsesOnlyFrames(camera) &&
                (source !== "bridge-motion" || type !== "motion")) {
              response.status(409).json({error: "Nieobsługiwane wykrycie."});
              return;
            }
            if (source === "local-ai") {
              const userSnapshot =
                  await db
                      .collection("users")
                      .doc(bridgeIdentity.ownerId)
                      .get();

              const user = userSnapshot.data() || {};

              const detectionEnabled =
                  (type === "person" &&
                    camera.aiPersonEnabled !== false) ||
                  (type === "vehicle" &&
                    camera.aiVehicleEnabled !== false);

              if (
                user.localAiEnabled !== true ||
                camera.aiEnabled !== true ||
                !detectionEnabled
              ) {
                response.status(409).json({
                  error:
                      "Wybrany typ analizy AI jest wyłączony.",
                });

                return;
              }
            } else if (!bridgeMotionEnabled(camera)) {
              response.status(409).json({
                error:
                    "Monitoring kamery jest " +
                    "wyłączony.",
              });

              return;
            }

            const result =
                await ingestCameraEventInternal({
                  ownerId:
                      bridgeIdentity.ownerId,
                  cameraId,
                  fromBridge: true,
                  bridgeId: bridgeIdentity.bridgeId,
                  type,
                  source,
                  confidence:
                      data.confidence,
                  aiMetadata:
                      data.aiMetadata,
                  snapshotUrl:
                      data.snapshotUrl,
                  clipUrl:
                      data.clipUrl,
                  occurredAt:
                      data.occurredAt,
                  bridgeReceipt: data.externalEventId == null ? null : {
                    bridgeId: bridgeIdentity.bridgeId,
                    externalEventId: normalizeBridgeExternalEventId(
                        data.externalEventId,
                    ),
                  },
                });

            console.log(
                "BRIDGE CAMERA EVENT:",
                {
                  bridgeId:
                      bridgeIdentity.bridgeId,
                  cameraId,
                  eventId:
                      result.eventId,
                  type:
                      result.type,
                  merged:
                      result.merged,
                },
            );

            response.status(200).json({
              ok: true,
              id:
                  result.eventId,
              eventId:
                  result.eventId,
              type:
                  result.type,
              merged:
                  result.merged,
              occurrenceCount:
                  result.occurrenceCount,
              snapshotRequired:
                  result.snapshotRequired === true,
              externalEventId: result.externalEventId || null,
              duplicate: result.duplicate === true,
            });
          } catch (error) {
            console.error(
                "BRIDGE CAMERA EVENT ERROR:",
                error,
            );

            const code =
                error &&
                typeof error.code ===
                  "string" ?
                  error.code :
                  "";

            let status = 500;

            if (code === "invalid-argument") {
              status = 400;
            }

            if (code === "not-found") {
              status = 404;
            }

            if (code === "permission-denied") status = 403;
            if (code === "failed-precondition") status = 409;
            response.status(status).json({
              retryable: status >= 500,
              error:
                "Nie udało się zapisać zdarzenia.",
            });
          }
        },
    );
/**
 * Zapisuje prywatny film powiązany z potwierdzeniem zdarzenia AI.
 */
exports.uploadBridgeCameraEventClip = onRequest(
    {region: "europe-central2", timeoutSeconds: 60,
      memory: "512MiB", concurrency: 4, maxInstances: 3},
    createClipUploadHandler({db,
      authenticate: authenticateBridgeRequest,
      getBucket: () => getStorage().bucket(), FieldValue, Timestamp}),
);

exports.uploadPhoneMotionClip = onCall(
    {region: "europe-central2", timeoutSeconds: 30,
      memory: "256MiB", maxInstances: 3},
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated", "Zaloguj się, aby zapisać film.",
        );
      }
      if (request.auth.token.email_verified !== true) {
        throw new HttpsError("permission-denied", "Zweryfikuj adres e-mail.");
      }
      try {
        return await savePhoneMotionClip({
          db, getBucket: () => getStorage().bucket(), FieldValue, Timestamp,
          ownerId: request.auth.uid, data: request.data || {},
        });
      } catch (error) {
        const code = {400: "invalid-argument", 403: "permission-denied",
          404: "not-found", 409: "failed-precondition"}[error.status];
        if (code) throw new HttpsError(code, error.message);
        console.warn("PHONE MOTION CLIP:", error.code || "storage-error");
        throw new HttpsError("internal", "Nie udało się dołączyć nagrania.");
      }
    },
);

/**
 * Zapisuje prywatne zdjęcie zdarzenia
 * utworzonego przez lokalną analizę AI.
 */
exports.uploadBridgeCameraEventSnapshot =
    onRequest(
        {
          region: "europe-central2",
        },
        async (request, response) => {
          if (request.method !== "POST") {
            response.status(405).json({
              error: "POST required.",
            });

            return;
          }

          try {
            const bridgeIdentity =
                await authenticateBridgeRequest(
                    request,
                );

            if (!bridgeIdentity) {
              response.status(401).json({
                error:
                    "Nieprawidłowe dane Bridge.",
              });

              return;
            }

            const data =
                request.body || {};

            const cameraId =
                normalizeDocumentId(
                    data.cameraId,
                    "cameraId",
                );

            let receipt = null;
            if (data.externalEventId != null) {
              const externalEventId = normalizeBridgeExternalEventId(
                  data.externalEventId,
              );
              const receiptId = createHash("sha256").update(JSON.stringify([
                bridgeIdentity.ownerId, bridgeIdentity.bridgeId,
                cameraId, externalEventId,
              ])).digest("hex");
              receipt = (await db.collection("bridgeCameraEventReceipts")
                  .doc(receiptId).get()).data();
              if (!receipt) {
                response.status(409).json({error: "Zdarzenie oczekuje."});
                return;
              }
              if (receipt.ownerId !== bridgeIdentity.ownerId ||
                  receipt.cameraId !== cameraId ||
                  receipt.bridgeId !== bridgeIdentity.bridgeId ||
                  receipt.externalEventId !== externalEventId ||
                  !["local-ai", "bridge-motion", "onvif"]
                      .includes(receipt.source) ||
                  !Number.isSafeInteger(data.capturedAtMillis) ||
                  data.occurredAtMillis !== Date.parse(receipt.occurredAt) ||
                  Math.abs(data.capturedAtMillis - data.occurredAtMillis) >
                    5000) {
                throw new CameraEventSnapshotError(
                    "permission-denied", "Nieprawidłowe powiązanie zdjęcia.",
                );
              }
            }
            const eventId = normalizeDocumentId(
                receipt ? receipt.result?.eventId : data.eventId, "eventId",
            );

            const cameraRef =
                db
                    .collection("users")
                    .doc(
                        bridgeIdentity.ownerId,
                    )
                    .collection("cameras")
                    .doc(cameraId);

            const eventRef =
                db
                    .collection("cameraEvents")
                    .doc(eventId);

            const [
              cameraSnapshot,
              eventSnapshot,
            ] = await db.getAll(
                cameraRef,
                eventRef,
            );

            if (!cameraSnapshot.exists) {
              throw new CameraEventSnapshotError(
                  "not-found",
                  "Kamera nie istnieje.",
              );
            }

            const camera =
                cameraSnapshot.data() || {};

            if (
              camera.deletionPending === true ||
              camera.bridgeId !==
                bridgeIdentity.bridgeId ||
              !hasBridgeInput(camera)
            ) {
              throw new CameraEventSnapshotError(
                  "permission-denied",
                  "Bridge nie obsługuje tej kamery.",
              );
            }

            if (!eventSnapshot.exists) {
              throw new CameraEventSnapshotError(
                  "not-found",
                  "Zdarzenie nie istnieje.",
              );
            }

            const event =
                eventSnapshot.data() || {};

            if (
              event.ownerId !==
                bridgeIdentity.ownerId ||
              event.cameraId !== cameraId ||
              (receipt && receipt.source !== "local-ai" ?
                event.hasBridgeDetection !== true :
                (event.source !== "local-ai" &&
                event.hasLocalAiDetection !== true &&
                !(receipt && event.hasBridgeDetection === true)))
            ) {
              throw new CameraEventSnapshotError(
                  "permission-denied",
                  "Bridge nie może zapisać " +
                    "zdjęcia tego zdarzenia.",
              );
            }

            const snapshot =
                decodeJpegBase64(
                    data.jpegBase64,
                );

            const basePath =
                buildSnapshotPath(
                    bridgeIdentity.ownerId,
                    eventId,
                );

            const confirmedType = receipt?.source === "local-ai" &&
                ["person", "vehicle"].includes(receipt.detectionType) ?
              receipt.detectionType : null;
            const snapshotPath = confirmedType ?
              basePath.replace(/snapshot\.jpg$/, confirmedType + ".jpg") :
              basePath;

            const file =
                getStorage()
                    .bucket()
                    .file(snapshotPath);

            let alreadyExists = false;
            let size = snapshot.length;

            try {
              // The emulator does not enforce every GCS precondition. Reading
              // first also makes an acknowledged retry skip the upload.
              let present = false;
              try {
                await file.getMetadata();
                present = true;
              } catch (error) {
                if (Number(error.code) !== 404) throw error;
              }
              if (present) {
                throw Object.assign(new Error("Exists"), {code: 412});
              }
              await file.save(snapshot, {
                resumable: false,
                validation: "crc32c",
                preconditionOpts: {ifGenerationMatch: 0},
                metadata: {
                  contentType: "image/jpeg",
                  cacheControl: "private, max-age=3600",
                  metadata: {
                    ownerId: bridgeIdentity.ownerId,
                    cameraId,
                    eventId,
                    source: receipt?.source || "local-ai",
                    ...(receipt ? {externalEventId: receipt.externalEventId,
                      capturedAtMillis: String(data.capturedAtMillis)} : {}),
                  },
                },
              });
            } catch (error) {
              if (Number(error.code) !== 412) throw error;

              // Pierwszy JPEG pozostaje dowodem, także gdy poprzedni
              // upload się udał, ale zapis Firestore lub odpowiedź nie.
              const [metadata] = await file.getMetadata();
              const attributes = metadata.metadata || {};
              size = Number(metadata.size);
              if (
                metadata.contentType !== "image/jpeg" ||
                attributes.ownerId !== bridgeIdentity.ownerId ||
                attributes.cameraId !== cameraId ||
                attributes.eventId !== eventId ||
                !Number.isInteger(size) || size < 4 ||
                size > maximumSnapshotBytes
              ) {
                throw new Error("Istniejący snapshot ma nieprawidłowe dane.");
              }
              alreadyExists = true;
            }

            if (!alreadyExists || event.snapshotPath !== snapshotPath) {
              await db.runTransaction(async (transaction) => {
                const freshCamera = (await transaction.get(cameraRef)).data();
                const freshEvent = (await transaction.get(eventRef)).data();
                if (!freshCamera || freshCamera.deletionPending === true ||
                    freshCamera.bridgeId !== bridgeIdentity.bridgeId ||
                    !freshEvent ||
                    freshEvent.ownerId !== bridgeIdentity.ownerId ||
                    freshEvent.cameraId !== cameraId) {
                  throw new CameraEventSnapshotError(
                      "permission-denied", "Zapis zdjęcia jest niedostępny.",
                  );
                }
                // A delayed motion upload must not displace a confirmed photo.
                if (confirmedType ? freshEvent.type !== confirmedType :
                  freshEvent.confirmedSnapshotType) return;
                const media = {
                  ...(confirmedType ?
                    {confirmedSnapshotType: confirmedType} : {}),
                  snapshotPath,
                  snapshotUpdatedAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                };
                await updateLinkedIncidentMedia(
                    transaction, eventRef, freshEvent, media,
                );
                transaction.update(eventRef, media);
              });
            }

            console.log(
                "BRIDGE CAMERA SNAPSHOT:",
                {
                  bridgeId:
                      bridgeIdentity.bridgeId,

                  cameraId,

                  eventId,

                  snapshotPath,

                  size,
                  alreadyExists,
                },
            );

            response.status(200).json({
              ok: true,
              cameraId,
              eventId,
              externalEventId: receipt?.externalEventId || null,
              snapshotPath,
              size,
              alreadyExists,
            });
          } catch (error) {
            console.error(
                "BRIDGE CAMERA SNAPSHOT ERROR:",
                error,
            );

            const code =
                error &&
                typeof error.code ===
                  "string" ?
                  error.code :
                  "";

            let status = 500;

            if (
              code === "invalid-id" ||
              code === "invalid-base64" ||
              code === "invalid-jpeg"
            ) {
              status = 400;
            }

            if (code === "too-large") {
              status = 413;
            }

            if (code === "permission-denied") {
              status = 403;
            }

            if (code === "not-found") {
              status = 404;
            }

            response.status(status).json({
              error:
                  "Nie udało się zapisać " +
                  "zdjęcia zdarzenia.",
            });
          }
        },
    );
exports.ingestCameraEvent = onCall(
    {
      region: "europe-central2",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      const uid =
          request.auth.uid;

      const data =
          request.data || {};

      const phoneMotion = normalizeCameraEventSource(data.source) ===
        "phone-motion";
      let phoneSnapshot = null;
      if (phoneMotion) {
        try {
          normalizeDocumentId(data.cameraId, "cameraId");
          if (data.phoneSnapshot != null) {
            phoneSnapshot = decodeJpegBase64(data.phoneSnapshot, {
              maximumBytes: 256 * 1024,
            });
          }
        } catch (_) {
          throw new HttpsError(
              "invalid-argument", "Nieprawidłowe dane wykrycia z telefonu.");
        }
      }

      const cameraId =
          typeof data.cameraId === "string" ?
            data.cameraId.trim() :
            "";

      if (!cameraId) {
        throw new HttpsError(
            "invalid-argument",
            "Brak identyfikatora kamery.",
        );
      }

      const result =
          await ingestCameraEventInternal({
            ownerId: uid,
            cameraId,
            type: data.type,
            source: data.source,
            fromCameraApp: true,
            phoneMotion,
            recordingStarted: phoneMotion && data.recordingStarted === true,
            phoneSnapshot,
            localMotionAlert: phoneMotion && data.localMotionAlert === true,
            localMotionDeviceId: typeof data.localMotionDeviceId === "string" &&
              /^[a-zA-Z0-9_-]{1,128}$/.test(data.localMotionDeviceId) ?
              data.localMotionDeviceId : undefined,
            confidence: data.confidence,
            snapshotUrl:
                phoneMotion ? null : data.snapshotUrl,
            clipUrl:
                phoneMotion ? null : data.clipUrl,
            occurredAt:
                data.occurredAt,
          });

      console.log(
          "CAMERA EVENT AUTH:",
          {
            uid,
            cameraId,
            eventId:
                result.eventId,
            type:
                result.type,
            merged:
                result.merged,
          },
      );

      return {
        id: result.eventId,
        ...(result.showLocalMotionAlert ? {
          showLocalMotionAlert: true,
          cameraName: result.cameraName,
        } : {}),
        type: result.type,
        merged: result.merged,
        occurrenceCount:
            result.occurrenceCount,
      };
    },
);
/**
 * Normalizuje nazwę dostawcy chmury.
 *
 * @param {*} value Surowa wartość.
 * @return {string} Kanoniczna nazwa.
 */
function normalizeManufacturerCloudProvider(
    value,
) {
  const normalized =
      typeof value === "string" ?
        value.trim().toLowerCase() :
        "";

  if (normalized === "safeark") {
    return "safeArk";
  }

  throw new HttpsError(
      "invalid-argument",
      "Nieobsługiwany dostawca chmury.",
  );
}

/**
 * Normalizuje identyfikator urządzenia
 * nadany przez producenta.
 *
 * @param {*} value Surowa wartość.
 * @return {string} Identyfikator urządzenia.
 */
function normalizeCloudDeviceId(value) {
  const normalized =
      typeof value === "string" ?
        value.trim() :
        "";

  if (
    !normalized ||
    normalized.length > 256
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Nieprawidłowy cloudDeviceId.",
    );
  }

  return normalized;
}

/**
 * Znajduje kamerę SafeHood na podstawie
 * tożsamości urządzenia w chmurze.
 *
 * ownerId i cameraId nie pochodzą
 * z zewnętrznego żądania.
 *
 * @param {Object} input Dane urządzenia.
 * @param {string} input.provider Dostawca.
 * @param {string} input.cloudDeviceId ID urządzenia.
 * @return {Promise<Object>} Tożsamość kamery.
 */
async function resolveManufacturerCloudCamera({
  provider,
  cloudDeviceId,
}) {
  const snapshot =
      await db
          .collectionGroup("cameras")
          .where(
              "cloudDeviceId",
              "==",
              cloudDeviceId,
          )
          .get();

  const matches =
      snapshot.docs.filter(
          (document) => {
            const camera =
                document.data();

            return (
              camera.connectionType ===
                "manufacturerCloud" &&
              camera.monitoringMode ===
                "cloud" &&
              camera.cloudProvider ===
                provider
            );
          },
      );

  if (matches.length === 0) {
    throw new HttpsError(
        "not-found",
        "Nie znaleziono kamery chmurowej.",
    );
  }

  if (matches.length > 1) {
    throw new HttpsError(
        "failed-precondition",
        "Identyfikator urządzenia nie jest unikalny.",
    );
  }

  const cameraDocument =
      matches[0];

  const ownerReference =
      cameraDocument.ref.parent.parent;

  if (ownerReference == null) {
    throw new HttpsError(
        "internal",
        "Nie udało się ustalić właściciela kamery.",
    );
  }

  return {
    ownerId: ownerReference.id,
    cameraId: cameraDocument.id,
  };
}

/**
 * TYLKO DEVELOPMENT.
 *
 * Symuluje webhook producenta kamery.
 * Żądanie przekazuje wyłącznie provider
 * i cloudDeviceId. Backend sam odnajduje
 * właściciela oraz dokument kamery.
 */
const devIngestManufacturerCameraEvent =
    onRequest(
        {
          region: "europe-central2",
        },
        async (request, response) => {
          if (
            process.env.FUNCTIONS_EMULATOR !==
            "true"
          ) {
            response.status(404).json({
              error: "Not found.",
            });

            return;
          }

          if (request.method !== "POST") {
            response.status(405).json({
              error: "POST required.",
            });

            return;
          }

          const expectedSecret =
              process.env
                  .SAFEHOOD_DEV_EVENT_SECRET ||
              "";

          const receivedSecret =
              typeof request.headers[
                  "x-safehood-dev-secret"
              ] === "string" ?
                request.headers[
                    "x-safehood-dev-secret"
                ] :
                "";

          if (
            !expectedSecret ||
            receivedSecret !== expectedSecret
          ) {
            response.status(401).json({
              error:
                  "Invalid development secret.",
            });

            return;
          }

          try {
            const data =
                request.body || {};

            const provider =
                normalizeManufacturerCloudProvider(
                    data.provider,
                );

            const cloudDeviceId =
                normalizeCloudDeviceId(
                    data.cloudDeviceId,
                );

            const result =
                await runManufacturerEventOnce({
                  db,
                  Timestamp,
                  HttpsError,
                  provider,
                  cloudDeviceId,
                  externalEventId:
                      data.externalEventId,
                  handler: async () => {
                    const camera =
                        await resolveManufacturerCloudCamera({
                          provider,
                          cloudDeviceId,
                        });

                    const eventResult =
                        await ingestCameraEventInternal({
                          ownerId:
                              camera.ownerId,
                          cameraId:
                              camera.cameraId,
                          type:
                              data.type,
                          source:
                              provider,
                          confidence:
                              data.confidence,
                          snapshotUrl:
                              data.snapshotUrl,
                          clipUrl:
                              data.clipUrl,
                          occurredAt:
                              data.occurredAt,
                        });

                    return {
                      ...eventResult,
                      cameraId:
                          camera.cameraId,
                    };
                  },
                });

            console.log(
                "MANUFACTURER CAMERA EVENT:",
                {
                  provider,
                  cloudDeviceId,
                  externalEventId:
                      result.externalEventId,
                  cameraId:
                      result.cameraId,
                  eventId:
                      result.eventId,
                  merged:
                      result.merged,
                  duplicate:
                      result.duplicate,
                },
            );

            response.status(200).json({
              ok: true,
              provider,
              cloudDeviceId,
              ...result,
            });
          } catch (error) {
            console.error(
                "MANUFACTURER CAMERA EVENT ERROR:",
                error,
            );

            const code =
                error &&
                typeof error.code ===
                    "string" ?
                  error.code :
                  "";

            let status = 500;

            if (code === "invalid-argument") {
              status = 400;
            }

            if (code === "not-found") {
              status = 404;
            }

            if (
              code === "failed-precondition" ||
              code === "aborted"
            ) {
              status = 409;
            }

            response.status(status).json({
              error:
                "Nie udało się zapisać zdarzenia.",
            });
          }
        },
    );
const devIngestCameraEvent = onRequest(
    {
      region: "europe-central2",
    },
    async (request, response) => {
      if (process.env.FUNCTIONS_EMULATOR !==
          "true") {
        response.status(404).json({
          error: "Not found.",
        });

        return;
      }

      if (request.method !== "POST") {
        response.status(405).json({
          error: "POST required.",
        });

        return;
      }

      const expectedSecret =
          process.env
              .SAFEHOOD_DEV_EVENT_SECRET ||
          "";

      const receivedSecret =
          typeof request.headers[
              "x-safehood-dev-secret"
          ] === "string" ?
            request.headers[
                "x-safehood-dev-secret"
            ] :
            "";

      if (!expectedSecret ||
          receivedSecret !==
          expectedSecret) {
        response.status(401).json({
          error:
              "Invalid development secret.",
        });

        return;
      }

      try {
        const result =
            await ingestCameraEventInternal(
                request.body || {},
            );

        console.log(
            "CAMERA EVENT:",
            result,
        );

        response.status(200).json({
          ok: true,
          ...result,
        });
      } catch (error) {
        console.error(
            "CAMERA EVENT ERROR:",
            error,
        );

        const code =
            error &&
            typeof error.code === "string" ?
              error.code :
              "";

        let status = 500;

        if (code === "invalid-argument") {
          status = 400;
        }

        if (code === "not-found") {
          status = 404;
        }

        response.status(status).json({
          error:
            "Nie udało się zapisać zdarzenia.",
        });
      }
    },
);
exports.deleteAccount = onCall(
    {
      region: "europe-central2",
      timeoutSeconds: 540,
      memory: "512MiB",
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Musisz być zalogowany.",
        );
      }

      if (
        request.auth.token.email_verified !==
        true
      ) {
        throw new HttpsError(
            "permission-denied",
            "Najpierw zweryfikuj adres e-mail.",
        );
      }

      const authTimeSeconds =
          Number(
              request.auth.token.auth_time,
          );

      const currentTimeSeconds =
          Math.floor(Date.now() / 1000);

      const authenticationAgeSeconds =
          currentTimeSeconds -
          authTimeSeconds;

      if (
        !Number.isFinite(authTimeSeconds) ||
        authenticationAgeSeconds < -60 ||
        authenticationAgeSeconds > 5 * 60
      ) {
        throw new HttpsError(
            "failed-precondition",
            "Potwierdź ponownie swoje hasło.",
        );
      }

      const uid = request.auth.uid;

      try {
        const result =
            await deleteAccountData({
              db,
              uid,
            });

        await getAuth().deleteUser(uid);

        console.log(
            "ACCOUNT DELETED:",
            {
              uid,
              ...result,
            },
        );

        return {
          deleted: true,
          ...result,
        };
      } catch (error) {
        console.error(
            "ACCOUNT DELETION ERROR:",
            {
              uid,
              error,
            },
        );

        if (error instanceof HttpsError) {
          throw error;
        }

        throw new HttpsError(
            "internal",
            "Nie udało się usunąć konta. Spróbuj ponownie.",
        );
      }
    },
);
if (process.env.FUNCTIONS_EMULATOR === "true") {
  exports.devIngestManufacturerCameraEvent =
      devIngestManufacturerCameraEvent;

  exports.devIngestCameraEvent =
      devIngestCameraEvent;
}

// An unconfigured optional SDK must not make the local emulator fetch secrets
// from a real project or prevent the rest of SafeHood from starting.
const xmAccountKey = process.env.FUNCTIONS_EMULATOR === "true" ||
  process.env.SAFEHOOD_XM_ENABLED !== "true" ? null :
    defineSecret("SAFEHOOD_XM_ACCOUNT_KEY");
const xmSecretOptions = xmAccountKey ? {secrets: [xmAccountKey]} : {};
const xmCameraApi = createXmCameraApi({db, Timestamp, HttpsError,
  accountKey: () => process.env.SAFEHOOD_XM_ENABLED !== "true" ? undefined :
    xmAccountKey ? xmAccountKey.value() : process.env.SAFEHOOD_XM_ACCOUNT_KEY,
  ingest: ingestCameraEventInternal, runOnce: runManufacturerEventOnce});
exports.provisionXmCameraAccount = onCall(
    {region: "europe-central2", ...xmSecretOptions},
    xmCameraApi.provisionAccount);
exports.confirmXmCameraAccount = onCall(
    {region: "europe-central2"}, xmCameraApi.accountLinked);
exports.createXmAlarmRoute = onCall(
    {region: "europe-central2", ...xmSecretOptions},
    xmCameraApi.createRoute);
exports.bindXmCamera = onCall({region: "europe-central2"}, xmCameraApi.bind);
exports.confirmXmAlarmSubscription = onCall(
    {region: "europe-central2"}, xmCameraApi.subscribed);
exports.revokeXmAlarmRoute = onCall(
    {region: "europe-central2"}, xmCameraApi.revoke);
exports.receiveXmCameraAlarm = onRequest(
    {region: "europe-central2"}, xmCameraApi.receive);
