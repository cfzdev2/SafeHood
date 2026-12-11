import 'package:cloud_firestore/cloud_firestore.dart';

import 'camera_ai_zone.dart';

enum CameraConnectionType {
  mock,
  mjpeg,
  rtsp,
  onvif,
  manufacturerCloud,
  unknown,
}

enum CameraAvailability { checking, online, offline, unknown }

enum CameraCloudProvider { safeArk, unknown }

enum CameraMonitoringMode { app, bridge, cloud }

enum CameraMonitoringRuntimeStatus {
  unknown,
  connecting,
  online,
  reconnecting,
  offline,
}

class Camera {
  final String id;

  final String name;
  final String locationName;

  final String brand;
  final String model;

  final String? ipAddress;
  final String? macAddress;
  final String? onvifServiceUrl;
  final String? onvifDeviceId;
  final Set<int> openPorts;
  final Set<String> discoverySources;

  // Ostatni zapisany wynik podglądu. Bieżąca dostępność lokalnej kamery
  // i stan monitoringu Bridge są sprawdzane niezależnie.
  final bool isOnline;
  final DateTime? availabilityCheckedAt;

  // Określa, czy SafeHood ma
  // monitorować zdarzenia kamery.
  final bool motionDetectionEnabled;
  final bool liveMotionEnabled;
  final bool aiEnabled;
  final bool aiPersonEnabled;
  final bool aiVehicleEnabled;
  final bool aiRecordingEnabled;
  final String aiSensitivity;
  final List<CameraAiZone> aiDetectionZones;
  final List<CameraAiZone> aiIgnoreZones;

  final bool hasSdCard;

  final CameraConnectionType connectionType;

  bool get hasLocalPreview =>
      usesLocalConnection || connectionType == CameraConnectionType.mjpeg;

  bool get usesLocalConnection =>
      connectionType == CameraConnectionType.onvif ||
      connectionType == CameraConnectionType.rtsp;

  // Dostawca chmury producenta.
  // Dla DEKCO L5P/DL5P będzie to SafeArk.
  final CameraCloudProvider? cloudProvider;

  // Identyfikator urządzenia zwrócony
  // przez chmurę producenta.
  //
  // Nie zapisujemy tutaj hasła
  // ani tokenu dostępowego użytkownika.
  final String? cloudDeviceId;

  final CameraMonitoringMode monitoringMode;

  final String? bridgeId;

  // Stan sesji ONVIF Events,
  // niezależny od Media/RTSP/LIVE.
  final CameraMonitoringRuntimeStatus bridgeMonitoringStatus;
  final DateTime? bridgeMonitoringUpdatedAt;
  final String? bridgeMonitoringReason;
  final String? bridgeMonitoringSource;
  final String? xmMonitoringStatus;
  final DateTime? xmMonitoringConfirmedAt;

  const Camera({
    required this.id,
    required this.name,
    required this.locationName,
    required this.brand,
    required this.model,
    required this.isOnline,
    this.availabilityCheckedAt,
    required this.motionDetectionEnabled,
    this.liveMotionEnabled = false,
    this.aiEnabled = false,
    this.aiPersonEnabled = true,
    this.aiVehicleEnabled = true,
    this.aiRecordingEnabled = false,
    this.aiSensitivity = 'standard',
    this.aiDetectionZones = const [],
    this.aiIgnoreZones = const [],
    required this.hasSdCard,
    this.ipAddress,
    this.macAddress,
    this.onvifServiceUrl,
    this.onvifDeviceId,
    this.openPorts = const {},
    this.discoverySources = const {},
    this.connectionType = CameraConnectionType.mock,
    this.cloudProvider,
    this.cloudDeviceId,
    this.monitoringMode = CameraMonitoringMode.bridge,
    this.bridgeId,
    this.bridgeMonitoringStatus = CameraMonitoringRuntimeStatus.unknown,
    this.bridgeMonitoringUpdatedAt,
    this.bridgeMonitoringReason,
    this.bridgeMonitoringSource,
    this.xmMonitoringStatus,
    this.xmMonitoringConfirmedAt,
  });

