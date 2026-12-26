# Wtyczki Sellnexo

Aktualne paczki instalacyjne:

- PrestaShop: [allsellioconnector-1.1.7.zip](prestashop/allsellioconnector-1.1.7.zip)
- WooCommerce: [sellio-connector-1.1.2.zip](woocommerce/sellio-connector-1.1.2.zip)
- Subiekt GT: [subiekt-gt.zip](../public/connectors/subiekt-gt.zip) (Windows stock connector; Sfera required for PW/RW writeback)

Wgraj paczkę jako aktualizację istniejącego modułu/wtyczki, zachowując konfigurację połączenia. Wymagane jest również wdrożenie aktualnego panelu i API Sellnexo. Ta zmiana nie wymaga nowej migracji bazy.

Zestaw Subiekt GT jest osobnym konektorem PowerShell, a nie wtyczką instalowaną w Subiekcie. Pobierz i rozpakuj ZIP na komputerze z Windows, a następnie wykonaj dołączony `README.txt`. Wymaga wdrożenia migracji `20261211180000_subiekt_provider.sql` i `20261225220000_subiekt_inventory_sync.sql`.

Sprawdź lub przebuduj paczkę Subiekta ze źródeł poleceniami `python scripts/build-connectors.py --subiekt-only --check` oraz `python scripts/build-connectors.py --subiekt-only`.

W Sellnexo otwórz **Produkty → Import/Eksport → Ustawienia importu** sklepu. Wybierz **Wszystkie produkty** albo **Produkty z wybranych kategorii**, zaznacz kategorie i kliknij **Importuj produkty**. Podkategorie trzeba zaznaczyć osobno. Import działa w kolejce; wynik jest w Centrum zadań. Synchronizacja produktów musi być włączona.

Wybranie kategorii nie usuwa już zaimportowanych produktów spoza zakresu. Jest to zakres pojedynczego importu, nie stały filtr wszystkich przyszłych operacji integracji.

## Weryfikacja lokalna

```text
php tests/woocommerce-categories.php
python scripts/build-connectors.py --check
npm run test:admin-api
npm run test:audit
npx playwright test tests/product-import.spec.ts
npm run check
```

Polecenia uruchom z katalogu głównego projektu. Skrypt pakowania przyjmuje `PHP_BIN`, jeśli PHP nie jest w PATH. Testy używają danych syntetycznych; przed aktualizacją sklepu produkcyjnego sprawdź połączenie i import na kopii sklepu.
