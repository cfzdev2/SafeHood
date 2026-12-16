# SafeHood — dalsze prace i test generalny

Wyniki prób sprzętowych według stanu na **15.12.2026**.
Pakiet zmian z 23.11.2026 jest na gałęzi `codex/unify-camera-wizard`.

## Wymaganie produktu

Użytkownik dodaje kamerę przez SafeHood i wybiera jedno ustawienie ruchu:
**Wyłączone**, **Tylko historia** albo **Historia i alert**. SafeHood dobiera
obsługę automatycznie. Nie wymaga wyboru ONVIF/DVRIP, dodatkowego przełącznika
tła, otwierania podglądu ani używania aplikacji producenta w zwykłej obsłudze.

Docelowy monitoring działa niezależnie od telefonu. Kamera lub działający
odbiornik przekazuje zdarzenia do backendu, a telefon odbiera powiadomienia.
Android analizujący lokalny obraz jest rozwiązaniem przejściowym i nie stanowi
potwierdzenia monitoringu 24/7. Samo przejście na Firebase Blaze nie połączy
backendu z prywatnym adresem kamery.

## Co jest potwierdzone, a co czeka

| Obszar | Obecny stan | Co pozostaje sprawdzić |
| --- | --- | --- |
| Logika pakietu | Analiza Darta bez problemów; 96 testów Fluttera, zestawy Bridge i backendu oraz próby na emulatorach przeszły. Szczegóły poniżej. | Działanie tej wersji na Xiaomi i obu kamerach. |
| Chińska kamera `robot…` / NVT | Przy lokalnym RTSP działa powrót do LIVE z włączonym wykrywaniem. Zdarzenie zapisane przez Bridge przy wyłączonym Xiaomi miało zdjęcie i odtwarzalny film. | Odzyskanie połączenia, płynność LIVE przy większym ruchu i widok zdarzenia bez dostępnego materiału. |
| Połączenie komputera z chińską kamerą | Port ONVIF na Windows zwracał `ECONNREFUSED`. Bridge po skonfigurowaniu lokalnego RTSP zapisał materiał z fizycznej kamery. | Ciągłość obrazu i automatyczny powrót po przerwie. |
| Motorola FOCUS72-W | Samodzielna konfiguracja Wi-Fi przez SafeHood potwierdzona na hotspocie Windows. Pod znanym adresem kamera odpowiada, ale próby bezpośredniego obrazu nie zwróciły klatek. | Potwierdzony strumień obrazu bez przekaźnika Hubble/ADB, potem zdarzenia. |
| Klipy zdarzeń | Zwykły ruch Bridge/ONVIF używa wspólnego bufora i trwałych kolejek, także przy wyłączonej AI. Emulator sprawdza prawdziwy zapis JPEG/MP4 i ponowienia. | Prawdziwe nagrania z odpowiedniej kamery przy każdym obsługiwanym sposobie wykrywania. |
| Obraz w zgłoszeniu | Jest osadzony, dostępny tylko uczestnikom. Aktywny odbiornik Bridge może publikować bez otwartego telefonu autora; uprawnienia sprawdzono na emulatorze. | Odbiór na drugim koncie i źródło na sprzęcie. Obecny podgląd to do 1 klatki/s, 320 px, bez dźwięku, maksymalnie 10 minut. |

Nie oznaczamy kamery jako w pełni obsługiwanej po samym wykryciu sieci,
otwarciu portu, uzyskaniu RTSP lub zapisaniu jej na liście. Wynik dla jednego
modelu nie potwierdza obsługi drugiego modelu.

## Co przygotować teraz, bez kamer

Poniższy zakres został zaimplementowany i sprawdzony automatycznie w pakiecie
23.11.2026. Nie oznacza to zaliczenia prób na fizycznych kamerach.
Pełna zgodność Motoroli bez Hubble/ADB nadal wymaga potwierdzonej integracji.

