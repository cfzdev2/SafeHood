import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/bridges/domain/bridge_status.dart';
import 'package:safehood/features/cameras/data/camera_background_motion.dart';
import 'package:safehood/features/cameras/data/camera_monitoring_coordinator.dart';
import 'package:safehood/features/cameras/domain/camera.dart';

const enabled = Camera(
  id: 'robot',
  name: 'Robot',
  locationName: 'Pokój',
  brand: 'Test',
  model: 'Test',
  isOnline: true,
  motionDetectionEnabled: true,
  liveMotionEnabled: true,
  hasSdCard: false,
  connectionType: CameraConnectionType.onvif,
);

void main() {
  test(
    'a working Bridge does not prevent setup of native manufacturer alarms',
    () async {
      final attempts = <String>[];
      final opening = Completer<void>();
      final h = Harness(
        connectManufacturerAlarms: (camera) {
          attempts.add(camera.id);
          return opening.future;
        },
      );
      addTearDown(h.controller.dispose);
      addTearDown(() {
        if (!opening.isCompleted) opening.complete();
      });
      await h.controller.updateBridges([h.bridge]);
      final bridged = enabled.copyWith(
        bridgeId: h.bridge.id,
        bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
        bridgeMonitoringSource: 'events',
        bridgeMonitoringUpdatedAt: h.now,
      );
      await h.controller.updateCameras([bridged]);
      expect(attempts, [bridged.id]);
      expect(h.controller.independentlyMonitored(bridged.id), isTrue);
      expect(h.started, isEmpty);

      await h.controller.updateCameras([bridged.copyWith(name: 'New name')]);
      expect(attempts, [bridged.id]);
      opening.complete();
      h.now = h.now.add(const Duration(minutes: 2));
      await h.controller.updateCameras([
        bridged.copyWith(xmMonitoringStatus: 'subscribed'),
      ]);
      expect(attempts, [bridged.id]);
    },
  );

  test(
    'only a backend-confirmed vendor callback can replace the phone receiver',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      await h.controller.updateCameras([enabled]);
      await h.controller.updateCameras([
        enabled.copyWith(xmMonitoringStatus: 'subscribed'),
      ]);
      expect(h.stopped, isEmpty);
      final confirmed = enabled.copyWith(
        xmMonitoringStatus: 'confirmed',
        xmMonitoringConfirmedAt: h.now,
        monitoringMode: CameraMonitoringMode.cloud,
      );
      await h.controller.updateCameras([confirmed]);
      expect(h.stopped, ['robot']);
      expect(
        h.controller.statusFor(confirmed),
        AutomaticMonitoringStatus.independent,
      );
      await h.controller.updateCameras([
        confirmed.copyWith(xmMonitoringStatus: 'revoked'),
      ]);
      expect(h.started, ['robot', 'robot']);
    },
  );
  test('one motion setting starts monitoring without opening live', () async {
    final h = Harness();
    addTearDown(h.controller.dispose);
    await h.controller.updateCameras([enabled]);
    expect(h.started, ['robot']);
    expect(h.controller.statusFor(enabled), AutomaticMonitoringStatus.phone);

    h.controller.setForeground(false);
    await h.controller.synchronize();
    expect(h.stopped, isEmpty);
    await h.controller.updateCameras([
      enabled.copyWith(liveMotionEnabled: false, motionDetectionEnabled: false),
    ]);
    expect(h.stopped, ['robot']);
    expect(h.state.value.cameraId, isNull);
  });

  test(
    'saved preference resumes automatically without duplicate receivers',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      await h.controller.updateCameras([enabled]);
      await h.controller.updateCameras([enabled.copyWith(name: 'Nowa nazwa')]);
      await h.controller.updateBridges(const []);
      expect(h.started, ['robot']);
    },
  );

  test(
    'an online Bridge is assigned while phone detection continues until confirmed',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      await h.controller.updateBridges([h.bridge]);
      await h.controller.updateCameras([enabled]);
      expect(h.assigned, [enabled.id]);
      final assigned = enabled.copyWith(
        bridgeId: 'bridge',
        bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.connecting,
      );
      await h.controller.updateCameras([assigned]);
      expect(h.stopped, isEmpty);
      expect(h.controller.statusFor(assigned), AutomaticMonitoringStatus.phone);
    },
  );

  test(
    'an enabled MJPEG preview can be assigned without a phone service',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      final mjpeg = enabled.copyWith(
        id: 'mjpeg',
        connectionType: CameraConnectionType.mjpeg,
        motionDetectionEnabled: false,
      );
      await h.controller.updateBridges([h.bridge]);
      await h.controller.updateCameras([mjpeg]);
      expect(h.assigned, [mjpeg.id]);
      expect(h.started, isEmpty);
      expect(h.controller.independentlyMonitored(mjpeg.id), isFalse);

      await h.controller.updateCameras([
        mjpeg.copyWith(
          bridgeId: h.bridge.id,
          bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
          bridgeMonitoringSource: 'frames',
          bridgeMonitoringUpdatedAt: h.now,
        ),
      ]);
      expect(h.controller.independentlyMonitored(mjpeg.id), isTrue);
      h.now = h.now.add(const Duration(seconds: 91));
      expect(h.controller.independentlyMonitored(mjpeg.id), isFalse);
    },
  );

  test(
    'RTSP-only camera is assigned and remains unconfirmed until frames arrive',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      final rtsp = enabled.copyWith(
        id: 'plain-rtsp',
        connectionType: CameraConnectionType.rtsp,
        motionDetectionEnabled: false,
      );
      await h.controller.updateBridges([h.bridge]);
      await h.controller.updateCameras([rtsp]);
      expect(h.assigned, [rtsp.id]);
      expect(h.controller.independentlyMonitored(rtsp.id), isFalse);

      final assigned = rtsp.copyWith(bridgeId: h.bridge.id);
      await h.controller.updateCameras([
        assigned.copyWith(
          bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.reconnecting,
          bridgeMonitoringReason: 'rtsp_not_configured',
          bridgeMonitoringSource: 'none',
          bridgeMonitoringUpdatedAt: h.now,
        ),
      ]);
      expect(h.controller.independentlyMonitored(rtsp.id), isFalse);

      await h.controller.updateCameras([
        assigned.copyWith(
          bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
          bridgeMonitoringSource: 'frames',
          bridgeMonitoringUpdatedAt: h.now,
        ),
      ]);
      expect(h.controller.independentlyMonitored(rtsp.id), isTrue);
    },
  );

  test(
    'confirmed Bridge takes over; stale heartbeats restore the phone',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      await h.controller.updateCameras([enabled]);
      await h.controller.updateBridges([h.bridge]);
      final healthy = enabled.copyWith(
        bridgeId: 'bridge',
        bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
        bridgeMonitoringUpdatedAt: h.now,
      );
      await h.controller.updateCameras([healthy]);
      expect(h.stopped, ['robot']);
      expect(
        h.controller.statusFor(healthy),
        AutomaticMonitoringStatus.independent,
      );

      h.now = h.now.add(const Duration(minutes: 2));
      await h.controller.synchronize();
      expect(h.started, ['robot', 'robot']);
      expect(h.controller.statusFor(healthy), AutomaticMonitoringStatus.phone);
    },
  );

  test('Bridge can be online without a confirmed camera receiver', () async {
    final h = Harness();
    addTearDown(h.controller.dispose);
    await h.controller.updateBridges([h.bridge]);
    final camera = enabled.copyWith(
      liveMotionEnabled: false,
      bridgeId: 'bridge',
      bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.reconnecting,
      bridgeMonitoringReason: 'stream_unavailable',
      bridgeMonitoringUpdatedAt: h.now,
    );
    await h.controller.updateCameras([camera]);
    expect(h.controller.detailsFor(camera).label, 'Bridge nie dostaje obrazu');
    expect(
      h.controller.statusFor(camera),
      AutomaticMonitoringStatus.unavailable,
    );

    final onlyHeartbeat = camera.copyWith(
      bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
      bridgeMonitoringSource: 'none',
    );
    await h.controller.updateCameras([onlyHeartbeat]);
    expect(
      h.controller.statusFor(onlyHeartbeat),
      AutomaticMonitoringStatus.unavailable,
    );

    final events = camera.copyWith(
      bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
      bridgeMonitoringSource: 'events',
      bridgeMonitoringReason: 'receiving_events',
    );
    await h.controller.updateCameras([events]);
    expect(
      h.controller.statusFor(events),
      AutomaticMonitoringStatus.independent,
    );
    expect(
      h.controller.messageFor(events),
      contains('Podgląd jest sprawdzany osobno'),
    );

    h.now = h.now.add(const Duration(seconds: 91));
    await h.controller.updateBridges([
      h.bridge,
    ]); // The process checks in, but this camera doesn't.
    expect(
      h.controller.statusFor(events),
      AutomaticMonitoringStatus.unavailable,
    );
    expect(h.controller.detailsFor(events).label, 'Monitoring niepotwierdzony');
  });

  test(
    'a phone retry absorbs its failed availability check but not a working Bridge',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      await h.controller.updateCameras([enabled]);
      h.state.value = const CameraBackgroundMotionStatus(
        cameraId: 'robot',
        phase: 'reconnecting',
      );

      final missing = h.controller.detailsFor(
        enabled,
        phoneAvailability: CameraAvailability.offline,
      );
      expect(missing.status, AutomaticMonitoringStatus.unavailable);
      expect(missing.includesPhoneAvailability, isTrue);
      expect(missing.detail, contains('ponawia próby w tle'));
      final returning = h.controller.detailsFor(
        enabled,
        phoneAvailability: CameraAvailability.online,
      );
      expect(returning.status, AutomaticMonitoringStatus.connecting);
      expect(returning.includesPhoneAvailability, isFalse);
      expect(h.started, ['robot']);
      expect(h.stopped, isEmpty);

      await h.controller.updateBridges([h.bridge]);
      final bridged = enabled.copyWith(
        bridgeId: 'bridge',
        bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
        bridgeMonitoringSource: 'events',
        bridgeMonitoringUpdatedAt: h.now,
      );
      await h.controller.updateCameras([bridged]);
      final independent = h.controller.detailsFor(
        bridged,
        phoneAvailability: CameraAvailability.offline,
      );
      expect(independent.status, AutomaticMonitoringStatus.independent);
      expect(independent.includesPhoneAvailability, isFalse);
    },
  );

  test('an online Bridge cannot validate an old camera status', () {
    final h = Harness();
    addTearDown(h.controller.dispose);
    final stale = enabled.copyWith(
      bridgeId: 'bridge',
      bridgeMonitoringStatus: CameraMonitoringRuntimeStatus.online,
      bridgeMonitoringUpdatedAt: h.now.subtract(const Duration(minutes: 2)),
    );
    expect(hasIndependentCameraMonitoring(stale, [h.bridge], h.now), isFalse);
    expect(
      hasIndependentCameraMonitoring(
        stale.copyWith(bridgeMonitoringUpdatedAt: h.now),
        [h.bridge],
        h.now,
      ),
      isTrue,
    );
    expect(
      h.controller.statusFor(enabled),
      AutomaticMonitoringStatus.unavailable,
    );
  });

  test(
    'Wi-Fi loss never reports active monitoring or starts a duplicate service',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      await h.controller.updateCameras([enabled]);
      h.state.value = const CameraBackgroundMotionStatus(
        cameraId: 'robot',
        phase: 'wifiLost',
      );
      await h.controller.synchronize();
      expect(
        h.controller.statusFor(enabled),
        AutomaticMonitoringStatus.unavailable,
      );
      expect(h.controller.messageFor(enabled), contains('czeka na Wi-Fi'));
      expect(h.started, ['robot']);
      expect(h.stopped, isEmpty);

      h.state.value = const CameraBackgroundMotionStatus(
        cameraId: 'robot',
        phase: 'watching',
      );
      expect(h.controller.statusFor(enabled), AutomaticMonitoringStatus.phone);
    },
  );

  test(
    'Stop from Android is respected until motion is enabled again',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      await h.controller.updateCameras([enabled]);
      h.state.value = const CameraBackgroundMotionStatus();
      h.now = h.now.add(const Duration(minutes: 2));
      await h.controller.synchronize();
      expect(h.started, ['robot']);
      await h.controller.intentChanged(enabled);
      expect(h.started, ['robot', 'robot']);
    },
  );

  test(
    'motion disabled during startup cannot leave an orphan receiver',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      final opening = Completer<void>();
      h.opening = opening.future;
      final start = h.controller.updateCameras([enabled]);
      await Future<void>.delayed(Duration.zero);
      final stop = h.controller.updateCameras([
        enabled.copyWith(
          liveMotionEnabled: false,
          motionDetectionEnabled: false,
        ),
      ]);
      opening.complete();
      await Future.wait([start, stop]);
      expect(h.stopped, ['robot']);
      expect(h.state.value.cameraId, isNull);
    },
  );

  test(
    'every unmonitored camera shows the missing independent connection',
    () async {
      final h = Harness();
      addTearDown(h.controller.dispose);
      final other = enabled.copyWith(id: 'other');
      await h.controller.updateCameras([enabled, other]);
      expect(h.started, isEmpty);
      expect(
        h.controller.statusFor(enabled),
        AutomaticMonitoringStatus.unavailable,
      );
      expect(
        h.controller.statusFor(other),
        AutomaticMonitoringStatus.unavailable,
      );
    },
  );
}

class Harness {
  final state = ValueNotifier(const CameraBackgroundMotionStatus());
  final started = <String>[];
  final stopped = <String>[];
  final assigned = <String>[];
  DateTime now = DateTime.utc(2026, 11, 23);
  Future<void>? opening;
  late final CameraMonitoringCoordinator controller;

  Harness({Future<void> Function(Camera)? connectManufacturerAlarms}) {
    controller = CameraMonitoringCoordinator(
      phoneStatus: state,
      refreshPhone: () async {},
      startPhone: (camera) async {
        started.add(camera.id);
        await opening;
        state.value = CameraBackgroundMotionStatus(
          cameraId: camera.id,
          phase: 'watching',
        );
      },
      stopPhone: (id) async {
        stopped.add(id);
        state.value = const CameraBackgroundMotionStatus();
      },
      assignBridge: (camera) async {
        assigned.add(camera.id);
      },
      supportsPhone: (_) => true,
      connectManufacturerAlarms: connectManufacturerAlarms,
      now: () => now,
    )..begin();
  }

  BridgeStatus get bridge => BridgeStatus(
    id: 'bridge',
    name: 'Bridge',
    status: 'online',
    platform: '',
    version: '',
    activeCameraCount: 1,
    lastSeenAt: now,
  );
}