  Camera copyWith({
    String? id,
    String? name,
    String? locationName,
    String? brand,
    String? model,
    String? ipAddress,
    String? macAddress,
    String? onvifServiceUrl,
    String? onvifDeviceId,
    Set<int>? openPorts,
    Set<String>? discoverySources,
    bool? isOnline,
    DateTime? availabilityCheckedAt,
    bool? motionDetectionEnabled,
    bool? liveMotionEnabled,
    bool? aiEnabled,
    bool? aiPersonEnabled,
    bool? aiVehicleEnabled,
    bool? aiRecordingEnabled,
    String? aiSensitivity,
    List<CameraAiZone>? aiDetectionZones,
    List<CameraAiZone>? aiIgnoreZones,
    bool? hasSdCard,
    CameraConnectionType? connectionType,
    CameraCloudProvider? cloudProvider,
    String? cloudDeviceId,
    CameraMonitoringMode? monitoringMode,
    String? bridgeId,
    CameraMonitoringRuntimeStatus? bridgeMonitoringStatus,
    DateTime? bridgeMonitoringUpdatedAt,
    String? bridgeMonitoringReason,
    String? bridgeMonitoringSource,
    String? xmMonitoringStatus,
    DateTime? xmMonitoringConfirmedAt,
  }) {
    return Camera(
      id: id ?? this.id,
      name: name ?? this.name,
      locationName: locationName ?? this.locationName,
      brand: brand ?? this.brand,
      model: model ?? this.model,
      ipAddress: ipAddress ?? this.ipAddress,
      macAddress: macAddress ?? this.macAddress,
      onvifServiceUrl: onvifServiceUrl ?? this.onvifServiceUrl,
      onvifDeviceId: onvifDeviceId ?? this.onvifDeviceId,
      openPorts: openPorts ?? this.openPorts,
      discoverySources: discoverySources ?? this.discoverySources,
      isOnline: isOnline ?? this.isOnline,
      availabilityCheckedAt:
          availabilityCheckedAt ?? this.availabilityCheckedAt,
      motionDetectionEnabled:
          motionDetectionEnabled ?? this.motionDetectionEnabled,
      liveMotionEnabled: liveMotionEnabled ?? this.liveMotionEnabled,
      aiEnabled: aiEnabled ?? this.aiEnabled,
      aiPersonEnabled: aiPersonEnabled ?? this.aiPersonEnabled,
      aiVehicleEnabled: aiVehicleEnabled ?? this.aiVehicleEnabled,
      aiRecordingEnabled: aiRecordingEnabled ?? this.aiRecordingEnabled,
      aiSensitivity: aiSensitivity ?? this.aiSensitivity,
      aiDetectionZones: aiDetectionZones ?? this.aiDetectionZones,
      aiIgnoreZones: aiIgnoreZones ?? this.aiIgnoreZones,
      hasSdCard: hasSdCard ?? this.hasSdCard,
      connectionType: connectionType ?? this.connectionType,
      cloudProvider: cloudProvider ?? this.cloudProvider,
      cloudDeviceId: cloudDeviceId ?? this.cloudDeviceId,
      monitoringMode: monitoringMode ?? this.monitoringMode,
      bridgeId: bridgeId ?? this.bridgeId,
      bridgeMonitoringStatus:
          bridgeMonitoringStatus ?? this.bridgeMonitoringStatus,
      bridgeMonitoringUpdatedAt:
          bridgeMonitoringUpdatedAt ?? this.bridgeMonitoringUpdatedAt,
      bridgeMonitoringReason:
          bridgeMonitoringReason ?? this.bridgeMonitoringReason,
      bridgeMonitoringSource:
          bridgeMonitoringSource ?? this.bridgeMonitoringSource,
      xmMonitoringStatus: xmMonitoringStatus ?? this.xmMonitoringStatus,
      xmMonitoringConfirmedAt:
          xmMonitoringConfirmedAt ?? this.xmMonitoringConfirmedAt,
    );
  }

  Map<String, dynamic> toMap() {
    return {
      'name': name,
      'locationName': locationName,
      'brand': brand,
      'model': model,
      'ipAddress': ipAddress,
      'macAddress': macAddress,
      'onvifServiceUrl': onvifServiceUrl,
      if (onvifDeviceId != null) 'onvifDeviceId': onvifDeviceId,
      'openPorts': openPorts.toList()..sort(),
      'discoverySources': discoverySources.toList()..sort(),
      'isOnline': isOnline,
      'availabilityCheckedAt': availabilityCheckedAt,
      'motionDetectionEnabled': motionDetectionEnabled,
      'liveMotionEnabled': liveMotionEnabled,
      'aiEnabled': aiEnabled,
      'aiPersonEnabled': aiPersonEnabled,
      'aiVehicleEnabled': aiVehicleEnabled,
      'aiRecordingEnabled': aiRecordingEnabled,
      'aiSensitivity': aiSensitivity,
      'aiDetectionZones': aiDetectionZones.map((zone) => zone.toMap()).toList(),
      'aiIgnoreZones': aiIgnoreZones.map((zone) => zone.toMap()).toList(),
      'hasSdCard': hasSdCard,
      'connectionType': connectionType.name,
      'cloudProvider': cloudProvider?.name,
      'cloudDeviceId': cloudDeviceId,
      'monitoringMode': monitoringMode.name,
      'bridgeId': bridgeId,

      // bridgeMonitoringStatus
      // zapisuje wyłącznie Bridge.
    };
  }

