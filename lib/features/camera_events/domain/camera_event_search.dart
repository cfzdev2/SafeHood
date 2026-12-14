import 'camera_event.dart';

String _normalize(String value) {
  const accented = 'ąćęłńóśźż';
  const plain = 'acelnoszz';
  var result = value.toLowerCase();
  for (var i = 0; i < accented.length; i++) {
    result = result.replaceAll(accented[i], plain[i]);
  }
  return result;
}

const _classes = {
  'person': 'osoba osoby człowiek pieszy',
  'bicycle': 'pojazd rower',
  'car': 'pojazd auto samochód',
  'motorcycle': 'pojazd motocykl',
  'bus': 'pojazd autobus',
  'truck': 'pojazd ciężarówka',
};

bool matchesCameraEvent(CameraEvent event, String query) {
  final terms = _normalize(
    query,
  ).split(RegExp(r'[^a-z0-9]+')).where((t) => t.isNotEmpty);
  final keywords = [
    switch (event.type) {
      CameraEventType.motion => 'ruch',
      CameraEventType.person => _classes['person']!,
      CameraEventType.vehicle => 'pojazd',
      CameraEventType.sound => 'dźwięk',
      CameraEventType.tamper => 'manipulacja',
      CameraEventType.cameraOffline => 'kamera offline rozłączona',
      CameraEventType.cameraOnline => 'kamera online połączona',
      CameraEventType.unknown => 'aktywność',
    },
    for (final entry
        in event.aiMetadata?.classCounts.entries ??
            const <MapEntry<String, int>>[])
      if (entry.value > 0) _classes[entry.key] ?? entry.key,
    if (event.hasClip) 'film klip nagranie',
    if (event.hasSnapshot) 'zdjęcie',
    if (event.hasIncident || event.isEscalated) 'zgłoszenie zgłoszone',
    if (event.isDismissed) 'niegroźne',
  ];
  final words = _normalize(keywords.join(' ')).split(' ').toSet();
  return terms.every(words.contains);
}
