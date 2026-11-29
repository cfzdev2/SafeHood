import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/incidents/domain/incident.dart';
import 'package:safehood/features/incidents/presentation/incident_alert_screen.dart';

void main() {
  testWidgets(
    'retries a temporary failure on the original report without a second tap on the notification',
    (tester) async {
      final requested = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: IncidentAlertScreen(
            incidentId: 'report-a',
            uid: 'neighbor',
            openChat: false,
            load: (id) async {
              requested.add(id);
              if (requested.length == 1) throw Exception('offline');
              return null;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Spróbuj ponownie'));
      await tester.pumpAndSettle();
      expect(requested, ['report-a', 'report-a']);
      expect(
        find.text('To zgłoszenie jest niedostępne na tym koncie.'),
        findsOneWidget,
      );
      expect(find.text('Spróbuj ponownie'), findsNothing);
    },
  );

  testWidgets('does not render a report belonging to another account', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: IncidentAlertScreen(
          incidentId: 'report',
          uid: 'another',
          openChat: false,
          load: (id) async => Incident(
            id: id,
            reporterId: 'owner',
            reporterName: 'person',
            cameraId: 'cam',
            cameraName: 'cam',
            title: 'private title',
            createdAt: DateTime.now(),
            status: IncidentStatus.active,
            hasRecording: true,
            eventClipShared: true,
            participantIds: ['owner', 'neighbor'],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('private title'), findsNothing);
    expect(
      find.text('To zgłoszenie jest niedostępne na tym koncie.'),
      findsOneWidget,
    );
  });
}
