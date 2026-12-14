import 'dart:async';
import 'dart:collection';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:firebase_app_installations/firebase_app_installations.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../../camera_events/data/camera_event_service.dart';
import '../presentation/widgets/mjpeg_view.dart';
import 'camera_service.dart';
import 'camera_monitoring_coordinator.dart';
import 'live_motion_detector.dart';
import 'live_motion_monitor.dart';

/// Samples the already decoded picture. Only frames from one uninterrupted
/// preview and one signed-in owner can contribute to an event.
class MjpegMotionMonitor extends ValueNotifier<LiveMotionStatus> {
  MjpegMotionMonitor(this.cameraId, this.playback)
    : super(LiveMotionStatus.off) {
    CameraMonitoringCoordinator.instance.addListener(_receiverChanged);
    playback.phase.addListener(_phaseChanged);
    playback.frame.addListener(_frameChanged);
    _installationId = _findInstallationId();
  }

  static bool get supported =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  static const _channel = MethodChannel('safehood/mjpeg_evidence');
  final String cameraId;
  final MjpegPlayback playback;
  final _clock = Stopwatch()..start();
  final _frames = Queue<({int ms, Uint8List rgba})>();
  final _detector = LiveMotionDetector();
  StreamSubscription<bool>? _settings;
  late final Future<String?> _installationId;
  bool _requested = false;
  bool _enabled = false;
  bool _busy = false;
  int _generation = 0;
  int _nextSample = 0;
  int _nextEvent = 0;
  int _width = 0;
  int _height = 0;
  String? _owner;

  Future<String?> _findInstallationId() async {
    try {
      return await FirebaseInstallations.instance.getId().timeout(
        const Duration(seconds: 2),
      );
    } catch (_) {
      return null;
    }
  }

  void _phaseChanged() {
    if (playback.phase.value == MjpegPhase.live) {
      final owner = FirebaseAuth.instance.currentUser?.uid;
      if (owner == null) return;
      _owner = owner;
      final connection = _connection = Object();
      void configure(bool enabled) {
        if (!identical(connection, _connection)) return;
        _requested = enabled;
        _receiverChanged();
      }

      _settings = CameraService()
          .watchLiveMotionEnabled(cameraId)
          .listen(configure, onError: (Object _) => configure(false));
      return;
    }
    _disconnect();
    value = LiveMotionStatus.off;
  }

  void _receiverChanged() {
    final enabled =
        _requested &&
        !CameraMonitoringCoordinator.instance.independentlyMonitored(cameraId);
    if (_enabled == enabled) return;
    _enabled = enabled;
    _reset();
    value = enabled ? LiveMotionStatus.watching : LiveMotionStatus.off;
  }

  Object? _connection;

  void _reset() {
    _generation++;
    _frames.clear();
    _detector.reset();
    _nextSample = 0;
  }

  void _disconnect() {
    _connection = null;
    unawaited(_settings?.cancel());
    _settings = null;
    _owner = null;
    _requested = false;
    _enabled = false;
    _reset();
  }

  void _frameChanged() {
    final image = playback.frame.value;
    final ms = _clock.elapsedMilliseconds;
    if (!_enabled || _busy || image == null || ms < _nextSample) return;
    _nextSample = ms + 500;
    _busy = true;
    unawaited(
      _sample(image, ms, _generation).whenComplete(() => _busy = false),
    );
  }

  bool _current(int generation) =>
      _generation == generation &&
      _owner == FirebaseAuth.instance.currentUser?.uid;

  Future<void> _sample(ui.Image image, int ms, int generation) async {
    try {
      final scale = math.min(1.0, 320 / math.max(image.width, image.height));
      int size(int edge) => math.max(2, (edge * scale / 2).round() * 2);
      final w = size(image.width), h = size(image.height);
      if (_width != w ||
          _height != h ||
          (_frames.isNotEmpty && ms - _frames.last.ms > 1500)) {
        _frames.clear();
        _detector.reset();
      }
      _width = w;
      _height = h;
      final recorder = ui.PictureRecorder();
      ui.Canvas(recorder).drawImageRect(
        image,
        ui.Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble()),
        ui.Rect.fromLTWH(0, 0, w.toDouble(), h.toDouble()),
        ui.Paint()..filterQuality = ui.FilterQuality.low,
      );
      final picture = recorder.endRecording();
      late final ui.Image scaled;
      try {
        scaled = await picture.toImage(w, h);
      } finally {
        picture.dispose();
      }
      ByteData? data;
      try {
        data = await scaled.toByteData(format: ui.ImageByteFormat.rawRgba);
      } finally {
        scaled.dispose();
      }
      if (!_current(generation) || data == null) return;
      final rgba = data.buffer.asUint8List(
        data.offsetInBytes,
        data.lengthInBytes,
      );
      _frames.add((ms: ms, rgba: rgba));
      while (ms - _frames.first.ms > 3500) {
        _frames.removeFirst();
      }
      if (!_detector.addRgba(rgba, w, h) || ms < _nextEvent) return;
      _nextEvent = ms + 30000;
      value = LiveMotionStatus.saving;
      final occurredAt = DateTime.now();
      final result = await _channel.invokeMapMethod<String, dynamic>('encode', {
        'width': w,
        'height': h,
        'frames': [for (final frame in _frames) frame.rgba],
        'times': [for (final frame in _frames) frame.ms - _frames.first.ms],
      });
      if (!_current(generation)) return;
      final jpeg = result?['jpeg'] as Uint8List?;
      final clip = result?['mp4'] as Uint8List?;
      if (jpeg == null) throw StateError('Brak zdjęcia zdarzenia');
      final installationId = await _installationId;
      if (!_current(generation)) return;
      final owner = _owner;
      final events = CameraEventService();
      final saved = await events.ingestFromCamera(
        cameraId: cameraId,
        type: 'motion',
        source: 'phone-motion',
        occurredAt: occurredAt,
        phoneSnapshot: jpeg,
        recordingStarted: clip != null,
        localMotionAlert: true,
        localMotionDeviceId: installationId,
      );
      if (saved.localMotionAlertCameraName case final name?
          when owner == FirebaseAuth.instance.currentUser?.uid) {
        unawaited(_showAlert(saved.eventId, name));
      }
      var clipSaved = false;
      if (clip != null && owner == FirebaseAuth.instance.currentUser?.uid) {
        try {
          await events.attachPhoneMotionClip(
            cameraId: cameraId,
            eventId: saved.eventId,
            mp4: clip,
            prebufferMillis: result!['prebufferMillis'] as int,
          );
          clipSaved = true;
        } catch (error) {
          debugPrint('MJPEG clip upload: ${error.runtimeType}');
        }
      }
      if (_current(generation)) {
        value = clipSaved
            ? LiveMotionStatus.saved
            : LiveMotionStatus.savedWithoutClip;
      }
    } catch (error) {
      if (_current(generation)) value = LiveMotionStatus.saveFailed;
      debugPrint('MJPEG motion: ${error.runtimeType}');
    }
  }

  Future<void> _showAlert(String eventId, String cameraName) async {
    try {
      await _channel.invokeMethod<void>('notify', {
        'eventId': eventId,
        'cameraName': cameraName,
      });
    } catch (error) {
      debugPrint('MJPEG Android alert: ${error.runtimeType}');
    }
  }

  @override
  void dispose() {
    CameraMonitoringCoordinator.instance.removeListener(_receiverChanged);
    playback.phase.removeListener(_phaseChanged);
    playback.frame.removeListener(_frameChanged);
    _disconnect();
    super.dispose();
  }
}
