import 'package:flutter/material.dart';

import '../../data/camera_live_session.dart';
import '../../data/local_camera_connection.dart';

class CameraLivePlaceholder extends StatelessWidget {
  const CameraLivePlaceholder({
    super.key,
    required CameraLiveSession this.session,
    this.color,
  }) : connecting = false,
       errorMessage = null,
       onRetry = null;

  const CameraLivePlaceholder.connection({
    super.key,
    required this.connecting,
    this.errorMessage,
    this.onRetry,
    this.color,
  }) : session = null;

  final CameraLiveSession? session;
  final bool connecting;
  final String? errorMessage;
  final VoidCallback? onRetry;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final session = this.session;
    if (session?.isConnecting ?? connecting) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(color: color),
            const SizedBox(height: 12),
            Text(switch (session?.phase) {
              CameraLivePhase.reconnecting => 'Wznawianie podglądu…',
              CameraLivePhase.adjustingQuality =>
                'Dopasowywanie jakości obrazu…',
              _ => 'Łączenie z kamerą…',
            }, style: TextStyle(color: color)),
          ],
        ),
      );
    }

    final error = session?.error;
    if (error == null && errorMessage == null) {
      return Center(child: Icon(Icons.videocam_off_outlined, color: color));
    }

    final message =
        errorMessage ??
        switch (session?.phase) {
          CameraLivePhase.retryScheduled =>
            'Brak obrazu. SafeHood ponowi połączenie automatycznie.',
          _ when error is CameraConnectionIssue => error.message,
          _ => 'Nie udało się połączyć z kamerą.',
        };
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.videocam_off_outlined, color: color),
            const SizedBox(height: 8),
            Text(
              message,
              textAlign: TextAlign.center,
              style: TextStyle(color: color),
            ),
            const SizedBox(height: 8),
            FilledButton.icon(
              onPressed: session?.retry ?? onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('Połącz ponownie'),
            ),
          ],
        ),
      ),
    );
  }
}
