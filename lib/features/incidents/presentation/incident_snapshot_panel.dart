import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../domain/incident.dart';

class IncidentSnapshotPanel extends StatefulWidget {
  const IncidentSnapshotPanel({super.key, required this.incident});

  final Incident incident;

  @override
  State<IncidentSnapshotPanel> createState() => _IncidentSnapshotPanelState();
}

class _IncidentSnapshotPanelState extends State<IncidentSnapshotPanel> {
  static const _maximumBytes = 5 * 1024 * 1024;
  Future<Uint8List>? _snapshot;

  @override
  void initState() {
    super.initState();
    if (widget.incident.eventSnapshotAvailable) _snapshot = _load();
  }

  Future<Uint8List> _load() async {
    final result =
        await FirebaseFunctions.instanceFor(region: 'europe-central2')
            .httpsCallable('getIncidentSnapshot')
            .call<Map<String, dynamic>>({'incidentId': widget.incident.id});
    final encoded = result.data['jpegBase64'];
    if (encoded is! String || encoded.length > 4 * ((_maximumBytes + 2) ~/ 3)) {
      throw const FormatException('Nieprawidłowe zdjęcie zgłoszenia.');
    }
    final bytes = base64Decode(encoded);
    if (bytes.length < 4 || bytes.length > _maximumBytes) {
      throw const FormatException('Nieprawidłowe zdjęcie zgłoszenia.');
    }
    return bytes;
  }

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Zdjęcie z chwili wykrycia',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            if (_snapshot == null)
              const Text('Pojawi się, gdy kamera zapisze zdjęcie.')
            else
              FutureBuilder<Uint8List>(
                future: _snapshot,
                builder: (context, snapshot) {
                  if (snapshot.connectionState != ConnectionState.done) {
                    return const LinearProgressIndicator();
                  }
                  final bytes = snapshot.data;
                  if (bytes == null) {
                    return TextButton(
                      onPressed: () => setState(() => _snapshot = _load()),
                      child: const Text(
                        'Nie udało się pobrać zdjęcia. Spróbuj ponownie',
                      ),
                    );
                  }
                  return ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: Image.memory(bytes, fit: BoxFit.contain),
                  );
                },
              ),
          ],
        ),
      ),
    );
  }
}
