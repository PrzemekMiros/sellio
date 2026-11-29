# Allsellio Connector dla PrestaShop 8.0.1

Moduł łączy katalog produktów i zamówienia PrestaShop z Allsellio.

## Instalacja

1. W panelu PrestaShop otwórz **Menedżer modułów → Załaduj moduł**.
2. Wgraj `allsellioconnector.zip`.
3. Otwórz konfigurację modułu i podaj adres API Allsellio, ID sklepu oraz token API.
4. Zapisz ustawienia i wybierz **Sprawdź połączenie**.
5. Wygeneruj token katalogu i skopiuj go do konfiguracji integracji w Allsellio.

Token API jest szyfrowany AES-256-GCM przy użyciu klucza instalacji PrestaShop. Token katalogu jest przechowywany wyłącznie jako SHA-256 i wyświetlany tylko po wygenerowaniu.

## Endpoint katalogu

Adres jest widoczny w konfiguracji modułu. Wywołania wymagają nagłówka `X-Sellio-Catalog-Token`.

- `?action=connection`
- `?action=products&page=1&per_page=100&modified_after=2026-01-01T00:00:00Z`
- `?action=order-statuses`
- `?action=order-status&id=123` (POST JSON: `{"status": 4}`)

Nowe zamówienia i zmiany statusu są wysyłane do `/v1/connector/events` z kluczem idempotencji.
