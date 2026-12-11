import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;
import 'dart:typed_data';

import 'package:flutter/material.dart';
import '../../data/mjpeg_stream.dart';

enum MjpegPhase { paused, connecting, live, failed, missingAddress }

/// One socket and decoder shared by the inline and fullscreen surfaces.
class MjpegPlayback {
  final phase = ValueNotifier(MjpegPhase.paused);
  final frame = ValueNotifier<ui.Image?>(null);
  Uint8List? get snapshot => phase.value == MjpegPhase.live ? _snapshot : null;
  Uint8List? _snapshot;
  HttpClient? _client;
  Timer? _deadline;
  int _generation = 0;

  Future<void> connect(Future<Uri?> Function() loadUri) async {
    _reset();
    final generation = _generation;
    phase.value = MjpegPhase.connecting;
    try {
      final uri = await loadUri().timeout(const Duration(seconds: 3));
      if (_generation != generation) return;
      if (uri == null) {
        phase.value = MjpegPhase.missingAddress;
        return;
      }
      final client = _client = HttpClient();
      void setDeadline() {
        _deadline?.cancel();
        _deadline = Timer(const Duration(seconds: 6), () => _fail(generation));
      }

      setDeadline();
      final clock = Stopwatch()..start();
      var next = 0;
      var decoded = 0;
      await for (final bytes in mjpegFrames(client, uri)) {
        if (_generation != generation) return;
        if (clock.elapsedMilliseconds < next) continue;
        next = clock.elapsedMilliseconds + 80;
        final buffer = await ui.ImmutableBuffer.fromUint8List(bytes);
        ui.ImageDescriptor? descriptor;
        ui.Codec? codec;
        try {
          descriptor = await ui.ImageDescriptor.encoded(buffer);
          if (descriptor.width * descriptor.height > 12000000) break;
          codec = await descriptor.instantiateCodec(
            targetWidth: descriptor.width.clamp(1, 1280),
          );
          final image = (await codec.getNextFrame()).image;
          if (_generation != generation) {
            image.dispose();
            return;
          }
          final old = frame.value;
          _snapshot = bytes;
          frame.value = image;
          old?.dispose();
          setDeadline();
          if (++decoded == 2) phase.value = MjpegPhase.live;
        } finally {
          codec?.dispose();
          descriptor?.dispose();
          buffer.dispose();
        }
      }
    } catch (_) {
      // The URL may include camera credentials.
    }
    _fail(generation);
  }

  void _fail(int generation) {
    if (_generation != generation) return;
    _reset();
    phase.value = MjpegPhase.failed;
  }

  void _reset() {
    _generation++;
    _deadline?.cancel();
    _client?.close(force: true);
    _client = null;
    _snapshot = null;
    final old = frame.value;
    frame.value = null;
    old?.dispose();
  }

  void pause() {
    _reset();
    phase.value = MjpegPhase.paused;
  }

  void dispose() {
    _reset();
    frame.dispose();
    phase.dispose();
  }
}

class MjpegSurface extends StatelessWidget {
  const MjpegSurface({super.key, required this.playback});
  final MjpegPlayback playback;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
    valueListenable: playback.frame,
    builder: (context, image, child) =>
        RawImage(image: image, fit: BoxFit.contain),
  );
}

/// Stream verification used by the camera wizard.
class MjpegView extends StatefulWidget {
  const MjpegView({
    super.key,
    required this.uri,
    required this.onReady,
    required this.onLost,
  });
  final Uri uri;
  final VoidCallback onReady, onLost;

  @override
  State<MjpegView> createState() => _MjpegViewState();
}

class _MjpegViewState extends State<MjpegView> {
  final _playback = MjpegPlayback();

  @override
  void initState() {
    super.initState();
    _playback.phase.addListener(_onPhase);
    unawaited(_playback.connect(() async => widget.uri));
  }

  void _onPhase() {
    switch (_playback.phase.value) {
      case MjpegPhase.live:
        widget.onReady();
      case MjpegPhase.failed || MjpegPhase.missingAddress:
        widget.onLost();
      case MjpegPhase.paused || MjpegPhase.connecting:
        break;
    }
  }

  @override
  void dispose() {
    _playback.phase.removeListener(_onPhase);
    _playback.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MjpegSurface(playback: _playback);
}
