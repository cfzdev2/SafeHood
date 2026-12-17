import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../bridges/domain/bridge_status.dart';
import '../domain/camera.dart';
import '../domain/bridge_camera_monitoring.dart';
import 'camera_background_motion.dart';
import 'camera_service.dart';

enum AutomaticMonitoringStatus {
  off,
  connecting,
  independent,
  phone,
  unavailable;

  String get message => switch (this) {
    off => 'Wykrywanie ruchu jest wyłączone.',
    connecting => 'SafeHood łączy monitoring z kamerą.',
    independent => 'Monitoring działa bez otwartego SafeHood na telefonie.',
    phone =>
      'Ruch wykrywa telefon. Kamera nie ma jeszcze potwierdzonego monitoringu niezależnego od telefonu.',
    unavailable =>
      'Brak działającego połączenia do monitoringu. Sam podgląd nie potwierdza odbierania zdarzeń.',
  };
}

bool cameraMotionIsEnabled(Camera camera) =>
    camera.liveMotionEnabled ||
    (camera.connectionType == CameraConnectionType.onvif &&
        camera.motionDetectionEnabled);

bool _hasConfirmedManufacturerMonitoring(Camera camera, DateTime now) =>
    camera.xmMonitoringStatus == 'confirmed' &&
    camera.xmMonitoringConfirmedAt != null &&
    !camera.xmMonitoringConfirmedAt!.isAfter(
      now.add(const Duration(seconds: 5)),
    );

bool hasIndependentCameraMonitoring(
  Camera camera,
  Iterable<BridgeStatus> bridges,
  DateTime now,
) =>
    _hasConfirmedManufacturerMonitoring(camera, now) ||
    bridgeCameraMonitoring(camera, bridges, now) ==
        BridgeCameraMonitoring.active;

class CameraMonitoringDetails {
  const CameraMonitoringDetails(
    this.status, {
    this.label,
    this.detail,
    this.includesPhoneAvailability = false,
  });

  final AutomaticMonitoringStatus status;
  final String? label;
  final String? detail;
  final bool includesPhoneAvailability;

  String get message => detail ?? status.message;
}

/// One saved motion preference drives both independent and phone receivers.
/// A successful camera preview never counts as an independent monitor.
class CameraMonitoringCoordinator extends ChangeNotifier {
  CameraMonitoringCoordinator({
    required this.phoneStatus,
    required this.refreshPhone,
    required this.startPhone,
    required this.stopPhone,
    required this.assignBridge,
    required this.supportsPhone,
    this.connectManufacturerAlarms,
    DateTime Function()? now,
  }) : _now = now ?? DateTime.now;

  static final instance = CameraMonitoringCoordinator(
    phoneStatus: CameraBackgroundMotion.instance.status,
    refreshPhone: CameraBackgroundMotion.instance.refresh,
    startPhone: (camera) async {
      await CameraBackgroundMotion.instance.start(camera);
    },
    stopPhone: CameraBackgroundMotion.instance.stop,
    assignBridge: (camera) async {
      await CameraService().assignToOnlineBridge(camera);
    },
    supportsPhone: CameraBackgroundMotion.supported,
    connectManufacturerAlarms:
        CameraBackgroundMotion.instance.connectManufacturerAlarms,
  );

