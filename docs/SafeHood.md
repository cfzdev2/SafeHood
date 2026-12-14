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
   którą można cofnąć. Docelowo można zgłosić problem również z konta
   bez własnej kamery.

## Plan darmowy i SafeHood Plus

Oba plany dają dostęp do podstawowego monitoringu i społeczności.
SafeHood Plus jest dla osób, które chcą mieć aplikację bez reklam, mniej
zbędnych alertów i wygodniejszy dostęp do dłuższej historii.

| Funkcja | Plan darmowy | SafeHood Plus |
| --- | --- | --- |
| Kamery i podgląd | Dodawanie zgodnych kamer, status połączenia, ustawienia wykrywania i podgląd. | Te same funkcje podstawowe. |
| Wykrycia i alerty | Ruch oraz podstawowe rozpoznanie osób i pojazdów, gdy jest dostępne w kamerze lub odbiorniku. Alerty właściciela według ustawień. | Dodatkowe reguły oparte na lokalnym AI, np. alert o osobie w strefie furtki po 22:00. |
| Historia i materiały | Podstawowa historia wykryć z dostępnymi zdjęciami i krótkimi nagraniami. | Dłuższy okres przechowywania materiałów i wyszukiwanie po cechach zdarzenia, np. „osoba zdjęcie” albo „rower film”. |
| Podsumowania | Historia zdarzeń w aplikacji. | Opcjonalne podsumowania aktywności, np. liczba wykryć przy wejściu w danym tygodniu i odnośniki do zdarzeń. |
| Zgłoszenia sąsiedzkie | Zgłaszanie, alerty od sąsiadów, reakcje, czat i dobrowolne udostępnianie materiałów. | Ten sam dostęp do społeczności i materiałów udostępnionych w zgłoszeniu. |
| Reklamy | Możliwość reklam w wybranych widokach. Ich miejsca i format są do ustalenia. | **Bez reklam w całej aplikacji.** |

Powiadomienie, szczegóły pilnego zgłoszenia i akcje potrzebne do reakcji
mają być dostępne od razu. Ewentualne reklamy w planie darmowym
planujemy w widokach używanych poza tymi sytuacjami.

### Rozszerzone lokalne AI w Plus

Model analizuje klatki na zgodnym Bridge’u lub innym odbiorniku w sieci
domowej. Reguła może łączyć klasę obiektu, nazwaną strefę i godzinę.
Przykładowo wejście osoby w strefę wejścia wieczorem tworzy alert,
a ruch poza wybraną strefą zapisuje się zgodnie z preferencją użytkownika.

Do backendu trafiają wynik analizy i materiały przypisane do zdarzenia,
zgodnie z ustawieniami historii i alertów. Dzięki temu można otworzyć
je na LTE, podczas gdy analiza strumienia odbywa się w domu. Dostępne
funkcje AI zależą od źródła obrazu oraz możliwości odbiornika.

### Co ustalimy w pilotażu

- Działająca pierwsza funkcja do sprawdzenia na koncie Plus to wyszukiwanie
  po zapisanych cechach ostatnich 100 wykryć danej kamery.
- Reguły lokalnego AI i podsumowania dobierzemy po sprawdzeniu, które
  alerty uczestnicy uważają za przydatne.
- Długość historii w obu planach, cenę Plus i ewentualne reklamy w planie
  darmowym ustalimy po pomiarze zużycia miejsca, transferu i użycia aplikacji.

[Instrukcja pilotażu](safehood_pilot.md) · [Aktualny plan prac](safehood_roadmap.md) · [Baza wiedzy projektu](safehood_knowledge_base.md) · [Historia decyzji](safehood_history.md)
