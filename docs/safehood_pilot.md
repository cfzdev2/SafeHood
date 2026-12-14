# SafeHood: przygotowanie pilotażu

Lokalne próby korzystają z istniejących kamer, Xiaomi i emulatora Androida.
Próbę zgłoszenia na koncie sąsiada odłożyliśmy do osobnej sesji.
Wdrożenie pilotażu wymaga wskazania osobnego projektu Firebase i budżetu.

## Najpierw próba lokalna

1. Pobrać gałąź `codex/mjpeg-camera-settings`, uruchomić
   `node tools/setup_vscode_tasks.cjs`, a w VS Code zadanie
   `SafeHood - Start Dev Stack`. Flutter uruchomić swoim zadaniem Android.
2. Firebase wczytuje ostatni pełny zapis. Starsze `emulator-data` jest
   pierwszym źródłem, gdy nie ma jeszcze nowych kopii. Nie wybieramy
   automatycznie losowego historycznego eksportu ani nie resetujemy kont.
   Kopie trafiają do ignorowanego `.safehood-dev`; pozostaje sześć ostatnich
   kompletnych zapisów. Zapis odbywa się co minutę i przy kończeniu pracy.
3. Przy już włączonym wykrywaniu nie otwierać LIVE, tylko wykonać G04–G10
   z `safehood_acceptance_test.md`. Osobno sprawdzić telefon zminimalizowany,
   wyłączony i poza Wi-Fi. Zanotować faktyczną godzinę ruchu i alertu.
4. Wykonać zgłoszenie na koncie A, odebrać na B. Autor włącza udostępnienie
   obrazu. Sprawdzić G11–G14, zatrzymanie i wygaśnięcie udostępnienia.
5. Zanik zasilania i sieci, dwie kamery oraz nocna próba kończą akceptację.
   Każdy model ma swój wynik; Motorola nie dziedziczy wyniku chińskiej kamery.

Wpis bez stabilnego UUID nie daje podstawy do automatycznej zmiany IP.
Na takim urządzeniu najpierw ustalamy tożsamość w kreatorze i potwierdzamy
obraz; nazwa „NVT”, marka czy kolejny adres nie wystarczają.

## Darmowa podstawa

Ruch, prywatna historia z rzeczywistymi materiałami, alert właściciela,
zgłoszenia i społeczność pozostają podstawą produktu. Osoby i pojazdy są
oznaczane tylko na podstawie rzeczywistego wykrycia z kamery lub działającego
modelu. Różnica klatek rozpoznaje ruch, nie klasę obiektu.

Pierwszą funkcją Plus jest wyszukiwanie po zapisanych cechach wykrycia.
Podsumowania, dłuższa historia i bardziej rozbudowane reguły pozostają propozycjami. Techniczne użycie modelu do podstawowej
klasyfikacji samo w sobie nie oznacza płatnej funkcji. Pakiet nie dodaje
rozliczeń ani nie wiąże podstawowych zdarzeń z wykupieniem dodatku AI.

## Osobne wdrożenie po akceptacji

1. Oddzielić projekt pilotażu od emulatorów i produkcji. Sprawdzić konfigurację
   Auth, Firestore, Storage, region Functions i konfigurację aplikacji.
   Przed migracją zrobić eksport i sprawdzić jego odtworzenie.
2. Potwierdzić działającą drogę kamera → odbiornik → backend. Blaze nie tworzy
   dostępu do lokalnego IP. Bridge musi pozostać uruchomiony i osiągać kamerę,
   chyba że konkretny model ma potwierdzoną niezależną integrację producenta.
3. Skonfigurować osobne poświadczenia odbiornika, reguły dostępu i retencję.
   Materiały pozostają prywatne; uczestnicy widzą tylko udostępnione zgłoszenie.
   Uwzględnić wygasanie `incidentLiveGrants.expiresAt` i sprzątanie mediów.
4. Ustalić budżet pilotażu, alerty kosztowe, limity instancji i retencję na
   podstawie pomiarów. Alert budżetowy nie jest twardym limitem wydatków.
   Zmierzyć zapis materiałów, odczyty historii, transfer i zapisy transmisji.
5. Wdrożyć backend i reguły na projekt pilotażu, następnie sprawdzić cały
   przepływ na dwóch kontach z aplikacją korzystającą z tego projektu.
   Zachować możliwość powrotu do poprzedniej wersji; nie usuwać emulatorów.

