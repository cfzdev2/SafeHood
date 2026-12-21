import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../domain/app_user.dart';
import 'package:geoflutterfire_plus/geoflutterfire_plus.dart';

class UserProfileService {
  final FirebaseFirestore _firestore = FirebaseFirestore.instance;

  DocumentReference<Map<String, dynamic>> _userDocument(String uid) {
    return _firestore.collection('users').doc(uid);
  }

  Stream<AppUser?> watchProfile(String uid) {
    return _userDocument(uid)
        .snapshots(includeMetadataChanges: true)
        .where((snapshot) {
          return snapshot.exists || !snapshot.metadata.isFromCache;
        })
        .map((snapshot) {
          final data = snapshot.data();

          if (!snapshot.exists || data == null) {
            return null;
          }

          return AppUser.fromMap(snapshot.id, data);
        });
  }

  Future<void> saveProfile(AppUser profile) async {
    final firebaseUser = FirebaseAuth.instance.currentUser;

    if (firebaseUser == null) {
      throw StateError('Użytkownik nie jest zalogowany.');
    }

    if (firebaseUser.uid != profile.id) {
      throw StateError('Nieprawidłowy identyfikator użytkownika.');
    }

    Map<String, dynamic>? geoData;

    if (profile.latitude != null && profile.longitude != null) {
      final geoPoint = GeoFirePoint(
        GeoPoint(profile.latitude!, profile.longitude!),
      );

      geoData = geoPoint.data;
    }

    // Account edits and report-radius changes can come from different devices.
    final details = profile.toMap()..remove('incidentRadiusKm');
    await _userDocument(profile.id).set({
      ...details,
      'email': firebaseUser.email,
      'geo': geoData,
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  }

  Future<void> setIncidentRadiusKm(String uid, int radius) async {
    if (radius < AppUser.minIncidentRadiusKm ||
        radius > AppUser.maxIncidentRadiusKm) {
      throw RangeError.range(
        radius,
        AppUser.minIncidentRadiusKm,
        AppUser.maxIncidentRadiusKm,
        'radius',
      );
    }

    final user = FirebaseAuth.instance.currentUser;
    if (user?.uid != uid) {
      throw StateError('Zaloguj się ponownie, aby zmienić zasięg.');
    }

    await _userDocument(uid).update({
      'incidentRadiusKm': radius == AppUser.minIncidentRadiusKm
          ? FieldValue.delete()
          : radius,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> setLocalAiEnabled(bool enabled) async {
    final firebaseUser = FirebaseAuth.instance.currentUser;

    if (firebaseUser == null) {
      throw StateError('Użytkownik nie jest zalogowany.');
    }

    await _userDocument(firebaseUser.uid).set({
      'localAiEnabled': enabled,
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  }
}
