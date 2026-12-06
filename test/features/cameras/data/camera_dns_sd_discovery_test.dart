import 'package:flutter_local_device_discovery/flutter_local_device_discovery.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/cameras/data/camera_discovery_service.dart';
import 'package:safehood/features/cameras/domain/camera.dart';

LocalService _service({
  String name = '0172A1B2C3',
  String type = '_camera._tcp.local.',
  String address = '192.168.1.20',
  bool resolved = true,
}) => LocalService(
  id: 'camera-service',
  instanceName: name,
  serviceType: type,
  domain: 'local.',
  addresses: [InternetAddressValue.parse(address)],
  port: 8080,
  discoveredBy: const {LocalDiscoveryProtocol.dnsSd},
  resolved: resolved,
);

void main() {
  test('a resolved camera announcement supplies an address, not a stream', () {
    final camera = cameraServiceCandidates([_service()]).single;
    expect(camera.displayName, 'Motorola FOCUS72-W');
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
