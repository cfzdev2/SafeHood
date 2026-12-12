import 'package:flutter/material.dart';

import '../../data/camera_live_session.dart';

/// Reopens a local stream that is connected but displaying an unusable image.
class CameraLiveRefreshButton extends StatelessWidget {
  const CameraLiveRefreshButton({
    super.key,
    required CameraLiveSession this.session,
  }) : onRefresh = null;

  const CameraLiveRefreshButton.action({super.key, required this.onRefresh})
    : session = null;

  final CameraLiveSession? session;
  final VoidCallback? onRefresh;

  @override
  Widget build(BuildContext context) {
    final session = this.session;
    if (session != null && !session.canRefresh) return const SizedBox.shrink();
    return IconButton(
      onPressed: session?.refresh ?? onRefresh,
      tooltip: 'Odśwież podgląd',
      style: IconButton.styleFrom(
        foregroundColor: Colors.white,
        backgroundColor: Colors.black54,
      ),
      icon: const Icon(Icons.refresh),
    );
  }
}
