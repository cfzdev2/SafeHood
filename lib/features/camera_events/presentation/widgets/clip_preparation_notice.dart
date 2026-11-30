import 'dart:async';
import 'package:flutter/material.dart';

class ClipPreparationNotice extends StatefulWidget {
  const ClipPreparationNotice({
    super.key,
    required this.until,
    this.reporting = false,
  });
  final DateTime until;
  final bool reporting;

  @override
  State<ClipPreparationNotice> createState() => _ClipPreparationNoticeState();
}

class _ClipPreparationNoticeState extends State<ClipPreparationNotice>
    with WidgetsBindingObserver {
  Timer? _timer;
  bool _waiting = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _schedule();
  }

  void _schedule() {
    _timer?.cancel();
    final remaining = widget.until.difference(DateTime.now());
    _waiting = remaining > Duration.zero;
    if (!_waiting) return;
    const limit = Duration(minutes: 2);
    _timer = Timer(remaining > limit ? limit : remaining, () {
      if (mounted) {
        setState(() {
          _waiting = false;
        });
      }
    });
  }

  @override
  void didUpdateWidget(ClipPreparationNotice oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.until != oldWidget.until) _schedule();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed &&
        _waiting &&
        !widget.until.isAfter(DateTime.now())) {
      setState(_schedule);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: EdgeInsets.zero,
    leading: Icon(
      _waiting ? Icons.movie_creation_outlined : Icons.movie_outlined,
    ),
    title: Text(
      _waiting ? 'Przygotowywanie nagrania…' : 'Nagranie jeszcze nie dotarło',
    ),
    subtitle: _waiting
        ? Text(
            widget.reporting
                ? 'Możesz wysłać zgłoszenie bez filmu albo poczekać i go dołączyć.'
                : 'Film pojawi się tutaj automatycznie.',
          )
        : null,
  );
}
