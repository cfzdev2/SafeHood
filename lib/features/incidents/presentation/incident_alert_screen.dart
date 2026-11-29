import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import '../domain/incident.dart';
import 'incident_chat_screen.dart';
import 'incident_details_screen.dart';

typedef IncidentAlertLoader = Future<Incident?> Function(String id);

Future<Incident?> _readIncident(String id) async {
  final doc = await FirebaseFirestore.instance
      .collection('incidents')
      .doc(id)
      .get(const GetOptions(source: Source.server))
      .timeout(const Duration(seconds: 15));
  final data = doc.data();
  return data == null ? null : Incident.fromMap(doc.id, data);
}

class IncidentAlertScreen extends StatefulWidget {
  const IncidentAlertScreen({
    super.key,
    required this.incidentId,
    required this.uid,
    required this.openChat,
    this.load = _readIncident,
  });
  final String incidentId;
  final String uid;
  final bool openChat;
  final IncidentAlertLoader load;

  @override
  State<IncidentAlertScreen> createState() => _IncidentAlertScreenState();
}

class _IncidentAlertScreenState extends State<IncidentAlertScreen> {
  late Future<Incident?> _incident;

  @override
  void initState() {
    super.initState();
    _incident = widget.load(widget.incidentId);
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Incident?>(
      future: _incident,
      builder: (context, snapshot) {
        final loading = snapshot.connectionState != ConnectionState.done;
        final error = snapshot.error;
        final denied =
            error is FirebaseException &&
            [
              'permission-denied',
              'unauthenticated',
              'not-found',
            ].contains(error.code);
        final retry = !loading && error != null && !denied;
        final incident = snapshot.data;
        if (!loading &&
            error == null &&
            incident != null &&
            incident.id == widget.incidentId &&
            incident.participantIds.contains(widget.uid)) {
          return widget.openChat
              ? IncidentChatScreen(incident: incident)
              : IncidentDetailsScreen(incident: incident);
        }
        return Scaffold(
          appBar: AppBar(title: const Text('Zgłoszenie')),
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: loading
                  ? const CircularProgressIndicator()
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          retry
                              ? 'Nie udało się pobrać zgłoszenia. Sprawdź połączenie.'
                              : 'To zgłoszenie jest niedostępne na tym koncie.',
                          textAlign: TextAlign.center,
                        ),
                        if (retry)
                          TextButton(
                            onPressed: () {
                              final next = widget.load(widget.incidentId);
                              setState(() {
                                _incident = next;
                              });
                            },
                            child: const Text('Spróbuj ponownie'),
                          ),
                      ],
                    ),
            ),
          ),
        );
      },
    );
  }
}
