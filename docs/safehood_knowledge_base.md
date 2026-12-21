# Baza wiedzy SafeHood

SafeHood to aplikacja dla sąsiadów z obsługą kamer domowych. Łączy prywatne
wykrycia i nagrania z możliwością zgłoszenia zdarzenia osobom w okolicy.
Produkt rozwijamy jako jedną aplikację Flutter dla Androida i iOS. Próby
kamer i pilotaż LTE skupiają się obecnie na Androidzie i Xiaomi.

| Dokument | Kiedy do niego zajrzeć |
| --- | --- |
| [SafeHood](SafeHood.md) | Cel aplikacji, sposób działania i zakres pierwszego darmowego wydania. |
| [Aktualny plan](safehood_roadmap.md) | Bieżące wyniki, blokady, następna próba i odłożony test z sąsiadem. |
| [Historia SafeHood](safehood_history.md) | Początki projektu, kolejne etapy, decyzje i powiązane zmiany w kodzie. |
| [Test generalny](safehood_acceptance_test.md) | Scenariusze akceptacji G01–G20, w tym dwie kamery, dwa konta i awarie. |
| [Pilotaż](safehood_pilot.md) | Lokalne uruchomienie, osobny Firebase i próba przez LTE. |

## Zasady produktu

- **Adaptery kamer (ustalenie 17.12.2026).** Oddzielić transmisję obrazu,
  odbieranie zdarzeń i deklarację funkcji konkretnego urządzenia.
  Użyć istniejącego kodu i gotowych integracji, np. go2rtc jako kandydata
  do ścieżki mediów, ONVIF i oficjalnych API/SDK do zdarzeń. Nie zakładać,
  że LIVE oznacza obsługę natywnych alarmów. Preferować natywne zdarzenia,
  a Bridge/analizę obrazu stosować tylko gdy potrzebne. Nie tworzyć dwóch
  obowiązkowych usług dla użytkownika ani nie usuwać działającej ścieżki
  przed porównawczą próbą. Jeden kreator, jeden panel i wspólny format
  zdarzeń; widoczne funkcje zależą od potwierdzonych możliwości.
  Opcjonalny raport zgodności bez poświadczeń i prywatnych danych.
  [Aktualna kolejność prac](safehood_roadmap.md).
  
- **Najprostsze skuteczne rozwiązanie najpierw (ustalenie 16.12.2026).**
  Przed dodaniem nowej warstwy, procesu lub własnego mechanizmu sprawdzić,
  czy wymaganie można spełnić istniejącą funkcją kamery, oficjalnym API/SDK,
  natywnym protokołem albo istniejącym kodem. Porównać koszt utrzymania,
  konfigurację dla zwykłego użytkownika, niezawodność i prywatność. Preferować
  natywne wykrycia i obsługiwane integracje zdalne; Bridge pozostaje
  rozwiązaniem dla sprzętu, który rzeczywiście go wymaga. Nie komplikować
  MVP spekulacyjnymi funkcjami; przed większymi zmianami wyjaśnić Maciejowi
  prostsze alternatywy, ograniczenia i uzasadnienie wyboru, a rozwiązanie
  zweryfikować krótką próbą przed rozbudową. Nie usuwać sprawdzonych funkcji
  bez potwierdzonego zamiennika.

- **Jeden przycisk „Dodaj kamerę”.** SafeHood rozpoznaje dostępne połączenie,
  potwierdza pierwszą klatkę i zapisuje kamerę w „Moje kamery”. Użytkownik może
  podać dane wymagane przez urządzenie lub konto producenta. ONVIF/RTSP,
  HTTP/MJPEG, DVRIP/XMEye, HomeKit i integracje producentów mają prowadzić
  przez ten sam kreator, w miarę potwierdzania obsługi kolejnych modeli.
  [Dodawanie kamer](local_camera_onboarding.md)
