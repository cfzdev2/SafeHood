import 'package:flutter_local_device_discovery/flutter_local_device_discovery.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/cameras/data/camera_discovery_service.dart';
import 'package:safehood/features/cameras/domain/camera.dart';
import 'package:safehood/features/cameras/data/local_camera_auto_setup.dart';

LocalService _service({
  String name = '0172A1B2C3',
  String type = '_camera._tcp.local.',
  String address = '192.168.1.20',
  bool resolved = true,
  String path = '/room/substream',
}) => LocalService(
  id: 'camera-service',
  instanceName: name,
  serviceType: type,
  domain: 'local.',
  addresses: [InternetAddressValue.parse(address)],
  port: 8080,
  textTxtRecords: {'path': path},
  discoveredBy: const {LocalDiscoveryProtocol.dnsSd},
  resolved: resolved,
);

void main() {
  test('a resolved camera announcement supplies an address, not a stream', () {
    final camera = cameraServiceCandidates([_service()]).single;
    expect(camera.displayName, 'Motorola FOCUS72-W');
    expect(camera.pairingNames, {'0172a1b2c3'});
    expect(camera.ipAddress, '192.168.1.20');
    expect(camera.isCameraAdvertisementOnly, isTrue);
    expect(camera.rtspPorts, isEmpty);
    expect(camera.connectionType, CameraConnectionType.unknown);

    final generic = cameraServiceCandidates([
      _service(name: 'Inna kamera'),
    ]).single;
    expect(generic.displayName, 'Inna kamera');
    expect(generic.brand, 'Nieznany producent');
  });

  test('uses the path on the selected RTSP peer before generic guesses', () {
    const ip = '192.168.1.20';
    final stream = advertisedRtspStream(_service(type: '_rtsp._tcp.'), ip)!;
    final device = cameraServiceCandidates([_service()]).single.copyWith(
      connectionType: CameraConnectionType.rtsp,
      rtspPorts: {8080},
      advertisedStreams: {stream},
    );
    final candidates = localCameraStreamCandidates(device, null);
    expect(
      candidates.first.toString(),
      'rtsp://192.168.1.20:8080/room/substream',
    );
    expect(candidates[1].path, '/blinkhd');
    const channel = '/cam/realmonitor?channel=1&subtype=0';
    expect(
      advertisedRtspStream(
        _service(type: '_rtsp._tcp', path: channel),
        ip,
      ).toString(),
      'rtsp://192.168.1.20:8080$channel',
    );
    for (final path in [
      '//another.local/live',
      'rtsp://another.local/live',
      '/../live',
      '/live?channel=1#fragment',
    ]) {
      expect(
        advertisedRtspStream(_service(type: '_rtsp._tcp', path: path), ip),
        isNull,
      );
    }
    expect(advertisedRtspStream(_service(), ip), isNull);
    expect(
      advertisedRtspStream(_service(type: '_rtsp._tcp'), '192.168.1.2'),
      isNull,
    );
  });

  test('rejects loopback, public and unresolved service announcements', () {
    final candidates = cameraServiceCandidates([
      _service(address: '127.0.0.1'),
      _service(address: '8.8.8.8'),
      _service(resolved: false),
      _service(type: '_http._tcp'),
    ]);
    expect(candidates, isEmpty);
  });
}
