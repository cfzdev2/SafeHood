# SafeHood: darmowa podstawa i dalsze prace

[Założenia i architektura](safehood_knowledge_base.md) · [Historia projektu](safehood_history.md)

## Stan bieżący

Stan na 14 grudnia 2026.

- **Najbliższy krok to próba Bridge’a z wyłączonym Xiaomi.** Na kamerze
  MJPEG z symulatora włącz „Historia i alert” i poczekaj na „Monitoring
  przez Bridge”. Wyłącz Xiaomi, wpisz `ruch` w terminalu symulatora i po
  włączeniu telefonu sprawdź czas zdarzenia, zdjęcie oraz film.
- Xiaomi potwierdził ruch i alert w aplikacji przy otwartym podglądzie MJPEG.
  Testy automatyczne Bridge’a na ONVIF/RTSP i MJPEG potwierdziły zapis zdjęcia
  oraz 15-sekundowego filmu bez telefonu. Odbiorcę żądania powiadomienia
  sprawdzono w emulatorze.
- Na kamerze `robot…` czekają próba Bridge’a i powrót obrazu po przerwie.
  Dla Motoroli FOCUS72-W trzeba potwierdzić źródło obrazu.
- Próba LTE wymaga osobnego projektu Firebase i sprawdzenia powiadomienia
  oraz nagrania na telefonie. Kod pilotażu i wyszukiwanie Plus są w repozytorium.
  Sposób uruchomienia opisuje [instrukcja pilotażu](safehood_pilot.md).
- Wrócić do odłożonego testu z sąsiadem na dwóch kontach. Scenariusze G11–G14
  obejmują prywatność zdarzenia, zdjęcie i film w zgłoszeniu, alert oraz zgodę
  na LIVE i cofnięcie dostępu. [Scenariusz na dwa konta](safehood_acceptance_test.md)

Tu zapisujemy wyniki wykonanych prób, decyzje i następny krok. Notatka jest
dostępna w Obsidianie w lokalnym folderze `docs`, a w ChatGPT przez GitHuba
na gałęzi `codex/mjpeg-camera-settings`.

**Kolejność prac po próbie wirtualnej kamery (11.12.2026):**

1. Jeden przycisk „Dodaj kamerę”: ONVIF/RTSP sprawdzony z symulatorem na Xiaomi (zdarzenie, zdjęcie i odtwarzalny klip). Podgląd HTTP/MJPEG z osobnego symulatora również potwierdzony na Xiaomi. Następne rodziny, np. DVRIP/XMEye, HomeKit i dostępne integracje producentów. Maciej potwierdził wspólny panel zapisanej MJPEG i robot… na Xiaomi. Maciej potwierdził ruch z otwartego podglądu MJPEG na Xiaomi, alert i wpis w historii.
2. Sprzęt: stabilność, wznowienie i monitoring na robot…; osobno Motorola FOCUS72-W. Połączenie Motoroli z Wi-Fi nie potwierdza dostępu do obrazu.
3. Zgłoszenie: drugie konto dostaje zdjęcie i klip po opublikowaniu zgłoszenia, transmisję na żywo dopiero po zgodzie. Bez dostępu do prywatnej kamery. Powtórzyć test całej ścieżki na wersji do wydania.
4. Monitoring niezależny od telefonu przez Bridge lub obsługiwaną integrację. Potem próba na LTE z odrębnym backendem testowym.
5. Darmowa podstawa i opcjonalny Plus jak w tabeli poniżej. Gotowość każdego modelu oceniamy oddzielnie dla parowania, podglądu, zdarzeń i nagrań.

