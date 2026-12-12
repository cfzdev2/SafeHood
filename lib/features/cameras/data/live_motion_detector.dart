import 'dart:typed_data';

/// Detects sustained local changes, while ignoring a brightness shift affecting
/// the whole picture. Only the downscaled luminance samples are retained here.
class LiveMotionDetector {
  static const width = 64;
  static const height = 36;
  static const pixels = width * height;

  final _deltas = Uint16List(511);
  final _regions = Uint16List(4);
  final _edges = Uint16List(4);
  Uint8List? _previous;
  int _changesInARow = 0;
  int _quietFrames = 0;
  bool _episode = false;

  bool get hasPendingMotion => _changesInARow > 0 && !_episode;

  void reset() {
    _previous = null;
    _changesInARow = 0;
    _quietFrames = 0;
    _episode = false;
  }

  /// Converts a decoded MJPEG preview frame to the same luminance grid as RTSP.
  bool addRgba(Uint8List rgba, int sourceWidth, int sourceHeight) {
    if (sourceWidth <= 0 ||
        sourceHeight <= 0 ||
        rgba.length != sourceWidth * sourceHeight * 4) {
      return false;
    }
    final sample = Uint8List(pixels);
    for (var y = 0; y < height; y++) {
      final row = (y * sourceHeight ~/ height) * sourceWidth;
      for (var x = 0; x < width; x++) {
        final i = 4 * (row + x * sourceWidth ~/ width);
        sample[y * width + x] =
            (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) >> 8;
      }
    }
    return add(sample);
  }

  bool add(Uint8List frame) {
    if (frame.length != pixels) return false;
    var low = 255;
    var high = 0;
    for (final value in frame) {
      if (value < low) low = value;
      if (value > high) high = value;
    }
    if ((high < 6 || low > 249) && high - low <= 3) {
      // Some decoders briefly show an empty frame when reconnecting.
      reset();
      return false;
    }

    final previous = _previous;
    if (previous == null) {
      _previous = frame;
      return false;
    }
    _deltas.fillRange(0, _deltas.length, 0);
    var brightened = 0;
    var darkened = 0;
    for (var i = 0; i < pixels; i++) {
      final delta = frame[i] - previous[i];
      _deltas[delta + 255]++;
      if (delta >= 24) brightened++;
      if (delta <= -24) darkened++;
    }
    // A large local object should not set the exposure correction for the
    // rest of the image. The median follows the unchanged background.
    var bin = 0;
    var seen = _deltas[0];
    while (seen < pixels ~/ 2) {
      seen += _deltas[++bin];
    }
    var upper = bin;
    if (seen == pixels ~/ 2) {
      while (_deltas[++upper] == 0) {}
    }
    final exposure = (bin + upper - 510) ~/ 2;
    _regions.fillRange(0, _regions.length, 0);
    _edges.fillRange(0, _edges.length, 0);
    var changed = 0;
    for (var i = 0; i < pixels; i++) {
      if ((frame[i] - previous[i] - exposure).abs() < 24) continue;
      changed++;
      final x = i % width;
      final region = (i >= pixels ~/ 2 ? 2 : 0) + (x >= width ~/ 2 ? 1 : 0);
      _regions[region]++;
      if (x < 4 || x >= width - 4) _edges[region]++;
    }
    // Exposure and night-mode changes can affect only the brighter or darker
    // parts of a scene, but tend to act in one direction across all regions.
    final rawChanges = brightened + darkened;
    final oneDirection =
        rawChanges > 0 &&
        (brightened * 10 >= rawChanges * 9 || darkened * 10 >= rawChanges * 9);
    final widespread =
        oneDirection &&
        _regions.every((region) => region * 100 >= (pixels ~/ 4) * 35) &&
        _edges.every((edge) => edge >= height ~/ 2);
    final sceneCut =
        rawChanges * 100 >= pixels * 80 &&
        brightened * 100 >= pixels * 15 &&
        darkened * 100 >= pixels * 15;
    if (changed * 100 >= pixels * 80 || sceneCut || widespread) {
      reset();
      _previous = frame;
      return false;
    }
    final moving = changed * 100 >= pixels * 7;

    if (_episode) {
      _previous = frame;
      _quietFrames = moving ? 0 : _quietFrames + 1;
      if (_quietFrames >= 3) {
        _quietFrames = 0;
        _episode = false;
      }
      return false;
    }
    if (!moving) {
      _previous = frame;
      _changesInARow = 0;
      return false;
    }
    // Keep the baseline for another sample so a single damaged frame doesn't
    // both trigger detection and change the reference for the next sample.
    if (++_changesInARow < 2) return false;
    _previous = frame;
    _changesInARow = 0;
    _episode = true;
    return true;
  }
}