  final ValueListenable<CameraBackgroundMotionStatus> phoneStatus;
  final Future<void> Function() refreshPhone;
  final Future<void> Function(Camera) startPhone;
  final Future<void> Function(String) stopPhone;
  final Future<void> Function(Camera) assignBridge;
  final bool Function(Camera) supportsPhone;
  final Future<void> Function(Camera)? connectManufacturerAlarms;
  final DateTime Function() _now;
  final _manufacturerAttempts = <String, DateTime>{};
  final _bridgeAttempts = <String, DateTime>{};
  final _phoneAttempts = <String, DateTime>{};
  final _suppressed = <String>{};
  final _plannedStops = <String>{};
  List<Camera> _cameras = const [];
  List<BridgeStatus> _bridges = const [];
  Future<void>? _pending;
  Timer? _timer;
  String? _previousPhone;
  bool _foreground = true;
  bool _dirty = false;
  bool _running = false;
  bool _disposed = false;
  int _generation = 0;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  int begin() {
    if (!_running) phoneStatus.addListener(_phoneChanged);
    _running = true;
    _cameras = const [];
    _bridges = const [];
    _manufacturerAttempts.clear();
    _bridgeAttempts.clear();
    _phoneAttempts.clear();
    _suppressed.clear();
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 15), (_) {
      if (_foreground) unawaited(synchronize());
      _notify();
    });
    return ++_generation;
  }

  void setForeground(bool foreground) {
    _foreground = foreground;
    if (foreground && _running) unawaited(synchronize());
  }

  Future<void> updateCameras(List<Camera> cameras) {
    for (final previous in _cameras) {
      if (cameras.any(
        (current) =>
            current.id == previous.id &&
            (current.liveMotionEnabled != previous.liveMotionEnabled ||
                cameraMotionIsEnabled(current) !=
                    cameraMotionIsEnabled(previous) ||
                (hasIndependentCameraMonitoring(previous, _bridges, _now()) &&
                    !hasIndependentCameraMonitoring(
                      current,
                      _bridges,
                      _now(),
                    ))),
      )) {
        _phoneAttempts.remove(previous.id);
        _bridgeAttempts.remove(previous.id);
        _manufacturerAttempts.remove(previous.id);
        _suppressed.remove(previous.id);
      }
    }
    _cameras = List.of(cameras);
    _notify();
    return synchronize();
  }

  Future<void> updateBridges(List<BridgeStatus> bridges) {
    _bridges = List.of(bridges);
    _notify();
    return synchronize();
  }

  Future<void> intentChanged(Camera camera) {
    _phoneAttempts.remove(camera.id);
    _suppressed.remove(camera.id);
    return updateCameras([
      for (final existing in _cameras)
        if (existing.id != camera.id) existing,
      camera,
    ]);
  }

  AutomaticMonitoringStatus statusFor(Camera camera) =>
      detailsFor(camera).status;

  bool independentlyMonitored(String cameraId) => _cameras.any(
    (camera) =>
        camera.id == cameraId &&
        cameraMotionIsEnabled(camera) &&
        hasIndependentCameraMonitoring(camera, _bridges, _now()),
  );

  String messageFor(Camera camera) => detailsFor(camera).message;

  CameraMonitoringDetails detailsFor(
    Camera camera, {
    CameraAvailability phoneAvailability = CameraAvailability.unknown,
  }) {
    camera =
        _cameras.where((item) => item.id == camera.id).firstOrNull ?? camera;
    if (!cameraMotionIsEnabled(camera)) {
      return const CameraMonitoringDetails(AutomaticMonitoringStatus.off);
    }

    final now = _now();
    if (_hasConfirmedManufacturerMonitoring(camera, now)) {
      return const CameraMonitoringDetails(
        AutomaticMonitoringStatus.independent,
        label: 'Monitoring przez producenta',
        detail: 'Alarmy docierają przez usługę producenta, także bez telefonu.',
      );
    }
    final bridge = bridgeCameraMonitoring(camera, _bridges, now);
    if (bridge == BridgeCameraMonitoring.active) {
      return CameraMonitoringDetails(
        AutomaticMonitoringStatus.independent,
        label: bridge.label,
        detail: switch (camera.bridgeMonitoringSource) {
          'frames' => 'Bridge odbiera obraz i wykrywa z niego ruch.',
          'events' =>
            'Bridge ma połączenie ze zdarzeniami kamery. Podgląd jest sprawdzany osobno.',
          'events_and_frames' =>
            'Bridge odbiera obraz i ma połączenie ze zdarzeniami kamery.',
          _ => null,
        },
      );
    }

    final phone = phoneStatus.value;
    if (phone.cameraId == camera.id) {
      switch (phone.phase) {
        case 'watching':
        case 'preview':
          return const CameraMonitoringDetails(AutomaticMonitoringStatus.phone);
        case 'awaitingNativeAlarm':
          return const CameraMonitoringDetails(
            AutomaticMonitoringStatus.phone,
            detail:
                'Telefon odbiera obraz i czeka na pierwszy alarm ruchu z kamery.',
          );
        case 'nativeWatching':
          return const CameraMonitoringDetails(
            AutomaticMonitoringStatus.phone,
            detail:
                'Kamera wykrywa ruch, a telefon przekazuje jej alarmy do SafeHood.',
          );
        case 'starting':
        case 'reconnecting':
          if (phoneAvailability == CameraAvailability.offline) {
            return const CameraMonitoringDetails(
              AutomaticMonitoringStatus.unavailable,
              label: 'Monitoring czeka na kamerę',
              detail:
                  'Telefon nie ma połączenia z kamerą. SafeHood ponawia próby w tle.',
              includesPhoneAvailability: true,
            );
          }
          return const CameraMonitoringDetails(
            AutomaticMonitoringStatus.connecting,
            label: 'Telefon łączy się z kamerą',
          );
        case 'wifiLost':
          return CameraMonitoringDetails(
            AutomaticMonitoringStatus.unavailable,
            label: 'Oczekiwanie na Wi-Fi kamery',
            detail: 'Telefon czeka na Wi-Fi kamery, żeby wznowić wykrywanie.',
            includesPhoneAvailability:
                phoneAvailability == CameraAvailability.offline,
          );
      }
    }

    if (camera.connectionType == CameraConnectionType.mjpeg &&
        camera.bridgeId == null) {
      final phonePreview =
          !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
      return CameraMonitoringDetails(
        AutomaticMonitoringStatus.unavailable,
        label: phonePreview
            ? 'Wykrywanie w podglądzie'
            : 'Brak stałego monitoringu',
        detail: phonePreview
            ? 'Telefon wykrywa ruch przy otwartym podglądzie.'
            : 'Do wykrywania potrzebny jest Bridge z dostępem do obrazu.',
      );
    }
    return CameraMonitoringDetails(
      bridge.isConnecting
          ? AutomaticMonitoringStatus.connecting
          : AutomaticMonitoringStatus.unavailable,
      label: bridge.label,
      detail: bridge.detail,
    );
  }

  void _phoneChanged() {
    final current = phoneStatus.value.cameraId;
    // Respect the user's Stop action from Android's notification.
    if (_previousPhone != null && current == null) {
      if (!_plannedStops.remove(_previousPhone)) {
        _suppressed.add(_previousPhone!);
      }
    }
    _previousPhone = current;
    _notify();
  }

  Future<void> synchronize() {
    if (!_running) return Future.value();
    _dirty = true;
    return _pending ??= _drain().whenComplete(() => _pending = null);
  }

  Future<void> _drain() async {
    while (_dirty && _running) {
      _dirty = false;
      final generation = _generation;
      await _sync(generation);
    }
  }

  Future<void> _stop(String cameraId) async {
    _plannedStops.add(cameraId);
    await stopPhone(cameraId);
    await refreshPhone();
  }

  void _connectManufacturerReceivers(List<Camera> desired, DateTime now) {
    final connect = connectManufacturerAlarms;
    if (!_foreground || connect == null) return;
    for (final camera in desired) {
      if (!camera.usesLocalConnection ||
          !supportsPhone(camera) ||
          const {
            'subscribed',
            'confirmed',
            'revoked',
          }.contains(camera.xmMonitoringStatus)) {
        continue;
      }
      final last = _manufacturerAttempts[camera.id];
      if (last != null && now.difference(last) < const Duration(minutes: 1)) {
        continue;
      }
      _manufacturerAttempts[camera.id] = now;
      // SDK registration can take several seconds. Keep the receiver that is
      // already working while that independent connection is being prepared.
      unawaited(
        Future<void>.sync(() => connect(camera)).catchError((Object _) {}),
      );
    }
  }

  Future<void> _sync(int generation) async {
    bool current() => _running && generation == _generation;
    final desired = _cameras
        .where(
          (camera) => camera.hasLocalPreview && cameraMotionIsEnabled(camera),
        )
        .toList();
    final now = _now();
    _connectManufacturerReceivers(desired, now);

    // Assign only when a real receiver is online; assignment isn't a proof
    // of camera connectivity. Keep the phone until camera heartbeats confirm it.
    if (_foreground && _bridges.any((bridge) => bridge.isOnlineAt(now))) {
      for (final camera in desired) {
        if (!current()) return;
        if (hasIndependentCameraMonitoring(camera, _bridges, now) ||
            (camera.connectionType == CameraConnectionType.onvif &&
                !camera.motionDetectionEnabled) ||
            (camera.bridgeId != null &&
                camera.monitoringMode == CameraMonitoringMode.bridge &&
                _bridges.any(
                  (bridge) =>
                      bridge.id == camera.bridgeId && bridge.isOnlineAt(now),
                ))) {
          continue;
        }
        final last = _bridgeAttempts[camera.id];
        if (last != null && now.difference(last) < const Duration(minutes: 1)) {
          continue;
        }
        _bridgeAttempts[camera.id] = now;
        try {
          await assignBridge(camera);
        } catch (_) {
          // A missing independent receiver must not disable phone detection.
        }
      }
    }
    if (!current()) return;
    try {
      await refreshPhone();
      if (!current()) return;
      var activeId = phoneStatus.value.cameraId;
      final candidates = desired
          .where(
            (camera) =>
                camera.usesLocalConnection &&
                camera.liveMotionEnabled &&
                supportsPhone(camera) &&
                !hasIndependentCameraMonitoring(camera, _bridges, _now()),
          )
          .toList();
      if (activeId != null &&
          !candidates.any((camera) => camera.id == activeId)) {
        await _stop(activeId);
        activeId = phoneStatus.value.cameraId;
      }
      if (!current() || !_foreground || activeId != null) return;
      // The current Android receiver handles one camera. Don't silently select
      // a random camera and present the whole home as protected.
      if (candidates.length != 1) return;
      final camera = candidates.single;
      if (_suppressed.contains(camera.id)) return;
      final last = _phoneAttempts[camera.id];
      if (last != null && now.difference(last) < const Duration(minutes: 1)) {
        return;
      }
      _phoneAttempts[camera.id] = now;
      await startPhone(camera);
      if (!current()) {
        await _stop(camera.id);
      } else {
        await refreshPhone();
      }
    } catch (_) {
      // The UI reports actual runtime state, never success from a saved switch.
    } finally {
      _notify();
    }
  }

  void end(int generation) {
    if (generation != _generation) return;
    _running = false;
    _generation++;
    _timer?.cancel();
    _timer = null;
    phoneStatus.removeListener(_phoneChanged);
    _cameras = const [];
    _bridges = const [];
    final cameraId = phoneStatus.value.cameraId;
    if (cameraId != null) unawaited(_stop(cameraId));
  }

  @override
  void dispose() {
    end(_generation);
    _disposed = true;
    super.dispose();
  }
}
