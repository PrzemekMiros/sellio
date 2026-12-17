# Niezawodność Sellnexo — pierwszy proces

Wdrożenie całej aplikacji na VPS bez Netlify opisuje [hostinger.md](hostinger.md).
Zawiera osobne usługi strony, panelu, API, workera i konserwacji.

Trwała kolejka obsługuje import zamówień Allegro, publikację nowych ofert,
aktywację i ponowne wystawienie istniejących ofert, aktualizacje treści/ceny
Allegro oraz import katalogów WooCommerce i PrestaShop. Endpointy zwracają
HTTP 202 z identyfikatorem zadania; wynik jest w Centrum zadań.
Usuwanie/zakończenie ofert, naprawa szkicu, przesyłki i pozostałe integracje
nie należą jeszcze do tej kolejki.

## Uruchomienie

1. Wykonaj kopię PostgreSQL i sprawdź odtworzenie w osobnej bazie.
2. Zastosuj migracje `20261217120000_durable_jobs.sql`, następnie
   `20261217190000_operation_jobs.sql` po wcześniejszych migracjach.
   Nowa migracja musi być wykonana przed wdrożeniem API i workera.
3. Na osobnym hoście procesu Node 24+ zainstaluj zależności przez `npm ci`.
4. Ustaw serwerowe zmienne Supabase i Allegro tak jak dla istniejących Functions.
   Nie używaj klucza service-role w przeglądarce ani w zmiennych PUBLIC.
5. Uruchom `npm run worker` pod nadzorem systemd lub orkiestratora.
   Wzór jednostki: `deploy/sellnexo-worker.service` (ścieżki i użytkownik do
   dostosowania na hoście; plik zmiennych czytelny wyłącznie dla administratora).
   Proces sam nie wczytuje `.env`; zmienne wstrzykuje supervisor.
   `WORKER_CONCURRENCY=4` (1–16), `WORKER_HEALTH_PORT=9091`.
6. Wdróż panel/API i sprawdź `GET /api/health`, a na hoście workera
   `GET http://127.0.0.1:9091/health`. Netlify Functions nie uruchamia tego workera.
7. Zleć import, zamknij panel, przerwij worker, uruchom go ponownie i sprawdź
   zakończenie tego samego identyfikatora zadania oraz brak duplikatów zamówień.

SIGTERM zatrzymuje pobieranie nowych zadań i czeka na bieżące. Supervisor powinien
po okresie wygaszania zakończyć proces; po SIGKILL dzierżawa wygasa po 90 sekundach.
Heartbeat co 20 sekund. Stary token dzierżawy nie może zapisać zamówienia,
checkpointu ani zakończyć zadania. Na jedną firmę przypada najwyżej jedno
aktywne zadanie; pozostałe firmy mogą pracować na innych slotach.

Klient wysyła `Idempotency-Key`. Powtórzenie klucza zwraca to samo zadanie;
unikalny indeks dodatkowo scala równoległe importy tego samego konta.
Zadanie, kursor i postęp są w PostgreSQL. Zamówienia są upsertowane według
identyfikatora właściciela, sprzedawcy i zamówienia. Ponowienie może zwiększyć
licznik zapisów — to liczba wykonanych zapisów, a nie liczba unikalnych zamówień.

Checkpoint migawki jest zapisywany po każdej stronie, kursor zdarzeń po każdym
zapisanym zamówieniu. Przerwanie między zapisem a kursorem powoduje bezpieczny
powtórny upsert. Import respektuje limit 10 000 zamówień w migawce Allegro;
bieżące zmiany pobiera z dziennika zdarzeń. To nie jest narzędzie do pełnego
archiwum starszych zakupów. Źródło kontraktu:
https://developer.allegro.pl/tutorials/jak-obslugiwac-zamowienia-GRaj0qyvwtR

## Błędy, limity i niepewny wynik

Retry-After jest dolną granicą opóźnienia; inne przejściowe błędy stosują
narastające opóźnienie z jitterem, maksymalnie 8 prób. Globalny limiter Allegro
pozostaje współdzielony w bazie. Dodatkowy budżet konta ogranicza je do 10 zapytań
na sekundę z krótkim buforem 20 zapytań. Błędy uprawnień i zmiana sprzedawcy kończą zadanie
do sprawdzenia. Publikacja zapisuje znacznik wysłania przed POST/PATCH.
Po timeoutcie lub utracie dzierżawy nie wysyła żądania ponownie. Gdy numer
oferty jest znany, worker porównuje wynik GET z wysłanym zestawem danych.
Oczekiwanie na przetworzenie przez Allegro oznacza kolejną próbę odczytu.
Gdy wyniku nie można potwierdzić, zadanie otrzymuje `unknown`.