Test MJPEG na komputerze: `node tools/start_virtual_mjpeg.cjs --check` (wymaga FFmpeg w PATH).
Test telefonu: uruchom `node tools/start_virtual_mjpeg.cjs --lan <IPv4 komputera> --auto-motion`. W ustawieniach zapisanej kamery wybierz „Historia i alert” i wróć do LIVE. Po około 7 sekundach od otwarcia strumienia na obrazie pojawi się biały prostokąt, a w terminalu komunikat „Ruch automatyczny przez 5 sekund”. Sprawdź zdjęcie, odtwarzanie klipu i alert. Możesz też uruchomić symulator bez `--auto-motion` i wpisać `ruch` po 4 sekundach podglądu. Terminal potwierdzi przyjęcie polecenia. W trybie „Tylko historia” kolejne wykrycie (po co najmniej 30 sekundach i po upływie ustawionego odstępu alertów) zapisuje się bez powiadomienia. Dla MJPEG podgląd na Androidzie jest zapasowym odbiornikiem. Sparowany Bridge może automatycznie przejąć wykrywanie, gdy ma dostęp do obsługiwanej ścieżki HTTP bez danych logowania.

**Do powrotu po pracach nad monitoringiem (13.12.2026).** Odkładamy próbę na koncie właściciela i rzeczywistym drugim koncie sąsiada. Wrócić do G11–G14: potwierdzić prywatność przed publikacją, zdjęcie i film po zgłoszeniu, alert, zgodę na LIVE oraz cofnięcie dostępu. Otwarte są również próba wznowienia na robot…, obraz z Motoroli i próba LTE z fizyczną kamerą. Konfiguracja pilotażu i dostęp do pierwszej funkcji Plus są opisane w [instrukcji pilotażu](safehood_pilot.md).

**Wcześniejszy stan na 23.11.2026:** użytkownik nie ma teraz możliwości wykonania testu
kamery. Próby ostatnich zmian na sprzęcie są **odłożone i niezaliczone**.
Monitoring niezależny od telefonu ma przygotowaną ścieżkę Bridge; jego
działanie na obu fizycznych kamerach pozostaje otwartym wymaganiem P0.
96 testów Fluttera oraz zestawy Bridge/backendu potwierdziły logikę pakietu;
nie zastępują tej próby.
Nie dodajemy ponownie osobnego przełącznika „wykrywanie w tle”.

Kolejność pracy bez sprzętu, rejestr odłożonych prób i scenariusz testu
całego systemu są w [planie testu generalnego](safehood_acceptance_test.md).
Po powrocie do kamer zaczynamy od tego rejestru, bez ponownego parowania
działających urządzeń i bez traktowania dawnych prób jako testu nowej wersji.

SafeHood ma działać także dla osoby, która nie ma kamery: może zgłosić
zdarzenie, zobaczyć zgłoszenia w okolicy i odbierać alerty od sąsiadów.
Dodawanie obsługiwanej kamery zaczyna się od zasilania, telefonu i domowego
Wi-Fi. Kreator wybiera sposób połączenia i potwierdza go obrazem.

**Stałe wymaganie: jeden przycisk „Dodaj kamerę”.** Wszystkie ścieżki
dodawania prowadzą przez ten sam kreator: ONVIF/RTSP, HTTP/MJPEG, integracje
rodzin urządzeń (np. DVRIP/XMEye i HomeKit) oraz integracje chmurowe
producentów, gdy je obsługujemy. SafeHood automatycznie rozpoznaje metodę
i sprawdza obraz. Użytkownik może wskazać urządzenie i podać hasło lub
zatwierdzić dostęp do konta producenta, kiedy jest to potrzebne. Nie musi
wybierać protokołu ani używać osobnego przycisku dla danej marki. Dostępne
funkcje należy potwierdzać osobno: parowanie, podgląd, wykrywanie
i nagrania. Jeśli metody dla danego modelu nie obsługujemy, kreator mówi to
wprost. Lista metod określa cel, nie stan ich wdrożenia.

| Obszar | Darmowy plan | Opcjonalny Plus |
| --- | --- | --- |
| Kamery | Podgląd i status, wykrywanie ruchu, osób i pojazdów, alerty dla właściciela, krótka historia ze zdjęciami. | Dłuższa historia nagrań w chmurze. |
| Okolica | Tworzenie zgłoszeń, odbieranie alertów od sąsiadów i zgłoszenie problemu z poziomu zdarzenia kamery. | Funkcje społeczności pozostają darmowe. |
| Analiza | Klasyfikacja podstawowych zdarzeń, także gdy wymaga modelu AI. | Szukanie po opisie, podsumowania i bardziej szczegółowe reguły. |

