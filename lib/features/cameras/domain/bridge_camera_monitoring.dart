import '../../bridges/domain/bridge_status.dart';
import 'camera.dart';

enum BridgeCameraMonitoring {
  unassigned,
  bridgeOffline,
  unconfirmed,
  connecting,
  reconnecting,
  cameraUnreachable,
  videoUnavailable,
  cameraLoginRequired,
  rtspConfigurationRequired,
  active;

  bool get isConnecting => this == connecting || this == reconnecting;

  String get label => switch (this) {
    unassigned => 'Brak stałego monitoringu',
    bridgeOffline => 'Bridge offline',
    unconfirmed => 'Monitoring niepotwierdzony',
    connecting => 'Łączenie z kamerą',
    reconnecting => 'Wznawianie monitoringu',
    cameraUnreachable => 'Bridge nie widzi kamery',
    videoUnavailable => 'Bridge nie dostaje obrazu',
    cameraLoginRequired => 'Kamera wymaga logowania',
    rtspConfigurationRequired => 'Skonfiguruj RTSP na Bridge’u',
    active => 'Monitoring przez Bridge',
  };

  String? get detail => switch (this) {
    unassigned || active => null,
    bridgeOffline => 'Brak aktualnego sygnału z Bridge’a tej kamery.',
    unconfirmed =>
      'Bridge jest online, ale nie potwierdził monitoringu tej kamery.',
    connecting => 'Bridge sprawdza połączenie z tą kamerą.',
    reconnecting => 'Bridge ponawia połączenie z kamerą.',
    cameraUnreachable =>
      'Bridge jest online, ale nie może połączyć się z kamerą w sieci lokalnej.',
    videoUnavailable => 'Bridge ponawia połączenie ze strumieniem kamery.',
    cameraLoginRequired => 'Sprawdź dane logowania do kamery.',
    rtspConfigurationRequired =>
      'Zapisz pełny adres RTSP na komputerze z Bridge’em.',
  };
}

/// A fresh receiver heartbeat and a fresh camera status are separate proofs.
BridgeCameraMonitoring bridgeCameraMonitoring(
  Camera camera,
  Iterable<BridgeStatus> bridges,
  DateTime now,
) {
  if (camera.monitoringMode != CameraMonitoringMode.bridge ||
      camera.bridgeId == null) {
    return BridgeCameraMonitoring.unassigned;
  }
  if (!bridges.any(
    (bridge) => bridge.id == camera.bridgeId && bridge.isOnlineAt(now),
  )) {
    return BridgeCameraMonitoring.bridgeOffline;
  }
  final updatedAt = camera.bridgeMonitoringUpdatedAt;
  final age = updatedAt == null ? null : now.difference(updatedAt);
  if (age == null ||
      age < const Duration(seconds: -5) ||
      age > const Duration(seconds: 90)) {
    return BridgeCameraMonitoring.unconfirmed;
  }
  final status = camera.bridgeMonitoringStatus;
  // The backend can mark a newly recovered address as connecting before the
  // next report replaces the reason from the previous address.
  if (status == CameraMonitoringRuntimeStatus.connecting) {
    return BridgeCameraMonitoring.connecting;
  }
  if (status == CameraMonitoringRuntimeStatus.online &&
      camera.bridgeMonitoringSource != 'none') {
    // Older receivers don't report the source. An explicit "none" is different.
    return BridgeCameraMonitoring.active;
  }
  return switch (camera.bridgeMonitoringReason) {
    'camera_auth_required' => BridgeCameraMonitoring.cameraLoginRequired,
    'camera_unreachable' => BridgeCameraMonitoring.cameraUnreachable,
    'stream_unavailable' => BridgeCameraMonitoring.videoUnavailable,
    'rtsp_not_configured' => BridgeCameraMonitoring.rtspConfigurationRequired,
    _ => switch (status) {
      CameraMonitoringRuntimeStatus.reconnecting =>
        BridgeCameraMonitoring.reconnecting,
      _ => BridgeCameraMonitoring.unconfirmed,
    },
  };
}
