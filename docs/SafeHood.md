# SafeHood

SafeHood to aplikacja do monitoringu domowego i zgłoszeń sąsiedzkich.
Właściciel kamery może zobaczyć, co się stało, dostać alert i zdecydować,
czy potrzebuje pomocy osób w okolicy. Sąsiad może odbierać lokalne
zgłoszenia, odpowiadać na nie i korzystać ze społeczności także wtedy,
gdy sam nie ma kamery.

Docelowo jedna aplikacja na Androidzie i iOS obsługuje konto, kamery,
podgląd, historię, zgłoszenia i powiadomienia. W domu podgląd może korzystać
z połączenia lokalnego. Poza domem aplikacja korzysta z internetu, w tym LTE,
do alertów, historii, mediów i zdalnego LIVE. Zdalny LIVE korzysta z Bridge’a
w sieci kamery lub z kompatybilnej integracji producenta.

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

## Pierwsze publiczne wydanie

SafeHood ma trafić do publicznej dystrybucji jako jedna darmowa aplikacja.
Wydanie obejmuje dodawanie zgodnych
kamer, LIVE, wykrycia i alerty, prywatną historię ze zdjęciami i filmami
oraz zgłoszenia sąsiedzkie. Rozpoznanie osób i pojazdów jest częścią tej
wersji na kamerach i odbiornikach, które dostarczają takie wykrycia.

Cel zgodności obejmuje możliwie szeroki wybór kamer przez ONVIF/RTSP,
HTTP/MJPEG oraz integracje producentów. Kamery korzystające z własnych
protokołów lub chmur wymagają odpowiedniej integracji. Dla każdej
potwierdzonej wersji sprzętu i oprogramowania zapisujemy, które funkcje
działają na Wi-Fi oraz poza domem.

Przed publikacją potrzebne jest potwierdzenie podglądu, monitoringu, alertu
i nagrania na Wi-Fi i LTE z produkcyjnym backendem. Sprawdzamy także
zgłoszenia i udostępnione materiały na koncie sąsiada bez kamery.
Długość historii ustalimy na podstawie użycia miejsca i transferu.

[Aktualny plan prac](safehood_roadmap.md) · [Zgodność kamer](local_camera_compatibility.md) · [Baza wiedzy projektu](safehood_knowledge_base.md) · [Historia decyzji](safehood_history.md)
