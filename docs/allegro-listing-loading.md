# Wystawianie Allegro — zawieszony skeleton (2026-12-09)

Przyczyna: widok nie zawiera już `[data-store]`, ale inicjalizacja bezwarunkowo
wywoływała na nim `addEventListener`. Błąd JavaScript zatrzymywał funkcję przed
uruchomieniem `initialize()`. Żadne zapytanie o katalog nie mogło wystartować.
Kolejne odwołania do tego samego pola znajdowały się też w odświeżaniu i obsłudze błędów.

Poprawka: opcjonalny uchwyt `storePicker` we wszystkich tych miejscach. Automatyczny
wybór aktywnego magazynu i odczyt zapisanych szkiców pozostają bez zmian. Nie dodano
cache, nowych zapytań ani ponawiania zapisów. Usunięty wybór katalogu nie wraca do UI.

Pomiar: świeży kontekst Chromium, localhost:4321, standardowe dane podglądu,
od `goto` do pierwszego wiersza i ukrycia skeletonu.

| Wariant | Wynik |
| --- | --- |
| Przed zmianą | `Cannot read properties of null (reading 'addEventListener')`; 0 wierszy, widoczny skeleton, brak rozpoczęcia pobierania |
| Po zmianie, trzy nowe konteksty | 585 / 481 / 389 ms; 1 wiersz; brak błędów JS |

Wyniki są lokalne, nie są pomiarem czasu API na sellnexo.pl. Pozostałe oczekiwanie
na cały katalog i szkice wymaga osobnego pomiaru na realnym koncie, jeżeli po wdrożeniu
tej poprawki nadal występują opóźnienia. Nie zmieniano tego przepływu bez danych pomiarowych.

Regresja: `npx playwright test tests/allegro-listing-loading.spec.ts` — brak pola,
otwarcie zapisanego szkicu, odświeżenie, pusty rejestr oraz błąd rejestru/szkiców.