Podstawową funkcję nazywamy **Wykrywanie**. Użytkownik wybiera raz:
**Wyłączone**, **Tylko historia** albo **Historia i alert**. Nie ma osobnego
ustawienia „wykrywanie w tle”. Otwieranie LIVE nie jest warunkiem włączenia
monitoringu. SafeHood sam uruchamia dostępny odbiornik i próbuje przypisać
kamerę do działającego, sparowanego Bridge’a.

Docelowo telefon jest klientem: kamera wykrywa zdarzenie, działająca integracja
dostarcza je do backendu, a backend zapisuje je i wysyła alert właścicielowi.
Ten przepływ musi działać przy zamkniętej aplikacji, także poza domowym Wi-Fi.
Pełną kompatybilność potwierdza dopiero taki test na rzeczywistym urządzeniu.

Odbiornik Androida analizujący obraz jest rozwiązaniem przejściowym dla
połączenia lokalnego. Włącza się automatycznie z jednym ustawieniem ruchu,
ale nadal zależy od telefonu, jego Wi-Fi i działającej usługi Androida.
Nie jest równoważny monitoringowi niezależnemu od telefonu. Obecny odbiornik
Androida obsługuje jedną kamerę; aplikacja nie powinna losowo wybierać jednej
z kilku ani oznaczać pozostałych jako chronionych.

Dla kamery udostępniającej wyłącznie zdarzenia i obraz w LAN potrzebny jest
osiągalny odbiornik, np. działający Bridge. Obsługiwana integracja producenta
lub wysyłka zdarzeń bezpośrednio do backendu może go zastąpić. Plan Blaze
sam nie daje backendowi dostępu do prywatnego adresu kamery. To warunek
techniczny, niezależny od płatnego planu. Status „Monitoring aktywny” przy
połączeniu Bridge wymaga świeżego potwierdzenia połączenia z tą kamerą
oraz świeżego heartbeat Bridge’a, nie samego przypisania lub udanego LIVE.

Wykrycie i zdjęcie są prywatne. Sąsiedzi mogą zobaczyć zgłoszenie, gdy
właściciel zdecyduje się je utworzyć. Powiadomienie dostają osoby,
które mają włączone alerty. Krótka historia, np. siedem dni, jest
punktem wyjścia do pilotażu. Limity ustalimy po pomiarze użycia.

## Kolejność

1. Sprawdzić przepływ: wykrycie osoby → prywatne zdjęcie i jeden alert
   właściciela → potwierdzone zgłoszenie → jeden alert dla uprawnionego
   sąsiada. Powtórzenie tej samej akcji nie może wysłać drugiego alertu.
2. Na chińskiej kamerze `robot…` ustabilizować obraz po Wi-Fi, sprawdzić
   jakość i automatyczny powrót po przerwie. Na Motoroli FOCUS72-W najpierw
   potwierdzić dostęp do obrazu bez telefonu jako przekaźnika. Do obu
   ścieżek obrazu podpiąć to samo podstawowe wykrywanie.
3. Zweryfikować alerty i nagrania na dwóch kontach i działanie zgłoszeń
   na koncie bez kamery. Po teście sprzętu przygotować osobne wdrożenie
   backendu na Firebase Blaze i pilotaż darmowej wersji.
4. Zacząć Plus od jednej funkcji, np. wyszukiwania po opisie. Pozostałe
   dodatki dobierać na podstawie użycia i kosztu przechowywania danych.

## Test przepływu

```bash
npm --prefix functions run test:free-flow
```

Test korzysta z osobnego projektu emulatorów. Wysyła zdarzenie przez
handler Bridge, zapisuje zdjęcie i ponawia to samo zgłoszenie.
Sprawdza reguły dostępu i odbiorców, przechwytując wiadomości FCM.
Dostarczenie push na telefon i wykrycie z rzeczywistego obrazu są
osobnym testem. Do próby na urządzeniach używamy kont testowych.

