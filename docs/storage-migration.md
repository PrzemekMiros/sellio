# Przeniesienie danych aplikacji do Supabase

## Aktualny tryb: start od zera

Backend korzysta wyłącznie z Supabase. Zmienna SELLNEXO_STORAGE_BACKEND nie jest
już używana; stare wartości blobs nie włączą starego magazynu. Po wykonaniu SQL
i ustawieniu serwerowego klucza Supabase wystarczy wdrożyć aktualny kod.
Nie uruchamiaj migratora, jeśli integracje konfigurujesz ponownie.
Pusta lista stores jest wiążąca: aplikacja nie odtwarza usuniętych połączeń.

## Zakres

Usunięcie integracji z `stores` wyczyści również jej nowy katalog, nadpisania,
szkice oraz sekret konektora w `app_records`. Historia zamówień i publikacji pozostaje.

Nowa tabela `public.app_records` przechowuje dokumenty JSONB używane dotąd przez
Netlify Blobs: integracje, zdarzenia zamówień, szablony Allegro, blokady/rezultaty
publikacji, zaszyfrowane połączenia Allegro/eBay i ustawienia AI. Dotychczasowe
tabele Supabase (użytkownicy, organizacje, stores itd.) pozostają na miejscu.
To zgodny adapter istniejącego modelu dokumentowego, nie przebudowa danych na
osobne relacyjne tabele produktów i zamówień. Nowe produkty i szkice również
będą zapisywane w Supabase po przełączeniu.

Migrator pomija stare `product:`, `product-override:` i `allegro-draft:` oraz
tymczasowe sesje OAuth. Nie odtwarza usuniętych integracji: kopiuje `store:` tylko
jeśli external_id nadal istnieje w `public.stores`. Historia zamówień pozostaje
zachowana, również po usuniętych sklepach. Zachowuje blokady publikacji, by nie
umożliwić ponownego wystawienia tej samej oferty. Nie zmieniaj kluczy szyfrujących
Allegro/eBay/AI: zaszyfrowane rekordy są kopiowane bez deszyfrowania.

Tabela i funkcje SQL są dostępne wyłącznie dla serwerowego `service_role`.
Autoryzację użytkownika i organizacji nadal wykonują istniejące endpointy.
Anonimowy i zalogowany klient przeglądarkowy nie mają bezpośredniego dostępu,
ponieważ część dokumentów zawiera sekrety integracji.

## Wdrożenie

1. Wykonaj `supabase/migrations/20261203190000_app_records.sql` w docelowym
   projekcie Supabase. Migracja jest addytywna; nie kasuje istniejących danych.
2. Skonfiguruj w Functions `SUPABASE_SECRET_KEY` (lub starszy
   `SUPABASE_SERVICE_ROLE_KEY`) i `PUBLIC_SUPABASE_URL` / `SUPABASE_URL`.
   Nie wdrażaj nowego kodu przed skopiowaniem danych, jeśli chcesz je zachować.
3. W środowisku uruchamiającym migrację ustaw te same dane Supabase oraz
   `NETLIFY_SITE_ID` i `NETLIFY_AUTH_TOKEN`. Nie zapisuj sekretów w repo ani logach.
4. Uruchom podgląd: `node --experimental-strip-types scripts/migrate-storage.ts`.
   Raport zawiera tylko liczby, bez treści i sekretów.
5. Wstrzymaj zapisy: ruch do funkcji, webhooki konektorów, OAuth, użytkowników
   panelu i harmonogramy odnawiania tokenów. Flaga `--writes-paused` jest
   deklaracją operatora, nie wyłącza ruchu automatycznie.
6. Wykonaj `node --experimental-strip-types scripts/migrate-storage.ts --apply --writes-paused`.
   Rekordy są kopiowane pojedynczo, tylko jeśli nie istnieją. Każdy zapis jest
   odczytywany i porównywany. Konflikt przerywa migrację; nie nadpisuj go w ciemno.
7. Wykonaj `node --experimental-strip-types scripts/migrate-storage.ts --verify --writes-paused`.
   Nie przełączaj aplikacji przy błędzie lub rekordach produktów w docelowym magazynie.
8. Wdróż Functions i wznów ruch dopiero
   po zakończeniu wdrożenia. Sprawdź logowanie, status kont Allegro/eBay, ustawienia
   AI, Fakturownię, szablony i historię zamówień. Katalog po migracji ma być pusty.

Po przełączeniu wszystkie te odczyty i zapisy używają wyłącznie Supabase.
Błąd bazy nie uruchamia powrotu do historycznych produktów w Blobs.
Stare Blobs nie są fizycznie kasowane przez migrator. Ich usunięcie to osobna
operacja po odbiorze i potwierdzeniu zakresu danych.

## Wycofanie

Przed wznowieniem ruchu można wdrożyć poprzedni kod korzystający z Blobs.
Przywróci to również stary katalog — dlatego nie jest to normalna
ścieżka działania. Po nowych zapisach w Supabase zwykłe przełączenie utraciłoby
widoczność tych zmian: najpierw zatrzymaj ruch, wykonaj backup i uzgodnij dane.
Nie usuwaj tabeli podczas rollbacku. Skrypt SQL w `supabase/rollback/` usuwa
wyłącznie funkcje dostępu i zachowuje tabelę z danymi do odzyskania. Aby ponownie
włączyć adapter, odtwórz funkcje i uprawnienia z migracji (bez CREATE TABLE).
