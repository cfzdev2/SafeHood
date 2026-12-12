import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/cameras/data/camera_provider_factory.dart';
import 'package:safehood/features/cameras/domain/camera.dart';
import 'package:safehood/features/cameras/domain/camera_provider.dart';
import 'package:safehood/features/cameras/presentation/camera_details_screen.dart';
import 'package:safehood/features/cameras/presentation/widgets/camera_controls_panel.dart';

void main() {
  testWidgets(
    'a saved MJPEG camera has the common details and capability states',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(600, 1900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      var lookups = 0;
      await tester.pumpWidget(
        MaterialApp(
          home: CameraDetailsScreen(
            camera: const Camera(
              id: 'mjpeg',
              name: 'Kamera testowa',
              locationName: 'Dom',
              brand: 'SafeHood',
              model: 'Wirtualna',
              isOnline: true,
              motionDetectionEnabled: false,
              hasSdCard: false,
              connectionType: CameraConnectionType.mjpeg,
            ),
            loadMjpegUri: () async {
              lookups++;
              return null;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Brak podglądu'), findsOneWidget);
      expect(find.byType(CameraControlsPanel), findsOneWidget);
      expect(
        tester
            .widget<ListTile>(find.widgetWithText(ListTile, 'Historia wykryć'))
            .onTap,
        isNotNull,
      );
      for (final label in [
        'Wykrywanie ruchu',
        'Reflektor',
        'Syrena',
        'Sterowanie kamerą',
        'Dźwięk',
        'Nagrania',
      ]) {
        expect(find.text(label), findsNothing, reason: label);
      }
      expect(find.text('Zgłoś problem'), findsOneWidget);
      expect(find.text('Ustawienia kamery'), findsOneWidget);
      expect(
        tester
            .widget<OutlinedButton>(
              find.widgetWithText(OutlinedButton, 'Zrób zdjęcie'),
            )
            .onPressed,
        isNull,
      );
      await tester.tap(find.text('Połącz ponownie'));
      await tester.pumpAndSettle();
      expect(lookups, 2);
      await tester.tap(find.text('Zgłoś problem'));
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
    },
  );

  for (final type in [
    CameraConnectionType.onvif,
    CameraConnectionType.rtsp,
    CameraConnectionType.mjpeg,
  ]) {
    testWidgets('local ${type.name} controls reflect the camera capabilities', (
      tester,
    ) async {
      final camera = Camera(
        id: 'local',
        name: 'Kamera',
        locationName: 'Dom',
        brand: '',
        model: '',
        isOnline: true,
        motionDetectionEnabled: false,
        hasSdCard: false,
        connectionType: type,
      );
      final provider = CameraProviderFactory.create(camera);
      addTearDown(provider.dispose);
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: CameraControlsPanel(
          provider: provider,
          state: CameraRuntimeState.fromCamera(camera),
          audioEnabled: true,
          onToggleAudio: () async {},
        )),
      ));
      for (final label in ['Syrena', 'Reflektor', 'Sterowanie kamerą']) {
        expect(find.text(label), findsNothing);
      }
      expect(
        find.text('Dźwięk'),
        provider.capabilities.supportsAudio ? findsOneWidget : findsNothing,
      );
    });
  }
}
