import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import '../../data/mjpeg_stream.dart';

/// The owner removes this widget on backgrounding, closing the socket.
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
  final client = HttpClient();
  ui.Image? image;
  Timer? deadline;
  bool active = true;
  @override
  void initState() {
    super.initState();
    unawaited(_play());
  }

  void _lost() {
    if (!active) return;
    active = false;
    deadline?.cancel();
    client.close(force: true);
    widget.onLost();
  }

  Future<void> _play() async {
    deadline = Timer(const Duration(seconds: 6), _lost);
    final clock = Stopwatch()..start();
    int next = 0;
    int decoded = 0;
    try {
      await for (final bytes in mjpegFrames(client, widget.uri)) {
        if (!active) return;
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
          final frame = await codec.getNextFrame();
          if (!active) {
            frame.image.dispose();
            return;
          }
          final old = image;
          setState(() => image = frame.image);
          old?.dispose();
          if (++decoded == 2) widget.onReady();
          deadline?.cancel();
          deadline = Timer(const Duration(seconds: 6), _lost);
        } finally {
          codec?.dispose();
          descriptor?.dispose();
          buffer.dispose();
        }
      }
    } catch (_) {
      // Camera URLs may contain credentials. Do not log them.
    }
    _lost();
  }

  @override
  void dispose() {
    active = false;
    deadline?.cancel();
    client.close(force: true);
    image?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      RawImage(image: image, fit: BoxFit.contain);
}
