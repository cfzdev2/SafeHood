import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/camera_events/domain/camera_event.dart';
import 'package:safehood/features/camera_events/domain/camera_event_search.dart';

void main() {
  CameraEvent event(String type, [Map<String, dynamic> fields = const {}]) =>
      CameraEvent.fromMap(
        id: 'e',
        map: {'ownerId': 'u', 'cameraId': 'c', 'type': type, ...fields},
      );

  test('matches all requested terms from actual evidence', () {
    final observed = event('person', {'snapshotPath': 'photo.jpg'});
    expect(matchesCameraEvent(observed, 'OSOBA zdjecie'), isTrue);
    expect(matchesCameraEvent(observed, 'osoba film'), isFalse);
    expect(matchesCameraEvent(event('motion'), 'osoba'), isFalse);
    expect(matchesCameraEvent(event('vehicle'), 'samochód'), isFalse);
    expect(matchesCameraEvent(event('motion'), ''), isTrue);
  });
}
