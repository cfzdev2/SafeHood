import 'dart:async';

import 'package:flutter/material.dart';

import 'package:video_player/video_player.dart';
import '../../incidents/data/incident_service.dart';
import '../data/camera_provider_factory.dart';
import '../data/camera_live_session.dart';
import '../data/live_motion_monitor.dart';
import '../data/local_camera_connection.dart';
import 'widgets/mjpeg_view.dart';
import '../domain/camera.dart';
import '../domain/camera_provider.dart';
import '../../camera_events/presentation/camera_event_history_screen.dart';
import 'camera_settings_screen.dart';
import 'widgets/camera_controls_panel.dart';
import 'widgets/camera_live_placeholder.dart';
import 'widgets/camera_live_refresh_button.dart';
import 'widgets/live_motion_status_tile.dart';
import 'camera_recordings_screen.dart';
import 'camera_snapshot_preview_screen.dart';
import '../data/camera_service.dart';
import '../../camera_events/presentation/camera_event_live_screen.dart';

class CameraDetailsScreen extends StatefulWidget {
  final Camera camera;

  const CameraDetailsScreen({
    super.key,
    required this.camera,
    this.loadMjpegUri,
  });

  final Future<Uri?> Function()? loadMjpegUri;

  @override
  State<CameraDetailsScreen> createState() => _CameraDetailsScreenState();
}

