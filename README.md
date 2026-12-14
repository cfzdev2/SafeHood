# safehood

Zacznij od [opisu SafeHood i zakresu pierwszego wydania](docs/SafeHood.md). Architektura, historia rozwoju i aktualne prace są w [bazie wiedzy](docs/safehood_knowledge_base.md).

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

Żeby sprawdzić historię w aplikacji na Androidzie, uruchom SafeHood z lokalnym
Firebase. Telefon i komputer muszą być w tej samej sieci. Zastąp przykładowy
adres lokalnym IPv4 komputera:

```bash
node tools/start_virtual_camera.cjs --lan 192.168.1.20 --motion
```

Przed startem zatrzymaj poprzednie zadania testowe kamery i MediaMTX, jeśli
używają tych samych portów (ONVIF HTTP 8899, Discovery UDP 3702, RTSP TCP 8554).

1. Po komunikacie „Kamera gotowa” wybierz **Dodaj kamerę → Wykryj kamerę
   automatycznie** i dodaj **SafeHood Test Camera**. Jeśli skan nie pokaże
   kamery, wybierz **Wpisz adres ONVIF** i wklej adres z terminala.
2. W ustawieniach testowej kamery wybierz **Wykrywanie ruchu → Tylko
   historia**. Wyjdź z podglądu i zaczekaj, aż aplikacja pokaże aktywny
   monitoring. Monitoring przez telefon obsługuje jedną kamerę naraz.
3. Gdy monitoring działa, odczekaj jeszcze 10 sekund na bufor. Zminimalizuj
   aplikację i naciśnij `Enter` w terminalu kamery. Na szarym tle pojawi się
   jasny prostokąt. Zostaw kamerę uruchomioną.
4. Po około 30–60 sekundach wróć do aplikacji i otwórz **Historia wykryć**
   tej kamery. Nowe wykrycie powinno mieć zdjęcie z prostokątem i odtwarzalne
   nagranie pokazujące tło przed ruchem. Po próbie użyj `Ctrl+C` w terminalu.

Bez `--motion` kamera nadaje zapętlony film. Tryb LAN wystawia wyłącznie
przykładowy materiał w zaufanej sieci. Próba dotyczy wirtualnej kamery;
zgodność, parowanie i monitoring fizycznego modelu trzeba sprawdzić osobno.

Gdy kamera jest wykrywana, ale na telefonie nie pojawia się obraz, uruchom
jeden raz kamerę testową z dodatkową flagą `--diagnose`, np.:

```bash
node tools/start_virtual_camera.cjs --lan 192.168.1.20 --motion --diagnose
```

W tym trybie lokalny FFmpeg najpierw dekoduje klatkę. Po otwarciu podglądu
na telefonie terminal kamery pokaże liczbę pakietów RTP wysłanych do jego
sesji. Licznik potwierdza wysłanie pakietów przez komputer; nie potwierdza
dekodowania na telefonie. Nie trzeba naciskać Enter ani przebudowywać aplikacji.

### SafeHood na Androidzie przez USB

Gdy lokalne Firebase już działa, uruchom **SafeHood - Flutter Android** albo
w terminalu repozytorium wpisz:

```bash
node tools/start_dev_android.cjs
```

Skrypt sprawdza porty Firebase na komputerze i ustawia przekierowania ADB
przed każdym startem Fluttera. Wi-Fi komputera i telefonu nie służy do
połączenia aplikacji z emulatorami w tym trybie. Gdy ADB widzi kilka urządzeń,
cel można podać jako argument skryptu. Po restarcie komputera można odtworzyć
przekierowania dla już zainstalowanej aplikacji bez uruchamiania Fluttera:
`node tools/start_dev_android.cjs --reverse-only`.