  factory Camera.fromMap(String id, Map<String, dynamic> map) {
    return Camera(
      id: id,
      name: map['name'] as String? ?? '',
      locationName: map['locationName'] as String? ?? '',
      brand: map['brand'] as String? ?? 'Nieznana',
      model: map['model'] as String? ?? 'Nieznany',
      ipAddress: _parseNullableString(map['ipAddress']),
      macAddress: _parseNullableString(map['macAddress']),
      onvifServiceUrl: _parseNullableString(map['onvifServiceUrl']),
      onvifDeviceId: _parseNullableString(map['onvifDeviceId']),
      openPorts: _parsePorts(map['openPorts']),
      discoverySources: _parseSources(map['discoverySources']),
      isOnline: map['isOnline'] as bool? ?? false,
      availabilityCheckedAt: (map['availabilityCheckedAt'] as Timestamp?)
          ?.toDate(),
      motionDetectionEnabled: map['motionDetectionEnabled'] as bool? ?? true,
      liveMotionEnabled: map['liveMotionEnabled'] == true,
      aiEnabled: map['aiEnabled'] == true,
      aiPersonEnabled: map['aiPersonEnabled'] is bool
          ? map['aiPersonEnabled'] as bool
          : true,
      aiVehicleEnabled: map['aiVehicleEnabled'] is bool
          ? map['aiVehicleEnabled'] as bool
          : true,
      aiSensitivity: _parseAiSensitivity(map['aiSensitivity']),
      aiRecordingEnabled: map['aiRecordingEnabled'] == true,
      aiDetectionZones: CameraAiZone.parseList(map['aiDetectionZones']),
      aiIgnoreZones: CameraAiZone.parseList(map['aiIgnoreZones']),
      hasSdCard: map['hasSdCard'] as bool? ?? false,
      connectionType: _parseConnectionType(map['connectionType'] as String?),
      cloudProvider: _parseCloudProvider(map['cloudProvider']),
      cloudDeviceId: _parseNullableString(map['cloudDeviceId']),
      monitoringMode: _parseMonitoringMode(map['monitoringMode'] as String?),
      bridgeId: _parseNullableString(map['bridgeId']),
      bridgeMonitoringReason: map['bridgeMonitoringReason'] as String?,
      bridgeMonitoringSource: map['bridgeMonitoringSource'] as String?,
      xmMonitoringStatus: map['xmMonitoringStatus'] as String?,
      xmMonitoringConfirmedAt: (map['xmMonitoringConfirmedAt'] as Timestamp?)
          ?.toDate(),
      bridgeMonitoringStatus: _parseMonitoringStatus(
        map['bridgeMonitoringStatus'] as String?,
      ),
      bridgeMonitoringUpdatedAt:
          (map['bridgeMonitoringUpdatedAt'] as Timestamp?)?.toDate(),
    );
  }

  static String _parseAiSensitivity(dynamic value) {
    switch (value) {
      case 'low':
      case 'standard':
      case 'high':
        return value as String;
      default:
        return 'standard';
    }
  }

  static String? _parseNullableString(dynamic value) {
    if (value is! String) {
      return null;
    }

    final normalized = value.trim();

    if (normalized.isEmpty) {
      return null;
    }

    return normalized;
  }

  static Set<int> _parsePorts(dynamic value) {
    if (value is! List) {
      return {};
    }

    return value.whereType<num>().map((port) => port.toInt()).toSet();
  }

  static Set<String> _parseSources(dynamic value) {
    if (value is! List) {
      return {};
    }

    return value
        .whereType<String>()
        .where((source) => source.trim().isNotEmpty)
        .toSet();
  }

  static CameraConnectionType _parseConnectionType(String? value) {
    if (value == null || value.isEmpty) {
      return CameraConnectionType.mock;
    }

    return CameraConnectionType.values.firstWhere(
      (type) => type.name == value,
      orElse: () => CameraConnectionType.unknown,
    );
  }

  static CameraCloudProvider? _parseCloudProvider(dynamic value) {
    if (value is! String) {
      return null;
    }

    final normalized = value.trim();

    if (normalized.isEmpty) {
      return null;
    }

    return CameraCloudProvider.values.firstWhere(
      (provider) => provider.name == normalized,
      orElse: () => CameraCloudProvider.unknown,
    );
  }

  static CameraMonitoringMode _parseMonitoringMode(String? value) {
    if (value == null || value.isEmpty) {
      return CameraMonitoringMode.bridge;
    }

    return CameraMonitoringMode.values.firstWhere(
      (mode) => mode.name == value,
      orElse: () => CameraMonitoringMode.bridge,
    );
  }

  static CameraMonitoringRuntimeStatus _parseMonitoringStatus(String? value) {
    if (value == null || value.isEmpty) {
      return CameraMonitoringRuntimeStatus.unknown;
    }

    return CameraMonitoringRuntimeStatus.values.firstWhere(
      (status) => status.name == value,
      orElse: () => CameraMonitoringRuntimeStatus.unknown,
    );
  }
}
