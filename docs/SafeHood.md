# SafeHood

SafeHood to aplikacja do monitoringu domowego i zgłoszeń sąsiedzkich.
Właściciel kamery może zobaczyć, co się stało, dostać alert i zdecydować,
czy potrzebuje pomocy osób w okolicy. Sąsiad może odbierać lokalne
zgłoszenia, odpowiadać na nie i korzystać ze społeczności także wtedy,
gdy sam nie ma kamery.

Docelowo jedna aplikacja na Androidzie i iOS obsługuje konto, kamery,
historię, zgłoszenia i powiadomienia. W domu telefon może otworzyć
lokalny podgląd, a poza domem przez internet, w tym LTE, odebrać alert
i otworzyć zapisane zdjęcie lub nagranie.

## Jak SafeHood ma działać

1. **Dodanie kamery.** Jeden przycisk **Dodaj kamerę** uruchamia kreator.
   SafeHood rozpoznaje dostępne połączenie, potwierdza obraz i otwiera
   wspólny panel kamery. Sterowanie, syrena i reflektor zależą od
   możliwości danego modelu i sposobu połączenia.
2. **Wykrywanie.** W ustawieniach kamery właściciel wybiera **Wyłączone**,
   **Tylko historia** albo **Historia i alert**. Kamera lub jej odbiornik
   rozpoznaje ruch, a na zgodnych źródłach także osobę lub pojazd. SafeHood
   zapisuje prywatne zdarzenie oraz dostępne zdjęcie i film. W trybie
   z alertami wysyła powiadomienie właścicielowi.
3. **Praca przy wyłączonym telefonie.** Przy działającym Bridge’u w sieci
   kamery albo obsługiwanej integracji producenta odbiornik przekazuje
   zdarzenia do backendu bez otwartej aplikacji. Telefon odczytuje
   historię po ponownym połączeniu z internetem. Alert przez LTE wymaga
   telefonu połączonego z siecią w chwili odbioru.
4. **Zgłoszenie dla sąsiadów.** Właściciel decyduje, czy utworzyć
   zgłoszenie ze zdarzenia i udostępnić jego materiały. Uprawnieni sąsiedzi
   mogą dostać alert, zobaczyć zdjęcie i nagranie, zareagować oraz pisać
   w czacie. Podgląd LIVE w zgłoszeniu wymaga osobnej zgody właściciela,
   którą można cofnąć. Autor może zakończyć zgłoszenie i przenieść je do
   historii, co odbiera dostęp do udostępnionych materiałów. Konto bez
   kamery może wysłać ręczne zgłoszenie z zakładki **Zgłoszenia**. Odbiorców
   wyznacza okolica zapisana w profilu.

## Pierwsze wydanie

Pierwsze wydanie ma jeden darmowy wariant. Obejmuje dodawanie zgodnych
kamer, LIVE, wykrycia i alerty, prywatną historię ze zdjęciami i filmami
oraz zgłoszenia sąsiedzkie. Rozpoznanie osób i pojazdów jest częścią tej
wersji na kamerach i odbiornikach, które dostarczają takie wykrycia.

Pilotaż zaczynamy na Androidzie z kamerami, które przejdą próbę od
dodania i podglądu po monitoring, alert i nagranie poza domowym Wi-Fi.
Sprawdzimy też, czy sąsiad może odebrać zgłoszenie i otworzyć udostępnione
materiały na koncie bez kamery.

Uczestnicy korzystają z pilotażu bez reklam. Zbieramy ich opinie o
dodawaniu kamer i przydatności alertów oraz sprawdzamy, czy wracają do
aplikacji. Do decyzji o Plus i reklamach wrócimy po sprawdzeniu
zainteresowania. Długość historii ustalimy na podstawie użycia miejsca
i transferu.

[Instrukcja pilotażu](safehood_pilot.md) · [Aktualny plan prac](safehood_roadmap.md) · [Baza wiedzy projektu](safehood_knowledge_base.md) · [Historia decyzji](safehood_history.md)
