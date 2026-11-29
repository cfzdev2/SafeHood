import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';

import '../domain/incident.dart';

class IncidentClipPanel extends StatefulWidget {
  const IncidentClipPanel({super.key, required this.incident});
  final Incident incident;

  @override
  State<IncidentClipPanel> createState() => _IncidentClipPanelState();
}

class _IncidentClipPanelState extends State<IncidentClipPanel>
    with WidgetsBindingObserver {
  static const _maxBytes = 6 * 1024 * 1024;
  VideoPlayerController? _player;
  Directory? _temp;
  Timer? _expiry;
  StreamSubscription<User?>? _auth;
  StreamSubscription<DocumentSnapshot<Map<String, dynamic>>>? _report;
  late final String? _uid;
  int _version = 0;
  bool _allowed = true;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _uid = FirebaseAuth.instance.currentUser?.uid;
    final i = widget.incident;
    _allowed =
        i.eventClipShared &&
        i.status == IncidentStatus.active &&
        i.participantIds.contains(_uid) &&
        (i.expiresAt?.isAfter(DateTime.now()) ?? false);
    if (!_allowed) return;
    _expiry = Timer(i.expiresAt!.difference(DateTime.now()), _revoke);
    _auth = FirebaseAuth.instance.authStateChanges().listen((user) {
      if (user?.uid != _uid) _revoke();
    });
    _report = FirebaseFirestore.instance
        .collection('incidents')
        .doc(i.id)
        .snapshots()
        .listen((snapshot) {
          final data = snapshot.data();
          if (data == null ||
              data['eventClipShared'] != true ||
              data['status'] != 'active' ||
              !(data['participantIds'] is List &&
                  (data['participantIds'] as List).contains(_uid))) {
            _revoke();
          }
        }, onError: (Object _) => _revoke());
  }

  void _revoke() {
    if (!mounted || !_allowed) return;
    _allowed = false;
    _reset();
  }

  void _reset() {
    _version++;
    final player = _player;
    final temp = _temp;
    _player = null;
    _temp = null;
    _loading = false;
    _error = null;
    unawaited(_cleanup(player, temp));
    if (mounted) setState(() {});
  }

  static Future<void> _cleanup(
    VideoPlayerController? player,
    Directory? temp,
  ) async {
    try {
      await player?.dispose();
    } finally {
      if (temp != null) {
        try {
          await temp.delete(recursive: true);
        } on FileSystemException {
          /* already removed */
        }
      }
    }
  }

  bool _current(int version) =>
      mounted &&
      _allowed &&
      _version == version &&
      FirebaseAuth.instance.currentUser?.uid == _uid &&
      (widget.incident.expiresAt?.isAfter(DateTime.now()) ?? false);

  Future<void> _open() async {
    if (!_allowed || _loading || _player != null) return;
    final version = ++_version;
    setState(() {
      _loading = true;
      _error = null;
    });
    Directory? temp;
    VideoPlayerController? player;
    try {
      final result =
          await FirebaseFunctions.instanceFor(region: 'europe-central2')
              .httpsCallable('getIncidentClip')
              .call({'incidentId': widget.incident.id});
      if (!_current(version)) return;
      final encoded = result.data['mp4Base64'];
      if (encoded is! String ||
          encoded.isEmpty ||
          encoded.length > 4 * ((_maxBytes + 2) ~/ 3)) {
        throw const FormatException();
      }
      final bytes = base64Decode(encoded);
      if (bytes.length < 100 || bytes.length > _maxBytes) {
        throw const FormatException();
      }
      temp = await Directory.systemTemp.createTemp('safehood-report-');
      final file = File('${temp.path}/clip.mp4');
      await file.writeAsBytes(bytes);
      if (!_current(version)) return;
      player = VideoPlayerController.file(file);
      await player.initialize().timeout(const Duration(seconds: 20));
      if (!_current(version)) return;
      await player.play();
      if (!_current(version)) return;
      setState(() {
        _player = player;
        _temp = temp;
        _loading = false;
      });
      temp = null;
      player = null;
    } catch (error) {
      if (!_current(version)) return;
      if (error is FirebaseFunctionsException &&
          error.code == 'permission-denied') {
        _revoke();
      } else {
        setState(() {
          _error = 'Nie udało się otworzyć nagrania.';
          _loading = false;
        });
      }
    } finally {
      await _cleanup(player, temp);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      _reset();
    }
  }

  @override
  void dispose() {
    _version++;
    WidgetsBinding.instance.removeObserver(this);
    _expiry?.cancel();
    unawaited(_auth?.cancel());
    unawaited(_report?.cancel());
    unawaited(_cleanup(_player, _temp));
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final player = _player;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Nagranie dołączone do zgłoszenia',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (!_allowed)
              const Text('Nagranie nie jest już dostępne.')
            else if (kIsWeb)
              const Text('Otwórz nagranie w aplikacji na telefonie.')
            else if (player != null)
              ValueListenableBuilder<VideoPlayerValue>(
                valueListenable: player,
                builder: (_, value, _) {
                  if (value.hasError) {
                    return TextButton(
                      onPressed: _reset,
                      child: const Text('Błąd odtwarzania. Spróbuj ponownie'),
                    );
                  }
                  return Column(
                    children: [
                      AspectRatio(
                        aspectRatio: value.aspectRatio,
                        child: VideoPlayer(player),
                      ),
                      VideoProgressIndicator(player, allowScrubbing: true),
                      IconButton(
                        tooltip: value.isPlaying ? 'Wstrzymaj' : 'Odtwórz',
                        onPressed: () async {
                          if (value.isPlaying) {
                            await player.pause();
                            return;
                          }
                          if (value.position >= value.duration) {
                            await player.seekTo(Duration.zero);
                          }
                          if (identical(player, _player)) await player.play();
                        },
                        icon: Icon(
                          value.isPlaying ? Icons.pause : Icons.play_arrow,
                        ),
                      ),
                    ],
                  );
                },
              )
            else ...[
              if (_error != null) Text(_error!),
              if (_loading)
                const LinearProgressIndicator()
              else
                TextButton.icon(
                  onPressed: _open,
                  icon: const Icon(Icons.play_arrow),
                  label: Text(
                    _error == null ? 'Odtwórz nagranie' : 'Spróbuj ponownie',
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
