import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/profile/domain/app_user.dart';
import 'package:safehood/features/profile/presentation/widgets/incident_radius_setting.dart';

void main() {
  test('older profiles use one kilometer', () {
    expect(AppUser.fromMap('owner', {}).incidentRadiusKm, 1);
    expect(
      AppUser.fromMap('owner', {'incidentRadiusKm': 25}).incidentRadiusKm,
      25,
    );
    expect(
      AppUser.fromMap('owner', {'incidentRadiusKm': 26}).incidentRadiusKm,
      1,
    );
  });

  testWidgets('saves the chosen radius once after the user confirms', (
    tester,
  ) async {
    final saved = <int>[];
    final pending = Completer<void>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: IncidentRadiusSetting(
            radiusKm: 1,
            onSave: (value) {
              saved.add(value);
              return pending.future;
            },
          ),
        ),
      ),
    );
    final slider = find.byType(Slider);
    final settings = tester.widget<Slider>(slider);
    expect(settings.min, 1);
    expect(settings.max, 25);
    expect(settings.divisions, 24);
    expect(settings.value, 1);

    settings.onChanged!(12);
    await tester.pump();
    tester.widget<Slider>(slider).onChanged!(25);
    await tester.pump();
    expect(saved, isEmpty);
    expect(find.textContaining('25 km'), findsOneWidget);

    await tester.tap(find.text('Zapisz zasięg'));
    await tester.pump();
    expect(saved, [25]);
    expect(tester.widget<Slider>(slider).onChanged, isNull);
    pending.complete();
    await tester.pumpAndSettle();
    expect(saved, [25]);
  });

  testWidgets('a failed save keeps the selected radius for retry', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: IncidentRadiusSetting(
            radiusKm: 1,
            onSave: (_) async => throw StateError('No connection'),
          ),
        ),
      ),
    );
    final slider = find.byType(Slider);
    tester.widget<Slider>(slider).onChanged!(12);
    await tester.pump();
    await tester.tap(find.text('Zapisz zasięg'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Nie udało się zapisać zasięgu'),
      findsOneWidget,
    );
    expect(tester.widget<Slider>(slider).value, 12);
    expect(
      tester
          .widget<FilledButton>(
            find.widgetWithText(FilledButton, 'Zapisz zasięg'),
          )
          .onPressed,
      isNotNull,
    );
  });
}
