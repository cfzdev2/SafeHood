import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';

import '../../../core/services/live_preview_frame.dart';

class IncidentLiveShare {
  const IncidentLiveShare(this.id, this.independent, this.expiresAt);

  final String id;
  final bool independent;
  final DateTime expiresAt;

  static IncidentLiveShare? parse(Map<String, dynamic> result) {
    final id = result['sessionId'];
    final expires = result['expiresAtMillis'];
    if (id is! String ||
        !RegExp(r'^[a-f0-9]{32}$').hasMatch(id) ||
        expires is! num ||
        !expires.isFinite) {
      return null;
    }
    return IncidentLiveShare(
      id,
      result['publisher'] == 'bridge',
      DateTime.fromMillisecondsSinceEpoch(expires.toInt()),
    );
  }
}

class IncidentLiveService {
  static const maximumFrameBytes = LivePreviewFrame.maximumBytes;
  final _db = FirebaseFirestore.instance;
  final _functions = FirebaseFunctions.instanceFor(region: 'europe-central2');

  Stream<LivePreviewFrame?> watch(String incidentId) => _db
      .collection('incidents')
      .doc(incidentId)
      .collection('live')
      .doc('current')
      .snapshots(includeMetadataChanges: true)
      .map(LivePreviewFrame.read);

  Future<IncidentLiveShare?> status(String incidentId) async =>
      IncidentLiveShare.parse(await _call(incidentId, 'status'));

  Future<IncidentLiveShare> start(String incidentId) async {
    final result = await _call(incidentId, 'start');
    final share = IncidentLiveShare.parse(result);
    if (share == null) {
      throw StateError('Brak sesji transmisji.');
    }
    return share;
  }

  Future<void> send(String incidentId, String sessionId, Uint8List jpeg) async {
    if (jpeg.length > maximumFrameBytes || jpeg.length < 4) {
      throw ArgumentError('Nieprawidłowa klatka transmisji.');
    }
    await _call(
      incidentId,
      'frame',
      sessionId: sessionId,
      jpeg: base64Encode(jpeg),
    );
  }

  Future<void> stop(String incidentId, String sessionId) =>
      _call(incidentId, 'stop', sessionId: sessionId);

  Future<Map<String, dynamic>> _call(
    String incidentId,
    String action, {
    String? sessionId,
    String? jpeg,
  }) async {
    final result = await _functions
        .httpsCallable(
          'updateIncidentLive',
          options: HttpsCallableOptions(timeout: const Duration(seconds: 8)),
        )
        .call<Map<String, dynamic>>({
          'incidentId': incidentId,
          'action': action,
          'sessionId': ?sessionId,
          'jpeg': ?jpeg,
        });
    return result.data;
  }
}
