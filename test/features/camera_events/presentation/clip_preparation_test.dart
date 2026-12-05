import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/camera_events/presentation/camera_event_report_dialog.dart';
import 'package:safehood/features/camera_events/presentation/widgets/clip_preparation_notice.dart';

void main() {
  testWidgets('pending expires even without server updates', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ClipPreparationNotice(
            until: DateTime.now().add(const Duration(seconds: 5)),
          ),
        ),
      ),
    );
    await tester.pump(const Duration(seconds: 6));
    expect(find.text('Nagranie jeszcze nie dotarło'), findsOneWidget);
    expect(find.text('Przygotowywanie nagrania…'), findsNothing);
  });

  testWidgets('report explains event attachments and separate live consent', (
    tester,
  ) async {
    await tester.pumpWidget(const MaterialApp(home: CameraEventReportDialog()));
    expect(find.byType(ClipPreparationNotice), findsNothing);
    expect(find.byType(CheckboxListTile), findsNothing);
    expect(find.textContaining('zdjęcie i nagranie'), findsOneWidget);
    expect(find.textContaining('na żywo udostępnisz osobno'), findsOneWidget);
    expect(
      tester
          .widget<FilledButton>(find.widgetWithText(FilledButton, 'Zgłoś'))
          .onPressed,
      isNotNull,
    );
  });
}
