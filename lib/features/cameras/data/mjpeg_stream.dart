import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:mime/mime.dart';
import 'local_camera_store.dart';

Uri? parseLocalMjpeg(String text) {
  final uri = Uri.tryParse(text.trim());
  if (uri == null ||
      uri.scheme != 'http' ||
      parseLocalRtsp('rtsp://${uri.host}/') == null ||
      text.length > 2048 ||
      RegExp(r'[\x00-\x20\x7f\\]|%(?![\da-fA-F]{2})').hasMatch(text) ||
      uri.hasFragment ||
      uri.port < 1 ||
      uri.port > 65535) {
    return null;
  }
  return uri;
}

String? go2rtcMjpegSource(Uri uri) {
  if (uri.path != '/api/stream.mjpeg' || uri.queryParametersAll.length != 1) {
    return null;
  }
  final source = uri.queryParametersAll['src']?.singleOrNull;
  return source != null &&
          RegExp(r'^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$').hasMatch(source)
      ? source
      : null;
}

// Only use image links from the selected camera, on the same origin.
// A login page, thumbnail or icon is not evidence of live video.
List<Uri> mjpegPageStreams(Uri page, String html) {
  final result = <Uri>{};
  for (final m in RegExp(
    r'''<(?:img|source)\b[^>]{0,512}?\s+src\s*=\s*["']([^"'<>]{1,512})["']''',
    caseSensitive: false,
  ).allMatches(html)) {
    final path = m[1]!.replaceAll('&amp;', '&');
    if (!RegExp(
      r'mjpe?g|video|stream|action=stream',
      caseSensitive: false,
    ).hasMatch(path)) {
      continue;
    }
    final uri = page.resolveUri(Uri.tryParse(path) ?? Uri());
    if (uri.host == page.host &&
        uri.scheme == page.scheme &&
        uri.port == page.port &&
        uri.userInfo.isEmpty &&
        parseLocalMjpeg(uri.toString()) != null) {
      result.add(uri);
    }
    if (result.length == 2) break;
  }
  return result.toList();
}

Stream<Uint8List> mjpegFrames(HttpClient client, Uri uri) async* {
  if (parseLocalMjpeg(uri.toString()) == null) {
    throw const FormatException('Adres poza siecią lokalną.');
  }
  const timeout = Duration(seconds: 5);
  client.connectionTimeout = timeout;
  client.findProxy = (_) => 'DIRECT';
  final req = await client.getUrl(uri.replace(userInfo: '')).timeout(timeout);
  req.followRedirects = false;
  req.headers.set('Accept', 'multipart/x-mixed-replace');
  if (uri.userInfo.isNotEmpty) {
    final split = uri.userInfo.indexOf(':');
    if (split < 1) throw const FormatException('Nieprawidłowe dane logowania.');
    final user = Uri.decodeComponent(uri.userInfo.substring(0, split));
    final password = Uri.decodeComponent(uri.userInfo.substring(split + 1));
    req.headers.set(
      'Authorization',
      'Basic ${base64.encode(utf8.encode('$user:$password'))}',
    );
  }
  final res = await req.close().timeout(timeout);
  final type = res.headers.contentType;
  final boundary = type?.parameters['boundary'];
  if (res.statusCode != 200 ||
      type?.mimeType != 'multipart/x-mixed-replace' ||
      boundary == null ||
      boundary.isEmpty ||
      boundary.length > 70) {
    throw const FormatException('Brak transmisji obrazów.');
  }
  yield* parseMjpegParts(res.timeout(timeout), boundary);
}

Stream<Uint8List> parseMjpegParts(
  Stream<List<int>> data,
  String boundary,
) async* {
  const maxBytes = 2 * 1024 * 1024;
  var sinceFrame = 0;
  final limited = data.map((chunk) {
    sinceFrame += chunk.length;
    if (sinceFrame > maxBytes + 65536) {
      throw const FormatException('Za duża klatka.');
    }
    return chunk;
  });
  await for (final part in limited.transform(
    MimeMultipartTransformer(boundary),
  )) {
    final bytes = BytesBuilder(copy: false);
    await for (final chunk in part) {
      if (bytes.length + chunk.length > maxBytes) {
        throw const FormatException('Za duża klatka.');
      }
      bytes.add(chunk);
    }
    sinceFrame = 0;
    final b = bytes.takeBytes();
    if (b.length < 5 ||
        b[0] != 255 ||
        b[1] != 216 ||
        b[2] != 255 ||
        b[b.length - 2] != 255 ||
        b.last != 217) {
      throw const FormatException('Brak klatki JPEG.');
    }
    yield b;
  }
}
