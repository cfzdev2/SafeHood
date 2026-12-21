import 'package:flutter/material.dart';

class CameraEventReportResult {
  final String title;
  final String description;

  const CameraEventReportResult({
    required this.title,
    required this.description,
  });
}

class CameraEventReportDialog extends StatefulWidget {
  const CameraEventReportDialog({super.key});

  @override
  State<CameraEventReportDialog> createState() =>
      _CameraEventReportDialogState();
}

class _CameraEventReportDialogState extends State<CameraEventReportDialog> {
  static const List<String> _incidentTypes = [
    'Podejrzana osoba',
    'Próba włamania',
    'Kradzież',
    'Podejrzany pojazd',
    'Nietypowa aktywność',
    'Inne',
  ];

  String _selectedType = _incidentTypes.first;

  final TextEditingController _descriptionController = TextEditingController();

  bool _closing = false;

  @override
  void dispose() {
    _descriptionController.dispose();
    super.dispose();
  }

  void _cancel() {
    if (_closing) {
      return;
    }

    setState(() {
      _closing = true;
    });

    Navigator.of(context).pop();
  }

  void _submit() {
    if (_closing) {
      return;
    }

    setState(() {
      _closing = true;
    });

    Navigator.of(context).pop(
      CameraEventReportResult(
        title: _selectedType,
        description: _descriptionController.text.trim(),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Zgłoś problem'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            DropdownButtonFormField<String>(
              initialValue: _selectedType,
              decoration: const InputDecoration(
                labelText: 'Rodzaj zdarzenia',
                border: OutlineInputBorder(),
              ),
              items: _incidentTypes.map((type) {
                return DropdownMenuItem<String>(value: type, child: Text(type));
              }).toList(),
              onChanged: _closing
                  ? null
                  : (value) {
                      if (value == null) {
                        return;
                      }

                      setState(() {
                        _selectedType = value;
                      });
                    },
            ),

            const SizedBox(height: 16),

            TextField(
              controller: _descriptionController,
              enabled: !_closing,
              maxLength: 500,
              minLines: 3,
              maxLines: 5,
              decoration: const InputDecoration(
                labelText: 'Opis (opcjonalnie)',
                hintText:
                    'Napisz krótko, '
                    'co się dzieje...',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Zgłoszenie zobaczą osoby, których zasięg obejmuje Twoją '
              'okolicę. Uczestnicy mogą wyświetlić Twój numer telefonu oraz '
              'dostępne zdjęcie i nagranie. Obraz na żywo udostępnisz osobno.',
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _closing ? null : _cancel,
          child: const Text('Anuluj'),
        ),
        FilledButton(
          onPressed: _closing ? null : _submit,
          child: const Text('Zgłoś'),
        ),
      ],
    );
  }
}
