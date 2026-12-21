class AppUser {
  static const minIncidentRadiusKm = 1;
  static const maxIncidentRadiusKm = 25;

  final String id;
  final String firstName;
  final String phoneNumber;
  final String address;
  final double? latitude;
  final double? longitude;
  final bool notificationsEnabled;
  final bool localAiEnabled;
  final int incidentRadiusKm;

  const AppUser({
    required this.id,
    required this.firstName,
    required this.phoneNumber,
    required this.address,
    this.latitude,
    this.longitude,
    this.notificationsEnabled = true,
    this.localAiEnabled = false,
    this.incidentRadiusKm = minIncidentRadiusKm,
  });

  Map<String, dynamic> toMap() {
    return {
      'firstName': firstName,
      'phoneNumber': phoneNumber,
      'address': address,
      'latitude': latitude,
      'longitude': longitude,
      'notificationsEnabled': notificationsEnabled,
      'localAiEnabled': localAiEnabled,
      if (incidentRadiusKm > minIncidentRadiusKm)
        'incidentRadiusKm': incidentRadiusKm,
    };
  }

  factory AppUser.fromMap(String id, Map<String, dynamic> map) {
    final radius = map['incidentRadiusKm'];
    return AppUser(
      id: id,
      firstName: map['firstName'] as String? ?? '',
      phoneNumber: map['phoneNumber'] as String? ?? '',
      address: map['address'] as String? ?? '',
      latitude: (map['latitude'] as num?)?.toDouble(),
      longitude: (map['longitude'] as num?)?.toDouble(),
      notificationsEnabled: map['notificationsEnabled'] as bool? ?? true,
      localAiEnabled: map['localAiEnabled'] == true,
      incidentRadiusKm:
          radius is int &&
              radius >= minIncidentRadiusKm &&
              radius <= maxIncidentRadiusKm
          ? radius
          : minIncidentRadiusKm,
    );
  }
}
