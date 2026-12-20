# Weryfikacja 10ec0bce — pobieranie ofert i usuwanie kont

Poprawki lokalne na podstawie `Sellnexo-weryfikacja-10ec0bce.zip`. Oryginalny skrypt pomiarowy odtworzył zgłoszone wyniki przed zmianami. Nie wykonano operacji na ofertach klientów ani zdalnej bazie.

## P1 — odczyt ofert

Ukryte oferty i kolejka publikacji są teraz obsługiwane w jednym przebiegu, przed wycięciem strony. Kolejka jest odczytywana raz na żądanie. Pobieranie stron kończy się po zebraniu wymaganej liczby widocznych pozycji.

Liczniki ukrytych ofert korzystają z odczytów ograniczonych do ich identyfikatorów, w partiach do 100. Obsługę wielu parametrów `offer.id` opisuje [dokumentacja Allegro — Get seller's offers](https://developer.allegro.pl/documentation/#operation/searchOffersUsingGET). Liczniki statusów i ukrytych ofert mają osobny cache na 30 sekund, maksymalnie 500 kluczy na zakres. Równoczesne żądania współdzielą odczyt tego samego klucza. Cache jest lokalny dla procesu; nie przechowuje trwale danych i nie buforuje błędów odczytu.

### Pierwszych 50 zakończonych ofert, bez odczytu liczników zakładek

| Liczba ofert | Scenariusz | Przed zmianą | Po zmianie, zimny cache |
| --- | --- | ---: | ---: |
| 1 000 | Bez ukrytych ofert i kolejki | 1 | 1 |
| 1 000 | Jedna ukryta oferta | 11 | 2 |
| 1 000 | Jedna ukryta i jedna oczekująca publikacja | 67 | 3 |
| 10 000 | Bez ukrytych ofert i kolejki | 1 | 1 |
| 10 000 | Jedna ukryta oferta | 101 | 2 |
| 10 000 | Jedna ukryta i jedna oczekująca publikacja | 5 152 | 3 |

Liczby obejmują wszystkie symulowane wywołania API w tych scenariuszach. Dwa wywołania oznaczają jedną stronę ofert i jeden odczyt ukrytych identyfikatorów. Trzecie to sprawdzenie oczekującej publikacji. Operacja publikacji posiadająca identyfikator operacji wymaga dodatkowego sprawdzenia jej statusu.

`tests/measure-offers.mjs` pochodzi z paczki audytowej. Atrapa odczytu po `offer.id` została uzupełniona, aby zwracała pasujące rekordy, zamiast zawsze pustej listy. Dodano asercje budżetu wywołań. Pomiary można powtórzyć przez `node --experimental-strip-types tests/measure-offers.mjs`.

Testy regresji obejmują pełne strony, brak duplikatów, wspólny identyfikator w kolejce i ukrytych ofertach, wyszukiwanie, filtry SKU, wznowione i usunięte oferty, podział 250 ukrytych identyfikatorów na partie, awarie API, równoczesne żądania, nowe ukryte oferty i wygaśnięcie cache. Zestaw dodano do `npm run test:allegro`, uruchamianego w CI.

### Granice poprawki

- Liczniki mogą odzwierciedlać stan sprzed maksymalnie 30 sekund. Lista ofert pozostaje odczytem bieżącym.
- Przy dalekim numerze strony z wykluczeniami nadal trzeba przejść poprzednie strony, aby wyznaczyć przesunięcie; nie jest to lokalny indeks całego katalogu.
- Koszt zimnego licznika ukrytych ofert zależy od liczby ukrytych identyfikatorów, a nie od wszystkich ofert sprzedawcy.
- Dotychczasowe wykrywanie błędów walidacji ofert INACTIVE nadal wymaga osobnego skanowania po wygaśnięciu jego cache. Nie jest ono ponawiane dla każdej strony w nowym przebiegu.
- Łączenie dużych wyników wyszukiwania po tytule i sygnaturze zachowuje dotychczasowe ograniczenia licznika sumy. Dla wyników w całości mieszczących się w pierwszym odczycie licznik uwzględnia deduplikację.
- Wyniki to pomiary syntetyczne, nie test obciążenia kont produkcyjnych.

## P2 — rekordy ukrytych ofert po usunięciu konta

Nowa migracja `20261220160000_hidden_offers_cleanup.sql` rozszerza istniejący transakcyjny mechanizm czyszczenia o `allegro-hidden-ended:<account>:<offer>`. Zachowuje dotychczasową blokadę usunięcia właściciela z innymi członkami firmy oraz dane innych kont. Testy sprawdzają też rollback, gdy usunięcie użytkownika zablokuje klucz obcy.

Backend wymaga `account_deletion_ready_v4()`. Bez nowej migracji usunięcie konta zostanie zatrzymane przed wywołaniem Supabase Auth.

`audit_orphan_records()` otrzymało kategorię `hidden_offer_account_missing`. Historyczne pozostałości są raportowane, a nie automatycznie usuwane.

## Weryfikacja lokalna

- Pełny zestaw jednostkowy, API, audytowy i PGlite: **371/371**, bez pominiętych testów.
- `npm run check`: **0 błędów, 0 ostrzeżeń**.
- `npm run test:jobs`: zaliczony, w tym migracje na rzeczywistym PostgreSQL w jednorazowym kontenerze Docker.
- `npm run build:hostinger`: zaliczony; telemetria Astro wyłączona dla lokalnej kompilacji.
- `git diff --check`: bez błędów.

## Wdrożenie

1. Wykonać **nową** migrację `20261220160000_hidden_offers_cleanup.sql`.
2. Wdrożyć kod przez dotychczasowy workflow GitHub Actions po commicie i pushu na `main`.
3. Sprawdzić listę zakończonych ofert oraz `select * from public.audit_orphan_records();`.

Użytkownik wcześniej potwierdził wykonanie `20261220120000_retest_integrity.sql`; nie należy wykonywać jej ponownie w ramach tej poprawki. Nowa migracja jest od niej odrębna. Instalacja modułu PrestaShop 1.1.2 nadal wymaga potwierdzenia po stronie sklepu.

W tej sesji nie wykonano pushu, wdrożenia ani migracji na produkcji.