## Próba podglądu po przerwie

Otwórz obraz z kamery `robot…` na pełnym ekranie. Odłącz na chwilę jej
zasilanie. Gdy kamera wróci do domowego Wi-Fi, obraz powinien wrócić bez
klikania „Połącz ponownie”. Powtórz próbę, ale przejdź do historii zdarzeń,
gdy kamera jest odłączona: ponawianie ma się zatrzymać do powrotu do LIVE.

Jeśli kamera udostępnia drugi profil ONVIF, wypróbuj podgląd przy słabszym
Wi-Fi. Jedna przerwa nie powinna zmienić jakości. Przy powtarzających się
zacięciach SafeHood może wybrać mniejszy obraz. Po ustabilizowaniu obrazu
otwórz LIVE ponownie i sprawdź, czy aplikacja zaczyna od tej jakości.

## Próba automatycznego uruchomienia wykrywania

W **Moje kamery → robot… → Ustawienia → Wykrywanie ruchu** wybierz
**Historia i alert**. Nie włączaj niczego dodatkowego i nie otwieraj LIVE.
SafeHood uruchamia odbiornik automatycznie. Przy odbiorniku telefonu
wymagane są Wi-Fi kamery i połączenie z backendem. Zminimalizuj aplikację,
przejdź w kadrze i sprawdź prawdziwe zdarzenie oraz alert właściciela.
Wyłączenie wykrywania ma zatrzymać odbiornik.

Po przypisaniu Bridge’a telefon nadal może być odbiornikiem, dopóki Bridge
nie potwierdzi połączenia z kamerą. Sam status „Bridge online” nie dowodzi,
że kamera jest osiągalna. Odłącz kamerę i sprawdź zmianę stanu, następnie
przywróć zasilanie. Dane o monitoringu starsze niż 90 sekund nie mogą
podtrzymywać zielonego statusu.

## Próba monitoringu niezależnego od telefonu

Symulatory ONVIF/RTSP i MJPEG pozwalają sprawdzić Bridge bez uruchamiania
aplikacji. Uruchom `npm --prefix functions run test:virtual-motion`.
Test porusza obiekt przed każdą wirtualną kamerą, odczytuje prywatne zdjęcie
i nagranie oraz sprawdza odbiorcę żądania FCM. Do próby na Xiaomi można
uruchomić symulator MJPEG bez `--auto-motion`, poczekać na „Monitoring
przez Bridge”, wyjść z LIVE i wpisać `ruch` w terminalu symulatora.

Po potwierdzeniu odbioru zdarzeń przez Bridge lub integrację producenta
zamknij SafeHood i odłącz telefon od domowego Wi-Fi. Inne urządzenie ma
wywołać rzeczywisty ruch przed kamerą. Zdarzenie musi zapisać się w backendzie,
a właściciel ma odebrać alert przez internet. Utrata odbiornika ma być widoczna
jako brak stałego monitoringu, bez utraty zapisanego ustawienia ruchu.

Dla chińskiej kamery robot potwierdziliśmy dotąd lokalny obraz i detekcję
z klatek. Z logów użytkownika wynika, że Bridge na komputerze nie nawiązywał
połączenia z jej adresami ONVIF/RTSP. Pełny test niezależny od telefonu
pozostaje niepotwierdzony. Dla Motoroli dotychczasowy strumień przez Hubble
i ADB również nie stanowi samodzielnej integracji SafeHood.

Testy automatyzacji:
- Flutter: `flutter test test/features/cameras/data/camera_monitoring_coordinator_test.dart`.
- Backend telefonu: `npm --prefix functions run test:phone-motion`.
- Backend odbiornika: `npm --prefix functions run test:incident-live`.

Testy backendu przechwytują wysyłkę FCM; dostarczenie powiadomienia na
rzeczywisty telefon jest osobnym testem sprzętowym.