| Kolejność | Zakres pracy | Warunek zakończenia |
| --- | --- | --- |
| 1 — P0 | Dokończyć wybór i diagnostykę niezależnego odbiornika zdarzeń. Oddzielnie opisać obsługę zdarzeń kamery, integrację producenta i analizę dostępnego obrazu. | Każda kamera ma potwierdzoną ścieżkę albo widoczny brak stałego monitoringu. Samo przypisanie Bridge nie daje zielonego statusu. Osiągalność rzeczywistej kamery pozostaje testem sprzętowym. |
| 2 — P0 | Ujednolicić zapis rzeczywistego zdjęcia i krótkiego filmu dla zdarzeń ruchu, niezależnie od tego, który odbiornik wykrył ruch. | Testy obejmują poprawny materiał, brak klatki, błąd wysyłki i ponowienie bez duplikatów. Zwykły ruch nie może korzystać ze starych materiałów demonstracyjnych. |
| 3 — P1 | Domknąć zgłoszenie: prywatne zdarzenie → decyzja właściciela → zgłoszenie → właściwi sąsiedzi → media i podgląd wewnątrz zgłoszenia. | Sąsiad nie otwiera prywatnej kamery; otrzymuje tylko materiały udostępnione do zgłoszenia. Docelowa transmisja nie zależy od otwartego ekranu autora. |
| 4 — P1 | Sprawdzić trwałość kont, kamer i parowania Bridge po restarcie środowiska. Ujednolicić zadania startowe i dane emulatorów. | Restart nie tworzy pustego konta ani nie gubi kamer; błędne parowanie daje jedno czytelne wskazanie przyczyny. |
| 5 — P1 | Dopracować ponawianie połączeń, aktualność statusów, powrót po zmianie IP i czytelne błędy kreatora. | Symulowane awarie nie zapętlają odtwarzacza, nie tworzą kilku odbiorników i nie pozostawiają fałszywego statusu online. Jakość obrazu nadal wymaga próby na kamerze. |
| 6 — P2 | Sprawdzić darmową podstawę i oddzielenie opcjonalnej analizy AI. Przygotować osobny plan uruchomienia Firebase Blaze po testach lokalnych. | Ruch, historia, alerty i zgłoszenia nie wymagają włączania płatnych dodatków. Osoby i pojazdy mają rzeczywistą, potwierdzoną metodę wykrywania; nie są tylko przełącznikami w UI. |

Wdrożone elementy:

- Jeden odbiornik FFmpeg współdzieli strumień kamery dla ruchu, zdjęć,
  niskiej rozdzielczości transmisji zgłoszenia i nagrania. Zdjęcie prywatne
  ma do 960 px, klip do 1280×720 i 10 klatek/s; materiał pochodzi z kamery.
- Zwykły ruch, jego oryginalne zdjęcie i nagranie mają wspólne UUID. Kolejki
  zapisują dane na dysku, ponawiają wysyłkę i zachowują pierwszy materiał.
  Brak klatki nie powoduje podmiany na materiał demonstracyjny.
- W zgłoszeniu źródło wybiera serwer: potwierdzony Bridge albo dostępny
  telefon. Udostępnianie wymaga decyzji autora, jest odwoływalne i wygasa.
  Transmisja z telefonu kończy się po opuszczeniu ekranu; Bridge może
  kontynuować. Sąsiad otrzymuje tylko klatki zgłoszenia, bez adresu i hasła.
- Zmiany preferencji, wyjście z konta lub nowa konfiguracja anulują również
  uruchamiane dopiero odbiorniki. Równoczesne żądania nie tworzą kilku
  buforów tej samej kamery. Błędy rozróżniają brak dostępu, brak obrazu
  i brak połączenia odbiornika z kamerą.
- Karta lokalnej kamery oddziela połączenie z telefonu od monitoringu.
  Sam heartbeat Bridge’a nie daje aktywnego stanu kamery. Odbiornik ONVIF
  potwierdza monitoring dopiero po poprawnym odczycie zdarzeń; poprawna,
  pusta odpowiedź wystarcza, gdy przed kamerą nic się nie dzieje.