- **Wspólny ekran kamery.** Zapisane MJPEG i ONVIF korzystają z tych samych
  paneli i nawigacji. Wykrywanie ustawiamy w **Ustawieniach kamery**.
  Sterowanie PTZ, syrena i reflektor zależą od funkcji danej kamery i
  możliwości integracji. [Zmiana wspólnego ekranu](https://github.com/cfzdev2/SafeHood/commit/77c6e318c0968c204839188dad98da318683f980)
- **Jedna preferencja wykrywania.** Dostępne tryby to **Wyłączone**,
  **Tylko historia** i **Historia i alert**. Aplikacja sama uruchamia
  dostępny odbiornik. Docelowy monitoring zaczyna się także przy zamkniętym
  LIVE. Podgląd na telefonie, dostępność kamery i aktywność odbiornika to
  odrębne informacje widoczne w aplikacji. [Testy monitoringu](safehood_acceptance_test.md)
- **Najpierw prywatne wykrycie, potem decyzja o zgłoszeniu.** Właściciel
  widzi wykrycie, zdjęcie i film. Może oznaczyć zdarzenie jako niegroźne
  albo opublikować zgłoszenie. Uprawnieni sąsiedzi dostają jedno
  powiadomienie, widzą udostępniony materiał i mogą reagować lub pisać na
  czacie. LIVE wymaga osobnej zgody właściciela, którą można cofnąć.
  Autor może zakończyć zgłoszenie i przenieść je do historii. Zakończenie
  odbiera dostęp do udostępnionych materiałów, wyłącza podgląd i zamyka
  możliwość dodania reakcji lub wiadomości.
  [Próba zgłoszenia G11–G14](safehood_acceptance_test.md)
- **Społeczność działa również dla osoby bez kamery.** Może ona przeglądać
  zgłoszenia, otrzymywać alerty, reagować i korzystać z czatu. Przycisk
  „Zgłoś problem” w zakładce „Zgłoszenia” otwiera formularz ręcznego
  zgłoszenia na zweryfikowanym koncie. Backend dobiera sąsiadów na podstawie
  lokalizacji zapisanej w profilu. Ponowienie tego samego formularza
  zachowuje jedno zgłoszenie. [Plan produktu](safehood_roadmap.md)
- **Zasięg odbioru zgłoszeń.** W ustawieniach konta użytkownik wybiera
  promień 1–25 km wokół zapisanej lokalizacji. Domyślne 1 km działa
  również na starszych kontach. Nowy formularz dobiera odbiorców na
  podstawie ich promieni. Zmiana zasięgu działa dla kolejnych zgłoszeń,
  a aktualne uprawnienia wynikają z listy uczestników zapisanej przy
  publikacji. [Decyzja i próby](safehood_history.md#zasięg-odbioru-zgłoszeń)
- **Jedno darmowe wydanie.** Obejmuje ruch, osoby i pojazdy tam, gdzie
  jest potwierdzone źródło ich rozpoznania, historię z mediami, alerty
  i zgłoszenia. Celem jest publiczna aplikacja działająca na Wi-Fi i LTE.
  Do decyzji o Plus wrócimy po sprawdzeniu wykorzystania darmowej wersji.
  [Zakres wydania](SafeHood.md) · [Historia decyzji](safehood_history.md)
- **Docelowy wygląd inspirowany systemowymi aplikacjami Apple.** Widok
  „Moje kamery” czerpie z aplikacji Dom, a opcje kamery są pogrupowane
  w sekcje w stylu Ustawień iOS. W LIVE pierwszeństwo ma obraz.
  Dostęp z telefonu i monitoring przez Bridge mają odrębne, czytelne
  statusy. Delikatną przezroczystość w stylu Liquid Glass stosujemy
  głównie w nawigacji.
  Przy projektowaniu korzystamy z `expo-native-ui` oraz powiązanych
  skilli `expo-router` i `expo-animation`. Te wzorce przenosimy do Fluttera
  z wykorzystaniem widgetów `Cupertino`. Po potwierdzeniu działania przez
  LTE zaczynamy od makiet „Moje kamery” i „Ustawienia kamery”.
  [Expo Native UI](https://github.com/expo/skills/blob/main/plugins/expo/skills/expo-native-ui/SKILL.md)

## Architektura

| Element | Odpowiedzialność |
| --- | --- |
| Flutter i kod natywny Androida | Konto, społeczność, zgłoszenia, kreator, LIVE, historia i podgląd mediów. Android może też odbierać alarm kamery lub rozpoznawać ruch z jej obrazu jako odbiornik zapasowy. Kod jest w `lib/` i `android/app/src/main/`. |
| Firebase Auth, Firestore, Storage i FCM | Logowanie i weryfikacja e-maila, dokumenty i reguły dostępu, prywatne pliki oraz powiadomienia na urządzenia użytkownika. |
| Cloud Functions | Wybór sąsiadów, publikowanie zgłoszeń i reakcji, kontrolowany odczyt materiałów zgłoszenia, przyjęcie zdarzeń i nadanie uprawnień Bridge’owi. Główne funkcje są w `functions/index.js`. |
| SafeHood Bridge | Proces Node.js w sieci kamery, sparowany z kontem. Używa ONVIF i FFmpeg do odbioru alarmów oraz obrazu. YOLOX z ONNX rozpoznaje osoby i pojazdy przy aktywnej analizie. Bridge dostarcza backendowi wykrycia, media i stan odbiornika. Kod jest w `bridge/`. |
| Integracje producentów | Producent może dostarczać alarmy do backendu bez lokalnego odbiornika. Taką ścieżkę zaliczamy dla modelu po otrzymaniu rzeczywistego zdarzenia i sprawdzeniu dostępu na właściwym koncie. [DVRIP i FunSDK](xm_camera_integration.md) |
| go2rtc | Opcjonalne źródło obrazu RTSP lub HTTP/MJPEG, gdy użytkownik ma już działającą usługę. [Dodawanie kamer](local_camera_onboarding.md) |

Odbiornik przechodzi na natywne wykrywanie po pierwszym alarmie. Bridge
wznawia porównywanie klatek, gdy połączenie z ONVIF przestaje działać.
Potwierdzony callback FunSDK pozwala odbierać alarmy bez działającego
telefonu lub Bridge’a. Dla kamery przypisanej już do Bridge’a konfiguracja
pozostaje dostępna do obsługi jej obrazu i nagrań.
[Zmiana i wyniki prób](safehood_history.md#automatyczny-odbiór-alarmów-kamery)

Przyjęte we wrześniu podejście **cloud-first** oznacza, że produkcyjny
SafeHood ma działać przy wyłączonym komputerze deweloperskim. Komputer służy
do kodowania, emulatorów i kamer testowych. Kamera dostępna wyłącznie w LAN
potrzebuje działającego odbiornika w tej sieci, np. dedykowanego Bridge’a.
Obsługiwana integracja producenta może dostarczyć zdarzenie bez Bridge’a.
Telefon odbiera zapisane materiały i powiadomienia przez internet, także
po przełączeniu na LTE. [Założenia pilotażu](safehood_pilot.md)

### Zdarzenia, media i dostęp

1. **Odbiór.** Zdarzenie pochodzi z alarmu kamery, integracji producenta
   albo analizy klatek. Różnica klatek daje zdarzenie ruchu. Etykieta
   osoby lub pojazdu wymaga alarmu odpowiedniego typu bądź wyniku modelu.
   Bridge i Android utrzymują własny stan połączenia. Zapasowa usługa
   Androida monitoruje w tle jedną kamerę ONVIF/RTSP. Wariant zapasowy
   MJPEG analizuje obraz podczas otwartego podglądu.
2. **Zapis.** Backend sprawdza właściciela i przypisanie odbiornika.
   Powtórzenie tego samego identyfikatora zdarzenia nie zwiększa liczników.
   Bliskie wykrycia ruchu, osób i pojazdów mogą utworzyć jeden wpis historii.
   Dźwięk i sabotaż mają własne reguły. Zdjęcie i klip wiążą się z tym
   samym zdarzeniem. Kolejki Bridge’a ponawiają dostarczenie po awarii.
   [Agregacja](camera_event_aggregation.md) · [Klipy i bufor](ai_event_recordings.md)
3. **Dowód.** Materiały powstają z rzeczywistego strumienia danej kamery.
   Duży bufor Bridge’a może zachować do 5 s obrazu sprzed wykrycia i do
   10 s po nim. Brak gotowego filmu jest widoczny jako oczekiwanie albo
   brak materiału. [Klipy](ai_event_recordings.md) · [Metadane wykrycia](ai_event_metadata.md)
4. **Dostęp.** Prywatne dane profilu są w `users`. W `communityProfiles`
   są imię, preferencja powiadomień i znacznik aktualizacji. Lista sąsiadów
   obejmuje 1 km wokół zapisanej lokalizacji. Przy publikacji zgłoszenia
   szersze zapytanie uwzględnia wyłącznie profile zapisane w indeksie
   `geo.geohash` i `incidentRadiusKm`. Pole promienia jest zapisywane
   w prywatnym profilu dla wartości powyżej 1 km. Backend sprawdza
   rzeczywistą odległość i usuwa powtórzenia z nakładających się obszarów.
   Prywatne wykrycia należą do właściciela, a zgłoszenie, reakcje i czat
   do uprawnionych uczestników. Dostęp do kontaktu i materiałów obsługują
   osobne funkcje backendu. Zdjęcia i klipy właściciela są w chronionym Storage.
5. **Powiadomienie i LIVE.** FCM korzysta z zarejestrowanych urządzeń oraz
   ustawień właściciela i sąsiadów. Po zgodzie autora przekaźnik LIVE w
   zgłoszeniu wysyła pojedyncze klatki JPEG bez dźwięku, najwyżej przez
   10 minut lub do końca zgłoszenia. Obraz może dostarczać Bridge albo
   otwarty podgląd telefonu. [Reguły powiadomień](camera_alert_rules.md) · [Pilotaż](safehood_pilot.md)
6. **Podgląd własnej kamery przez internet.** Przycisk **Podgląd zdalny**
   korzysta z klatek Bridge’a sparowanego z kontem właściciela. Kamera musi
   być przypisana do działającego Bridge’a i objęta jego monitoringiem.
   Obraz w Firestore może odczytać tylko zweryfikowane konto właściciela.
   Odbiornik wysyła klatki JPEG bez dźwięku z istniejącego strumienia.
   Dla kamery działa jedna sesja podglądu z limitem 10 minut. Zamknięcie
   podglądu usuwa bieżącą klatkę i uprawnienie Bridge’a. Po zerwaniu
   połączenia uprawnienie wygasa najwyżej po 45 sekundach od ostatniego
   odnowienia, a ostatnia klatka traci ważność po najwyżej 12 sekundach.
   [Próba LTE](safehood_acceptance_test.md#warunki-publicznego-wydania)

Bridge paruje się jednorazowym kodem, dostaje osobny sekret i może zostać
odłączony od konta. Przesyła heartbeat oraz stan poszczególnych kamer.
Na zielony status składa się świeże potwierdzenie odbiornika i działające
połączenie z konkretną kamerą. Dane logowania do lokalnej kamery i pełny
ręczny adres strumienia pozostają w bezpiecznym magazynie telefonu.
Hasło Wi-Fi jest używane w kroku konfiguracji kamery. [Połączenia lokalne](local_camera_compatibility.md) · [Diagnostyka Bridge’a](bridge_ai_diagnostics.md)

Bridge zgłasza stan co 30 sekund i przy zmianie połączenia z kamerą.
Co 10 sekund sprawdza blokady lokalnego podglądu i żądania zdalnego LIVE.
Pełną konfigurację przypisanych kamer pobiera przy starcie, mniej więcej
co minutę i po zmianie blokady podglądu. Sygnał zapisany przez backend po
otwarciu sesji LIVE pozwala Bridge’owi pobrać uprawnienia w kolejnym
krótkim zapytaniu. Backend sprawdza uprawnienie przy przesyłaniu klatki.
Sporadyczne pełne odczyty obejmują także starsze sesje utworzone przed tą
zmianą. [Model liczby odczytów](safehood_roadmap.md#stan-bieżący)

## Kamery i potwierdzony zakres

| Źródło | Wyniki i zakres | Co sprawdzić dalej |
| --- | --- | --- |
| Symulator ONVIF/RTSP | Na Xiaomi dodanie, podgląd i wykrycie z materiałem. Automatyczny test Bridge’a zapisał zdarzenie, JPEG i klip bez telefonu. | Powtórzyć na fizycznej kamerze z osiągalnym Bridge’em. |
| Samodzielny RTSP w LAN | Po lokalnym skonfigurowaniu strumienia Bridge w próbie automatycznej zapisał ruch, zdjęcie i 15-sekundowy klip. Przy braku adresu zgłasza potrzebę konfiguracji. | Potwierdzić z fizyczną kamerą dodaną samym RTSP oraz odbiór materiałów przez LTE. |
| Symulator HTTP/MJPEG | Na Xiaomi działa wspólny panel, podgląd, wykrycie przy otwartym LIVE, pasek alertu i historia. Bridge w systemie Windows zarejestrował ruch przy wyłączonym Xiaomi. Po włączeniu telefonu historia pokazała zdarzenie z czasu próby, zdjęcie i film. Bridge obsługuje zgodne ścieżki HTTP w LAN dostępne bez logowania. | Powtórzyć próbę z wyłączonym telefonem na fizycznej kamerze. |
| Chińska kamera `robot…` / NVT (`XM530_R80X50-PQ_8M`) | Ponowne otwarcie LIVE działało przy włączonym wykrywaniu i lokalnym RTSP w Bridge’u. W historii zdarzenia zarejestrowanego przy wyłączonym Xiaomi jest zdjęcie i odtwarzalny film. Powiadomienie pojawiło się po powrocie telefonu do Wi-Fi. | Automatyczne wznowienie podglądu i monitoringu po przerwie. [Połączenia lokalne](local_camera_compatibility.md) |
| Motorola FOCUS72-W | SafeHood skonfigurował Wi-Fi z Xiaomi, a kamera odpowiedziała w sieci testowego hotspotu Windows. Podgląd przez Hubble i ADB był próbą pomocniczą. | Znaleźć i potwierdzić bezpośredni obraz, a następnie wykrywanie, media i powrót po przerwie. |
| Reolink E1 Pro / E330 | Kreator ma przygotowaną ścieżkę BLE ograniczoną do zgodnego profilu, z weryfikacją UID. | Próba fizycznego modelu od konfiguracji Wi-Fi po LIVE. |
| DEKCO SafeArk | Przygotowano ekran konta, import i symulację deweloperską. | Integracja rzeczywistego konta i obrazu czeka na oficjalne API lub SDK producenta. |
| DVRIP/XMeYe | Jest lokalny odbiór alarmów Androida i opcjonalny callback producenta. Aplikacja automatycznie próbuje włączyć alarmy producenta, gdy FunSDK jest aktywny. Test z emulatorem potwierdził przyjęcie callbacku bez odbiornika lokalnego. | Sprawdzić alarm fizycznej kamery przy wyłączonym telefonie i komputerze z zatwierdzonym SDK oraz publicznym HTTPS. |
| go2rtc | Na Windows go2rtc 1.11.0 dostarczył obraz z fizycznej NVT do dwóch podglądów VLC przez jedno połączenie z kamerą. Po restarcie kamery ponowne otwarcie strumienia w VLC przywróciło obraz przy tej samej instancji go2rtc. Bridge wykrył ruch z wirtualnej kamery MJPEG przez go2rtc na Linuksie. | Sprawdzić powrót LIVE w SafeHood po przerwie. [Wynik próby](safehood_roadmap.md#stan-bieżący) |
| HomeKit | Kandydat do rozszerzenia wspólnego kreatora. | Wybrać i potwierdzić integrację. |

Na zgodność składają się osobne wyniki parowania, dostępności, obrazu,
wykrywania, zapisu zdjęcia i filmu, alertu oraz odzyskania połączenia.
Sprawdzamy też, czy telefon lub Bridge są konieczne do działania danego
modelu. [Kamery lokalne](local_camera_onboarding.md) · [Próby Wi-Fi i Motoroli](camera_hotspot_pairing.md) · [DVRIP/XMeYe](xm_camera_integration.md)

## Regresje, które kształtują rozwiązanie

- Zawieszony obraz może wystąpić przy nadal rosnącym zegarze odtwarzacza.
  Próba na `robot…` ma sprawdzić powrót klatek po przerwie. Dla kamery,
  która udostępnia kilka profili, jakość może się obniżyć po powtarzanych
  zacięciach. Przy odzyskiwaniu adresu ONVIF rozpoznajemy kamerę po jej
  stabilnym identyfikatorze. [Wznowienie podglądu](safehood_roadmap.md)
- Dodatkowe połączenie z kamerą może zająć jej jedyny dostępny strumień.
  Bridge wykorzystuje jeden strumień do bufora, klatek, wykrywania i mediów
  w obsługiwanej ścieżce. Podgląd telefonu odgrywa rolę przy uzgadnianiu
  zwolnienia sesji w ograniczonych kamerach. [Test generalny](safehood_acceptance_test.md)
- Zdarzenie może dotrzeć przed plikiem albo w czasie przerwy sieci.
  Kolejki czekają na potwierdzenie backendu i ponawiają wysyłkę. Zrzut
  ruchu dobieramy do klatki wykrycia, żeby zapis pokazał moment zdarzenia.
  [Klipy i ponowienia](ai_event_recordings.md)

## Uruchamianie i sprawdzanie

- Zwykła próba z Windows i Xiaomi używa tego samego lokalnego projektu
  emulatorów dla aplikacji i Bridge’a. Zadania VS Code można odtworzyć
  przez `node tools/setup_vscode_tasks.cjs`. Android startuje przez
  `node tools/start_dev_android.cjs`. Dev stack importuje ostatni pełny
  zapis kont i kamer. [Pilotaż](safehood_pilot.md) · [Java dla Firebase](firebase_java.md)
- `npm --prefix functions run test:virtual-motion` sprawdza odbiór z
  wirtualnych ONVIF/RTSP, samodzielnych RTSP i MJPEG przez Bridge bez telefonu.
  Test odczytuje zapisane zdjęcie i film oraz przechwytuje żądanie FCM.
  Odbiór powiadomienia na telefonie przez LTE to osobna próba.
  [Test generalny](safehood_acceptance_test.md)
- Publiczne wydanie ma jedną aplikację na Wi-Fi i LTE korzystającą
  z produkcyjnego backendu. Opcjonalne środowisko **SafeHood Pilot** służy
  do technicznych prób LTE.
  Polecenie `node tools/pilot_bridge.cjs PROJECT_ID apk` weryfikuje
  konfigurację projektu i buduje testowy APK do ręcznej instalacji.
  Przed wydaniem sprawdzamy materiały, alerty, zdalny LIVE, wznowienie
  połączenia i prywatność na rzeczywistych urządzeniach.
  [Techniczne próby LTE](safehood_pilot.md)
- Produkcyjny Bridge dla `safehood-security-app` korzysta z polecenia
  `node tools/start_cloud_bridge.cjs`. Osobne pliki konfiguracji pozwalają
  używać lokalnych emulatorów i chmurowego Firebase na tym samym komputerze.
  [Uruchomienie produkcyjne](safehood_roadmap.md#uruchomienie-produkcyjnego-firebase)

## Aktualizowanie wiedzy

Po potwierdzonej zmianie lub próbie zaktualizuj [bieżący stan](safehood_roadmap.md).
Decyzję zmieniającą kształt produktu albo większy etap dopisz do
[historii](safehood_history.md), wraz z datą i linkiem do zmiany lub testu.
W przypadku urządzenia warto zapisać model, użyte środowisko, czynność
i zaobserwowany wynik. Następna sesja zaczyna od tej bazy i od aktualnego
planu na gałęzi `codex/mjpeg-camera-settings`.
