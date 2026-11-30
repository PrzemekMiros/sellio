# Plan infrastruktury Sellio pod komercyjne skalowanie

## Założenia

- Około 100 organizacji klientów.
- 5–10 integracji na organizację, czyli 500–1000 integracji.
- Około 2000 produktów na integrację, czyli 1–2 mln produktów i wariantów do obsługi.
- Panel pozostaje aplikacją Astro wdrażaną w Netlify.
- Publikacja i synchronizacja muszą być odporne na ponowienia, limity API oraz chwilową niedostępność dostawców.

## Docelowa architektura

### Warstwa prezentacji

- Astro + Netlify CDN pozostają warstwą panelu administracyjnego.
- Zwykłe operacje użytkownika obsługują krótkie funkcje HTTP.
- Długie importy, synchronizacje i generowanie zbiorcze nie działają w cyklu żądanie–odpowiedź.

### Dane

- Supabase Postgres jest głównym źródłem prawdy dla organizacji, użytkowników, integracji, produktów, wariantów, ofert, szablonów, zadań i historii synchronizacji.
- Każda tabela biznesowa ma `organization_id`; izolację wymusza RLS i testy wielodostępności.
- Netlify Blobs przestaje przechowywać rekordy operacyjne. Może pozostać tymczasowo na potrzeby migracji i małych, nieindeksowanych artefaktów.
- Duże surowe odpowiedzi, eksporty i pliki trafiają do obiektowego Storage, a w Postgresie przechowywane są metadane i adres obiektu.
- Sekrety integracji są szyfrowane po stronie serwera kluczem wersjonowanym poza bazą. Przeglądarka nigdy nie otrzymuje tokenów dostawców.

### Synchronizacja

- Supabase Cron uruchamia lekki dispatcher, który wyszukuje należne integracje i dodaje komunikaty do Supabase Queues.
- Osobny, stale działający worker Node.js pobiera zadania z kolejki i przetwarza je stronami po 100–250 rekordów.
- Każdy job ma klucz idempotencji, checkpoint kursora, licznik prób, datę kolejnej próby oraz blokadę zapobiegającą równoległej synchronizacji tej samej integracji.
- Retry wykorzystuje exponential backoff z jitterem; po przekroczeniu limitu zadanie trafia do kolejki błędów.
- Webhooki dostawców aktualizują dane na bieżąco, a pełna synchronizacja okresowa służy wyłącznie jako rekonsyliacja.

### Model danych

Podstawowe tabele:

- `organizations`, `organization_members`
- `integrations`, `integration_secrets`, `integration_sync_state`
- `products`, `product_variants`, `product_images`, `product_categories`
- `marketplace_offers`, `offer_drafts`, `offer_templates`
- `sync_jobs`, `sync_job_attempts`, `sync_errors`
- `audit_events`, `usage_counters`

Klucz produktu: unikalne `(organization_id, integration_id, external_id)`. Najważniejsze indeksy zaczynają się od `organization_id` i odpowiadają rzeczywistym filtrom panelu. Lista produktów używa paginacji kursorowej, nie dużych offsetów.

### Niezawodność i bezpieczeństwo

- Oddzielne projekty i sekrety dla development, staging i production.
- Migracje SQL wersjonowane i wykonywane w CI przed wdrożeniem kompatybilnego kodu.
- Codzienne backupy oraz PITR dla produkcji; cykliczny test odtworzenia na osobnym projekcie.
- Limity per organizacja i integracja, ochrona przed duplikatami webhooków oraz pełny audit log operacji administracyjnych.
- Monitoring: czas i wynik synchronizacji, głębokość kolejki, wiek najstarszego zadania, liczba retry, błędy API, p95 endpointów, użycie połączeń i rozmiar bazy.

## Decyzje technologiczne

