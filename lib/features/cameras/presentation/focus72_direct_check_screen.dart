import 'package:flutter/material.dart';

import '../data/focus72_direct_probe.dart';

class Focus72DirectCheckScreen extends StatefulWidget {
  const Focus72DirectCheckScreen({
    super.key,
    this.initialAddress,
    this.cameraName,
  });

  final String? initialAddress;
  final String? cameraName;

  @override
  State<Focus72DirectCheckScreen> createState() =>
      _Focus72DirectCheckScreenState();
}

class _Focus72DirectCheckScreenState extends State<Focus72DirectCheckScreen>
    with WidgetsBindingObserver {
  late final _address = TextEditingController(text: widget.initialAddress);
  Focus72DirectProbe? _probe;
  Focus72DirectResult? _result;
  String? _addressError;
  bool _interrupted = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (widget.initialAddress != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _check();
      });
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _probe?.close();
    _address.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed || _probe == null) return;
    _probe?.close();
    setState(() {
      _probe = null;
      _result = null;
      _interrupted = true;
    });
  }

  Future<void> _check() async {
    if (_probe != null) return;
    final address = _address.text.trim();
    if (focus72DirectCandidates(address).isEmpty) {
      setState(() {
        _addressError = 'Wpisz lokalny adres IPv4 kamery, np. 192.168.1.20.';
      });
      return;
    }
    FocusScope.of(context).unfocus();
    final probe = Focus72DirectProbe();
    setState(() {
      _probe = probe;
      _result = null;
      _addressError = null;
      _interrupted = false;
    });
    var result = const Focus72DirectResult(Focus72DirectStatus.unavailable);
    try {
      result = await probe.check(
        address,
        onLiveFrame: (frame) {
          if (mounted && identical(_probe, probe)) {
            setState(() => _result = frame);
          }
        },
      );
    } catch (_) {
      // The device may close the connection before returning an image.
    } finally {
      probe.close();
    }
    if (!mounted || !identical(_probe, probe)) return;
    setState(() {
      _result = result;
      _probe = null;
    });
  }

  String _description(Focus72DirectStatus status) => switch (status) {
    Focus72DirectStatus.video =>
      _probe != null
          ? 'Obraz na żywo'
          : 'Transmisja zakończona. Ostatnia odebrana klatka:',
    Focus72DirectStatus.sameFrames =>
      'Odebrano klatki, ale obraz się nie zmienił. Porusz dłonią przed kamerą i powtórz próbę.',
    Focus72DirectStatus.photo =>
      'Odebrano jedno zdjęcie. Nie potwierdzono obrazu na żywo.',
    Focus72DirectStatus.loginRequired =>
      'Urządzenie żąda logowania. Nie udało się potwierdzić obrazu.',
    Focus72DirectStatus.reachable =>
      'Połączenie Wi‑Fi działa. SafeHood nie znalazł obsługiwanego podglądu pod tym adresem. Ponowne parowanie nie jest potrzebne.',
    Focus72DirectStatus.unavailable =>
      'Kamera nie odpowiedziała telefonowi pod sprawdzanymi adresami. Sprawdź aktualny adres IP i czy oba urządzenia są w tej samej sieci Wi‑Fi.',
  };

  @override
  Widget build(BuildContext context) {
    final busy = _probe != null;
    final manual = widget.initialAddress == null;
    return Scaffold(
      appBar: AppBar(
        title: Text(manual ? 'Sprawdź obraz Motoroli' : 'Podgląd kamery'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(
              widget.cameraName ?? 'FOCUS72-W · próba podglądu',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            if (manual) ...[
              const Text(
                'Połącz telefon i kamerę z tą samą siecią Wi‑Fi i wpisz adres IP kamery.',
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _address,
                enabled: !busy,
                keyboardType: TextInputType.url,
                textInputAction: TextInputAction.go,
                autocorrect: false,
                onSubmitted: (_) => _check(),
                onChanged: (_) {
                  if (_addressError != null ||
                      _result != null ||
                      _interrupted) {
                    setState(() {
                      _addressError = null;
                      _result = null;
                      _interrupted = false;
                    });
                  }
                },
                decoration: InputDecoration(
                  labelText: 'Adres IP kamery',
                  hintText: '192.168.1.20',
                  errorText: _addressError,
                ),
              ),
            ] else ...[
              Text('Adres kamery: ${widget.initialAddress}'),
              const Text(
                'Porusz dłonią przed obiektywem, gdy SafeHood sprawdza obraz.',
              ),
            ],
            const SizedBox(height: 12),
            FilledButton(
              onPressed: busy ? null : _check,
              child: const Text('Sprawdź obraz'),
            ),
            if (busy && _result == null) ...[
              const SizedBox(height: 16),
              const LinearProgressIndicator(),
              const SizedBox(height: 8),
              const Text('Sprawdzam bezpośredni obraz z kamery…'),
            ],
            if (_interrupted) ...[
              const SizedBox(height: 16),
              const Text('Próba przerwana. Możesz ją uruchomić ponownie.'),
            ],
            if (_result case final result?) ...[
              const SizedBox(height: 16),
              Semantics(
                liveRegion: true,
                child: Text(_description(result.status)),
              ),
              if (result.status != Focus72DirectStatus.unavailable) ...[
                const SizedBox(height: 8),
                const Text(
                  'Wykrywanie i nagrania zdarzeń: niedostępne w tym trybie podglądu.',
                ),
              ],
              if (result.image case final image?) ...[
                const SizedBox(height: 12),
                AspectRatio(
                  aspectRatio: 16 / 9,
                  child: Image.memory(
                    image,
                    cacheWidth: 640,
                    gaplessPlayback: true,
                    fit: BoxFit.contain,
                    semanticLabel: 'Klatka odebrana w próbie podglądu',
                  ),
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
