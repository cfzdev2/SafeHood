import 'package:flutter/material.dart';

import '../../domain/app_user.dart';

class IncidentRadiusSetting extends StatefulWidget {
  const IncidentRadiusSetting({
    super.key,
    required this.radiusKm,
    required this.onSave,
  });

  final int radiusKm;
  final Future<void> Function(int) onSave;

  @override
  State<IncidentRadiusSetting> createState() => _IncidentRadiusSettingState();
}

class _IncidentRadiusSettingState extends State<IncidentRadiusSetting> {
  int? _draftKm;
  bool _saving = false;
  bool _saveFailed = false;

  @override
  void didUpdateWidget(covariant IncidentRadiusSetting oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_saving && _draftKm == widget.radiusKm) _draftKm = null;
  }

  Future<void> _save() async {
    final radius = _draftKm;
    if (_saving || radius == null || radius == widget.radiusKm) return;
    setState(() {
      _saving = true;
      _saveFailed = false;
    });
    try {
      await widget.onSave(radius);
      if (!mounted) return;
      setState(() {
        _draftKm = null;
        _saving = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _saveFailed = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final radius = _draftKm ?? widget.radiusKm;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Zasięg zgłoszeń',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            Text(
              'Odbierasz nowe zgłoszenia w promieniu $radius km od '
              'lokalizacji zapisanej w profilu.',
            ),
            Slider(
              min: AppUser.minIncidentRadiusKm.toDouble(),
              max: AppUser.maxIncidentRadiusKm.toDouble(),
              divisions:
                  AppUser.maxIncidentRadiusKm - AppUser.minIncidentRadiusKm,
              value: radius.toDouble(),
              label: '$radius km',
              semanticFormatterCallback: (value) => '${value.round()} km',
              onChanged: _saving
                  ? null
                  : (value) => setState(() {
                      _draftKm = value.round();
                      _saveFailed = false;
                    }),
            ),
            if (_saveFailed)
              Text(
                'Nie udało się zapisać zasięgu. Spróbuj ponownie.',
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            Align(
              alignment: AlignmentDirectional.centerEnd,
              child: FilledButton(
                onPressed: _saving || radius == widget.radiusKm ? null : _save,
                child: Text(_saving ? 'Zapisuję…' : 'Zapisz zasięg'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
