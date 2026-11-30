# Skalowanie Sellio — lista wdrożeniowa

## Faza 1: pomiary i kontrakt

- [ ] Task 1: Zebrać metryki reprezentatywnego katalogu: rozmiar rekordu, warianty, zdjęcia, tempo zmian i czas pełnego importu.
  - Akceptacja: raport obejmuje minimum WooCommerce i PrestaShop oraz scenariusz 2 mln produktów.
  - Weryfikacja: powtarzalny skrypt pomiarowy i zapisane wyniki bazowe.
- [ ] Task 2: Zdefiniować SLO, częstotliwości synchronizacji, retencję i limity planów.
  - Akceptacja: zatwierdzone p95, RPO, RTO oraz limity produktów i integracji.
  - Zależności: Task 1.

## Checkpoint: kontrakt

- [ ] Właściciel produktu zatwierdził wymagania i koszty synchronizacji.

## Faza 2: Postgres i izolacja tenantów

- [ ] Task 3: Dodać migracje tabel organizacji, integracji, produktów, wariantów i stanów synchronizacji.
  - Akceptacja: unikalność `(organization_id, integration_id, external_id)` i indeksy pod listę produktów.
  - Weryfikacja: migracje przechodzą od pustej bazy i na kopii staging.
- [ ] Task 4: Wdrożyć RLS i testy dostępu między organizacjami.
  - Akceptacja: użytkownik nie może odczytać ani zmienić danych obcej organizacji.
  - Zależności: Task 3.
- [ ] Task 5: Dodać szyfrowany magazyn sekretów integracji i rotację klucza.
  - Akceptacja: tokeny nie pojawiają się w API, logach ani danych wysyłanych do przeglądarki.
  - Zależności: Task 3.

## Checkpoint: bezpieczna baza

- [ ] Testy izolacji przechodzą; backup i restore sprawdzone na staging.

## Faza 3: katalog w Postgresie

- [ ] Task 6: Zaimplementować idempotentny upsert produktów stronami.
  - Akceptacja: ponowienie tej samej strony nie tworzy duplikatów i nie cofa nowszych danych.
  - Zależności: Task 3–5.
- [ ] Task 7: Przenieść API listy produktów na filtrowanie i paginację kursorową.
  - Akceptacja: p95 poniżej 500 ms na zbiorze 2 mln rekordów w teście obciążeniowym.
  - Zależności: Task 6.
- [ ] Task 8: Zbudować migrację Blobs → Postgres z raportem różnic i przełącznikiem per organizacja.
  - Akceptacja: zgodność liczby i hashy rekordów przed wyłączeniem starego odczytu.
  - Zależności: Task 6–7.

## Checkpoint: katalog

- [ ] Panel działa na Postgresie dla organizacji pilotażowej bez regresji funkcji.

## Faza 4: kolejki i synchronizacja

- [ ] Task 9: Włączyć Supabase Queues i dispatcher z Supabase Cron.
  - Akceptacja: należna integracja tworzy najwyżej jedno aktywne zadanie.
- [ ] Task 10: Zbudować worker z checkpointami, retry, jitterem, limitami per dostawca i dead-letter queue.
  - Akceptacja: przerwane zadanie wznawia się od ostatniej zatwierdzonej strony.
  - Zależności: Task 9.
- [ ] Task 11: Przenieść integracje do adapterów workera i dodać webhooki inkrementalne.
  - Akceptacja: każdy adapter ma test kontraktu, rate-limit i scenariusz ponowienia.
  - Zależności: Task 10.
- [ ] Task 12: Dodać ekran historii synchronizacji, błędów i ręcznego retry.
  - Akceptacja: administrator widzi status, postęp, błąd i identyfikator korelacji.
  - Zależności: Task 10–11.

## Checkpoint: synchronizacja

- [ ] Symulacja 1000 integracji utrzymuje budżety kolejki i bazy.

## Faza 5: produkcja komercyjna

- [ ] Task 13: Dodać monitoring, alerty, dashboardy i runbooki.
- [ ] Task 14: Wdrożyć staging, kontrolowane migracje i rollback aplikacji.
- [ ] Task 15: Włączyć PITR, retencję, test odtworzenia i archiwizację logów.
- [ ] Task 16: Dodać pomiar użycia, limity planów i rozliczenia.
- [ ] Task 17: Przeprowadzić pilotaż 5–10 klientów i usunąć wąskie gardła przed sprzedażą ogólną.

## Checkpoint: gotowość sprzedażowa

- [ ] Test obciążeniowy, test bezpieczeństwa, restore drill i scenariusze awarii zakończone powodzeniem.
