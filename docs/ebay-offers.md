# Pobieranie ofert eBay

Panel `/admin/ebay/oferty` pobiera aktywne aukcje Trading i oferty Inventory niezależnie. Pokazuje wyniki po każdej odpowiedzi; komunikat pobierania oznacza, że liczniki i wyszukiwanie obejmują na razie tylko pobrane dane. Błąd jednego źródła nie usuwa wyników drugiego.

- Trading: pierwsza strona ustala liczbę aukcji, następne strony po 200 rekordów pobierają maksymalnie trzy równoległe żądania. Kolejność wyników pozostaje zgodna z numerami stron. Błąd zatrzymuje planowanie dalszych stron tego źródła.
- Inventory: strony produktów po 20 rekordów są pobierane kolejno. Backend obsługuje maksymalnie cztery SKU równolegle; wolne SKU nie blokuje uruchamiania następnych. Lista nie przesyła opisów HTML produktów.
- `getOffers.offset` jest numerem strony (0, 1, 2…), a nie liczbą pobranych rekordów. Źródło: [specyfikacja Inventory API eBay](https://developer.ebay.com/api-docs/master/sell/inventory/openapi/3/sell_inventory_v1_oas3.json).
- Duplikaty są usuwane po `listingId`, z pierwszeństwem Trading. Szkice serwerowe pozostają oddzielne. Żądania przeglądarki są anulowane przy opuszczaniu widoku.
- Puste odpowiedzi HTTP 204 są obsługiwane bez parsowania JSON. Błędy dostępu i limitu mają osobne komunikaty; inne błędy zawierają status HTTP i numery błędów eBay, bez surowych danych dostawcy. Nie ma automatycznych ponowień błędów.

Weryfikacja: `npm run test:ebay` oraz `npx playwright test tests/ebay-admin.spec.ts tests/ebay-demo.spec.ts --workers=1`. Testy korzystają z kontrolowanych odpowiedzi API; nie mierzą opóźnień rzeczywistego konta eBay.
