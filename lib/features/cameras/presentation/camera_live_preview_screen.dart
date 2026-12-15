import 'dart:async';
import 'dart:math' as math;

import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../../../core/services/live_preview_frame.dart';
import '../data/camera_live_preview_service.dart';
import '../domain/camera.dart';

class CameraLivePreviewScreen extends StatefulWidget {
  const CameraLivePreviewScreen({super.key, required this.camera});

  final Camera camera;

  @override
  State<CameraLivePreviewScreen> createState() =>
      _CameraLivePreviewScreenState();
}

class _CameraLivePreviewScreenState extends State<CameraLivePreviewScreen>
    with WidgetsBindingObserver {
  late final _service = CameraLivePreviewService(widget.camera.id);
  StreamSubscription<LivePreviewFrame?>? _frames;
  Timer? _keepAlive;
  Timer? _sessionExpiry;
  Timer? _frameExpiry;
  Timer? _waitingForPicture;
  String? _sessionId;
  int _generation = 0;
  bool _connecting = false;
  MemoryImage? _picture;
  String _message = 'Łączenie z Bridge’em…';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_connect());
  }

  Future<void> _connect() async {
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    if (_connecting ||
        _sessionId != null ||
        (lifecycle != null && lifecycle != AppLifecycleState.resumed)) {
      return;
    }
    final generation = ++_generation;
    setState(() {
      _message = 'Łączenie z Bridge’em…';
      _connecting = true;
    });
    try {
      final session = await _service.start();
      if (!mounted || generation != _generation) {
        await _stop(session.id);
        return;
      }
      _sessionId = session.id;
      _message = 'Czekam na obraz z Bridge’a…';
      _waitForPicture();
      _frames = _service
          .watch(session.id)
          .listen(
            (frame) {
              if (_sessionId == session.id) _showFrame(frame);
            },
            onError: (Object _) {
              if (_sessionId == session.id) {
                _end('Utracono połączenie z podglądem.');
              }
            },
          );
      _keepAlive = Timer.periodic(
        const Duration(seconds: 15),
        (_) => unawaited(_renew(session.id)),
      );
      _sessionExpiry = Timer(
        session.expiresAt.difference(DateTime.now()),
        () => _end('Sesja podglądu wygasła.'),
      );
    } catch (error) {
      if (mounted && generation == _generation) {
        final message =
            error is FirebaseFunctionsException &&
                (error.code == 'failed-precondition' ||
                    error.code == 'not-found')
            ? error.message
            : null;
        _end(message ?? 'Nie udało się uruchomić podglądu.');
      }
    } finally {
      if (mounted) setState(() => _connecting = false);
    }
  }

  Future<void> _renew(String sessionId) async {
    try {
      await _service.renew(sessionId);
    } on FirebaseFunctionsException catch (error) {
      if (_sessionId == sessionId &&
          const {
            'failed-precondition',
            'not-found',
            'permission-denied',
            'unauthenticated',
          }.contains(error.code)) {
        _end('Sesja podglądu wygasła.');
      }
    } on StateError {
      if (_sessionId == sessionId) _end('Sesja logowania wygasła.');
    }
  }

  void _showFrame(LivePreviewFrame? frame) {
    _frameExpiry?.cancel();
    final remaining = frame?.validUntil.difference(DateTime.now());
    if (frame == null || remaining == null || remaining <= Duration.zero) {
      _clearFrame();
      return;
    }
    _waitingForPicture?.cancel();
    _waitingForPicture = null;
    setState(() => _setPicture(MemoryImage(frame.jpeg)));
    _frameExpiry = Timer(
      Duration(milliseconds: math.min(12000, remaining.inMilliseconds)),
      _clearFrame,
    );
  }

  void _clearFrame() {
    setState(() => _setPicture(null));
    _waitForPicture();
  }

  void _waitForPicture() {
    _waitingForPicture ??= Timer(
      const Duration(seconds: 30),
      () => _end('Bridge nie przesyła obrazu z kamery.'),
    );
  }

  void _setPicture(MemoryImage? picture) {
    unawaited(_picture?.evict());
    _picture = picture;
  }

  Future<void> _stop(String sessionId) async {
    try {
      await _service.stop(sessionId);
    } catch (_) {
      // The Bridge grant also expires when the viewer stops renewing it.
    }
  }

  void _release() {
    _generation++;
    final sessionId = _sessionId;
    _sessionId = null;
    _keepAlive?.cancel();
    _sessionExpiry?.cancel();
    _frameExpiry?.cancel();
    _waitingForPicture?.cancel();
    _waitingForPicture = null;
    unawaited(_frames?.cancel());
    _frames = null;
    _setPicture(null);
    if (sessionId != null) unawaited(_stop(sessionId));
  }

  void _end(String message) {
    _release();
    setState(() => _message = message);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed &&
        (_sessionId != null || _connecting)) {
      _end('Podgląd wstrzymany.');
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _release();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final picture = _picture;
    return Scaffold(
      appBar: AppBar(title: Text(widget.camera.name)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              'Podgląd zdalny',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 12),
            AspectRatio(
              aspectRatio: 16 / 9,
              child: ColoredBox(
                color: Colors.black87,
                child: picture == null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Text(
                            _message,
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.white),
                          ),
                        ),
                      )
                    : Image(
                        image: picture,
                        fit: BoxFit.contain,
                        gaplessPlayback: true,
                      ),
              ),
            ),
            const SizedBox(height: 8),
            const Text('Klatki JPEG bez dźwięku'),
            if (!_connecting && _sessionId == null) ...[
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: _connect,
                icon: const Icon(Icons.refresh),
                label: const Text('Połącz ponownie'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