Obecny podgląd zgłoszenia jest ograniczonym relayem JPEG: do 1 klatki/s,
do 320 px, bez dźwięku, najwyżej 10 minut po decyzji autora. Klipy i prywatne
zdjęcia mają osobne większe rozdzielczości. Płynna transmisja dla większej
liczby uczestników wymaga osobnej ścieżki wideo i pomiarów; nie należy jej
utożsamiać z obecnym relayem ani oznaczać jako przetestowanej.

## Uruchomienie na osobnym projekcie

W Git Bash wykonaj poniższe polecenia w osobnym katalogu pilotażu. Pozwala
to zachować obecne parowanie i dane emulatorów. Aplikacja pilotażowa ma
osobny identyfikator Androida i może działać obok zwykłego SafeHood.

```bash
cd ~/safehood
git fetch origin codex/mjpeg-camera-settings
git worktree add --detach ../safehood-pilot origin/codex/mjpeg-camera-settings
cd ../safehood-pilot
npm --prefix functions ci
npm --prefix bridge ci
flutter pub get
```

Wybierz osobny projekt Firebase po uzgodnieniu budżetu. Włącz w nim Auth
z logowaniem e-mail/hasło, Firestore, domyślny bucket Storage i FCM. Zarejestruj
aplikację Android `com.safehood.securityapp.pilot`. Jej plik
`google-services.json` umieść w `android/app/` tylko w katalogu pilotażu.
Ustaw zmienną `PILOT` na rzeczywisty Project ID. Polecenie `check` sprawdza
lokalne pliki, projekt i adresy usług. Po akceptacji lokalnej i przygotowaniu
rozliczeń można wdrożyć Functions i reguły z konta administratora projektu.

```bash
node tools/pilot_bridge.cjs "$PILOT" check &&
firebase deploy --project "$PILOT" --only functions,firestore:rules,storage &&
flutter run --debug --dart-define="SAFEHOOD_PILOT_PROJECT=$PILOT"
```

W aplikacji pilotażowej zaloguj się na zweryfikowane konto testowe i wygeneruj
kod parowania Bridge’a. W osobnym terminalu, w katalogu pilotażu, wpisz ten kod.

```bash
read -r -p "Kod parowania: " KOD
node tools/pilot_bridge.cjs "$PILOT" pair "$KOD" &&
node tools/pilot_bridge.cjs "$PILOT" verify &&
node tools/pilot_bridge.cjs "$PILOT" start
```

Komputer z Bridge’em i FFmpeg pozostaje w sieci kamery. Włącz „Historia i alert”
na kamerze ONVIF albo zgodnym MJPEG i poczekaj na potwierdzenie odbioru z kamery w aplikacji.
Wyłącz telefon, wywołaj ruch, a potem włącz telefon z samym LTE i sprawdź czas
zdarzenia, zdjęcie i odtwarzanie filmu. Do osobnej próby push zostaw telefon
włączony, z aplikacją w tle na LTE, i wywołaj kolejny ruch po czasie agregacji.
Zapisz czas ruchu i dostarczenia alertu. Wyłączony telefon może sprawdzić
rejestrację zdarzenia, odbiór powiadomienia sprawdza telefon połączony z siecią.

## Pierwsza funkcja Plus

Administrator pilotażu może nadać uprawnienie jednemu kontu testowemu. Skrypt
używa Firebase Admin i wymaga poświadczeń administratora Auth tego projektu
(Application Default Credentials). Nie zapisuj kluczy w repozytorium.

```bash
node tools/pilot_plus.cjs "$PILOT" "$TEST_UID" on
```

Po ponownym zalogowaniu otwórz historię kamery. Wyszukiwarka obejmuje
100 ostatnich wykryć tej kamery. Wpisz np. „osoba zdjęcie” lub „rower film”.
Każde słowo musi odpowiadać typowi zdarzenia, klasie obiektu rozpoznanej
w zapisie lub faktycznie dostępnemu materiałowi. Zwykłe wykrycie ruchu
bez klasy obiektu pojawi się pod hasłem „ruch”. Parametr `off` odbiera Plus.
Powtórz próbę po ponownym zalogowaniu i potwierdź dostęp do historii,
zdjęcia, nagrania, alertów i tworzenia zgłoszeń. Limity retencji i koszt
dalszych funkcji ustalimy po pomiarze pilotażu.
