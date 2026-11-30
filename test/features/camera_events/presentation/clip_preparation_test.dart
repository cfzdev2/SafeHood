import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/camera_events/domain/camera_event.dart';
import 'package:safehood/features/camera_events/presentation/camera_event_report_dialog.dart';
import 'package:safehood/features/camera_events/presentation/widgets/clip_preparation_notice.dart';

void main() {
  CameraEvent event({DateTime? until, bool ready = false}) =>
      CameraEvent.fromMap(
        id: 'e',
        map: {
          'ownerId': 'u',
          'clipPendingUntil': until,
          if (ready) 'clipPath': 'users/u/cameraEvents/e/clip.mp4',
        },
      );

  testWidgets(
    'clip arrives while writing; description stays and consent is off',
    (tester) async {
      final state = ValueNotifier(
        event(until: DateTime.now().add(const Duration(minutes: 2))),
      );
      addTearDown(state.dispose);
      await tester.pumpWidget(
        MaterialApp(
          home: ValueListenableBuilder(
            valueListenable: state,
            builder: (_, e, _) => CameraEventReportDialog(event: e),
          ),
        ),
      );
      expect(find.text('Przygotowywanie nagrania…'), findsOneWidget);
      expect(find.byType(CheckboxListTile), findsNothing);
      await tester.enterText(find.byType(TextField), 'Ruch przy furtce');
      state.value = event(ready: true);
      await tester.pump();
      expect(find.text('Ruch przy furtce'), findsOneWidget);
      expect(find.text('Przygotowywanie nagrania…'), findsNothing);
      expect(
        tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value,
        false,
      );
    },
  );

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

  testWidgets('photo-only and legacy events do not promise a video', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(home: CameraEventReportDialog(event: event())),
    );
    expect(find.byType(ClipPreparationNotice), findsNothing);
    expect(find.byType(CheckboxListTile), findsNothing);
    expect(
      tester
          .widget<FilledButton>(find.widgetWithText(FilledButton, 'Zgłoś'))
          .onPressed,
      isNotNull,
    );
  });
}
