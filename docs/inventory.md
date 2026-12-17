# Wspólny stan magazynowy — etap przygotowania

## Stan wdrożenia

Przygotowano migrację `20261217230000_inventory_reservations.sql` oraz test
`node tests/inventory-postgres.mjs`. To fundament bazodanowy, jeszcze niepołączony
z importem zamówień, publikacją ofert ani panelem. Samo zastosowanie migracji
nie uruchamia ochrony sprzedaży w kanałach i nie przenosi obecnych stanów.

Przed integracją trzeba wybrać nadrzędne źródło: Sellnexo, sklep zewnętrzny
lub konfiguracja dla poszczególnych katalogów. Nie wolno automatycznie uznać
importowanego `stock_quantity` za fizyczną liczbę sztuk: może to być już stan
pomniejszony o rezerwacje dostawcy.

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
- Korekta stanu wymaga administratora i zgodnej wersji wiersza. RPC korekty
  nie pozwala nadpisać stanu źródła zewnętrznego.
- Niedobór nie kasuje rezerwacji: dostępność wynosi zero, a realizacja
  przekraczająca fizyczny stan wymaga rozstrzygnięcia.
- Przeglądarka ma wyłącznie odczyt przez RLS. RPC wykonuje serwer,
  przekazując użytkownika ustalonego z uwierzytelnionej sesji.

## Dalsze połączenie przepływów

Po wyborze źródła należy określić moment rezerwacji i realizacji zamówienia,
mapowanie pozycji oraz sposób potwierdzania zmian u dostawcy. Import historii
nie może ponownie odejmować już zrealizowanych zamówień. Odrzucenie rezerwacji
dla zamówienia przyjętego przez marketplace oznacza konflikt do obsługi,
a nie możliwość wycofania już zawartej sprzedaży.

Pełna ochrona wielu kanałów wymaga podziału dostępnego zapasu między kanały
lub rezerwacji w źródle podczas zakupu. Sam późniejszy import zamówień
i asynchroniczne rozsyłanie tej samej liczby sztuk nie wykluczają sprzedaży ponad dostępność.

## Sprawdzone lokalnie

Test PostgreSQL obejmuje równoczesną rezerwację ostatniej sztuki, idempotencję,
zwolnienie i realizację dokładnie raz, restart bazy, konflikt wersji, niedobór,
ochronę źródła zewnętrznego, izolację firm i odmowę mutacji z roli przeglądarkowej.
Nie jest to dowód działania rezerwacji na rzeczywistych kontach integracji.
