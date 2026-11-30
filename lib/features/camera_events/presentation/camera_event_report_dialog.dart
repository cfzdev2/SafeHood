import 'package:flutter/material.dart';

import '../domain/camera_event.dart';
import 'widgets/clip_preparation_notice.dart';

class CameraEventReportResult {
  final String title;
  final String description;

  final bool attachClip;
  const CameraEventReportResult({
    required this.title,
    required this.description,
    required this.attachClip,
  });
}

class CameraEventReportDialog extends StatefulWidget {
  final CameraEvent? event;
  bool get canAttachClip => event?.privateClipPath != null;
  const CameraEventReportDialog({super.key, required this.event});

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
  bool _attachClip = false;

  @override
  void didUpdateWidget(CameraEventReportDialog oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.event?.privateClipPath != widget.event?.privateClipPath) {
      _attachClip = false;
    }
  }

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
        attachClip: widget.canAttachClip && _attachClip,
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
            if (widget.canAttachClip)
              CheckboxListTile(
                value: _attachClip,
                onChanged: _closing
                    ? null
                    : (v) => setState(() {
                        _attachClip = v == true;
                      }),
                title: const Text('Dołącz nagranie'),
                subtitle: const Text(
                  'Uczestnicy obejrzą tylko ten film, dopóki zgłoszenie jest aktywne.',
                ),
                contentPadding: EdgeInsets.zero,
              )
            else if (widget.event?.clipPendingUntil case final until?)
              ClipPreparationNotice(until: until, reporting: true),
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
