import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/app/push_tap_routes.dart';
import 'package:safehood/core/services/push_tap_inbox.dart';

void main() {
  testWidgets('new report replaces an open alert; duplicate tap adds no page', (
    tester,
  ) async {
    final nav = GlobalKey<NavigatorState>();
    final routes = PushTapRoutes();
    await tester.pumpWidget(
      MaterialApp(
        navigatorKey: nav,
        home: const Scaffold(body: Text('Lista')),
      ),
    );
    void open(String id) => routes.show(
      nav.currentState!,
      PushTarget(PushDestination.incident, id),
      (_) => Scaffold(body: Text('Zgłoszenie $id')),
    );
    open('A');
    await tester.pumpAndSettle();
    expect(find.text('Zgłoszenie A'), findsOneWidget);
    open('B');
    await tester.pumpAndSettle();
    open('B');
    await tester.pumpAndSettle();
    expect(find.text('Zgłoszenie B'), findsOneWidget);
    nav.currentState!.pop();
    await tester.pumpAndSettle();
    expect(find.text('Lista'), findsOneWidget);
    expect(nav.currentState!.canPop(), false);
  });
}
