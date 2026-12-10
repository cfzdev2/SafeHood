# safehood

A new Flutter project.

## Getting Started

This project is a starting point for a Flutter application.

A few resources to get you started if this is your first Flutter project:

- [Learn Flutter](https://docs.flutter.dev/get-started/learn-flutter)
- [Write your first Flutter app](https://docs.flutter.dev/get-started/codelab)
- [Flutter learning resources](https://docs.flutter.dev/reference/learning-resources)

For help getting started with Flutter development, view the
[online documentation](https://docs.flutter.dev/), which offers tutorials,
samples, guidance on mobile development, and a full API reference.

Kierunek produktu i kolejność prac są w [planie SafeHood](docs/safehood_roadmap.md).

## Start w VS Code

Jeśli masz już lokalne zadanie `SafeHood - Firebase` w `.vscode/tasks.json`,
uruchom z katalogu repozytorium:

```bash
node tools/setup_vscode_tasks.cjs
```

Skrypt zachowa zadanie Firebase wraz z jego opcjami importu i zapisu danych,
zachowa konfigurację Fluttera i zrobi kopię starego pliku zadań.
`SafeHood - Start Dev Stack` uruchamia Firebase i Bridge z bieżącego
repozytorium przy otwarciu folderu. Bridge wystartuje po sprawdzeniu zapisanej
konfiguracji parowania w lokalnych emulatorach. Kamery testowe, MediaMTX,
strumień testowy i Flutter są dostępne osobno przez **Tasks: Run Task**.

Jeśli poprzednie zadania jeszcze działają, zatrzymaj je przed uruchomieniem
nowego zestawu. W terminalu Firebase użyj `Ctrl+C` i zaczekaj na eksport,
jeśli zadanie używa `--export-on-exit`. Potem wybierz **Tasks: Run Task →
SafeHood - Start Dev Stack**.


### Wirtualna kamera z obrazem

Bez fizycznej kamery można sprawdzić, czy wykrywanie ONVIF doprowadzi do
ruchomego obrazu. Potrzebne są Node.js, FFmpeg z enkoderem `libx264` i
[MediaMTX](https://github.com/bluenviron/mediamtx/releases) (sprawdzono v1.15.6).
`ffmpeg` i `mediamtx` powinny być dostępne w PATH albo wskazane przez
`SAFEHOOD_FFMPEG` i `SAFEHOOD_MEDIAMTX`.

```bash
node tools/start_virtual_camera.cjs --check
```

Ten test działa tylko na komputerze: szuka kamery przez WS-Discovery,
pobiera adres przez resolver ONVIF używany przez Bridge i dekoduje osiem
klatek RTSP. Zalicza się tylko wtedy, gdy treść co najmniej dwóch klatek
jest różna. Nie potrzebuje Firebase ani telefonu. Procesy testowe są
zatrzymywane po zakończeniu.

Drugi test uruchamia wirtualną kamerę ze spokojnym tłem i pojawiającym się
obiektem. Sprawdza wykrycie ruchu przez Bridge oraz zapis zdjęcia i klipu
na tym samym zdarzeniu w lokalnych emulatorach Firebase. Dekoduje oba
zapisane pliki, żeby sprawdzić, czy pokazują ruch, a klip również obraz
sprzed wykrycia. Sprawdza przygotowanie jednego powiadomienia dla właściciela
bez wysyłania prawdziwego push.

Do tego testu potrzebne są też zależności Node w katalogach `bridge` i
`functions`, Firebase CLI i Java:

```bash
npm --prefix functions run test:virtual-motion
```

Do późniejszej próby w aplikacji (zastąp przykładowy adres lokalnym IPv4
komputera na tej samej sieci co telefon):

```bash
node tools/start_virtual_camera.cjs --lan 192.168.1.20
```

Przed startem zatrzymaj poprzednie zadania testowe kamery i MediaMTX, jeśli
używają tych samych portów (ONVIF HTTP 8899, Discovery UDP 3702, RTSP TCP 8554).
Po komunikacie „Kamera gotowa” wybierz w SafeHood **Dodaj kamerę** i otwórz
**SafeHood Test Camera** z listy. Zakończ nadawanie przez `Ctrl+C`.
Tryb LAN wystawia wyłącznie przykładowy materiał w zaufanej sieci.
Ta próba nie potwierdza parowania Wi-Fi, wykrywania ruchu ani zapisu
zdarzeń na fizycznych kamerach.

### SafeHood na Androidzie przez USB

Gdy lokalne Firebase już działa, uruchom **SafeHood - Flutter Android** albo
w terminalu repozytorium wpisz:

```bash
node tools/start_dev_android.cjs
```

Skrypt sprawdza porty Firebase na komputerze i ustawia przekierowania ADB
przed każdym startem Fluttera. Wi-Fi komputera i telefonu nie służy do
połączenia aplikacji z emulatorami w tym trybie. Gdy ADB widzi kilka urządzeń,
cel można podać jako argument skryptu.
