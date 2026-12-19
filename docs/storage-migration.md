# Przeniesienie danych aplikacji do Supabase

## Aktualny tryb: start od zera

Backend korzysta wyłącznie z Supabase. Zmienna SELLNEXO_STORAGE_BACKEND nie jest
już używana; stare wartości blobs nie włączą starego magazynu. Po wykonaniu SQL
i ustawieniu serwerowego klucza Supabase wystarczy wdrożyć aktualny kod.
Stary migrator został usunięty z bieżącego procesu wdrożenia.
Pusta lista stores jest wiążąca: aplikacja nie odtwarza usuniętych połączeń.

## Zakres

Usunięcie integracji z `stores` wyczyści również jej nowy katalog, nadpisania,
szkice oraz sekret konektora w `app_records`. Historia zamówień i publikacji pozostaje.

Nowa tabela `public.app_records` przechowuje dokumenty JSONB używane dotąd przez
dawny magazyn dokumentowy: integracje, zdarzenia zamówień, szablony Allegro, blokady/rezultaty
publikacji, zaszyfrowane połączenia Allegro/eBay i ustawienia AI. Dotychczasowe
tabele Supabase (użytkownicy, organizacje, stores itd.) pozostają na miejscu.
To zgodny adapter istniejącego modelu dokumentowego, nie przebudowa danych na
osobne relacyjne tabele produktów i zamówień. Nowe produkty i szkice również
będą zapisywane w Supabase po przełączeniu.


Adapter znajduje się w `backend/lib/database-store.ts`, a wspólny punkt dostępu
w `backend/lib/app-store.ts`. Wdrożenie opisuje [hostinger.md](hostinger.md).
Usunięcie historycznego migratora nie usuwa danych z żadnej usługi zewnętrznej.
Nie zmieniaj kluczy szyfrujących istniejących integracji.