class _CameraDetailsScreenState extends State<CameraDetailsScreen>
    with WidgetsBindingObserver {
  late final CameraProvider _cameraProvider;
  late final Stream<CameraRuntimeState> _cameraStateStream;
  late final CameraService _cameraService = CameraService();
  final ScrollController _scrollController = ScrollController();

  CameraLiveSession? _video;
  MjpegPlayback? _mjpeg;
  CameraLiveSession get _liveSession => _video!;
  bool get _isMjpeg => _mjpeg != null;
  LiveMotionMonitor? _liveMotion;
  bool _liveSuspendedForCoveredRoute = false;

  bool _audioEnabled = true;
  bool _snapshotLoading = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _cameraProvider = CameraProviderFactory.create(widget.camera);

    _cameraStateStream = _cameraProvider.watchState();

    if (widget.camera.connectionType == CameraConnectionType.mjpeg) {
      _mjpeg = MjpegPlayback()..phase.addListener(_refreshLive);
    } else {
      _video = CameraLiveSession(
        _cameraProvider,
        onAvailabilityChanged: (online) =>
            unawaited(_persistCameraAvailability(online)),
      )..addListener(_refreshLive);
      _liveMotion = LiveMotionMonitor.attach(widget.camera, _liveSession);
    }
    _syncLiveActivity();
  }

  Future<void> _persistCameraAvailability(bool isOnline) async {
    try {
      await _cameraService.updateCameraAvailability(
        cameraId: widget.camera.id,
        isOnline: isOnline,
      );
    } catch (error) {
      debugPrint(
        'CAMERA AVAILABILITY ERROR '
        '[${widget.camera.id}]: ${error.runtimeType}',
      );
    }
  }

  void _refreshLive() {
    if (mounted) setState(() {});
  }

  void _syncLiveActivity([AppLifecycleState? lifecycle]) {
    final state = lifecycle ?? WidgetsBinding.instance.lifecycleState;
    final isForeground = state == null || state == AppLifecycleState.resumed;
    if (isForeground && !_liveSuspendedForCoveredRoute) {
      final mjpeg = _mjpeg;
      if (mjpeg != null) {
        if (mjpeg.phase.value == MjpegPhase.paused) _refreshMjpeg();
      } else {
        unawaited(_liveSession.resume());
      }
    } else {
      unawaited(_suspendLive());
    }
  }

  void _refreshMjpeg() {
    unawaited(
      _mjpeg!.connect(
        widget.loadMjpegUri ??
            () async {
              final connection = await const LocalCameraConnectionStore().read(
                widget.camera.id,
              );
              return connection.mjpegUri;
            },
      ),
    );
  }

  Future<void> _suspendLive() async {
    if (_mjpeg case final mjpeg?) {
      mjpeg.pause();
    } else {
      await _liveSession.suspend();
    }
  }

  Future<T?> _pushWithoutBackgroundLive<T>(
    Route<T> route, {
    bool Function(T? result)? shouldResume,
  }) async {
    if (_liveSuspendedForCoveredRoute) return null;
    _liveSuspendedForCoveredRoute = true;
    await _suspendLive();

    if (!mounted) return null;

    T? result;
    try {
      result = await Navigator.of(context).push<T>(route);
      return result;
    } finally {
      if (mounted && (shouldResume?.call(result) ?? true)) {
        _liveSuspendedForCoveredRoute = false;
        _syncLiveActivity();
      }
    }
  }

  Future<void> _toggleAudio() async {
    final controller = _liveSession.controller;

    if (controller == null || !controller.value.isInitialized) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Strumień LIVE nie jest '
            'jeszcze gotowy.',
          ),
        ),
      );

      return;
    }

    final nextValue = !_audioEnabled;

    try {
      await _liveSession.setVolume(nextValue ? 1 : 0);

      if (!mounted) {
        return;
      }

      setState(() {
        _audioEnabled = nextValue;
      });
    } catch (error) {
      if (!mounted) {
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Nie udało się zmienić '
            'dźwięku. Spróbuj ponownie.',
          ),
        ),
      );
    }
  }

  Future<void> _takeSnapshot() async {
    if (_snapshotLoading) {
      return;
    }

    setState(() {
      _snapshotLoading = true;
    });

    try {
      if (_mjpeg case final mjpeg?) {
        final bytes = mjpeg.snapshot;
        if (bytes == null) return;
        final capturedAt = DateTime.now();
        await _pushWithoutBackgroundLive<void>(
          MaterialPageRoute<void>(
            builder: (_) => CameraSnapshotPreviewScreen.local(
              camera: widget.camera,
              bytes: bytes,
              capturedAt: capturedAt,
            ),
          ),
        );
        return;
      }
      if (_cameraProvider is CameraSnapshotSource) {
        final source = _cameraProvider as CameraSnapshotSource;
        final snapshot = await source.captureSnapshot();

        if (!mounted) {
          return;
        }

        await _pushWithoutBackgroundLive<void>(
          MaterialPageRoute<void>(
            builder: (_) => CameraSnapshotPreviewScreen(
              camera: widget.camera,
              snapshot: snapshot,
            ),
          ),
        );

        return;
      }

      await _cameraProvider.takeSnapshot();

      if (!mounted) {
        return;
      }

      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Snapshot wykonany.')));
    } catch (error) {
      if (!mounted) {
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Nie udało się wykonać zdjęcia. Spróbuj ponownie.'),
        ),
      );
    } finally {
      if (mounted) {
        setState(() {
          _snapshotLoading = false;
        });
      }
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _syncLiveActivity(state);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _video?.removeListener(_refreshLive);
    _liveMotion?.dispose();
    _video?.dispose();
    if (_mjpeg case final mjpeg?) {
      mjpeg.phase.removeListener(_refreshLive);
      mjpeg.dispose();
      unawaited(_cameraProvider.dispose());
    }
    _scrollController.dispose();
    super.dispose();
  }

  String _statusLabel(CameraRuntimeState state) {
    if (_mjpeg case final mjpeg?) {
      return switch (mjpeg.phase.value) {
        MjpegPhase.live => 'LIVE',
        MjpegPhase.connecting => 'Łączenie…',
        MjpegPhase.paused => 'Wstrzymano',
        MjpegPhase.failed || MjpegPhase.missingAddress => 'Brak podglądu',
      };
    }
    if (_liveSession.phase == CameraLivePhase.adjustingQuality) {
      return 'Dopasowanie obrazu…';
    }
    if (_liveSession.phase == CameraLivePhase.reconnecting ||
        _liveSession.phase == CameraLivePhase.retryScheduled) {
      return 'Wznawianie…';
    }
    if (_liveSession.isConnecting || state.isConnecting) return 'Łączenie…';
    if (_liveSession.error != null) return 'Brak podglądu';

    if (!state.isOnline) {
      return 'Offline';
    }

    if (state.isLive) {
      return 'LIVE';
    }

    return 'Gotowa';
  }

  Color _statusColor(CameraRuntimeState state) {
    if (_mjpeg case final mjpeg?) {
      return switch (mjpeg.phase.value) {
        MjpegPhase.live => Colors.green,
        MjpegPhase.connecting => Colors.orange,
        MjpegPhase.paused => Colors.white70,
        MjpegPhase.failed || MjpegPhase.missingAddress => Colors.red,
      };
    }
    if (_liveSession.isConnecting ||
        _liveSession.phase == CameraLivePhase.retryScheduled ||
        state.isConnecting) {
      return Colors.orange;
    }
    if (_liveSession.error != null) return Colors.red;

    if (!state.isOnline) {
      return Colors.red;
    }

    if (state.isLive) {
      return Colors.green;
    }

    return Colors.blue;
  }

  Future<void> _setMotionDetection(bool enabled) async {
    try {
      await _cameraProvider.setMotionDetection(enabled);
    } catch (error) {
      if (!mounted) {
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Nie udało się zmienić '
            'wykrywania ruchu. Spróbuj ponownie.',
          ),
        ),
      );
    }
  }

  Future<void> _openCameraSettings() async {
    final cameraDeleted = await _pushWithoutBackgroundLive<bool>(
      MaterialPageRoute<bool>(
        builder: (_) => CameraSettingsScreen(camera: widget.camera),
      ),
      shouldResume: (result) => result != true,
    );

    if (cameraDeleted != true || !mounted) {
      return;
    }

    Navigator.of(context).pop();
  }

  Future<void> _reportProblem(BuildContext context) async {
    final result = await showDialog<_IncidentFormResult>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) {
        return const _ReportIncidentDialog();
      },
    );

    if (result == null || !context.mounted) {
      return;
    }

    try {
      await IncidentService().createIncident(
        cameraId: widget.camera.id,
        cameraName: widget.camera.name,
        title: result.title,
        description: result.description,
      );

      if (!context.mounted) {
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Zgłoszenie zostało utworzone.')),
      );
    } catch (error) {
      if (!context.mounted) {
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Nie udało się utworzyć '
            'zgłoszenia. Spróbuj ponownie.',
          ),
        ),
      );
    }
  }

  Future<void> _openLiveFullscreen() async {
    if (_mjpeg case final mjpeg?) {
      await Navigator.of(context).push<void>(
        MaterialPageRoute<void>(
          builder: (_) => CameraFullscreenLiveView.picture(
            buildPicture: (_) => _mjpegPicture(mjpeg),
            onRefresh: _refreshMjpeg,
          ),
        ),
      );
      return;
    }
    final controller = _liveSession.controller;

    if (controller == null || !controller.value.isInitialized) {
      return;
    }

    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => CameraFullscreenLiveView.live(session: _liveSession),
      ),
    );
  }

  Widget _mjpegPicture(MjpegPlayback mjpeg) => ValueListenableBuilder(
    valueListenable: mjpeg.phase,
    builder: (context, phase, child) => switch (phase) {
      MjpegPhase.live => MjpegSurface(playback: mjpeg),
      MjpegPhase.connecting => const Center(child: CircularProgressIndicator()),
      MjpegPhase.paused => const SizedBox.shrink(),
      MjpegPhase.missingAddress => const Padding(
        padding: EdgeInsets.all(28),
        child: Center(
          child: Text(
            'Adres obrazu nie jest zapisany na tym telefonie.',
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.white70),
          ),
        ),
      ),
      MjpegPhase.failed => const Padding(
        padding: EdgeInsets.all(28),
        child: Center(
          child: Text(
            'Nie udało się odebrać obrazu. Sprawdź Wi-Fi kamery i odśwież podgląd.',
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.white70),
          ),
        ),
      ),
    },
  );

  Widget _buildLivePreview() {
    if (_mjpeg case final mjpeg?) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: Stack(
          fit: StackFit.expand,
          children: [
            _mjpegPicture(mjpeg),
            Positioned(
              top: 8,
              right: 8,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    onPressed: mjpeg.phase.value == MjpegPhase.connecting
                        ? null
                        : _refreshMjpeg,
                    tooltip: 'Odśwież podgląd',
                    style: IconButton.styleFrom(
                      foregroundColor: Colors.white,
                      backgroundColor: Colors.black54,
                    ),
                    icon: const Icon(Icons.refresh),
                  ),
                  IconButton(
                    onPressed: mjpeg.phase.value == MjpegPhase.live
                        ? _openLiveFullscreen
                        : null,
                    tooltip: 'Pełny ekran',
                    style: IconButton.styleFrom(
                      foregroundColor: Colors.white,
                      backgroundColor: Colors.black54,
                    ),
                    icon: const Icon(Icons.fullscreen),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    final controller = _liveSession.controller;
    if (controller == null) {
      return CameraLivePlaceholder(
        session: _liveSession,
        color: Colors.white70,
      );
    }

    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: Stack(
        fit: StackFit.expand,
        children: [
          FittedBox(
            fit: BoxFit.contain,
            child: SizedBox(
              width: controller.value.size.width,
              height: controller.value.size.height,
              child: VideoPlayer(controller),
            ),
          ),
          Positioned(
            top: 8,
            right: 8,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                CameraLiveRefreshButton(session: _liveSession),
                IconButton(
                  onPressed: _openLiveFullscreen,
                  tooltip: 'Pełny ekran',
                  style: IconButton.styleFrom(
                    foregroundColor: Colors.white,
                    backgroundColor: Colors.black54,
                  ),
                  icon: const Icon(Icons.fullscreen),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _openRecordings() async {
    final CameraRecordingsSource? source =
        _cameraProvider is CameraRecordingsSource
        ? _cameraProvider as CameraRecordingsSource
        : null;

    if (source == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Ta kamera nie udostępnia '
            'jeszcze nagrań.',
          ),
        ),
      );

      return;
    }

    await _pushWithoutBackgroundLive<void>(
      MaterialPageRoute<void>(
        builder: (_) {
          return CameraRecordingsScreen(camera: widget.camera, source: source);
        },
      ),
    );
  }

  Future<void> _openEventHistory() async {
    await _pushWithoutBackgroundLive<void>(
      MaterialPageRoute<void>(
        builder: (_) {
          return CameraEventHistoryScreen(
            cameraId: widget.camera.id,
            cameraName: widget.camera.name,
          );
        },
      ),
    );
  }

  Widget _buildScrollableBody(
    BuildContext context, {
    required List<Widget> children,
  }) {
    return SafeArea(
      top: false,
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: Scrollbar(
          controller: _scrollController,
          thumbVisibility: true,
          interactive: true,
          child: ListView(
            controller: _scrollController,
            padding: const EdgeInsets.all(16),
            children: children,
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final capabilities = _cameraProvider.capabilities;

    return StreamBuilder<CameraRuntimeState>(
      stream: _cameraStateStream,
      initialData: CameraRuntimeState.fromCamera(widget.camera),
      builder: (context, snapshot) {
        final state =
            snapshot.data ?? CameraRuntimeState.fromCamera(widget.camera);

        return Scaffold(
          appBar: AppBar(
            title: Text(widget.camera.name),
            actions: [
              IconButton(
                onPressed: _openCameraSettings,
                tooltip: 'Ustawienia kamery',
                icon: const Icon(Icons.settings_outlined),
              ),
            ],
          ),
          body: _buildScrollableBody(
            context,
            children: [
              AspectRatio(
                aspectRatio: 16 / 9,
                child: Container(
                  decoration: BoxDecoration(
                    color: Colors.black87,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Stack(
                    children: [
                      Positioned.fill(child: _buildLivePreview()),

                      Positioned(
                        top: 12,
                        left: 12,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.black54,
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                Icons.circle,
                                size: 9,
                                color: _statusColor(state),
                              ),
                              const SizedBox(width: 6),
                              Text(
                                _statusLabel(state),
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),

              const SizedBox(height: 20),

              Text(
                widget.camera.name,
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),

              const SizedBox(height: 4),

              Text(
                widget.camera.locationName,
                style: Theme.of(context).textTheme.bodyLarge,
              ),

              const SizedBox(height: 24),

              CameraControlsPanel(
                provider: _cameraProvider,
                state: state,
                audioEnabled: _audioEnabled,
                onToggleAudio: _toggleAudio,
              ),
              if (_isMjpeg)
                const ListTile(
                  leading: Icon(Icons.volume_off_outlined),
                  title: Text('Dźwięk i sterowanie'),
                  subtitle: Text('To połączenie przesyła tylko obraz.'),
                  enabled: false,
                ),
              if (_liveMotion case final motion?)
                LiveMotionStatusTile(monitor: motion),

              const SizedBox(height: 24),

              Card(
                child: Column(
                  children: [
                    if (_isMjpeg)
                      const ListTile(
                        leading: Icon(Icons.directions_run),
                        title: Text('Wykrywanie ruchu'),
                        subtitle: Text(
                          'Wykrywanie i alerty nie są jeszcze dostępne dla tego połączenia.',
                        ),
                        enabled: false,
                      )
                    else if (capabilities.supportsMotionDetection)
                      SwitchListTile(
                        secondary: const Icon(Icons.directions_run),
                        title: const Text('Wykrywanie ruchu'),
                        subtitle: Text(
                          state.motionDetectionEnabled
                              ? 'Włączone'
                              : 'Wyłączone',
                        ),
                        value: state.motionDetectionEnabled,
                        onChanged: state.isOnline
                            ? (enabled) {
                                _setMotionDetection(enabled);
                              }
                            : null,
                      ),

                    if (capabilities.supportsRecordings || _isMjpeg)
                      const Divider(height: 1),

                    ListTile(
                      leading: const Icon(Icons.history),
                      title: const Text('Historia wykryć'),
                      subtitle: const Text(
                        'Ruch, osoby, pojazdy i inne zdarzenia',
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: _openEventHistory,
                    ),

                    const Divider(height: 1),

                    if (_isMjpeg)
                      const ListTile(
                        leading: Icon(Icons.video_library_outlined),
                        title: Text('Nagrania'),
                        subtitle: Text(
                          'Nagrywanie zdarzeń nie jest jeszcze dostępne dla tego połączenia.',
                        ),
                        enabled: false,
                      )
                    else if (capabilities.supportsRecordings)
                      ListTile(
                        leading: const Icon(Icons.video_library_outlined),
                        title: const Text('Nagrania'),
                        subtitle: Text(
                          widget.camera.hasSdCard
                              ? 'Chmura i karta SD'
                              : 'Nagrania w chmurze',
                        ),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: state.isOnline ? _openRecordings : null,
                      ),

                    const Divider(height: 1),

                    ListTile(
                      leading: const Icon(Icons.info_outline),
                      title: const Text('Model'),
                      subtitle: Text(
                        '${widget.camera.brand} '
                        '${widget.camera.model}',
                      ),
                    ),
                    const Divider(height: 1),

                    ListTile(
                      leading: const Icon(Icons.router_outlined),
                      title: const Text('Typ połączenia'),
                      subtitle: Text(widget.camera.connectionType.name),
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 20),

              FilledButton.icon(
                onPressed: () {
                  _reportProblem(context);
                },
                icon: const Icon(Icons.warning_amber),
                label: const Padding(
                  padding: EdgeInsets.symmetric(vertical: 14),
                  child: Text('Zgłoś problem', style: TextStyle(fontSize: 16)),
                ),
              ),

              if (capabilities.supportsSnapshot || _isMjpeg)
                const SizedBox(height: 10),

              if (capabilities.supportsSnapshot || _isMjpeg)
                OutlinedButton.icon(
                  onPressed:
                      (_mjpeg?.phase.value == MjpegPhase.live ||
                              (!_isMjpeg && state.isOnline)) &&
                          !_snapshotLoading
                      ? _takeSnapshot
                      : null,
                  icon: _snapshotLoading
                      ? const SizedBox.square(
                          dimension: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.camera_alt_outlined),
                  label: Text(
                    _snapshotLoading
                        ? 'Wykonywanie zdjęcia...'
                        : 'Zrób zdjęcie',
                  ),
                ),

              const SizedBox(height: 10),

              OutlinedButton.icon(
                onPressed: _openCameraSettings,
                icon: const Icon(Icons.settings_outlined),
                label: const Text('Ustawienia kamery'),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _IncidentFormResult {
  final String title;
  final String description;

  const _IncidentFormResult({required this.title, required this.description});
}

class _ReportIncidentDialog extends StatefulWidget {
  const _ReportIncidentDialog();

  @override
  State<_ReportIncidentDialog> createState() => _ReportIncidentDialogState();
}

class _ReportIncidentDialogState extends State<_ReportIncidentDialog> {
  static const List<String> incidentTypes = [
    'Podejrzana osoba',
    'Próba włamania',
    'Kradzież',
    'Podejrzany pojazd',
    'Nietypowa aktywność',
    'Inne',
  ];

  String selectedType = incidentTypes.first;

  String description = '';
  bool isClosing = false;

  Future<void> _closeDialog({_IncidentFormResult? result}) async {
    if (isClosing) {
      return;
    }

    setState(() {
      isClosing = true;
    });

    FocusManager.instance.primaryFocus?.unfocus();

    await Future<void>.delayed(const Duration(milliseconds: 100));

    if (!mounted) {
      return;
    }

    Navigator.of(context).pop(result);
  }

  void _submit() {
    _closeDialog(
      result: _IncidentFormResult(
        title: selectedType,
        description: description.trim(),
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
              initialValue: selectedType,
              decoration: const InputDecoration(
                labelText: 'Rodzaj zdarzenia',
                border: OutlineInputBorder(),
              ),
              items: incidentTypes
                  .map(
                    (type) => DropdownMenuItem<String>(
                      value: type,
                      child: Text(type),
                    ),
                  )
                  .toList(),
              onChanged: isClosing
                  ? null
                  : (value) {
                      if (value == null) {
                        return;
                      }

                      setState(() {
                        selectedType = value;
                      });
                    },
            ),

            const SizedBox(height: 16),

            TextField(
              enabled: !isClosing,
              maxLines: 4,
              onChanged: (value) {
                description = value;
              },
              decoration: const InputDecoration(
                labelText: 'Opis (opcjonalnie)',
                hintText:
                    'Np. osoba chodzi przy '
                    'zaparkowanych samochodach...',
                border: OutlineInputBorder(),
              ),
            ),

            const SizedBox(height: 12),

            const Text(
              'Zgłoszenie będzie aktywne '
              'przez maksymalnie 60 minut.',
              style: TextStyle(fontSize: 12),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: isClosing
              ? null
              : () {
                  _closeDialog();
                },
          child: const Text('Anuluj'),
        ),
        FilledButton.icon(
          onPressed: isClosing ? null : _submit,
          icon: isClosing
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Icon(Icons.warning_amber),
          label: const Text('Utwórz zgłoszenie'),
        ),
      ],
    );
  }
}
