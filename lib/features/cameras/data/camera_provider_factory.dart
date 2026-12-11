import 'package:flutter/foundation.dart';

import '../domain/camera.dart';
import '../domain/camera_provider.dart';
import 'debug_safe_ark_camera_provider.dart';
import 'dekco_safeark_camera_provider.dart';
import 'mock_camera_provider.dart';
import 'onvif_camera_provider.dart';
import 'rtsp_camera_provider.dart';
import 'unavailable_camera_provider.dart';

class CameraProviderFactory {
  const CameraProviderFactory._();

  static CameraProvider create(Camera camera) {
    switch (camera.connectionType) {
      case CameraConnectionType.mock:
        return MockCameraProvider(camera: camera);

      case CameraConnectionType.onvif:
        return OnvifCameraProvider(camera: camera);

      case CameraConnectionType.rtsp:
        return RtspCameraProvider(camera: camera);

      case CameraConnectionType.manufacturerCloud:
        return _createManufacturerCloudProvider(camera);

      case CameraConnectionType.mjpeg:
        return UnavailableCameraProvider(
          camera: camera,
          reason: 'Kamera udostępnia lokalny podgląd.',
        );

      case CameraConnectionType.unknown:
        return UnavailableCameraProvider(
          camera: camera,
          reason:
              'SafeHood nie ustalił jeszcze '
              'sposobu połączenia.',
        );
    }
  }

  static CameraProvider _createManufacturerCloudProvider(Camera camera) {
    switch (camera.cloudProvider) {
      case CameraCloudProvider.safeArk:
        final cloudDeviceId = camera.cloudDeviceId;

        if (kDebugMode &&
            cloudDeviceId != null &&
            cloudDeviceId.startsWith('debug-')) {
          return DebugSafeArkCameraProvider(camera: camera);
        }

        return DekcoSafeArkCameraProvider(camera: camera);

      case CameraCloudProvider.unknown:
      case null:
        return UnavailableCameraProvider(
          camera: camera,
          reason:
              'Nieobsługiwana chmura '
              'producenta kamery.',
        );
    }
  }
}
