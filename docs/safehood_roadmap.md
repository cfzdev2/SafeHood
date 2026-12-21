# Plan darmowego wydania SafeHood

[Założenia i architektura](safehood_knowledge_base.md) · [Historia projektu](safehood_history.md)

## Uzgodniony plan działania – 17.12.2026 (aktualny priorytet)

Po porównaniu wcześniejszych ustaleń z niezależną konsultacją Maciej
zaakceptował poniższą kolejność. Zastępuje ona wcześniejszą kolejność
prób, ale nie zmienia celu jednej stabilnej darmowej aplikacji.

Próba go2rtc z punktu 1 potwierdziła obraz i dźwięk. Lokalne próby
z punktu 2 nie potwierdziły odbioru alarmów ONVIF ani DVRIP na tym
egzemplarzu. Sprawdzonym wariantem monitoringu tej kamery jest obraz
RTSP odbierany przez Bridge’a. Suwak 1–25 km i dobór odbiorców są gotowe
do próby na Xiaomi z lokalnym Firebase. Blaze włączamy po pracach lokalnych,
na końcową próbę LTE przed publikacją. Próbę Motoroli po Ethernet
odłożono. [Kolejność przed wydaniem](#kolejność-przed-publicznym-wydaniem)

1. **go2rtc na obecnej kamerze NVT (`robot…`).** Krótka próba porównawcza
   z obecnym odtwarzaniem: pierwsza klatka, stabilność, ponowne połączenie,
   liczba sesji i zasoby. Wykorzystać go2rtc tylko tam, gdzie upraszcza
   obsługę obrazu; nie dodawać obowiązkowej usługi bez uzasadnienia.
2. **Natywne wykrycia tej samej kamery.** Sprawdzić dostępne ONVIF/PullPoint
   lub protokół producenta, odrębnie od transmisji obrazu. Preferować
   zdarzenia ruchu/osoby/pojazdu z urządzenia i nie dublować ich analizą
   klatek. Zweryfikować zdjęcie, nagranie, alert oraz działanie bez telefonu.
3. **Motorola FOCUS72-W, firmware 03.10.34.** Jedna ograniczona czasowo
   sesja diagnostyczna po Ethernet do routera: dostępne lokalne interfejsy,
   testy obrazu w VLC/ffprobe, w tym społecznościowe ścieżki
   `/axis-cgi/mjpg/video.cgi` i `/image.cgi?type=motion`, jeżeli dostępne.
   Nie cofać firmware, blokować aktualizacji ani obchodzić autoryzacji.
   Tryb OL Hubble nie dowodzi dostępności obrazu dla aplikacji trzeciej.
   Jeśli brak bezpośredniego obrazu, zapisać wynik i odłożyć ten model;
   nie uzależniać wydania od Motoroli.
4. **Uporządkować istniejące adaptery**, bez przepisywania działającego
   kodu. Oddzielić obsługę obrazu od zdarzeń i deklaracji możliwości
   kamery (LIVE, snapshot, alarmy, nagrania, PTZ, audio itd.).
   Ujednolicić zdarzenia i interfejs. Bridge jest opcjonalnym lokalnym
   odbiornikiem/Hubem dla urządzeń LAN-only; analiza obrazu to fallback.
5. **Rozszerzać zgodność**: DVRIP/XMeYe/FunSDK (przy dostępie), Tapo,
   Reolink, Tuya/Smart Life i kolejne ekosystemy według gotowych,
   odpowiednio licencjonowanych integracji. Preferować oficjalne API/SDK
   i chmurę producenta, gdzie pozwalają na niezależny monitoring i LIVE.
   Wymagana weryfikacja modelu/firmware, nie deklarować wsparcia całej marki.
6. **Jeden kreator dodawania kamery.** Automatycznie dobierać adapter
   i wykrywać możliwości, pozostawić ręczny adres jako fallback.
   Zaplanować opcjonalny raport testu zgodności (model, firmware,
   potwierdzone funkcje, bez haseł, tokenów i prywatnych adresów).
7. **Społeczność sąsiedzka.** Sprawdzić suwak 1–25 km na Xiaomi oraz
   wykonać lokalną próbę dwóch kont, w tym konta bez kamery. Potwierdzić
   uprawnienia, cofnięcie dostępu i wybór odbiorców powiadomień.
8. **Wi-Fi/LTE i niezawodność.** Po próbach lokalnych uruchomić
   produkcyjny backend i sprawdzić dostarczanie alertów, zdjęcia, filmy,
   zdalny LIVE, wznowienie po awarii oraz zużycie usług chmurowych.
9. **Testy pierwszych użytkowników.** Na razie nie kupować kolejnych kamer;
   używać symulatorów i czasowo dostępnego sprzętu, następnie pozyskać
   testerów z różnymi urządzeniami. Symulator nie potwierdza zgodności
   konkretnego modelu. Po stabilnym MVP – anonimowa promocja pod marką
   SafeHood. Plus pozostaje odłożony do oceny zainteresowania.

To plan, nie lista zrealizowanych prac. Stan wyników testów i wcześniejszy
research znajdują się poniżej. [go2rtc](https://github.com/AlexxIT/go2rtc) ·
[Hubble: tryb transmisji](https://www.support.hubbleconnected.com/knowledge-base/what-do-the-details-on-the-right-hand-side-of-the-streaming-screen-mean/) ·
[iSpy: społecznościowe adresy Hubble](https://www.ispyconnect.com/camera/hubble).

## Poprzedni plan na 17 grudnia 2026 – ustalenia z 16.12

1. **Kamery bez obowiązkowego Bridge’a.** Priorytetem jest wykorzystanie
   oryginalnego wykrywania ruchu, osób i pojazdów w kamerach oraz dostępnych
   oficjalnych API/SDK i chmur producentów. Najpierw zbadać przygotowaną
   ścieżkę DVRIP/XMeYe/FunSDK: wymagany dostęp, odbiór rzeczywistego alarmu
   przy wyłączonym telefonie i komputerze, dostępność zdjęcia, filmu i LIVE.
   Dopuścić bezpośrednią, uwierzytelnioną wysyłkę zdarzeń do backendu tam,
   gdzie sprzęt to obsługuje. Lokalny Bridge jest nadal potrzebny dla kamer
   bez dostępnej zdalnej integracji (również jako lekki odbiornik natywnych
   alarmów); własna analiza obrazu jest rozwiązaniem zapasowym. Automatyczny
   wybór odbiornika i test backendu są opisane w stanie bieżącym.
2. **Regulowany promień zgłoszeń sąsiedzkich.** Ustawienia konta pozwalają
   wybrać promień odbioru nowych zgłoszeń od 1 do 25 km, co 1 km,
   wokół lokalizacji zapisanej w profilu. Domyślne 1 km obowiązuje także
   na starszych kontach. Preferencja jest zapisywana po zatwierdzeniu.
   Adres i dane dostępu do kamer pozostają w prywatnych dokumentach.
   Dodatkowe zapytania o szerszy zasięg są wykonywane przy publikacji
   zgłoszenia i dotyczą kont z ustawionym promieniem powyżej 1 km.
   [Dobór odbiorców i wyniki prób](safehood_history.md#zasięg-odbioru-zgłoszeń)
 
3. **Motorola FOCUS72-W – bezpośredni podgląd w SafeHood.** Ustalenie
   potwierdzone 17.12.2026 zakłada LIVE bez aplikacji, konta i pośrednictwa
   Hubble. Pierwszy cel to ruchomy obraz z lokalnego źródła. Następne cele
   to natywne alarmy, zdjęcie, film i działanie zdalne. Próbę Wi-Fi
   zapisano poniżej. Najbliższa próba Motoroli korzysta z jej połączenia
   Ethernet z routerem i sprawdza dostępność obrazu w stabilnej sieci LAN.
   Po próbie zablokowaną ścieżkę odnotować i kontynuować inne integracje.

Priorytetem jest jedno stabilne darmowe wydanie i próba Wi-Fi/LTE przed premierą.

## Przegląd istniejących integracji – 16.12.2026

Wyniki researchu do weryfikacji, nie lista wdrożonych modeli. Osobno
potwierdzać: dodawanie/autoryzację, LIVE w LAN i LTE, natywne zdarzenie po
wyłączeniu telefonu i komputera, zdjęcie/nagranie oraz zgodę na publikację
materiałów. Bez przekierowywania publicznych portów kamer i bez obchodzenia
autoryzacji lub warunków API producentów.

### Gotowe projekty i standardy
- [go2rtc (MIT)](https://github.com/AlexxIT/go2rtc) – kandydat do uproszczenia
  istniejącej ścieżki mediów, NIE uniwersalny odbiornik alarmów. Obsługuje
  RTSP, RTMP, HTTP/MJPEG, WebRTC, HomeKit, DVRIP/Bubble/ESeeCloud i wybrane
  protokoły Tuya, Xiaomi, Tapo, Kasa, Ring, Wyze itd. Sprawdzić wymagane
  komponenty, dostęp do sieci i licencje zależności, używać jednej sesji
  strumienia, porównać z obecną ścieżką zamiast dodawać kolejną usługę.
- [Scrypted: integracje kamer](https://github.com/koush/docs.scrypted.app/blob/main/add-camera.md)
  oraz [Home Assistant](https://github.com/home-assistant/core) – wzorce
  wykrywania możliwości urządzeń, natywnych eventów i obsługi wyjątków.
  Nie instalować całego systemu użytkownikowi; sprawdzić licencje modułów.
- ONVIF [T](https://www.onvif.org/profiles/profile-t/) (LIVE i ruch),
  [M](https://www.onvif.org/profiles/profile-m/) (metadane, opcjonalne MQTT),
  [G](https://www.onvif.org/profiles/profile-g/) (dostęp do nagrań urządzenia).
  Dla LAN odbiornik nadal potrzebny, chyba że kamera może samodzielnie
  wysyłać zdarzenia. Sam RTSP nie gwarantuje alarmu.
- [ONVIF Profile V](https://www.onvif.org/profiles/profile-v/) – release
  candidate 2.0: kamera inicjuje bezpieczne połączenie do chmury, transmisja
  WebRTC, zdarzenia i zapis. Obserwować; nie uzależniać MVP od kandydata
  specyfikacji i nie zakładać obsługi przez dotychczasowe kamery.
- [Matter 1.5](https://csa-iot.org/newsroom/matter-1-5-introduces-cameras-closures-and-enhanced-energy-management-capabilities/)
  – standard kamer i WebRTC; obserwować dostępność zgodnego sprzętu.

### Priorytety integracji natywnych
1. [FunSDK/Xiongmai](https://github.com/jlinklab/jlink-funsdk-android-demo):
   mamy przygotowany callback; SDK dokumentuje LIVE, alarmy i playback.
   Potwierdzić dostęp producenta i konkretne modele; osobny test iOS.
2. [Tuya Smart Camera SDK](https://developer.tuya.com/en/docs/app-development/overview?id=Ka6km92o4do96):
   obraz, nagrania SD/chmury, alarmy. Sprawdzić oficjalne podłączenie
   istniejących urządzeń Smart Life/Tuya, [subskrypcję zdarzeń](https://developer.tuya.com/en/docs/iot/device-msg-queue-practice?id=Kbw07rq78zcxd),
   dostępność konkretnego alarmu IPC, uprawnienia, region i koszty.
3. [EZVIZ Open Platform](https://open.ys7.com/help/en/2392) – oficjalny
   system wiadomości alarmowych i SDK LIVE/playback; wymaga kontaktu i
   uprawnień. Ocenić dostępność w naszym regionie.
4. [Ring Developer](https://developer.ring.com/) – oficjalny LIVE, webhooki
   zdarzeń, historia; sprawdzić region, certyfikację, subskrypcje oraz
   dopuszczalność integracji w niezależnej aplikacji i udostępniania materiałów.
   [Google Nest](https://developers.google.com/nest/device-access) ma API
   LIVE/ruch/osoba, ale [przyjmowanie nowych wniosków komercyjnych](https://developers.google.com/nest/device-access/project/apply)
   jest obecnie wstrzymane; nie obiecywać tej integracji publicznie.
5. [Reolink/reolink_aio](https://github.com/starkillerOG/reolink_aio) +
   [HA Reolink](https://www.home-assistant.io/integrations/reolink/) –
   priorytet lokalny; TCP push, lokalne webhooki oraz ONVIF, odczyt dopiero
   po alarmie zamiast analizowania wideo 24/7. Sprawdzić model/firmware E1 Pro.
   [Tapo](https://www.tp-link.com/us/support/faq/4465/) – ONVIF i RTSP dla
   wielu przewodowo zasilanych modeli, ograniczenia baterii i sesji.
   [Hikvision ISAPI](https://www.home-assistant.io/integrations/hikvision/),
   [Dahua/Amcrest](https://github.com/stalniy/dahua-ha),
   [UniFi Protect](https://www.home-assistant.io/integrations/unifiprotect/)
   – gotowe wzorce lokalnych alarmów i integracji z NVR.
6. [Axis VAPIX](https://developer.axis.com/vapix/network-video/) oraz
   [reguły wydarzeń](https://help.axis.com/en-us/get-started-with-rules-for-events)
   – przykład kamer wysyłających zdarzenia i klipy bezpośrednio przez HTTPS;
   LIVE poza LAN wymaga odrębnej kompatybilnej ścieżki.
7. Eufy ([eufy-security-client](https://github.com/bropat/eufy-security-client)),
   Wyze ([docker-wyze-bridge](https://github.com/mrlt8/docker-wyze-bridge)),
   Xiaomi/ESeeCloud (go2rtc) – źródła eksperymentalne; zweryfikować status,
   autoryzację, stabilność, licencje i zgodę na publiczne użycie; nie przyjmować
   nieoficjalnego rozwiązania jako gwarancji zgodności.
8. Motorola FOCUS72-W z firmware `03.10.34`: 17.12.2026 kamera na hotspocie
   Windows odpowiedziała dla `/blinkhd/` kodem HTTP 404 na porcie 8080
   i HTTP 204 (`text/plain`, 0 bajtów) na porcie 80. Obie próby zakończyły
   się bez obrazu. Po próbie użytkownik zgłosił ponowną utratę Wi-Fi.
   Kolejna próba sprawdza lokalny obraz po przewodowym połączeniu Motoroli
   z routerem. [Wyniki sprzętowe](camera_hotspot_pairing.md#when-a-camera-counts-as-supported)
   Wcześniejszy przegląd Hubble/Orbweb pozostaje materiałem referencyjnym.
   [Hubble](https://hubbleconnected.com/pages/dataprocessors) wymienia
   [Orbweb](https://www.orbweb.com/about/) jako dostawcę LIVE. Kod
   [integracji Hubble dla Home Assistant](https://github.com/jingle-jew/hubble-connected-home-assistant)
   jest dostępny. Lista przetestowanych urządzeń obejmuje m.in. 1667, 3667
   i VM85CONNECT. Ścieżka dla FOCUS72-W nadal wymaga potwierdzenia na sprzęcie
   i ustalenia dostępu producenta przed wdrożeniem.
   DEKCO SafeArk, V380/Yoosee oraz inne zamknięte ekosystemy: brak potwierdzonej
   publicznej, kompletnej integracji obu funkcji w tym przeglądzie.

Kolejne próby obejmują rzeczywisty alarm producenta po uzyskaniu dostępu do
FunSDK oraz porównanie obrazu z go2rtc na fizycznej kamerze w LAN. Przy
następnych integracjach warto wykorzystać oficjalny callback oraz zgodny
hub, NVR lub Home Assistant, jeśli już działa w sieci użytkownika.
Zakres podawany użytkownikom opiera się na testach modelu i firmware.

## Stan bieżący

Stan na 17 grudnia 2026.

- **Pierwsze wydanie ma jeden darmowy wariant.** Priorytetem są stabilny
  podgląd, wykrycie z prywatnym zdjęciem i filmem, alert właściciela oraz
  zgłoszenie dla sąsiada. Celem jest publiczna dystrybucja z działaniem
  na Wi-Fi i LTE oraz szeroką obsługą kamer. [Zakres wydania](SafeHood.md)
- **SafeHood używa w pierwszej kolejności potwierdzonych alarmów kamery.**
  Test z emulatorem Firestore zapisał callback FunSDK w prywatnej historii
  bez telefonu i Bridge’a. Android z aktywnym SDK próbuje skonfigurować
  alarmy również przy przypisanym Bridge’u. Po pierwszym alarmie ONVIF
  Bridge pomija porównywanie klatek do wykrywania, a po utracie odbioru
  wraca do tej metody. Próba FunSDK na fizycznym XMeYe pozostaje otwarta.
  [DVRIP i FunSDK](xm_camera_integration.md)
- **Na fizycznej kamerze NVT `robot…` potwierdzono obraz i dźwięk przez RTSP.**
  17 grudnia w VLC na Windows użytkownik potwierdził obraz i dźwięk
  bezpośrednio z kamery w LAN oraz przez lokalne go2rtc 1.11.0. W pojedynczych
  próbach obraz pojawił się po około sekundzie bezpośrednio i od razu
  przez go2rtc według oceny użytkownika. Podgląd z go2rtc przywrócił obraz
  i dźwięk po zatrzymaniu odtwarzania w VLC na pięć sekund i ponownym
  otwarciu strumienia. Przy dwóch działających podglądach VLC na Windows
  pomiar PowerShell wykazał dwa aktywne połączenia TCP z VLC do go2rtc oraz
  jedno połączenie TCP tego procesu z kamerą. Menedżer zadań w tej próbie
  pokazał chwilowo 0,3% CPU i 8,1 MB pamięci dla procesu go2rtc.
  Użytkownik potwierdził płynny obraz w obu oknach VLC podczas minutowej
  obserwacji. Po odłączeniu zasilania kamery VLC zakończył odtwarzanie.
  Po ponownym uruchomieniu kamery obraz wrócił po otwarciu strumienia
  w VLC przy tej samej uruchomionej instancji go2rtc.
- **Próba natywnych alarmów ONVIF na fizycznej kamerze NVT `robot…`.**
  Windows potwierdził dostępność portu 8899 przed próbą. Osobny klient
  ONVIF z kodu SafeHood otrzymał adres PullPoint. Pierwsze żądanie
  odczytu zdarzeń zakończyło się błędem `UND_ERR_SOCKET`, a kolejne
  próby połączenia z usługą zwracały `ECONNREFUSED`. Próba zakończyła się
  przed odebraniem alarmu.
- **Na `robot…` odpowiadają porty używane przez RTSP i DVRIP.** 19 grudnia
  test TCP z Windows na portach 554 i 34567 zwrócił `True` dla obu.
  Po zatrzymaniu lokalnego Bridge’a użytkownik wywołał ruch w otwartym
  LIVE na Androidzie i zobaczył potwierdzenie zapisu do historii.
  Status monitoringu na liście kamer pozostawał bez zmian. Osobna próba
  DVRIP na Windows zakończyła się błędem logowania `cameraAuth`, przed
  subskrypcją zdarzeń. [Odbiór DVRIP](xm_camera_integration.md)
- **Identyfikacja `robot…` przez ONVIF.** 20 grudnia odczyt danych
  urządzenia zwrócił producenta `H264`, model `XM530_R80X50-PQ_8M`
  oraz wersję `V5.00.R02.00030737.10010.349f17..ONVIF 16.12`.
  Katalog urządzeń Onvifer przypisuje ten identyfikator do rodziny
  XMEye. [Katalog modeli](https://www.ipcent.com/mobile/appuserdevices?sSelectedLetter=X)
- **Subskrypcja DVRIP na `robot…` nie dostarczyła zdarzenia w próbie.**
  20 grudnia na Windows logowanie i subskrypcja powiodły się. Odczyt
  potwierdził włączone wykrywanie ruchu i `EventHandler.MsgtoNetEnable`.
  Po ruchu przed kamerą test zgłosił brak odebranych zdarzeń w 45 sekundach
  nasłuchu. Natywny odbiór alarmów na tym egzemplarzu pozostaje
  niepotwierdzony. Funkcjonalną próbę FunSDK na sprzęcie wpisano do
  wykonania po uzyskaniu zatwierdzonego dostępu.
  [Odbiór DVRIP i warunki FunSDK](xm_camera_integration.md)
- **Kreator przyjmuje lokalny adres IP kamery.** W opcjach zaawansowanych
  można podać IP urządzenia pominiętego w wyszukiwaniu lub pełny adres
  RTSP albo HTTP/MJPEG. Przy samym IP kreator sprawdza wskazany adres i
  przechodzi do tego samego podglądu co po wyborze kamery z listy.
  Potwierdzenie obrazu odblokowuje zapis. 20 grudnia na emulatorach
  Firebase Bridge zapisał zdjęcie i film z czterech konfiguracji
  ONVIF, RTSP i MJPEG. Dla każdej potwierdzono klatkę zdalnego LIVE i
  żądanie FCM. Analiza Darta i 152 testy Fluttera przeszły.
  Próba na Androidzie i odbiór alertu, nagrania oraz zdalnego LIVE przez
  LTE pozostają do wykonania.
  [Kreator](local_camera_onboarding.md) · [Próba LTE](safehood_acceptance_test.md#warunki-publicznego-wydania)
- **Kreator przyjmuje strumień z go2rtc.** go2rtc 1.11.0 na Linuksie
  przekazał obraz wirtualnej kamery MJPEG do Bridge’a, który wykrył ruch.
  Test z procesem Bridge’a, FFmpeg i emulatorami Firebase potwierdził prywatny
  LIVE, zdjęcie i film w czterech wariantach wirtualnych kamer.
  [Dodawanie kamer](local_camera_onboarding.md)
- **Zaliczona próba G08 z symulatorem MJPEG.** Bridge i symulator
  MJPEG działały w systemie Windows z lokalnym Firebase. Po włączeniu Xiaomi
  w historii pojawiło się zdarzenie z godziny wpisania `ruch` w terminalu
  symulatora, wraz ze zdjęciem i filmem.
- **Kamera `robot…` traciła podgląd po wyjściu z LIVE w próbie z ONVIF (G04).**
  Na Xiaomi obraz pojawił się po włączeniu kamery. Po powrocie do listy
  oba statusy były czerwone. Po kilku minutach karta pokazała „Dostępna
  z telefonu”, a Bridge dalej nie potwierdzał odbioru. Przy ponownym
  otwarciu nie pojawił się obraz. Log pokazał krótkie działanie ONVIF,
  potem `fetch failed` dla odczytu alarmów i usługi urządzenia oraz brak
  obrazu. Bridge nadal pobierał konfigurację z Firebase i wysyłał heartbeat.
  Przy czerwonym statusie próba TCP z Windows na port ONVIF 8899 zwróciła
  `False`. Po wyłączeniu wykrywania obraz LIVE wrócił od razu.
- **Bridge ogranicza częstotliwość żądań ONVIF.** Między początkami
  kolejnych odczytów alarmów jest co najmniej sekunda. Bridge zamyka
  połączenie HTTP po żądaniu i dopisuje kod błędu gniazda do logu, jeśli
  klient go zwróci. Po zmianie `test:virtual-motion` zapisał zdjęcia i filmy
  z wirtualnych ONVIF/RTSP i MJPEG.
- **Po aktualizacji Bridge’a port ONVIF kamery `robot…` odrzuca połączenia.**
  Bridge uruchomiony na Windows w wersji `541d588` odebrał konfigurację
  z lokalnego Firebase i zgłaszał jedną aktywną kamerę. Próby połączenia
  z portem ONVIF 8899 `robot…` zwracały `ECONNREFUSED`. Przy działającym
  podglądzie na Xiaomi port RTSP odpowiadał z Windows.
- **Bridge zapisuje ruch z lokalnie skonfigurowanego RTSP.** W automatycznej
  próbie z wirtualną kamerą i niedostępnym ONVIF zapisano zdarzenie, zdjęcie
  i 15-sekundowy film z obrazu RTSP.
- **Fizyczna kamera `robot…` zaliczyła G08.** Po ustawieniu lokalnego RTSP
  w Bridge’u na Windows zdarzenie i film powstały przy całkowicie
  wyłączonym Xiaomi. Po powrocie telefonu do domowego Wi-Fi pojawiło się
  powiadomienie. W historii potwierdzono zdjęcie i odtworzenie filmu z tego
  wykrycia (G09).
  [Ustawienie lokalnego RTSP](local_camera_compatibility.md#lokalny-rtsp-w-bridgeu)
- **Na `robot…` działa ponowne otwarcie LIVE przy włączonym wykrywaniu.**
  Po ustawieniu lokalnego RTSP obraz się ładuje, a na liście kamer wraca
  zielony status „Monitoring przez Bridge”.
  [Próba G04](safehood_acceptance_test.md#rejestr-prób-na-sprzęcie)
- **Na `robot…` potwierdzono tryby „Tylko historia” i „Wyłączone” (G06).**
  W trybie „Tylko historia” ruch zapisał się bez powiadomienia. Po wyłączeniu
  wykrywania próba ruchu nie dodała wpisu.
- **Konto bez kamery może utworzyć ręczne zgłoszenie.** W zakładce
  „Zgłoszenia” przycisk „Zgłoś problem” otwiera formularz kategorii i opisu.
  Backend dobiera sąsiadów z okolicy zapisanej w profilu i rozpoznaje
  ponowienie wysyłki tego samego formularza. Użytkownik potwierdził wysłanie
  ręcznego zgłoszenia w lokalnej aplikacji i widok wpisu bez zdjęcia i filmu.
  [Zasady zgłoszeń](safehood_knowledge_base.md#zasady-produktu)
- **Autor może zakończyć zgłoszenie przed automatycznym wygaśnięciem.**
  Po potwierdzeniu zgłoszenie trafia do historii, a udostępniony podgląd
  i materiały przestają być dostępne przez zgłoszenie.
  [Próba G13](safehood_acceptance_test.md#rejestr-prób-na-sprzęcie)
- Na Xiaomi potwierdzono ruch i alert przy otwartym podglądzie MJPEG.
  Ponowna próba `test:virtual-motion` na Linuksie potwierdziła zapis zdjęcia
  i 15-sekundowego filmu przez Bridge z wirtualnych kamer ONVIF/RTSP i MJPEG
  bez udziału telefonu. W emulatorze sprawdzono odbiorcę żądania FCM.
- Test `test:free-flow` na emulatorach Firestore i Storage potwierdził
  zgłoszenie dla uprawnionego sąsiada, dostęp do udostępnionego filmu i
  prywatność filmu przy braku zgody. `test:incident-live` potwierdził
  kontrolę dostępu do LIVE podczas udostępniania. [Test przepływu](#test-przepływu)
- Dla Motoroli FOCUS72-W trzeba potwierdzić źródło obrazu.
- **Monitoring Bridge dla kamer z samym RTSP.** Wykrywanie korzysta z
  zapisanego lokalnie strumienia. Po potwierdzeniu klatek Bridge zapisuje
  wykrycia, zdjęcia i filmy również przy zamkniętej aplikacji.
  [Ustawienie adresu RTSP](local_camera_compatibility.md#lokalny-rtsp-w-bridgeu)
- **Podgląd zdalny właściciela.** Panel kamery ma osobny podgląd klatek
  przez sparowany Bridge. Testy z emulatorem potwierdziły dostęp
  właściciela, cofnięcie uprawnień i odbiór klatek z czterech
  konfiguracji wirtualnych kamer.
  [Scenariusz odbioru](safehood_acceptance_test.md#warunki-publicznego-wydania)
- **Mniej odczytów Firestore podczas pracy Bridge’a w tle.** Pełne dane
  przypisanych kamer odświeżają się mniej więcej co minutę. Co 10 sekund
  Bridge sprawdza żądania podglądu we wspólnym zapytaniu. Dla jednej kamery
  bez wykryć i podglądu szacunek wynosi ok. 27 400 odczytów i 5 800 zapisów
  na dobę. Wcześniejszy harmonogram dawał ok. 74 900 odczytów i 23 000
  zapisów. Wynik opiera się na odczytach oraz zapisach w kodzie, a pomiar
  zużycia po pełnej dobie jest częścią odłożonej próby G20.
  [Próby na sprzęcie](safehood_acceptance_test.md#rejestr-prób-na-sprzęcie)
- **Uruchamianie Bridge’a w produkcyjnym Firebase.** Polecenia dla
  `safehood-security-app` zapisują osobne parowanie i lokalne adresy RTSP.
  21 grudnia żądanie GET do chmurowej funkcji `getBridgeConfiguration`
  zwróciło HTTP 404. Przed próbą LTE trzeba potwierdzić dostęp do Storage
  i wdrożenie Functions w tym projekcie.
  [Instrukcja uruchomienia](#uruchomienie-produkcyjnego-firebase)
- Próba LTE wymaga produkcyjnej lub testowej konfiguracji chmurowej.
  Właściciel ma odebrać alert, zobaczyć nagranie i uruchomić zdalny LIVE.
  Do sprawdzeń technicznych można użyć
  [testowego APK](safehood_pilot.md#apk-do-instalacji).
- Wrócić do odłożonego testu z sąsiadem na dwóch kontach. Scenariusze G11–G14
  obejmują prywatność zdarzenia, zdjęcie i film w zgłoszeniu, alert oraz zgodę
  na LIVE i cofnięcie dostępu. [Scenariusz na dwa konta](safehood_acceptance_test.md)

Tu zapisujemy wyniki wykonanych prób, decyzje i następny krok. Notatka jest
dostępna w Obsidianie w lokalnym folderze `docs`, a w ChatGPT przez GitHuba
na gałęzi `codex/mjpeg-camera-settings`.

Test MJPEG na komputerze: `node tools/start_virtual_mjpeg.cjs --check` (wymaga FFmpeg w PATH).
Test telefonu: uruchom `node tools/start_virtual_mjpeg.cjs --lan <IPv4 komputera> --auto-motion`. W ustawieniach zapisanej kamery wybierz „Historia i alert” i wróć do LIVE. Po około 7 sekundach od otwarcia strumienia na obrazie pojawi się biały prostokąt, a w terminalu komunikat „Ruch automatyczny przez 5 sekund”. Sprawdź zdjęcie, odtwarzanie klipu i alert. Możesz też uruchomić symulator bez `--auto-motion` i wpisać `ruch` po 4 sekundach podglądu. Terminal potwierdzi przyjęcie polecenia. W trybie „Tylko historia” kolejne wykrycie (po co najmniej 30 sekundach i po upływie ustawionego odstępu alertów) zapisuje się bez powiadomienia. Dla MJPEG podgląd na Androidzie jest zapasowym odbiornikiem. Sparowany Bridge może automatycznie przejąć wykrywanie, gdy ma dostęp do obsługiwanej ścieżki HTTP bez danych logowania.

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
sam nie daje backendowi dostępu do prywatnego adresu kamery. Status
„Monitoring aktywny” przy połączeniu Bridge wymaga aktualnego potwierdzenia
połączenia z kamerą oraz aktualnego heartbeat Bridge’a.

Wykrycie i zdjęcie są prywatne. Sąsiedzi mogą zobaczyć zgłoszenie, gdy
właściciel zdecyduje się je utworzyć. Powiadomienie dostają osoby,
które mają włączone alerty. Krótka historia, np. siedem dni, jest
punktem wyjścia do ustalenia retencji. Limity ustalimy po pomiarze użycia.

## Kolejność przed publicznym wydaniem

1. Sprawdzić suwak zasięgu 1–25 km na Xiaomi z lokalnym Firebase.
   Dobór odbiorców i reguły dostępu przeszły próby na emulatorach.
   Na dwóch kontach wykonać lokalną część G11–G14. Właściciel tworzy
   zgłoszenie z prywatnego wykrycia, a uprawniony sąsiad bez kamery
   odczytuje udostępnione materiały i może wysłać ręczne zgłoszenie.
   Sprawdzić cofnięcie dostępu do filmu i LIVE oraz wybór adresata alertu.
   [Wynik testów zasięgu](safehood_history.md#zasięg-odbioru-zgłoszeń)
2. Domknąć lokalne próby kreatora i monitoringu ONVIF/RTSP i HTTP/MJPEG.
   Potwierdzać możliwości oddzielnie dla modelu i wersji oprogramowania.
   Na `robot…` pozostają agregacja ruchu (G10), wznowienie monitoringu
   po przerwie zasilania lub Wi-Fi (G15), płynność LIVE przy większym
   ruchu (G04) i wpis bez dostępnego materiału (G09). Zakres dalszych prób
   DVRIP/XMeYe, HomeKit i integracji producentów opisuje baza zgodności.
   [Rejestr prób na sprzęcie](safehood_acceptance_test.md#rejestr-prób-na-sprzęcie) · [Zgodność kamer](safehood_knowledge_base.md#kamery-i-potwierdzony-zakres)
3. Przygotować podpisaną kompilację, listę potwierdzonych funkcji kamer
   oraz instrukcję instalacji Bridge’a.
4. Po zamknięciu prac lokalnych włączyć Blaze i wdrożyć Functions oraz
   reguły Firestore i Storage. Najpierw wykonać próbę jednej kamery na
   Xiaomi przez LTE. Sprawdzić alert (G07), zdjęcie, nagranie, zdalny
   podgląd i dostarczenie powiadomienia do sąsiada. Zmierzyć zużycie
   Firestore i Storage oraz transfer podczas podglądu.
   [Wdrożenie Firebase](#uruchomienie-produkcyjnego-firebase)
5. Opublikować aplikację po zaliczeniu prób na urządzeniach.
Prace nad wydaniem obejmują równolegle dwa priorytety z 16.12. **FunSDK**
to pierwsza próba natywnego alarmu z kamery XMeYe do backendu bez Bridge’a.
Przed próbą potwierdzamy zgodny egzemplarz, zatwierdzony dostęp do SDK
oraz publiczny HTTPS dla callbacku. W próbie alarm ma trafić do historii
przy wyłączonym telefonie i komputerze. [Warunki FunSDK](xm_camera_integration.md#warunki-odbioru)
**go2rtc** jest opcjonalnym źródłem obrazu w kreatorze. Wyniki porównania
na `robot…` dotyczą odtwarzania w VLC. Powrót LIVE w SafeHood po przerwie
jest osobną próbą niezawodności.
[Próba go2rtc](#stan-bieżący) · [Dodawanie kamer](local_camera_onboarding.md)

Przy dwóch dostępnych kamerach zakres zgodności budujemy na wspólnych
ścieżkach ONVIF/RTSP i HTTP/MJPEG. `robot…` służy do prób sprzętowych
monitoringu, powrotu po przerwie i Wi-Fi/LTE. Symulatory służą do kontroli
różnych sposobów dodawania i odtwarzania, w tym ręcznego adresu strumienia.
Próba Motoroli dotyczy konkretnego modelu. Równolegle sprawdzamy wspólne
ścieżki używane przez kamery innych producentów.

Pierwsi kandydaci do krótkiej próby na dodatkowym sprzęcie to Tapo C210
i Reolink E1 Pro / E330. Producenci dokumentują dla nich ONVIF/RTSP.
Wystarczy czasowy dostęp do egzemplarza od właściciela. Po próbie dodawania,
LIVE i pozostałych oferowanych funkcji zapisujemy model, firmware i wynik.
[Tapo C210](https://www.tp-link.com/pl/home-networking/cloud-camera/tapo-c210/) · [Reolink E1 Pro / E330](https://support.reolink.com/articles/900000617826-Which-Reolink-Products-Support-CGI-RTSP-ONVIF/)

## Uruchomienie produkcyjnego Firebase

1. W projekcie `safehood-security-app` są włączone logowanie Email/Password
   i domyślna baza Firestore. Do wdrożenia Functions i uruchomienia Storage
   włącz Blaze. Jeśli kreator pokazuje **Get started**, utwórz domyślny
   bucket z prywatnymi regułami. W zakładce **Files** sprawdź, czy nazwa
   bucketu to `gs://safehood-security-app.firebasestorage.app`.
   [Firebase Console](https://console.firebase.google.com/project/safehood-security-app/overview)
2. W terminalu Git Bash w katalogu SafeHood pobierz aktualną gałąź,
   przygotuj zależności Functions i sprawdź konto Firebase CLI.

   ```bash
   git pull --ff-only origin codex/mjpeg-camera-settings
   npm --prefix functions ci
   firebase login
   firebase projects:list
   node tools/start_cloud_bridge.cjs check
   ```

3. Gdy na liście jest właściwy projekt i działa jego Storage, wgraj
   reguły Firestore i Storage oraz indeksy z repozytorium.

   ```bash
   firebase deploy --project safehood-security-app --only firestore,storage
   ```

   Gdy indeks `users` dla `geo.geohash` i `incidentRadiusKm` będzie
   gotowy w konsoli Firestore, wgraj Functions.

   ```bash
   firebase deploy --project safehood-security-app --only functions
   ```

4. Uruchom aplikację Android poleceniem `flutter run` z wybranym telefonem.
   W zwykłej kompilacji SafeHood korzysta z chmurowego Firebase.
   Zaloguj się na konto ze zweryfikowanym e-mailem i wygeneruj kod
   w **Bridge → Sparuj Bridge**. Na komputerze z FFmpeg wykonaj polecenia,
   podstawiając kod z aplikacji w miejsce `KOD`. Przy próbie z tą samą
   kamerą zakończ zadanie lokalnego Bridge’a przed startem chmurowego.

   ```bash
   npm --prefix bridge ci
   node tools/start_cloud_bridge.cjs pair KOD
   node tools/start_cloud_bridge.cjs verify
   node tools/start_cloud_bridge.cjs start
   ```

   Dane parowania chmurowego są w `bridge/cloud-config.json`. Jeśli kamera
   potrzebuje ręcznego adresu RTSP, użyj
   `node tools/start_cloud_bridge.cjs set-rtsp ID_KAMERY` i podaj adres przez
   stdin tak jak przy [lokalnym ustawieniu RTSP](local_camera_compatibility.md#lokalny-rtsp-w-bridgeu).
   Identyfikator odczytaj w logu chmurowego Bridge’a. Po zapisaniu adresu
   uruchom go ponownie. [Scenariusz odbioru na LTE](safehood_acceptance_test.md#warunki-publicznego-wydania)

## Test przepływu

```bash
npm --prefix functions run test:free-flow
```

Test korzysta z osobnego projektu emulatorów. Zapisuje zdarzenie i zdjęcie
z Bridge’a, a potem sprawdza zgłoszenie ze zdarzenia oraz ręczne zgłoszenie
z konta bez kamery. Sprawdza reguły dostępu, ponowienie wysyłki i odbiorców,
przechwytując wiadomości FCM.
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
i nagranie oraz sprawdza odbiorcę żądania FCM. Do ręcznej próby na Xiaomi
uruchom symulator MJPEG w trybie `--lan` z adresem IPv4 komputera. Gdy pojawi
się status „Monitoring przez Bridge”, wyjdź z LIVE, wyłącz Xiaomi
i wywołaj ruch poleceniem `ruch` w terminalu symulatora. Po włączeniu
telefonu przywróć dostęp przez USB poleceniem
`node tools/start_dev_android.cjs --reverse-only`, jeśli profil się nie
ładuje. Odczytaj z historii czas zdarzenia, zdjęcie i film.

Po potwierdzeniu odbioru zdarzeń przez Bridge lub integrację producenta
zamknij SafeHood i odłącz telefon od domowego Wi-Fi. Inne urządzenie ma
wywołać rzeczywisty ruch przed kamerą. Zdarzenie musi zapisać się w backendzie,
a właściciel ma odebrać alert przez internet. Utrata odbiornika ma być widoczna
jako brak stałego monitoringu, bez utraty zapisanego ustawienia ruchu.

Wynik G08 na `robot…` jest w [rejestrze prób](safehood_acceptance_test.md).
Powiadomienie na danych komórkowych sprawdzamy w G07 na backendzie
chmurowym. Motorola nadal wymaga potwierdzenia źródła obrazu dostępnego
bezpośrednio w SafeHood.

Testy automatyzacji:
- Flutter: `flutter test test/features/cameras/data/camera_monitoring_coordinator_test.dart`.
- Backend telefonu: `npm --prefix functions run test:phone-motion`.
- Backend odbiornika: `npm --prefix functions run test:incident-live`.

Testy backendu przechwytują wysyłkę FCM; dostarczenie powiadomienia na
rzeczywisty telefon jest osobnym testem sprzętowym.
