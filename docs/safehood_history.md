# Historia SafeHood

Przebieg prac od pierwszych ustaleń o aplikacji po przygotowanie pilotażu.
Aktualne próby są w [planie](safehood_roadmap.md), a wymagania i architektura
w [bazie wiedzy](safehood_knowledge_base.md).

## Sierpień 2026 · konto, społeczność i pierwszy Bridge

- **15–16.08.** Zaczęliśmy od aplikacji Flutter dla Androida i iOS i projektu
  Firebase. Konfiguracja profilu przeliczała adres na współrzędne i geohash.
  Maciej przyjął, że adres i telefon należą do prywatnego profilu, a aplikacja
  pobiera sąsiadów przez backend. W profilu społeczności zapisujemy tylko
  dane potrzebne do wyświetlenia imienia i obsługi alertów. Źródłem tego
  etapu są ustalenia sprzed pierwszego commita.
- **25.08.** W ówczesnej wersji sprawdzono prywatną historię wykryć, akcje
  „To nic groźnego” i „Zgłoś problem”, archiwizację po godzinie oraz dostęp
  do zdjęcia, klipu i LIVE w ówczesnym środowisku testowym.
- **29–30.08.** Na dwóch wirtualnych kamerach ONVIF z MediaMTX i RTSP
  sprawdzaliśmy odbiór zdarzeń, heartbeat, przypisanie kamer i powiadomienia.
  Bridge parował się jednorazowym kodem o krótkim czasie ważności i otrzymywał
  własne poświadczenie. Pierwszy zapis repo zawiera już tę integrację,
  aplikację i backend. [Pierwszy commit](https://github.com/cfzdev2/SafeHood/commit/84f4fa5)

## Wrzesień 2026 · integracje, konta i decyzja o chmurze

- **01.09.** Dodaliśmy odłączanie Bridge’a i odwoływanie jego dostępu.
  [Usuwanie Bridge’a](https://github.com/cfzdev2/SafeHood/commit/2ac2f21)
- **05–06.09.** Dla DEKCO SafeArk przygotowaliśmy dostawcę kamery,
  ekran powiązania konta, model importu, opcjonalne sterowanie oraz
  symulację zdjęć, nagrań i zdarzeń. Backend otrzymał rozpoznawanie źródła
  zdarzenia producenta i deduplikację. Prawdziwy gateway SafeArk nadal
  wymaga oficjalnego API lub SDK producenta.
  [Kontrakt dostawcy](https://github.com/cfzdev2/SafeHood/commit/d7145f6) · [Symulacja](https://github.com/cfzdev2/SafeHood/commit/d2eab27) · [Deduplikacja](https://github.com/cfzdev2/SafeHood/commit/4da2f55)
- **11–17.09.** Doszły ustawienia powiadomień per kamera, poprawki tytułów
  alertów, edycja danych kamery i wznawianie LIVE po przerwie. Dostępność
  z telefonu dostała własny stan obok monitoringu. Próba miniaturek na
  liście została wycofana, a karty uproszczone. Dodaliśmy kontrolowane
  usuwanie kamery.
  [Preferencje alertów](https://github.com/cfzdev2/SafeHood/commit/e82bdbf) · [Dwa statusy](https://github.com/cfzdev2/SafeHood/commit/0d42a54) · [Karty](https://github.com/cfzdev2/SafeHood/commit/c1be46c)
- **18–23.09.** Zaostrzyliśmy reguły Firestore dla kont, urządzeń, kamer,
  zgłoszeń i Bridge’a. Zgłoszenia zapisuje backend. Dodaliśmy testy reguł,
  emulator Auth, weryfikację e-maila, reset i zmianę hasła oraz usuwanie
  konta. Endpointy deweloperskie ograniczyliśmy do emulatora, a Bridge’a
  przenieśliśmy na nadzorowany proces. Doszły pełnoekranowe LIVE i odtwarzanie
  nagrań. [Zgłoszenia po stronie serwera](https://github.com/cfzdev2/SafeHood/commit/cd036cb) · [Weryfikacja e-maila](https://github.com/cfzdev2/SafeHood/commit/1848680) · [Supervisor](https://github.com/cfzdev2/SafeHood/commit/a5c8d46)
- **20.09.** Maciej potwierdził kierunek cloud-first. Produkcyjny SafeHood ma
  działać przy wyłączonym komputerze deweloperskim. Dla kamery w LAN ma
  działać dedykowany odbiornik użytkownika, a dla kamery ze wspieraną
  chmurą alarm może przyjść od producenta. Telefon jest klientem chmury.
- **23–30.09.** Zbudowaliśmy ścieżkę analizy FFmpeg → YOLOX → śledzenie
  obiektu → zdarzenie. Wspólny harmonogram rozdzielał wnioskowanie między
  kamery. Bridge objął ustawienia osoby i pojazdu, a do zdarzeń doszły
  zdjęcia RTSP i prywatne reguły Firebase Storage.
  [YOLOX](https://github.com/cfzdev2/SafeHood/commit/cf929d1) · [Bridge AI](https://github.com/cfzdev2/SafeHood/commit/08b772b) · [Prywatne zdjęcia](https://github.com/cfzdev2/SafeHood/commit/3137964)

## Październik 2026 · wiarygodne dowody i mniejsza liczba alertów

- **05–08.10.** Pozwoliliśmy na zdarzenia z działającej analizy AI także
  bez odbioru alarmów ONVIF. Utrwaliliśmy kolejkę zdarzeń, ponowienia
  zdjęć i deduplikację po stronie serwera. Dodaliśmy prywatny klip z
  buforowanym obrazem sprzed wykrycia i po nim.
  [Trwała kolejka](https://github.com/cfzdev2/SafeHood/commit/64ac124) · [Nagrania](https://github.com/cfzdev2/SafeHood/commit/423111b)
- **09–13.10.** Zdarzenie dostało metadane klasy, liczności, pewności i
  czasu obserwacji. Użytkownik mógł ustawić strefy wykrywania i ignorowania.
  Scaliliśmy bliskie zdarzenia wizualne, zachowując oddzielne zapisy
  dźwięku i sabotażu. Dodaliśmy reguły oraz odstępy alertów, a Bridge zaczął
  rozróżniać problemy połączenia, modelu i odczytu klatek.
  [Metadane](https://github.com/cfzdev2/SafeHood/commit/dd6aca9) · [Strefy](https://github.com/cfzdev2/SafeHood/commit/a803655) · [Agregacja](https://github.com/cfzdev2/SafeHood/commit/7be5a64) · [Diagnostyka](https://github.com/cfzdev2/SafeHood/commit/2d2dc73)

## Listopad 2026 · kreator i monitoring z jednego ustawienia

- **17–18.11.** Rozbudowaliśmy kreator o wykrywanie podczas skanowania,
  wybór sposobu połączenia, konfigurację Wi-Fi przez DVRIP lub ONVIF i
  zapis w „Moje kamery” po potwierdzeniu obrazu. VS Code dostał uruchamianie
  obecnego zestawu lokalnego. Sprawdziliśmy automatycznie przepływ
  prywatne wykrycie → zgłoszenie → powiadomienie odpowiedniego sąsiada.
  [Konfigurator](https://github.com/cfzdev2/SafeHood/commit/8225e27) · [Wybór metody](https://github.com/cfzdev2/SafeHood/commit/b767561) · [Przepływ zgłoszeń](https://github.com/cfzdev2/SafeHood/commit/b58ae1b)
- **19–21.11.** Dodaliśmy automatyczny powrót obrazu i zmianę jakości po
  powtarzanych zacięciach. Powstała próba obrazu Motoroli FOCUS72-W.
  Android wykrywał ruch z obrazu w LIVE. Z ustawień ruchu i alertów
  zrobiliśmy jedną preferencję, aby sytuacja po zamknięciu podglądu nie
  wymagała od użytkownika osobnego przełącznika.
  [Wznowienie](https://github.com/cfzdev2/SafeHood/commit/ae46d0a) · [Próba Motoroli](https://github.com/cfzdev2/SafeHood/commit/2babbfd) · [Preferencja ruchu](https://github.com/cfzdev2/SafeHood/commit/36b9b3e)
- **22–24.11.** Zgłoszenie otrzymało osadzony obraz z kontrolą zgody,
  a Android odbiornik działający po zminimalizowaniu. Włączenie
  wykrywania samo wybierało dostępny odbiornik. Bridge uzyskał zapis
  zdarzeń i mediów bez uruchomionej aplikacji. Zapisaliśmy odłożone próby
  na sprzęcie i scenariusze G01–G20. Środowisko deweloperskie dostało
  trwałe dane emulatorów i wybór odpowiedniej Javy.
  [LIVE w zgłoszeniu](https://github.com/cfzdev2/SafeHood/commit/33e5149) · [Start z ustawienia](https://github.com/cfzdev2/SafeHood/commit/f968cf9) · [Test generalny](safehood_acceptance_test.md) · [Bridge](https://github.com/cfzdev2/SafeHood/commit/1fcf0f4)
- **25–28.11.** Dodaliśmy lokalny odbiór alarmów DVRIP i przygotowaliśmy
  opcjonalne wywołania chmury producenta. Android radził sobie z
  uszkodzonymi klatkami RTSP, korzystał z obrazu potwierdzającego
  wykrycie i zapisywał materiał także w tle. Zachowaliśmy obsługę nagrań
  AVC i HEVC.
  [DVRIP](https://github.com/cfzdev2/SafeHood/commit/d3eff98) · [Bufor detekcji](https://github.com/cfzdev2/SafeHood/commit/f91fce0) · [AVC/HEVC](https://github.com/cfzdev2/SafeHood/commit/50e9d74)
- **29–30.11.** Właściciel mógł dołączyć prywatny klip do zgłoszenia,
  a formularz reagował na późniejszy zapis filmu. Powiadomienia otwierały
  właściwe zgłoszenie również przy pierwszym uruchomieniu aplikacji.
  Detektor zaczął odrzucać duże zmiany ekspozycji. Powrót do właściwego
  Wi-Fi wznawiał odbiornik Androida, a odzyskiwanie adresu ONVIF objęło
  także tryb samej analizy Bridge’a.
  [Klip w zgłoszeniu](https://github.com/cfzdev2/SafeHood/commit/e7454e0) · [Otwieranie alertów](https://github.com/cfzdev2/SafeHood/commit/29daa6d) · [Powrót Wi-Fi](https://github.com/cfzdev2/SafeHood/commit/a9b6857) · [Zmiana IP](https://github.com/cfzdev2/SafeHood/commit/4dbba80)

## Grudzień 2026 · współdzielony strumień, MJPEG i pilotaż

- **01–05.12.** Początkowo kamery objęte wykrywaniem na telefonie zostały
  wyłączone z automatycznych sesji Bridge’a. Opracowaliśmy zwalnianie
  połączenia na potrzeby LIVE i przejęcie obrazu przez jeden proces
  FFmpeg. Ten sam strumień zasila nagranie, klatki do wykrywania, zdjęcie
  i obraz w zgłoszeniu. Wysyłka zdjęć i klipów ponawia się przy oczekiwaniu
  na potwierdzenie zdarzenia. W zgłoszeniu najpierw widać materiały, LIVE
  ma osobne udostępnienie.
  [Przejściowa preferencja telefonu](https://github.com/cfzdev2/SafeHood/commit/6260d65) · [Zwalnianie sesji](https://github.com/cfzdev2/SafeHood/commit/5541c9c) · [Wspólny obraz Bridge’a](https://github.com/cfzdev2/SafeHood/commit/59b912b) · [Zgoda na LIVE](https://github.com/cfzdev2/SafeHood/commit/b5a504a)
- **05–07.12.** Lokalna konfiguracja Motoroli urządzeniem Xiaomi
  zadziałała w sieci testowego hotspotu Windows. Kamerę odnaleziono po
  zmianie sieci i potwierdzono jej odpowiedź HTTP. Próby bezpośredniego
  obrazu nie zwróciły klatek. Wcześniejszy wynik z Hubble i ADB pozostaje
  próbą z zewnętrznym przekaźnikiem. Dla kamer HTTP dodaliśmy odczyt
  zweryfikowanego strumienia multipart.
  [Wynik sprzętowy Motoroli](https://github.com/cfzdev2/SafeHood/commit/480d898) · [Ścieżka MJPEG](https://github.com/cfzdev2/SafeHood/commit/1ba87f4)
- **10–11.12.** Doprecyzowaliśmy jeden przycisk „Dodaj kamerę” dla
  wszystkich rodzin. Symulator ONVIF/RTSP zaczął wysyłać ruchomy obraz.
  W testach sprawdziliśmy właściwe klatki RTP i rejestrację zdjęcia oraz
  odtwarzalnego filmu. Na Xiaomi potwierdzono dodanie, podgląd i wykrycie
  z symulatora. Powstał osobny symulator MJPEG i jego obsługa w kreatorze.
  [Jeden kreator](https://github.com/cfzdev2/SafeHood/commit/42771d1) · [Próba wideo](https://github.com/cfzdev2/SafeHood/commit/7e036d3) · [MJPEG w kreatorze](https://github.com/cfzdev2/SafeHood/commit/332d823)
- **11–12.12.** Maciej poprosił o ten sam układ zapisanych kamer, z
  wykrywaniem w ustawieniach i funkcjami sterowania zależnymi od
  modelu. MJPEG przenieśliśmy na wspólny ekran. Potwierdzono na Xiaomi,
  że po wpisaniu `ruch` przy otwartym podglądzie pojawia się pasek alertu
  i wpis w historii. Dla `robot…` poprawiliśmy wykrywanie zamarzniętego
  obrazu również wtedy, gdy upływa czas odtwarzania.
  [Wspólny ekran](https://github.com/cfzdev2/SafeHood/commit/14c6f45) · [Ustawienia](https://github.com/cfzdev2/SafeHood/commit/77c6e31) · [Alert MJPEG](https://github.com/cfzdev2/SafeHood/commit/93e3e54) · [RTSP po zacięciu](https://github.com/cfzdev2/SafeHood/commit/bfccd96)
- **13–14.12.** Maciej odłożył próbę z sąsiadem i zlecił dalszą pracę nad
  Bridge’em, LTE i Plus. Bridge dostał możliwość przejęcia zwykłego
  ONVIF oraz zgodnego MJPEG po potwierdzeniu, że odbiera kamerę. W obu
  automatycznych próbach bez telefonu zapisano właściwe zdjęcie i
  odtwarzalny 15-sekundowy film. Przechwycono żądanie FCM dla właściciela.
  Dodaliśmy osobną konfigurację Androida i Bridge’a do pilotażu LTE oraz
  pierwszą wyszukiwarkę w historii Plus.
  [Pakiet Bridge, LTE i Plus](https://github.com/cfzdev2/SafeHood/commit/dad8016) · [Stan do wznowienia pracy](https://github.com/cfzdev2/SafeHood/commit/94e5f3e)
- **Założenia planu Plus.** Maciej wskazał brak reklam i lokalną analizę
  AI jako cechy planu płatnego. W opisie produktu zapisaliśmy też
  wyszukiwanie wykryć, rozszerzone reguły, dłuższą historię i propozycję
  podsumowań aktywności. Podstawowe wykrycia, alerty, historia i
  zgłoszenia należały do darmowej wersji. [Ówczesny opis planów](https://github.com/cfzdev2/SafeHood/blob/e1f19db/docs/SafeHood.md)
- **14.12.** Maciej zdecydował o domknięciu jednej darmowej wersji i
  odłożeniu Plus do czasu sprawdzenia zainteresowania aplikacją.
  Wycofaliśmy prototyp wyszukiwania z historii i skrypt nadawania dostępu
  testowego. Pierwszy pilotaż skupia się na monitoringu, materiałach,
  alertach i zgłoszeniach. [Zakres wydania](SafeHood.md) · [Kolejność prób](safehood_roadmap.md)
- **14.12.** W próbie z symulatorem MJPEG i Bridge’em w systemie Windows ruch
  wywołano w terminalu przy wyłączonym Xiaomi. Po włączeniu telefonu
  historia kamery pokazała zdarzenie z chwili wpisania `ruch`, zdjęcie
  i film. Zaliczyliśmy zapis z niezależnego odbiornika w scenariuszu G08
  na symulatorze. [Test generalny](safehood_acceptance_test.md) · [Wynik w planie](safehood_roadmap.md#stan-bieżący)
- **14.12.** Na `robot…` pierwszy podgląd po włączeniu kamery działał,
  a ponowne wejście po powrocie do listy kończyło się brakiem obrazu.
  Bridge okresowo odbierał odpowiedzi ONVIF, po czym tracił dostęp do
  usługi urządzenia i obrazu. Po wyłączeniu wykrywania LIVE wrócił.
  Ograniczyliśmy częstotliwość odczytu ONVIF,
  włączyliśmy zamykanie HTTP po żądaniu i dodaliśmy kody błędów gniazda
  do logu. [Wynik próby i dalsza diagnostyka](safehood_roadmap.md#stan-bieżący)
- **14.12.** Na Windows `robot…` odrzucała połączenie na porcie ONVIF,
  a port RTSP odpowiadał. Bridge dostał możliwość użycia lokalnego RTSP
  dla już przypisanej kamery ONVIF. Adres jest zapisywany w konfiguracji
  odbiornika, a wykrycia z klatek trafiają do historii kamery.
  [Konfiguracja RTSP](local_camera_compatibility.md#lokalny-rtsp-w-bridgeu)
- **14.12.** Po skonfigurowaniu lokalnego RTSP i ponownym uruchomieniu
  Bridge’a na Windows powstało zdarzenie z filmem z fizycznej kamery
  `robot…`, gdy Xiaomi było całkowicie wyłączone. Po uruchomieniu telefonu
  i połączeniu z domowym Wi-Fi SafeHood pokazał powiadomienie, a zdarzenie
  z filmem było w historii. Próba G08 zaliczona na fizycznej kamerze.
  [Rejestr prób](safehood_acceptance_test.md)
- **14.12.** Użytkownik potwierdził powrót do LIVE na `robot…` przy
  włączonym wykrywaniu i zielony status „Monitoring przez Bridge” na liście.
  Zdarzenie z próby bez telefonu miało zdjęcie i odtwarzalny film.
  [Próby G04 i G09](safehood_acceptance_test.md#rejestr-prób-na-sprzęcie)
- **14.12.** Na `robot…` zaliczono sprawdzenie obu ustawień wykrywania (G06).
  „Tylko historia” zapisała ruch bez powiadomienia. W trybie „Wyłączone”
  próba ruchu nie utworzyła nowego wpisu.
  [Rejestr prób](safehood_acceptance_test.md#rejestr-prób-na-sprzęcie)
- **15.12.** Użytkownik odłożył ręczną próbę serii alertów (G10) wraz
  z podobnymi próbami kamery. W darmowej wersji dodaliśmy ręczne zgłoszenie
  z zakładki „Zgłoszenia”. Korzysta z lokalizacji zapisanej w profilu,
  a ponowienie wysłania zachowuje jeden wpis i jeden alert dla odbiorcy.
  [Plan darmowego wydania](safehood_roadmap.md)
- **15.12.** Użytkownik wysłał ręczne zgłoszenie w lokalnie uruchomionej
  aplikacji i zobaczył wpis bez zdjęcia i filmu. Dodaliśmy autorowi akcję
  „Zakończ zgłoszenie”. Backend zapisuje zakończenie, usuwa bieżący podgląd
  i cofa uprawnienie Bridge’a do wysyłania klatek.
  [Próba G13](safehood_acceptance_test.md#rejestr-prób-na-sprzęcie)
- **15.12.** Dodaliśmy komendę budowania testowego APK aplikacji SafeHood
  Pilot. Sprawdza projekt Firebase i identyfikator Androida przed
  uruchomieniem Fluttera. Pakiet można przygotować przed sparowaniem
  Bridge’a. [APK do instalacji](safehood_pilot.md#apk-do-instalacji)
- **15.12.** Użytkownik potwierdził cel publicznego wydania jednej aplikacji
  z szeroką zgodnością kamer oraz działaniem na Wi-Fi i LTE. Osobne APK
  testowe pozostaje narzędziem technicznym. Bridge otrzymał monitoring
  kamer dodanych samym RTSP. W emulatorze zapisał ruch, zdjęcie i
  15-sekundowy film z ich strumienia oraz wskazał brak lokalnego adresu
  przed jego skonfigurowaniem. [Plan publicznego wydania](safehood_roadmap.md#kolejność-przed-publicznym-wydaniem)
- **15.12.** W panelu kamery dodaliśmy **Podgląd zdalny** właściciela.
  Bridge wysyła klatki z istniejącego strumienia. Backend ogranicza dostęp
  do sparowanego odbiornika i zweryfikowanego konta właściciela oraz
  odwołuje uprawnienie po zamknięciu lub wygaśnięciu sesji.
  Test z rzeczywistym procesem Bridge’a i emulatorami Firebase pokazał
  klatki z wirtualnego ONVIF/RTSP, MJPEG, ONVIF z lokalnym adresem RTSP
  oraz samodzielnego RTSP. W każdej konfiguracji zapis wykrycia nadal
  dostarczył zdjęcie i 15-sekundowy film.
  [Zakres i próba LTE](safehood_acceptance_test.md#warunki-publicznego-wydania)
- **16.12.** Ograniczyliśmy odczyty Firestore podczas monitoringu przez
  Bridge. Wspólne sprawdzenie poleceń zachowuje cykl 10 sekund dla
  podglądu, pełna konfiguracja odświeża się rzadziej, a stan monitoringu
  idzie z heartbeat i ze zmianami stanu kamery.
  Test z emulatorami Firebase potwierdził krótki odczyt podczas bezczynności
  i zwolnienie kamery dla telefonu. Rzeczywisty proces Bridge’a odebrał obraz
  zdalnego podglądu i zapisał wykrycie, zdjęcie i film w czterech
  konfiguracjach wirtualnych kamer.
  [Bieżący zakres i szacunek zużycia](safehood_roadmap.md#stan-bieżący)
- **16.12.** Przygotowaliśmy osobne parowanie, weryfikację, konfigurację RTSP
  i uruchamianie Bridge’a dla `safehood-security-app`. Próba z symulowaną
  odpowiedzią backendu potwierdziła zapis konfiguracji chmurowej obok parowania
  lokalnego. Wdrożenie w Firebase i próba LTE są kolejnym etapem.
  [Instrukcja uruchomienia](safehood_roadmap.md#uruchomienie-produkcyjnego-firebase)

- **17.12.** Po porównaniu wcześniejszego researchu z niezależną konsultacją
  Maciej zaakceptował kolejność: najpierw próba go2rtc na NVT, natywne
  wykrycia, jedna ograniczona próba Motoroli po Ethernet, uporządkowanie
  adapterów i rozwój kompatybilności, automatyczny kreator, test LTE,
  społeczność (suwak 1–25 km), pilotaż i anonimowa promocja.
  Bez zakupu dodatkowych kamer na tym etapie, bez cofania firmware
  Motoroli i bez obowiązkowego Bridge’a dla urządzeń, które go nie potrzebują.
  Plus pozostaje odłożony. To decyzja o planie, nie wdrożenie.
  [Uzgodniony plan](safehood_roadmap.md) · [Zapis decyzji](https://github.com/cfzdev2/SafeHood/commit/b51a040398b53d3a5e1d84953e0173654b77fc49)

### Automatyczny odbiór alarmów kamery

**17.12.2026.** Aplikacja próbuje skonfigurować FunSDK również wtedy, gdy już
działa Bridge. Emulator Firestore potwierdził zapis callbacku bez telefonu
i Bridge’a oraz zachowanie konfiguracji wcześniej przypisanego odbiornika.
Bridge korzysta z alarmów ONVIF od pierwszego odebranego zdarzenia ruchu
i wraca do porównywania klatek po utracie odbioru.
[Architektura](safehood_knowledge_base.md#architektura) · [Warunki próby FunSDK](xm_camera_integration.md#warunki-odbioru)

Kreator przyjmuje adres strumienia z działającego go2rtc. W próbie na
Linuksie Bridge odebrał MJPEG z go2rtc 1.11.0 i wykrył ruch wirtualnej
kamery. W emulatorach Firebase cztery konfiguracje kamer wirtualnych
dostarczyły prywatny LIVE, zdjęcie i film. Pozostają próby FunSDK z kontem
zatwierdzonym przez producenta oraz LTE.
[Stan bieżący](safehood_roadmap.md#stan-bieżący) · [Dodawanie kamer](local_camera_onboarding.md)

### Próba go2rtc na fizycznej kamerze NVT

**17.12.2026.** W próbie na Windows go2rtc 1.11.0 dostarczył obraz i dźwięk
z kamery `robot…` do dwóch podglądów VLC przez jedno połączenie z kamerą.
Po odłączeniu zasilania VLC zakończył odtwarzanie. Po powrocie kamery
użytkownik ponownie otworzył strumień i odzyskał obraz przy działającym
go2rtc. Kolejna próba dotyczy natywnych alarmów tej kamery.
[Szczegóły próby](safehood_roadmap.md#stan-bieżący)

### Zasięg odbioru zgłoszeń

**21.12.2026.** Dodaliśmy ustawienie promienia 1–25 km dla odbiorcy
nowych zgłoszeń. Domyślne 1 km korzysta z braku pola w profilu, a szerszy
zasięg zapisuje się po zatwierdzeniu ustawienia. Wysłanie zgłoszenia ze
zaktualizowanego formularza dobiera odbiorców według ich promieni.
Formularz informuje o udostępnieniu kontaktu uczestnikom. Wcześniejsze
klienty zachowują publikację w promieniu 1 km, a istniejące zgłoszenia
zachowują zapisaną listę uczestników.

Na emulatorach Firestore i Storage sprawdzono zgłoszenie ręczne
i zgłoszenie z wykrycia, odbiór w rozszerzonym zasięgu, granicę 25 km
oraz powtórzenie publikacji bez dodatkowego alertu. Próby reguł
potwierdziły zapis ustawienia wyłącznie przez właściciela konta (84/84).
Przeszedł też pełny zestaw testów Fluttera (155/155). Próba na Xiaomi
pozostaje w planie testu dwóch kont.
[Zasady produktu](safehood_knowledge_base.md#zasady-produktu)

## Próby do domknięcia

Na `robot…` odkładamy próbę powiadomień przy krótkiej serii ruchów (G10)
i automatyczne wznowienie monitoringu po przerwie (G15).
G11–G14 dotyczą odłożonej próby z sąsiadem. Próba alertów, nagrań i LIVE
przez LTE wymaga chmurowego backendu.
Motorola, Reolink i opcjonalne alarmy producenta mają własne wyniki
zgodności oraz próby z rzeczywistym źródłem.
[Stan bieżący](safehood_roadmap.md) · [Wszystkie scenariusze](safehood_acceptance_test.md) · [Pełna historia commitów](https://github.com/cfzdev2/SafeHood/commits/codex/mjpeg-camera-settings/)
