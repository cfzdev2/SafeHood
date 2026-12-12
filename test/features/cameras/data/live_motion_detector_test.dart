import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/cameras/data/live_motion_detector.dart';

Uint8List _frame({int light = 0, bool movement = false}) {
  return Uint8List.fromList(
    List.generate(LiveMotionDetector.pixels, (i) {
      final x = i % LiveMotionDetector.width;
      final y = i ~/ LiveMotionDetector.width;
      final background = 45 + x + light;
      return movement && x >= 18 && x < 42 && y >= 9 && y < 28
          ? background + 75
          : background;
    }),
  );
}

void main() {
  test('MJPEG uses RGB brightness and requires sustained local motion', () {
    final detector = LiveMotionDetector();
    const w = 160, h = 96;
    final idle = Uint8List(w * h * 4)..fillRange(0, w * h * 4, 80);
    final moving = Uint8List.fromList(idle);
    for (var y = 16; y < 64; y++) {
      for (var x = 20; x < 90; x++) {
        moving[(y * w + x) * 4 + 1] = 220;
      }
    }
    expect(detector.addRgba(idle, w, h), isFalse);
    expect(detector.addRgba(moving, w, h), isFalse);
    expect(detector.addRgba(moving, w, h), isTrue);
    detector.reset();
    expect(detector.addRgba(moving, w, h), isFalse);
  });

  test(
    'pending motion identifies the first changed frame and resets after a false candidate',
    () {
      final detector = LiveMotionDetector();
      detector.add(_frame());
      expect(detector.hasPendingMotion, isFalse);
      expect(detector.add(_frame(movement: true)), isFalse);
      expect(detector.hasPendingMotion, isTrue);
      detector.add(_frame());
      expect(detector.hasPendingMotion, isFalse);
      detector.add(_frame(movement: true));
      expect(detector.add(_frame(movement: true)), isTrue);
      expect(detector.hasPendingMotion, isFalse);
    },
  );

  test(
    'ignores an exposure step at the edges but detects a large central subject',
    () {
      final detector = LiveMotionDetector();
      final baseline = Uint8List(LiveMotionDetector.pixels)
        ..fillRange(0, LiveMotionDetector.pixels, 100);
      final nightMode = Uint8List.fromList(baseline);
      final subject = Uint8List.fromList(baseline);
      for (var y = 0; y < LiveMotionDetector.height; y++) {
        for (var x = 0; x < LiveMotionDetector.width; x++) {
          final i = y * LiveMotionDetector.width + x;
          if (y % 5 < 2) nightMode[i] = 180;
          if (y >= 6 && y < 30 && x >= 10 && x < 54) subject[i] = 200;
        }
      }
      for (final frame in [
        baseline,
        nightMode,
        nightMode,
        baseline,
        baseline,
      ]) {
        expect(detector.add(frame), isFalse);
        expect(detector.hasPendingMotion, isFalse);
      }
      expect(detector.add(subject), isFalse);
      expect(detector.hasPendingMotion, isTrue);
      expect(detector.add(subject), isTrue);
    },
  );

  test(
    'rebases a whole-frame discontinuity without raising a motion alarm',
    () {
      final detector = LiveMotionDetector();
      final first = Uint8List.fromList(
        List.generate(LiveMotionDetector.pixels, (i) => i.isEven ? 35 : 200),
      );
      final second = Uint8List.fromList(
        first.map((value) => 235 - value).toList(),
      );
      expect(detector.add(first), isFalse);
      expect(detector.add(second), isFalse);
      expect(detector.add(second), isFalse);
      expect(detector.add(first), isFalse);
      expect(detector.add(first), isFalse);
    },
  );

  test('ignores global brightness and a single damaged frame', () {
    final detector = LiveMotionDetector();
    expect(detector.add(_frame()), isFalse);
    expect(detector.add(_frame(light: 36)), isFalse);
    expect(detector.add(_frame(light: 36, movement: true)), isFalse);
    expect(detector.add(_frame(light: 36)), isFalse);
    expect(detector.add(Uint8List(LiveMotionDetector.pixels)), isFalse);
    expect(detector.add(_frame(light: 36, movement: true)), isFalse);
    expect(detector.add(_frame(light: 36, movement: true)), isFalse);
  });

  test('reports once per episode and again after the scene has settled', () {
    final detector = LiveMotionDetector();
    expect(detector.add(_frame()), isFalse);
    expect(detector.add(_frame(movement: true)), isFalse);
    expect(detector.add(_frame(movement: true)), isTrue);
    for (var i = 0; i < 5; i++) {
      expect(detector.add(_frame(movement: i.isEven)), isFalse);
    }
    for (var i = 0; i < 3; i++) {
      expect(detector.add(_frame(movement: true)), isFalse);
    }
    expect(detector.add(_frame()), isFalse);
    expect(detector.add(_frame()), isTrue);
  });
}
