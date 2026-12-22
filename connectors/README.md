# Wtyczki Sellnexo

Aktualne paczki instalacyjne:

- PrestaShop: [allsellioconnector-1.1.4.zip](prestashop/allsellioconnector-1.1.4.zip)
- WooCommerce: [sellio-connector-1.1.0.zip](woocommerce/sellio-connector-1.1.0.zip)

Wgraj paczkę jako aktualizację istniejącego modułu/wtyczki, zachowując konfigurację połączenia. Wymagane jest również wdrożenie aktualnego panelu i API Sellnexo. Ta zmiana nie wymaga nowej migracji bazy.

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