- Kreator zachowuje identyfikator ONVIF. Po zmianie IP Bridge szuka wyłącznie
  tego samego UUID, sprawdza odpowiedź ONVIF i zapisuje nowy adres z kontrolą
  poprzedniego. Z tej ścieżki korzysta odbiornik ruchu i sesja analizy AI,
  również przy wyłączonym zwykłym ruchu. Bridge ponawia sesję AI podczas
  odświeżenia konfiguracji, jeśli przez co najmniej 15 s nie otrzymała klatek.
  Aplikacja przenosi lokalne dane połączenia na nowy adres.
  Starszy wpis bez stałego UUID nie uprawnia do zgadywania po nazwie „NVT”;
  taki przypadek pozostaje do potwierdzenia podczas testu G15.
- Nowe zadanie Firebase importuje ostatni pełny zapis, robi kopie co minutę
  i przy kończeniu pracy. Nie nadpisuje ostatniej dobrej kopii niekompletnym
  eksportem. Nagła awaria może stracić zmiany od ostatniej kopii.
- Jedno ustawienie ruchu uruchamia podstawowe monitorowanie. Nie dołożono
  przełącznika tła ani płatnej blokady ruchu, historii, alertów lub zgłoszeń.
  Ruch z obrazu nie udaje rozpoznania osoby czy pojazdu.

Plan uruchomienia backendu po akceptacji jest w
[przygotowaniu pilotażu](safehood_pilot.md).

## Przygotowanie testu generalnego

Potrzebne są obecny komputer, Xiaomi, dostępna kamera i istniejący emulator
Androida na PC z drugim kontem SafeHood. Nie zakładamy drugiego fizycznego
telefonu ani zakupu kolejnego sprzętu. Test drugiej kamery wykonujemy później
na tym samym zestawie. Równoczesna obsługa obu kamer ma osobny wynik.

Przed próbą zapisujemy wersję aplikacji, model kamery, aktualny adres,
wybrany odbiornik i dwa konta testowe: **A — właściciel**, **B — sąsiad**.
Potwierdzamy, że oba korzystają z tego samego backendu i właściwego projektu.
Nie usuwamy kont ani danych w celu obejścia błędu logowania.

Testy automatyczne uruchamiamy na osobnych projektach emulatorów, kolejno.
Przechwycona wysyłka FCM potwierdza wybór odbiorcy, nie odbiór na urządzeniu.

```bash
# Aktualizacja zadań VS Code; zachowuje pozostałe zadania i robi kopię.
node tools/setup_vscode_tasks.cjs

# Wszystkie automatyczne kontrole, kolejno, bez testowania fizycznych kamer.
node tools/run_acceptance_checks.cjs
```

Szybszy wariant bez uruchamiania emulatorów Firebase:
`node tools/run_acceptance_checks.cjs --unit-only`.
Logi i wynik każdego przebiegu są w `.safehood-dev/checks-.../`.
Wynik `manualCameraTests: PENDING` pozostaje do czasu osobnego testu G01–G20.

Sprawdzone automatycznie: analiza Darta i testy Fluttera; testy Bridge,
rzeczywisty FFmpeg z plikiem testowym, trwałe kolejki i kontrola odwoływania
transmisji; backend, reguły Firestore/Storage, ruch → powiadomienie, JPEG/MP4
przy wyłączonej AI, prywatne zgłoszenia i transmisja Bridge; izolowany restart
Auth/Firestore/Storage zachowujący konto, kamerę i plik. Przechwycone FCM
nie potwierdza dostarczenia powiadomienia na Xiaomi.


Samą ścieżkę od ruchu do zgłoszenia można sprawdzić poleceniem
`npm --prefix functions run test:free-flow`. Test otwiera wykrycie po ID z
powiadomienia, obserwuje oczekiwanie na nagranie i zapis MP4, a następnie na
koncie sąsiada pobiera zgłoszenie wskazane przez alert. Obejmuje oba warianty:
z udostępnieniem filmu i bez zgody (oryginał nadal jest dostępny tylko
właścicielowi). Sprawdza też reakcję sąsiada i cofnięcie dostępu do filmu po
zamknięciu zgłoszenia. FCM jest w tym teście przechwytywane; dostarczenie i
odtworzenie na fizycznym telefonie sprawdzamy osobno.