„Sprawdź wynik” w Centrum zadań uruchamia wyłącznie odczyt. Przy publikacji,
która nie zwróciła numeru oferty, operator musi wskazać utworzoną ofertę
z Sales Center. Dopasowanie samego SKU nie wystarcza: worker porównuje
wysłane pola. Niezgodność pozostawia wynik nierozstrzygnięty, bez ponownego
POST. Nie ma przycisku wymuszającego powtórzenie niepewnego zapisu.
Definitywne odrzucenie 4xx pozwala na bezpieczne ponowienie; HTTP 429
respektuje Retry-After. Migawka danych zadania nie zmienia się przy ponowieniu.

Katalog zapisuje stronę produktów razem z kursorem w jednej transakcji,
a potem oddaje slot innym zadaniom. Poprawnie zapisana strona zeruje licznik
kolejnych błędów. Usuwanie brakujących produktów następuje dopiero po
ukończeniu pełnej migawki bez filtrów kategorii. Import przyrostowy ani
kategoryzowany nie usuwa produktów poza zakresem. Limit: 100 stron po 100 produktów.

## Dane i izolacja

- PostgreSQL/Supabase: źródło prawdy dla `jobs`, `job_inputs`, `app_records`, członkostwa,
  integracji i konfiguracji. `app_records` nie jest pamięcią podręczną.
- Pliki `public/`: zasoby aplikacji i redakcyjne; nie magazyn zamówień ani kolejki.
- Netlify Blobs: nie jest używany jako zapasowa baza kolejki. Błąd bazy nie może
  uruchomić zapisu do alternatywnego magazynu.
- Przeglądarka ma tylko RLS SELECT swoich firm. Mutacje i RPC są serwerowe.
  API wyznacza firmę na podstawie wspólnego członkostwa użytkownika i właściciela
  integracji. Worker ponownie sprawdza członkostwo właściciela przy zapisie.
- `job_inputs` przechowuje migawkę operacji i token katalogu, z dostępem wyłącznie
  serwerowym. Nie kopiuj tej tabeli do logów ani eksportów użytkownika. Retencję
  zakończonych zadań ustal razem z retencją wejść; usunięcie zadania usuwa wejście.
- Publikacja atomowo zapisuje zadanie i blokadę szkicu; zakończenie atomowo
  zapisuje identyfikator oferty oraz wynik zadania.
- `write_job_record` atomowo zapisuje rekord i postęp. Nowe przepływy zmieniające
  dane przed zleceniem zadania muszą użyć wspólnej transakcji/RPC albo outbox;
  samo wywołanie dwóch endpointów nie jest atomowe.

## Monitoring, kopie i weryfikacja

Worker emituje JSON z `operationId`, zdarzeniem i stałym kodem błędu; nie loguje
tokenów, danych zamówień ani treści wyjątków dostawcy. Healthcheck workera podaje
liczbę oczekujących, zaległych ponad 5 minut, wygasłych dzierżaw i `unknown`.
Ustaw alert dla `overdue > 0`, `expiredLeases > 0`, `unknown > 0` oraz HTTP 503.
Alerty i zewnętrzny monitoring wymagają konfiguracji na docelowym hoście.

`npm run test:jobs` wymaga Dockera i obrazu `postgres:17-alpine`. Tworzy wyłącznie
własny jednorazowy kontener. Sprawdza wszystkie migracje w kolejności, restart
bazy, przerwanie rzeczywistego procesu workera przez SIGKILL i jego restart,
przejęcie zadania,
fencing, współbieżność, izolację firm, ponowienia oraz odtworzenie pg_dump do
osobnej bazy. Testy operacji dodatkowo sprawdzają timeout po zapisie dostawcy,
wygaśnięcie dzierżawy po znaczniku wysłania, rozstrzyganie bez ponownego POST/PATCH,
prywatność wejść oraz wznowienie katalogu. Dostawcy są atrapami. Cotygodniowy CI powtarza ten test na danych syntetycznych.
To nie potwierdza odtworzenia produkcyjnej kopii. Regularnie odtwarzaj rzeczywistą
kopię w odizolowanym środowisku bez aktywnego workera i bez dostępu do dostawców;
porównaj liczby rekordów, klucze i ostatnie kursory. Zapisz datę i wynik próby.

Wycofanie wersji: zatrzymaj intake i worker, zachowaj tabelę jobs oraz kopię;
nie usuwaj niedokończonych zadań ani nie włączaj równolegle starego importu HTTP.
Po naprawie uruchom worker z tą samą bazą. Nie cofaj destrukcyjnie migracji.

## Granice potwierdzenia

Testy lokalne i CI korzystają z prawdziwego PostgreSQL oraz atrap dostawcy.
Nie dowodzą importu na produkcyjnym Allegro, wdrożenia migracji do Supabase,
działania workera na docelowym hoście ani produkcyjnych kopii zapasowych.
Przebudowa edytora produktu do jednego właściciela stanu, audyt całego backendu
i przeniesienie pozostałych integracji wymagają kolejnych zmian. Test AI
generate/apply/save/reload jest testem regresji obecnego edytora z atrapą API.
