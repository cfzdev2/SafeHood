import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../data/incident_service.dart';
import '../domain/incident.dart';

Future<Incident?> showIncidentReportDialog(
  BuildContext context, {
  String? cameraId,
  String? cameraName,
}) {
  late final service = IncidentService();
  late final requestId = service.newIncidentRequestId();
  return showDialog<Incident>(
    context: context,
    barrierDismissible: false,
    builder: (_) => IncidentReportDialog(
      onSubmit: (title, description) => service.createIncident(
        cameraId: cameraId,
        cameraName: cameraName,
        requestId: requestId,
        title: title,
        description: description,
      ),
    ),
  );
}

class IncidentReportDialog extends StatefulWidget {
  const IncidentReportDialog({super.key, required this.onSubmit});

  final Future<Incident> Function(String title, String description) onSubmit;

  @override
  State<IncidentReportDialog> createState() => _IncidentReportDialogState();
}

class _IncidentReportDialogState extends State<IncidentReportDialog> {
  static const _incidentTypes = [
    'Podejrzana osoba',
    'Próba włamania',
    'Kradzież',
    'Podejrzany pojazd',
    'Nietypowa aktywność',
    'Inne',
  ];

  String _selectedType = _incidentTypes.first;
  final _description = TextEditingController();
  bool _submitting = false;
  String? _errorMessage;

  @override
  void dispose() {
    _description.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });

    try {
      final incident = await widget.onSubmit(
        _selectedType,
        _description.text.trim(),
      );
      if (mounted) Navigator.of(context).pop(incident);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        const shownCodes = {
          'already-exists',
          'failed-precondition',
          'invalid-argument',
          'not-found',
          'permission-denied',
          'unauthenticated',
        };
        _errorMessage =
            error is FirebaseFunctionsException &&
                shownCodes.contains(error.code)
            ? error.message
            : null;
        _errorMessage ??= 'Nie udało się wysłać zgłoszenia. Spróbuj ponownie.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_submitting,
      child: AlertDialog(
        title: const Text('Zgłoś problem'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              DropdownButtonFormField<String>(
                initialValue: _selectedType,
                decoration: const InputDecoration(
                  labelText: 'Rodzaj zdarzenia',
                  border: OutlineInputBorder(),
                ),
                items: [
                  for (final type in _incidentTypes)
                    DropdownMenuItem(value: type, child: Text(type)),
                ],
                onChanged: _submitting
                    ? null
                    : (type) {
                        if (type != null) setState(() => _selectedType = type);
                      },
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _description,
                enabled: !_submitting,
                maxLength: 500,
                minLines: 3,
                maxLines: 5,
                decoration: const InputDecoration(
                  labelText: 'Opis (opcjonalnie)',
                  border: OutlineInputBorder(),
                ),
              ),
              const Text(
                'Zgłoszenie będzie aktywne przez godzinę. Zobaczą je osoby, '
                'których zasięg obejmuje Twoją okolicę. Mogą wtedy wyświetlić '
                'Twój numer telefonu.',
              ),
              if (_errorMessage case final message?) ...[
                const SizedBox(height: 12),
                Text(
                  message,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: _submitting ? null : () => Navigator.of(context).pop(),
            child: const Text('Anuluj'),
          ),
          FilledButton(
            onPressed: _submitting ? null : _submit,
            child: Text(_submitting ? 'Wysyłanie…' : 'Wyślij zgłoszenie'),
          ),
        ],
      ),
    );
  }
}