Nie uruchamiamy równocześnie zestawów korzystających z tych samych portów.
Testy reguł i przepływów używają konfiguracji `firebase.rules-test.json`,
oddzielnej od danych kont użytkownika. Do FFmpeg potrzebny jest zainstalowany
FFmpeg. Dostarczenie FCM sąsiadowi sprawdzamy na emulatorze z działającą
obsługą Google; w razie jej braku test odbioru wykonujemy kolejno na Xiaomi
po zmianie konta i wywołaniu osobnego zdarzenia testowego.

Próba zgłoszenia na dwóch kontach jest odłożona na prośbę Macieja.
Po powrocie do niej wykonamy razem G11–G14, w tym odczyt zdjęcia i filmu
u sąsiada oraz przyznanie i odebranie dostępu do obrazu.
Na koncie sąsiada sprawdzimy też formularz „Zgłoś problem” w zakładce
„Zgłoszenia” i odczyt ręcznego zgłoszenia na uprawnionym koncie.

## Rejestr prób na sprzęcie

Wyniki do wpisania po wykonaniu: **ZALICZONE**, **BŁĄD** albo **BLOKADA**.
**ODŁOŻONE** oznacza brak aktualnego testu. Nie przepisujemy automatycznie
wcześniejszego sukcesu podglądu na wyniki monitoringu, nagrań czy powiadomień.

