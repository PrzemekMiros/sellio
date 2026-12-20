# Allsellio Connector dla PrestaShop 8.0.1

Wersja 1.1.3: odczyt polskiego katalogu, zmiana statusów zamówień oraz odczyt i zapis stanów magazynowych. PrestaShop/Base.com jest źródłem nadrzędnym stanów. Wymaga aktualizacji backendu i panelu Sellnexo razem z modułem.

## Zakres 1.1.3

- Każdy rodzic w odpowiedzi katalogu zawiera `combination_ids`: pełną listę identyfikatorów wariantów lub `[]`, gdy nie ma kombinacji. Backend sprawdza tę listę przed zastąpieniem katalogu. Brak lub niezgodność listy zatrzymuje import; nie usuwa wcześniejszych produktów. Usunięcie ostatniej kombinacji jest potwierdzane przez rodzica `simple` z pustą listą.

- Język polski jest wymagany i wybierany niezależnie od sesji sklepu. Brak aktywnego polskiego języka blokuje API.
- Standardowe pola: nazwa, opisy, SKU, EAN, MPN, ISBN, UPC, zdjęcia, kategorie, cechy, atrybuty wariantów, producent, waga, wymiary, SEO, ceny netto/brutto i regularna, waluta, stan oraz dostępność. Warianty mają osobne ID `produkt:wariant`. Pola własne innych modułów, załączniki oraz wewnętrzne dane dostawców nie są eksportowane.
- Import w Sellnexo odczytuje cały wskazany zakres także w trybie przyrostowym, ponieważ zmiana samego stanu nie zawsze zmienia datę modyfikacji kartoteki.
- W edytorze Sellnexo przycisk „Odczytaj aktualny stan z PrestaShop” odświeża ilość. Zapis zmienionej ilości wysyła ją do sklepu z poprzednią wartością. Konflikt HTTP 409 wymaga ponownego odczytu i decyzji użytkownika. Nie ma automatycznego nadpisywania ani ponawiania niepotwierdzonych zapisów.
- Odczyt i zapis stanów odbywają się na żądanie; ta wersja nie instaluje cyklicznego zadania synchronizacji.
- Zapis stanu wymaga istniejącego rekordu stock_available w InnoDB. Porównanie i zapis używają transakcji oraz blokady wiersza; zapis wykonuje API StockAvailable. Zestawy, zbiorczy stan produktu wariantowego oraz stany zarządzane przez depends_on_stock nie są nadpisywane.
- Statusy zamówień zmieniane są przez OrderHistory w kontekście bieżącego sklepu. Może to uruchomić standardowe skutki PrestaShop, np. e-mail i zmianę stanów. Ponowienie tego samego statusu nie tworzy kolejnego wpisu.
- Brak wysyłania zamówień podczas checkoutu. Aktualizacja wyrejestrowuje stare hooki; ich metody są również nieaktywne. Nowe zamówienia nie są automatycznie importowane do Sellnexo przez ten moduł.

## Próba przed produkcją

Na kopii sklepu z Base.com sprawdź polskie opisy, warianty i zdjęcia, kategorie, zmianę stanu w obu kierunkach, jednoczesną zmianę przez Base.com (oczekiwany konflikt), zmianę statusu oraz ponowienie po przerwanym połączeniu. Nie potwierdzono zgodności wykonawczej PHP ani współpracy z modułami sklepu na produkcji.

## Instalacja

1. W panelu PrestaShop otwórz **Menedżer modułów → Załaduj moduł**.
2. Wgraj `allsellioconnector-1.1.3.zip`.
3. Otwórz konfigurację modułu i podaj adres API Allsellio, ID sklepu oraz token API.
4. Zapisz ustawienia i wybierz **Sprawdź połączenie**.
5. Wygeneruj token katalogu i skopiuj go do konfiguracji integracji w Allsellio.

Token API jest szyfrowany AES-256-GCM przy użyciu klucza instalacji PrestaShop. Token katalogu jest przechowywany wyłącznie jako SHA-256 i wyświetlany tylko po wygenerowaniu.

## Endpoint katalogu

Wersja 1.1.3 współpracuje z jawnym wyborem zakresu importu w Sellnexo opisanym poniżej.

Filtr obejmuje bezpośrednie przypisania produktów do zaznaczonych kategorii (dowolnej z wybranych); podkategorie zaznacz osobno. Produkt przypisany do kilku wybranych kategorii jest pobierany raz. Import wybranych kategorii zachowuje już zaimportowane produkty spoza zakresu. Kategorie techniczne o ID 1 i 2 nie są wyświetlane. Lista i filtr dotyczą bieżącego sklepu w PrestaShop.

Kategorie zachowują zasady z wersji 1.0.3.

Adres jest widoczny w konfiguracji modułu. Wywołania wymagają nagłówka `X-Sellio-Catalog-Token`.

- `?action=connection`
- `?action=categories`
- `?action=products&category_ids[]=3&category_ids[]=7&page=1&per_page=100`
- `?action=products&page=1&per_page=100&modified_after=2026-01-01T00:00:00Z`
- `?action=order-statuses`
- `?action=order-status&id=123` (POST JSON: `{"status": 4}`)

- `?action=stock&id=123&attribute_id=0` (GET: bieżąca quantity; POST JSON: `{"quantity": 3, "expected_quantity": 5}`)

Token katalogu upoważnia do opisanych operacji odczytu i zapisu. Nie udostępniaj go aplikacjom, które mają mieć wyłącznie dostęp do odczytu.

## Import całego katalogu lub kategorii

W Sellnexo: **Produkty → Import/Eksport → Ustawienia importu** wybranego sklepu. W polu **Produkty do pobrania** wybierz **Wszystkie produkty** albo **Produkty z wybranych kategorii**. Drugi tryb wymaga od 1 do 100 kategorii. Podkategorie zaznacz osobno; wystarczy przypisanie produktu do jednej z wybranych kategorii. Produkt należący do kilku wybranych kategorii jest pobierany raz.

Import przechodzi przez wszystkie strony wyników. Kategorie są zawsze odczytywane w całości. Produkty już zapisane w Sellnexo poza wybranym zakresem pozostają w katalogu. Import nie zmienia produktów w sklepie. Wyłączona synchronizacja produktów w integracji blokuje także import.

Zaktualizuj równocześnie panel i API Sellnexo. WooCommerce wymaga wtyczki 1.1.0 dla importu kategorii; starsza wersja nie potwierdzi zakresu i zadanie zostanie zatrzymane przed zapisem produktów.
