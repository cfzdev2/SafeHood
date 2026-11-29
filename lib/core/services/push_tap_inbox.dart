import 'dart:async';

import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

enum PushDestination { incident, chat, cameraEvent }

class PushTarget {
  const PushTarget(this.destination, this.id);
  final PushDestination destination;
  final String id;

  static PushTarget? parse(Map<String, dynamic> data) {
    String? id(String key) {
      final value = data[key];
      if (value is! String) return null;
      final text = value.trim();
      if (text.isEmpty || text.contains('/') || text == '.' || text == '..') {
        return null;
      }
      return text;
    }

    final incidentId = id('incidentId');
    switch (data['type']) {
      case 'incident':
      case 'incident_response':
        return incidentId == null
            ? null
            : PushTarget(PushDestination.incident, incidentId);
      case 'incident_chat':
        return incidentId == null
            ? null
            : PushTarget(PushDestination.chat, incidentId);
      case 'camera_event':
        final eventId = id('eventId');
        return eventId == null || id('cameraId') == null
            ? null
            : PushTarget(PushDestination.cameraEvent, eventId);
      default:
        return null;
    }
  }
}

// Keeps the latest explicit tap until the authenticated shell is ready.
class PushTapInbox extends ChangeNotifier {
  final _seen = <String>{};
  PushTarget? _pending;
  int _accepted = 0;
  StreamSubscription<RemoteMessage>? _subscription;
  bool _closed = false;

  Future<void> bind(
    Stream<RemoteMessage> opened,
    Future<RemoteMessage?> Function() initial,
  ) async {
    if (_closed || _subscription != null) return;
    final beforeInitial = _accepted;
    _subscription = opened.listen(
      accept,
      onError: (Object e) => debugPrint('PUSH OPEN: ${e.runtimeType}'),
    );
    try {
      final message = await initial();
      if (message != null && !_closed && _accepted == beforeInitial) {
        accept(message);
      }
    } catch (e) {
      debugPrint('PUSH INITIAL: ${e.runtimeType}');
    }
  }

  void accept(RemoteMessage message) {
    if (_closed) return;
    final target = PushTarget.parse(message.data);
    if (target == null) return;
    final key = message.messageId;
    if (key != null && key.isNotEmpty) {
      if (!_seen.add(key)) return;
      if (_seen.length > 64) _seen.remove(_seen.first);
    }
    _accepted++;
    _pending = target;
    notifyListeners();
  }

  PushTarget? take() {
    final target = _pending;
    _pending = null;
    return target;
  }

  @override
  void dispose() {
    _closed = true;
    unawaited(_subscription?.cancel());
    super.dispose();
  }
}
