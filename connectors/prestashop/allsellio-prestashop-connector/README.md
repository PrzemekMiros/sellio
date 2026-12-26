# Allsellio Connector dla PrestaShop 8.0.1

## Wersja 1.1.6 — wynik zmiany statusu

API rozdziela zmianę statusu, zapis historii i wysyłkę powiadomienia. Jeśli PrestaShop zgłosi wyjątek lub nie potwierdzi zapisu historii/e-maila, moduł ponownie odczytuje status. Gdy docelowy status już się zapisał, odpowiedź zawiera status i pole `warning`; nie ponawia operacji magazynowych ani powiadomień. Panel Sellnexo musi zawierać obsługę tego ostrzeżenia w `WordpressOrders.astro`. Gdy docelowego statusu nie potwierdzono, API zwraca 409 z poleceniem sprawdzenia zamówienia. Log PrestaShop zawiera ID zamówienia, etap, klasę i komunikat wyjątku. To pozwala ustalić błąd modułu sklepu lub transportu poczty; nie oznacza automatycznej naprawy przyczyny tego wyjątku.

Zachowanie standardowej historii i poczty zweryfikowano względem [OrderHistory w PrestaShop 8.2](https://github.com/PrestaShop/PrestaShop/blob/8.2.x/classes/order/OrderHistory.php).

Wersja 1.1.5 przekazuje zamówienia automatycznie, bez ustawiania crona. Zachowuje odczyt polskiego katalogu, zmianę statusów zamówień oraz odczyt i zapis stanów magazynowych. PrestaShop/Base.com jest źródłem nadrzędnym stanów. Wymaga backendu Sellnexo obsługującego `/v1/connector/events` i trwały zapis zamówień.

## Zakres 1.1.5

- Każdy rodzic w odpowiedzi katalogu zawiera `combination_ids`: pełną listę identyfikatorów wariantów lub `[]`, gdy nie ma kombinacji. Backend sprawdza tę listę przed zastąpieniem katalogu. Brak lub niezgodność listy zatrzymuje import; nie usuwa wcześniejszych produktów. Usunięcie ostatniej kombinacji jest potwierdzane przez rodzica `simple` z pustą listą.

- Język polski jest wymagany i wybierany niezależnie od sesji sklepu. Brak aktywnego polskiego języka blokuje API.
- Standardowe pola: nazwa, opisy, SKU, EAN, MPN, ISBN, UPC, zdjęcia, kategorie, cechy, atrybuty wariantów, producent, waga, wymiary, SEO, ceny netto/brutto i regularna, waluta, stan oraz dostępność. Warianty mają osobne ID `produkt:wariant`. Pola własne innych modułów, załączniki oraz wewnętrzne dane dostawców nie są eksportowane.
- Import w Sellnexo odczytuje cały wskazany zakres także w trybie przyrostowym, ponieważ zmiana samego stanu nie zawsze zmienia datę modyfikacji kartoteki.
- W edytorze Sellnexo przycisk „Odczytaj aktualny stan z PrestaShop” odświeża ilość. Zapis zmienionej ilości wysyła ją do sklepu z poprzednią wartością. Konflikt HTTP 409 wymaga ponownego odczytu i decyzji użytkownika. Nie ma automatycznego nadpisywania ani ponawiania niepotwierdzonych zapisów.
- Odczyt i zapis stanów odbywają się na żądanie; ta wersja nie instaluje cyklicznego zadania synchronizacji.
- Zapis stanu wymaga istniejącego rekordu stock_available w InnoDB. Porównanie i zapis używają transakcji oraz blokady wiersza; zapis wykonuje API StockAvailable. Zestawy, zbiorczy stan produktu wariantowego oraz stany zarządzane przez depends_on_stock nie są nadpisywane.
- Statusy zamówień zmieniane są przez OrderHistory w kontekście bieżącego sklepu. Może to uruchomić standardowe skutki PrestaShop, np. e-mail i zmianę stanów. Ponowienie tego samego statusu nie tworzy kolejnego wpisu.
- Hooki utworzenia i zmiany statusu zamówienia zapisują zdarzenie lokalnie w kolejce InnoDB, a wysyłka uruchamia się automatycznie przy kończeniu żądania PHP. Na PHP-FPM odpowiedź do przeglądarki jest zamykana przed wysyłką. Na innych konfiguracjach PHP zakończenie odpowiedzi może potrwać dłużej (maksymalnie 3 próby po 5 sekund). Aktualizacja rejestruje hooki także w istniejącej instalacji 1.1.3.

## Automatyczna wysyłka i aktualizacja

Wgraj paczkę 1.1.5 i uruchom aktualizację modułu bez odinstalowywania ani ponownego podłączania integracji. Istniejąca kolejka pozostaje zachowana; aktualizacja uruchamia pierwszą partię wysyłki. Kolejne żądania sklepu i panelu administratora obsługują następne partie oraz ponowienia po błędach. Nie trzeba ustawiać crona. Przy braku ruchu zaległe zdarzenia czekają na następne żądanie; opcjonalny endpoint POST `action=orders-sync` z nagłówkiem `X-Sellio-Catalog-Token` pozostaje zgodny z istniejącymi harmonogramami.

Kolejka jest oddzielona według sklepu. W multistore konfiguruj integrację w kontekście konkretnego sklepu. Każda próba przesyła ten sam identyfikator i niezmienny payload. Zdarzenie jest usuwane dopiero po potwierdzeniu przez API. Blokada MySQL zapobiega równoczesnej wysyłce przez kilka żądań. Błędy połączenia, HTTP 408, 429 i 5xx są ponawiane z odstępem rosnącym do godziny. Pozostałe błędy 4xx wstrzymują dane zdarzenie do naprawy konfiguracji; nie należy zmieniać ID integracji ani kasować kolejki. Szczegóły błędów pozostają w tabeli `allsellio_outbox` i logach PrestaShop. Usunięto sekcję „Zamówienia Sellnexo” z konfiguracji modułu.

## Próba przed produkcją

Na kopii sklepu z Base.com sprawdź polskie opisy, warianty i zdjęcia, kategorie, zmianę stanu w obu kierunkach, jednoczesną zmianę przez Base.com (oczekiwany konflikt), zmianę statusu oraz ponowienie po przerwanym połączeniu. Nie potwierdzono zgodności wykonawczej PHP ani współpracy z modułami sklepu na produkcji.

## Instalacja

1. W panelu PrestaShop otwórz **Menedżer modułów → Załaduj moduł**.
2. Wgraj `allsellioconnector-1.1.5.zip`.
3. Otwórz konfigurację modułu i podaj adres API Allsellio, ID sklepu oraz token API.
4. Zapisz ustawienia i wybierz **Sprawdź połączenie**.
5. Wygeneruj token katalogu i skopiuj go do konfiguracji integracji w Allsellio.

Token API jest szyfrowany AES-256-GCM przy użyciu klucza instalacji PrestaShop. Token katalogu jest przechowywany wyłącznie jako SHA-256 i wyświetlany tylko po wygenerowaniu.

## Endpoint katalogu

Wersja 1.1.5 współpracuje z jawnym wyborem zakresu importu w Sellnexo opisanym poniżej.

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

## Wersja 1.1.7 — synchronizacja stanów

Konektor dodaje zmiany ilości produktu do trwałej kolejki po hooku `actionUpdateQuantity`. Sellnexo odczytuje potwierdzony stan źródłowy, a następnie przekazuje go do skonfigurowanych sklepów i aktywnych ofert marketplace. Zaktualizuj jednocześnie moduł i API Sellnexo.
