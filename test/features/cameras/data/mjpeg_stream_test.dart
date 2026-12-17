import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;
import 'package:flutter_test/flutter_test.dart';
import 'package:safehood/features/cameras/data/mjpeg_stream.dart';
import 'package:safehood/features/cameras/data/local_camera_auto_setup.dart';
import 'package:safehood/features/cameras/data/local_camera_registration.dart';
import 'package:safehood/features/cameras/data/camera_discovery_service.dart';
import 'package:safehood/features/cameras/data/local_camera_store.dart';
import 'package:safehood/features/cameras/domain/camera.dart';

// Real HTTP over loopback; the logical address remains a private camera IP.
class _LocalTransport extends HttpOverrides {}

void main() {
  test(
    'camera advertises a stream, fragmented HTTP frames decode, and the saved camera keeps the working URI private',
    () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      final client = _LocalTransport().createHttpClient(null);
      addTearDown(() async {
        client.close(force: true);
        await server.close(force: true);
      });
      client.connectionFactory = (_, _, _) =>
          Socket.startConnect(InternetAddress.loopbackIPv4, server.port);
      final samples = [
        for (final s in [
          '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYxLjE5LjEwMQD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABNAAEBAAAAAAAAAAAAAAAAAAAABgEBAQEAAAAAAAAAAAAAAAAAAAYHEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAIAAgAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AiwEo38AAAAAB/9k=',
          '/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYxLjE5LjEwMQD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABNAAEBAAAAAAAAAAAAAAAAAAAABwEBAQEAAAAAAAAAAAAAAAAAAAUHEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAIAAgAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AjgDf0sAAAAAB/9k=',
        ])
          base64Decode(s),
      ];
      server.listen((req) async {
        final r = req.response;
        if (req.uri.path != '/nonstandard/video.mjpg') {
          r.statusCode = 404;
          await r.close();
          return;
        }
        r.headers.contentType = ContentType.parse(
          'multipart/x-mixed-replace; boundary="cam"',
        );
        for (final sample in samples) {
          r.add(ascii.encode('--cam\r\nContent-Type: image/jpeg\r\n\r\n'));
          r.add(sample.sublist(0, 5));
          await r.flush();
          r.add(sample.sublist(5));
          r.add([13, 10]);
        }
        r.add(ascii.encode('--cam--\r\n'));
        await r.close();
      });
      final page = Uri.parse('http://192.168.10.8:8080/');
      final streams = mjpegPageStreams(
        page,
        '<img src="http://10.2.3.4/video.mjpg"><img src="/thumb.jpg"><img src="/nonstandard/video.mjpg">',
      );
      final device = DetectedCamera(
        deviceId: 'test',
        displayName: 'Test',
        brand: 'Test',
        model: 'Test',
        ipAddress: page.host,
        connectionType: CameraConnectionType.mjpeg,
        advertisedStreams: streams.toSet(),
        openPorts: {8080},
      );
      expect(canTryLocalCamera(device), isTrue);
      final uri = localCameraStreamCandidates(device, null).first;
      expect(uri, page.resolve('/nonstandard/video.mjpg'));
      final frames = await mjpegFrames(
        client,
        uri,
      ).take(2).toList().timeout(const Duration(seconds: 5));
      final pixels = <int>[];
      for (final frame in frames) {
        final codec = await ui.instantiateImageCodec(frame);
        final img = (await codec.getNextFrame()).image;
        final data = await img.toByteData(format: ui.ImageByteFormat.rawRgba);
        pixels.add(data!.getUint8(0));
        img.dispose();
        codec.dispose();
      }
      expect(pixels[0], isNot(pixels[1]));
      final registration = LocalCameraRegistration.fromPreview(
        source: LocalCameraSource(name: 'Test', uri: uri),
        location: 'Dom',
        detected: device,
      );
      expect(registration.camera.connectionType, CameraConnectionType.mjpeg);
      expect(registration.connection.mjpegUri, uri);
      expect(registration.connection.rtspUri, isNull);
      expect(registration.camera.toMap().toString(), isNot(contains(uri.path)));
      expect(registration.camera.motionDetectionEnabled, isFalse);
    },
  );
  test('go2rtc sources use a single configured name', () {
    final uri = Uri.parse('http://192.168.10.8:1984/api/stream.mjpeg');
    expect(
      go2rtcMjpegSource(uri.replace(query: 'src=front-door')),
      'front-door',
    );
    for (final query in [
      'src=front-door&src=other',
      'src=front-door&width=640',
      'src=rtsp%3A%2F%2F192.168.10.9%2Flive',
    ]) {
      expect(go2rtcMjpegSource(uri.replace(query: query)), isNull);
    }
  });

  test('a still photo or HTML page never qualifies as a stream', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final client = _LocalTransport().createHttpClient(null);
    addTearDown(() async {
      client.close(force: true);
      await server.close(force: true);
    });
    client.connectionFactory = (_, _, _) =>
        Socket.startConnect(InternetAddress.loopbackIPv4, server.port);
    server.listen((req) {
      req.response.headers.contentType = ContentType.parse('image/jpeg');
      req.response.add([255, 216, 255, 217]);
      req.response.close();
    });
    await expectLater(
      mjpegFrames(client, Uri.parse('http://10.0.0.2/photo')).first,
      throwsFormatException,
    );
    expect(parseLocalMjpeg('http://example.test/stream'), isNull);
    expect(parseLocalMjpeg('http://127.0.0.1/stream'), isNull);
  });
}