| ID | Próba | Oczekiwany wynik | Status |
| --- | --- | --- | --- |
| G01 | Start środowiska i logowanie A/B, następnie restart z zapisanymi danymi. | Konta, kamera i ustawienia pozostają; brak nieskończonego „łączenia z profilem”. | ODŁOŻONE |
| G02 | Dodanie kamery z trybu konfiguracji przez SafeHood, gdy przeznaczymy ją do ponownej konfiguracji. | Kreator sam wybiera obsługę; kamera dołącza do Wi-Fi, pokazuje prawdziwy obraz i trafia na główną listę. | ODŁOŻONE |
| G03 | Otwieranie istniejącej kamery bez ponownego parowania. | Zapisane dane działają; brak dublowania kamery. | ODŁOŻONE |
| G04 | LIVE przy świetle i większym ruchu, pełny ekran, wyjście i powrót. | Bez utrwalonych pasów i czarnego ekranu; zacięcie uruchamia powrót obrazu; zapisujemy faktyczną płynność. | W próbie z ONVIF obraz znikał po powrocie do LIVE. Po ustawieniu lokalnego RTSP potwierdzono ponowne otwarcie LIVE przy włączonym wykrywaniu i zielony status „Monitoring przez Bridge” na liście. Płynność przy większym ruchu i odzyskanie obrazu po zacięciu do sprawdzenia. |
| G05 | Jedno ustawienie „Historia i alert”, bez otwierania LIVE; następnie Home i wygaszenie ekranu. | Odbiornik uruchamia się automatycznie, prawdziwy ruch tworzy zdarzenie i alert. Brak drugiego przełącznika. | ODŁOŻONE |
| G06 | „Tylko historia”, następnie „Wyłączone”. Pomiędzy próbami czekamy na upływ ustawionego odstępu alertów. | Najpierw jest zapis bez alertu, potem brak nowych wykryć z tej kamery. Inne kamery nadal działają zgodnie ze swoimi ustawieniami. | **ZALICZONE** na `robot…` dla obu trybów 14.12.2026. Potwierdzono zapis bez alertu i brak nowego wpisu po wyłączeniu wykrywania. Dwie kamery sprawdzamy w G17. |
| G07 — P0 | Przy działającym niezależnym odbiorniku zamykamy SafeHood i przełączamy telefon z domowego Wi-Fi na dane komórkowe. Wywołujemy ruch. | Zdarzenie i alert docierają mimo zamkniętej aplikacji i braku lokalnego połączenia telefonu z kamerą. Sam test G05 nie zalicza tej próby. | ODŁOŻONE. Do sprawdzenia na danych komórkowych z backendem chmurowym. |
| G08 — P0 | Wyłączamy telefon, wywołujemy ruch i notujemy godzinę; potem włączamy telefon i sprawdzamy historię. | Backend zapisał zdarzenie w czasie, gdy telefon był wyłączony. Nie wymagamy otrzymania push na wyłączonym telefonie. | **ZALICZONE** na symulatorze MJPEG i fizycznej kamerze `robot…` przez Bridge 14.12.2026. Przy `robot…` w historii był film, a po powrocie Xiaomi do Wi-Fi pojawiło się powiadomienie. |
| G09 | Zdjęcie i film z prawdziwego zdarzenia, następnie zdarzenie bez dostępnego materiału. | Właściwa kamera, moment i pomieszczenie; film daje się odtworzyć. Przy braku pliku jest informacja o braku materiału, a nie demonstracyjne zdjęcie/film. | Na `robot…` potwierdzono zdjęcie i odtworzenie filmu ze zdarzenia z próby G08. Pozostaje próba wpisu bez dostępnego materiału. |
| G10 | Kilka ruchów w jednym epizodzie i ponowienie wysyłki. | Agregacja i odstęp alertów działają zgodnie z ustawieniami; brak zdublowanych zgłoszeń i powiadomień od ponowienia. | Backend 40/40 w `bridge_camera_event_snapshot.test.js`. **ODŁOŻONE** 15.12.2026 dla ręcznej próby alertów na Xiaomi przy `robot…`. |
| G11 | Właściciel tworzy zgłoszenie ze zdarzenia; konto B jest uprawnionym sąsiadem. | Prywatne wykrycie nie alarmuje sąsiadów automatycznie. Dopiero zgłoszenie trafia do właściwych osób. | ODŁOŻONE |
| G12 | Konto B otwiera zgłoszenie, zdjęcie, film i udostępniony obraz. | Obraz jest w zgłoszeniu; B nie otrzymuje dostępu do prywatnej kamery, jej adresu ani danych logowania. | ODŁOŻONE |
| G13 | Autor zatrzymuje udostępnianie lub kończy zgłoszenie. Sąsiad sprawdza widok historii, a osoba spoza uczestników próbuje odczytu. | Wstrzymanie udostępniania wyłącza LIVE. Po zakończeniu zgłoszenie trafia do historii, dostęp do materiałów wygasa, a zapis wiadomości i reakcji zostaje zablokowany. | Backend potwierdzony w emulatorach. Próba na urządzeniach odłożona. |
| G14 | Autor opuszcza ekran aktywnego zgłoszenia i zamyka aplikację podczas transmisji. | Przy źródle Bridge sąsiad otrzymuje aktualny obraz do końca udostępniania. | Próba na urządzeniach odłożona. |
| G15 | Odłączenie zasilania kamery, przerwa Wi-Fi, powrót zasilania i ewentualna zmiana IP. | Status traci potwierdzenie, odbiornik ponawia i wraca do pracy; nie trzeba usuwać i dodawać kamery. | **ODŁOŻONE** 14.12.2026 na prośbę użytkownika. Po powrocie zasilania `robot…` sprawdzimy zielony status i zapis nowego wykrycia. |
| G16 | Bridge działa, ale nie może połączyć się z kamerą; później przestaje wysyłać heartbeat. | Nie pojawia się fałszywy aktywny monitoring. Wygasłe potwierdzenie kamery po 90 sekundach nie utrzymuje zielonego statusu. | ODŁOŻONE |
| G17 | Dwie kamery mają włączony ruch, potem wyłączamy lub usuwamy jedną. | Każda ma własny prawdziwy stan; nie ma mylenia zdjęć ani globalnego wyłączenia drugiej. Limit odbiornika telefonu nie jest ukrywany jako pełne działanie obu. | ODŁOŻONE |
| G18 | Ruch, historia, alert i zgłoszenie przy wyłączonych opcjonalnych dodatkach AI. Osobno osoba i pojazd, jeśli sprzęt/odbiornik ma ich obsługę. | Darmowa podstawa działa. Nazwa wykrytej klasy odpowiada rzeczywistości; sam ruch nie jest automatycznie oznaczany jako osoba. | ODŁOŻONE |
| G19 | Motorola: powtórzenie G02–G18 dla faktycznie dostępnych funkcji, z zamkniętym Hubble i bez tunelu ADB. | Własny wynik zgodności Motoroli, bez uznania jej za działającą tylko dlatego, że działa chińska kamera. | Wi-Fi potwierdzone; brak działającego źródła obrazu. |
| G20 | Po zaliczeniu prób podstawowych: kilka godzin działania bez interakcji i następnie próba przez noc. | Zdarzenia nadal zapisują się we właściwym czasie; brak narastających opóźnień, ciągłych restartów i fałszywego statusu ochrony. | ODŁOŻONE |

