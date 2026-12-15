import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/incidents/domain/incident.dart';
import 'package:safehood/features/incidents/presentation/incident_report_dialog.dart';

void main() {
  testWidgets('ponowienie zachowuje opis i formularz zwraca jedno zgłoszenie', (
    tester,
  ) async {
    final firstAttempt = Completer<Incident>();
    final incident = Incident(
      id: 'report',
      reporterId: 'owner',
      reporterName: 'Test',
      cameraId: '',
      cameraName: '',
      title: 'Podejrzana osoba',
      description: 'Osoba przy wjeździe.',
      createdAt: DateTime(2026, 12, 15),
      status: IncidentStatus.active,
      hasRecording: false,
    );
    Incident? result;
    var attempts = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () async {
                result = await showDialog<Incident>(
                  context: context,
                  builder: (_) => IncidentReportDialog(
                    onSubmit: (title, description) {
                      expect(title, incident.title);
                      expect(description, incident.description);
                      attempts++;
                      return attempts == 1
                          ? firstAttempt.future
                          : Future.value(incident);
                    },
                  ),
                );
              },
              child: const Text('Otwórz formularz'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Otwórz formularz'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Osoba przy wjeździe.');
    await tester.tap(find.text('Wyślij zgłoszenie'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Wysyłanie…'), warnIfMissed: false);
    expect(attempts, 1);
    expect(result, isNull);

    firstAttempt.completeError(StateError('Brak połączenia'));
    await tester.pumpAndSettle();
    expect(find.text('Osoba przy wjeździe.'), findsOneWidget);
    expect(find.textContaining('Nie udało się wysłać'), findsOneWidget);
    await tester.tap(find.text('Wyślij zgłoszenie'));
    await tester.pumpAndSettle();

    expect(attempts, 2);
    expect(result, same(incident));
    expect(find.byType(IncidentReportDialog), findsNothing);
  });
}
