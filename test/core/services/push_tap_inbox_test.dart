import 'dart:async';

import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/core/services/push_tap_inbox.dart';

RemoteMessage alert(String id, {String type = 'incident'}) => RemoteMessage(
  messageId: '$type-$id',
  data: {'type': type, 'incidentId': id},
);

void main() {
  test(
    'cold start: stores the tap until the profile is ready, consumes once',
    () async {
      final inbox = PushTapInbox();
      addTearDown(inbox.dispose);
      await inbox.bind(const Stream.empty(), () async => alert('a'));
      final target = inbox.take()!;
      expect(target.id, 'a');
      expect(target.destination, PushDestination.incident);
      inbox.accept(alert('a'));
      expect(inbox.take(), isNull);
    },
  );

  test(
    'new tap while initial notification loads wins, including after consumption',
    () async {
      final stream = StreamController<RemoteMessage>(sync: true);
      final initial = Completer<RemoteMessage?>();
      final inbox = PushTapInbox();
      addTearDown(inbox.dispose);
      final bound = inbox.bind(stream.stream, () => initial.future);
      stream.add(alert('b', type: 'incident_chat'));
      expect(inbox.take()!.destination, PushDestination.chat);
      initial.complete(alert('a'));
      await bound;
      expect(inbox.take(), isNull);
      await stream.close();
    },
  );

  test(
    'can open a later notification even if initial FCM lookup failed',
    () async {
      final stream = StreamController<RemoteMessage>(sync: true);
      final inbox = PushTapInbox();
      addTearDown(inbox.dispose);
      await inbox.bind(stream.stream, () async => throw StateError('offline'));
      stream.add(alert('a', type: 'incident_response'));
      expect(inbox.take()!.id, 'a');
      await stream.close();
    },
  );

  test('private camera alert stays distinct from neighborhood reports', () {
    final target = PushTarget.parse({
      'type': 'camera_event',
      'eventId': ' e ',
      'cameraId': 'c',
    });
    expect(target?.id, 'e');
    expect(target?.destination, PushDestination.cameraEvent);
    for (final invalid in [null, '', 1, 'a/b', '..']) {
      expect(
        PushTarget.parse({'type': 'incident', 'incidentId': invalid}),
        isNull,
      );
    }
    expect(PushTarget.parse({'type': 'unknown', 'incidentId': 'a'}), isNull);
  });
}