## Jak wykonamy próbę

Próby fizyczne wykonamy w kolejnej sesji odbioru. W czasie prac nad
darmowym wydaniem aktualizujemy ich status razem z wynikami automatycznymi.

Najpierw wykonujemy G01 oraz G03–G10 na już dodanej chińskiej kamerze.
G02 robimy jako osobny test kreatora; nie wymaga resetowania kamery przed
każdą próbą. Dopiero po potwierdzeniu podstaw przechodzimy do zgłoszeń,
awarii i dwóch kamer. Motorola ma osobny wynik. Próba przez noc jest
ostatnia, po krótszych scenariuszach.

G07 i G08 są warunkiem potwierdzenia monitoringu niezależnego od telefonu.
Jeśli nie ma osiągalnego odbiornika, wpisujemy **BLOKADA** i wracamy do
połączenia kamery; nie zastępujemy tego otwarciem LIVE na Xiaomi.
Udane testy emulatorów również nie zaliczają tych scenariuszy.

W próbie G20 na chmurowym Firebase do wyniku dopisz liczbę odczytów
i zapisów Firestore, liczbę przypisanych kamer oraz łączny czas oglądania
zdalnego podglądu. Zapisz osobno zużycie w okresie bez wykryć i podglądu.

Dla błędu zapisujemy: ID testu, wersję aplikacji, model kamery, godzinę,
widoczny komunikat, ID zdarzenia/zgłoszenia i krótki fragment odpowiednich
logów. Zapisujemy czas od ruchu do zdarzenia i do powiadomienia, zamiast
zakładać, że dotarły natychmiast. Nie kopiujemy haseł, tokenów ani pełnych
adresów strumieni z danymi logowania.

## Warunki publicznego wydania

Najpierw muszą przejść krytyczne scenariusze dla modelu, który ma być
ogłoszony jako obsługiwany. Sprawdzamy prawdziwy ruch bez otwartego telefonu,
właściwy alert, rzeczywiste materiały, prywatność i powrót po utracie
połączenia. Wyniki zapisujemy dla modelu i wersji oprogramowania kamery.
Ograniczenia transmisji i obsługi danego modelu pozostają jawne.
Przed publikacją ponawiamy na backendzie chmurowym próbę odbioru alertu
i odtworzenia nagrania na LTE oraz sprawdzamy zdalny LIVE właściciela.

Do próby zdalnego podglądu pozostaw kamerę i sparowany Bridge w jej
sieci lokalnej. Na telefonie wyłącz Wi-Fi i uruchom **Podgląd zdalny**
w panelu monitorowanej kamery. Sprawdź zmianę obrazu podczas ruchu w kadrze,
opóźnienie, czas do pierwszej klatki oraz zachowanie po wyjściu z ekranu
i po chwilowej przerwie w LTE. Oczekiwany obraz to aktualizowane klatki
JPEG bez dźwięku. Po wyjściu z podglądu sesja przestaje odbierać obraz.
