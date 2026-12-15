import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';

class LivePreviewFrame {
  const LivePreviewFrame(this.jpeg, this.validUntil);

  static const maximumBytes = 128 * 1024;
  final Uint8List jpeg;
  final DateTime validUntil;

  static LivePreviewFrame? read(
    DocumentSnapshot<Map<String, dynamic>> document, {
    String? sessionId,
  }) {
    if (document.metadata.isFromCache) return null;
    final data = document.data();
    if (sessionId != null && data?['sessionId'] != sessionId) return null;
    final jpeg = data?['jpeg'];
    final lease = data?['leaseUntil'];
    if (jpeg is! Blob || lease is! Timestamp) return null;
    final bytes = jpeg.bytes;
    if (bytes.length > maximumBytes || bytes.length < 4) return null;
    return LivePreviewFrame(bytes, lease.toDate());
  }
}
