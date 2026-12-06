# Import CSV — aktualizacja bazy

Przed użyciem importu wykonaj w docelowym projekcie Supabase migrację
[`20261206223000_csv_products.sql`](../supabase/migrations/20261206223000_csv_products.sql).
Samo wdrożenie aplikacji na Netlify nie wykonuje migracji SQL.

Błąd `23514` z ograniczeniem `stores_provider_check` podczas tworzenia
magazynu CSV oznacza, że baza odrzuca typ integracji `csv`. Zapis produktów
nie rozpoczyna się, ponieważ rejestracja magazynu musi zakończyć się wcześniej.
Inne ograniczenia z kodem `23514` wymagają odrębnej diagnostyki.

W SQL Editor projektu używanego przez backend wykonaj cały plik migracji.
Migracja dopuszcza `csv`, zachowuje pozostałe typy integracji i aktualizuje
sprzątanie danych po usunięciu magazynu. Nie usuwa istniejących produktów.
Następnie sprawdź definicję ograniczenia:

```sql
select pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.stores'::regclass
  and conname = 'stores_provider_check';
```

Wynik powinien zawierać `csv`. Otwórz ponownie import i wgraj plik.
Sprawdź raport importu oraz listę produktów. Istniejące SKU w tym magazynie
są pomijane; zapisy nie są automatycznie ponawiane.
