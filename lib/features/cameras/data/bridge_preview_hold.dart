import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../domain/camera.dart';

/// Each open player owns its own hold. The server ignores holds older than 45s.
class BridgePreviewHold {
  BridgePreviewHold._(this._ref);
  final DocumentReference<Map<String, dynamic>> _ref;
  Timer? _timer;
  bool _closed = false;
  final _closing = Completer<void>();
  late final Future<void> ready;

  static BridgePreviewHold? open(Camera camera) {
    if (camera.connectionType != CameraConnectionType.onvif) return null;
    try {
      final uid = FirebaseAuth.instance.currentUser?.uid;
      if (uid == null) return null;
      final ref = FirebaseFirestore.instance
          .collection('users')
          .doc(uid)
          .collection('previewHolds')
          .doc();
      final hold = BridgePreviewHold._(ref);
      hold.ready = hold._start(camera);
      return hold;
    } catch (_) {
      return null;
    }
  }

  Future<void> _start(Camera camera) async {
    try {
      final write = _ref.set({
        'cameraId': camera.id,
        'refreshedAt': FieldValue.serverTimestamp(),
      });
      var renewalPending = false;
      _timer = Timer.periodic(const Duration(seconds: 15), (_) {
        if (!_closed && !renewalPending) {
          renewalPending = true;
          unawaited(
            _ref
                .update({'refreshedAt': FieldValue.serverTimestamp()})
                .catchError((Object _) {})
                .whenComplete(() => renewalPending = false),
          );
        }
      });
      final updated = camera.bridgeMonitoringUpdatedAt;
      if (camera.bridgeId == null ||
          updated == null ||
          DateTime.now().difference(updated) > const Duration(seconds: 90) ||
          camera.bridgeMonitoringStatus ==
              CameraMonitoringRuntimeStatus.offline) {
        unawaited(write.catchError((Object _) {}));
        return;
      }
      await write.timeout(const Duration(seconds: 2));
      if (_closed) return;
      // The receiver polls every ten seconds. Give it time to close its camera
      // sessions; an offline receiver must not permanently block local viewing.
      final ack = Completer<void>();
      final sub = _ref.snapshots().listen(
        (doc) {
          if (doc.data()?['releasedBy'] == camera.bridgeId &&
              !ack.isCompleted) {
            ack.complete();
          }
        },
        onError: (Object _) {
          if (!ack.isCompleted) ack.complete();
        },
      );
      try {
        await Future.any([
          ack.future,
          _closing.future,
          Future<void>.delayed(const Duration(seconds: 14)),
        ]);
      } finally {
        await sub.cancel();
      }
    } catch (_) {
      // The LAN preview remains usable if Firebase is unavailable.
    }
  }

  void close() {
    if (_closed) return;
    _closed = true;
    _closing.complete();
    _timer?.cancel();
    unawaited(_ref.delete().catchError((Object _) {}));
  }
}
