# Centralny stan magazynowy

## Stan wdrożenia

Centralny stan używa migracji `20261217230000_inventory_reservations.sql`.
Integracja Subiekt korzysta dodatkowo z `20261225220000_subiekt_inventory_sync.sql`:
import inicjuje `on_hand`, panel pokazuje `on_hand`, `reserved`, `safety_stock`
i `available`, a ręczne korekty mogą być uzgadniane z jednym magazynem Subiekta.
Każdy produkt jest wiązany przez `source_kind='external'` i `source_ref` zawierający
ID integracji oraz `tw_Id`; zgodne SKU z innych integracji nie są automatycznie scalane.

Subiekt przekazuje fizyczny stan do centralnego `on_hand`. Zapis zwrotny jest
domyślnie wyłączony i wymaga dwóch przełączników oraz planu `-Preview` zatwierdzonego
przez `APPLY`. PW/RW tworzy wyłącznie Sfera; konektor nie modyfikuje tabel SQL Subiekta.
Jeżeli obie strony zmieniły stan inaczej od wspólnego punktu odniesienia, synchronizacja
jest zatrzymywana do ręcznego rozstrzygnięcia.

Stan w katalogu sklepu nie zastępuje centralnego `on_hand`: `stock_quantity`
z zewnętrznego kanału może być już pomniejszony o rezerwacje tego dostawcy.
Subiekt zapisuje całkowite sztuki; stany ułamkowe są odrzucane, a nie zaokrąglane.

## Niezmienniki

- Pozycja ma jedną firmę i jawne źródło. Samo zgodne SKU nie scala produktów.
- `on_hand` oznacza fizyczną liczbę sztuk przed odjęciem lokalnych rezerwacji.
- `reserved` oznacza sumę rezerwacji `held`.
- `available = max(0, on_hand - reserved - safety_stock)`.
- Blokada wiersza w transakcji serializuje sprawdzenie i rezerwację.
- Klucz operacji jest unikalny w firmie. Ponowienie tej samej operacji zwraca
  tę samą rezerwację; inna ilość lub pozycja pod tym kluczem to konflikt.
- `held → committed` odejmuje sztuki z fizycznego stanu i usuwa rezerwację.
- `held → released` zwalnia rezerwację bez zmiany fizycznego stanu.
- Stan końcowy jest nieodwracalny; ponowienie tego samego rozstrzygnięcia
  nie zmienia liczb drugi raz. Zwrot to osobny ruch magazynowy, jeszcze niewdrożony.
- Niepewny wynik i restart nie zwalniają zapasu automatycznie.
- Korekta centralnego stanu Subiekta wymaga administratora i zgodnej wersji wiersza.
  Dedykowane RPC działa wyłącznie dla pozycji z istniejącym powiązaniem Subiekt;
  ogólna korekta nadal nie może nadpisać dowolnego źródła zewnętrznego.
- Niedobór nie kasuje rezerwacji: dostępność wynosi zero, a realizacja
  przekraczająca fizyczny stan wymaga rozstrzygnięcia.
- Przeglądarka ma wyłącznie odczyt przez RLS. RPC wykonuje serwer,
  przekazując użytkownika ustalonego z uwierzytelnionej sesji.

## Dalsze połączenie przepływów

Integracja Subiekt nie łączy jeszcze `reserve_inventory` z importem i realizacją
zamówień marketplace. `reserved` wpływa na `available`, ale pozostaje zerowe,
jeśli żaden podłączony przepływ zamówień go nie zmienia. Import historii nie może
ponownie odejmować już zrealizowanych zamówień; moment rezerwacji, realizacji,
zwrotów i mapowanie SKU wymagają osobnej integracji zamówień.

Ten przepływ uzgadnia centralny stan fizyczny z jednym magazynem Subiekta. Nie
gwarantuje ochrony przed nadmierną sprzedażą w wielu kanałach. Do tego potrzebne
są rezerwacje przy przyjęciu zamówień i właściwe potwierdzenie ich realizacji.

## Sprawdzone lokalnie

Test PGlite dla Subiekta obejmuje inicjalizację, podgląd bez zapisów, absolutne cele
PW/RW, idempotentne ponowienie, konflikty, ręczne rozstrzygnięcie, wersjonowanie
i izolację firm. Pełny test rezerwacji na wielu równoczesnych połączeniach wymaga
PostgreSQL z Dockerem. Żaden test programowy nie zastępuje próby Sfera na docelowej
instalacji i sprawdzenia wyceny PW/RW przez administratora Subiekta.
