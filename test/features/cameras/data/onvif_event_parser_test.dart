import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/cameras/data/onvif_event_parser.dart';

void main() {
  test('ONVIF separates alarms and skips false or initial states', () {
    final xml = File('test/fixtures/onvif_alarm_batch.xml').readAsStringSync();
    final events = parseOnvifEvents(xml);
    expect(events.map((e) => e.type), ['motion', 'person', 'vehicle']);
    expect(events.map((e) => e.occurredAt), [
      DateTime.utc(2026, 11, 30, 10, 0, 1),
      DateTime.utc(2026, 11, 30, 10, 0, 3),
      DateTime.utc(2026, 11, 30, 10, 0, 4),
    ]);
  });
}
