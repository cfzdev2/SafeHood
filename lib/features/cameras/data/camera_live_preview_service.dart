import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../../../core/services/live_preview_frame.dart';

class CameraLivePreviewService {
  CameraLivePreviewService(this.cameraId)
    : _ownerId = FirebaseAuth.instance.currentUser?.uid;

  final String cameraId;
  final String? _ownerId;
  final _db = FirebaseFirestore.instance;
  final _functions = FirebaseFunctions.instanceFor(region: 'europe-central2');

  Future<({String id, DateTime expiresAt})> start() async {
    final reply = await _call('start');
    final id = reply['sessionId'];
    final expires = reply['expiresAtMillis'];
    if (id is! String ||
        !RegExp(r'^[a-f0-9]{32}$').hasMatch(id) ||
        expires is! num ||
        !expires.isFinite) {
      throw StateError('Brak sesji podglądu.');
    }
    return (
      id: id,
      expiresAt: DateTime.fromMillisecondsSinceEpoch(expires.toInt()),
    );
  }

  Stream<LivePreviewFrame?> watch(String sessionId) => _db
      .collection('users')
      .doc(_ownerId!)
      .collection('cameras')
      .doc(cameraId)
      .collection('live')
      .doc('current')
      .snapshots(includeMetadataChanges: true)
      .map((document) => LivePreviewFrame.read(document, sessionId: sessionId));

  Future<void> renew(String sessionId) => _call('renew', sessionId: sessionId);

  Future<void> stop(String sessionId) => _call('stop', sessionId: sessionId);

  Future<Map<String, dynamic>> _call(String action, {String? sessionId}) async {
    if (_ownerId == null ||
        FirebaseAuth.instance.currentUser?.uid != _ownerId) {
      throw StateError('Sesja logowania wygasła.');
    }
    final result = await _functions
        .httpsCallable(
          'updateCameraLive',
          options: HttpsCallableOptions(timeout: const Duration(seconds: 8)),
        )
        .call<Map<String, dynamic>>({
          'cameraId': cameraId,
          'action': action,
          'sessionId': ?sessionId,
        });
    return result.data;
  }
}