- Zachować: Astro, TypeScript, Netlify, Supabase Auth.
- Rozszerzyć Supabase o Postgres, RLS, Queues, Cron, Storage i PITR.
- Dodać: walidację kontraktów (np. Zod), warstwę zapytań i migracji (Drizzle lub SQL), osobny worker Node.js oraz Sentry/OpenTelemetry.
- Netlify Functions pozostawić dla krótkich endpointów; procesy trwające dłużej delegować do kolejki.
- Nie dzielić systemu na mikroserwisy na tym etapie. Jeden modularny backend i jeden typ workera wystarczą dla 100 kont; granice modułów należy jednak utrzymać w kodzie.

## Etapy

### Etap 1 — fundament danych i wielodostępność

1. Zmierzyć rzeczywisty rozmiar produktu, częstotliwość zmian i obciążenie synchronizacji.
2. Utworzyć schemat Postgres, RLS, indeksy i migracje.
3. Przenieść metadane integracji i sekrety do docelowego modelu.
4. Dodać testy izolacji organizacji i testy odtworzenia backupu.

### Etap 2 — katalog produktów

1. Wprowadzić zapis produktów do Postgresa przez idempotentny upsert.
2. Przenieść listę, wyszukiwanie i edycję produktów na zapytania paginowane kursorowo.
3. Przeprowadzić migrację danych z Blobs i przez okres przejściowy porównywać wyniki obu źródeł.

### Etap 3 — kolejka i workery

1. Włączyć trwałą kolejkę i dispatcher harmonogramów.
2. Zbudować worker z checkpointami, retry, limitami współbieżności i dead-letter queue.
3. Przenieść kolejno import WooCommerce, PrestaShop, Allegro i pozostałe integracje.
4. Dodać panel historii synchronizacji i ręczne ponowienie zadania.

### Etap 4 — gotowość komercyjna

1. Dodać limity planów, pomiar użycia i rozliczenia.
2. Wdrożyć staging, automatyczne migracje, alerty i runbooki awarii.
3. Wykonać test obciążeniowy dla 2 mln produktów oraz 1000 integracji.
4. Uruchomić pilotaż 5–10 klientów przed pełną sprzedażą.

## Budżety wydajnościowe

- Lista produktów: p95 poniżej 500 ms dla zapytań użytkownika.
- Zapis webhooka: odpowiedź poniżej 2 s, dalsze przetwarzanie asynchroniczne.
- Brak równoległych pełnych synchronizacji jednej integracji.
- 99% zwykłych synchronizacji kończy się przed następnym zaplanowanym oknem.
- Opóźnienie kolejki w normalnych warunkach poniżej 5 minut.
- RPO produkcji maksymalnie kilka minut po włączeniu PITR; RTO ustalone i przetestowane przed sprzedażą.

## Ryzyka

| Ryzyko | Ograniczenie |
| --- | --- |
| Pełne synchronizacje przeciążają API i bazę | Webhooki, inkrementalne kursory, rozproszenie harmonogramów i limity współbieżności |
| Duplikaty po retry | Idempotency key, unikalne ograniczenia i upsert |
| Wycieki danych między klientami | `organization_id`, RLS, testy negatywne i brak dostępu klienta do service role |
| Wyczerpanie połączeń Postgres | Pooler transakcyjny dla serverless, mały pool workera i monitoring połączeń |
| Rosnący koszt historii i logów | Retencja, agregaty dobowe i archiwizacja do Storage |
| Trudna migracja z Blobs | Dual-read/dual-write, raport różnic i przełącznik per organizacja |

## Otwarte decyzje przed implementacją

- Częstotliwość synchronizacji wymagana w każdym planie cenowym.
- Czy jeden klient może mieć wielu użytkowników i role niestandardowe.
- Jak długo przechowywać pełne logi, zamówienia i usunięte produkty.
- Czy zdjęcia będą kopiowane do własnego Storage, czy tylko linkowane do źródła.
- Wymagany poziom SLA, RPO i RTO.
- Dostawca hostingu dla stałego workera oraz region wspólny z bazą.

