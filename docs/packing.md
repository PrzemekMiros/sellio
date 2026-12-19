# Pakowanie w Sellnexo

Ekran `/admin/pakowanie` korzysta ze wspólnego `AdminAntProvider` i komponentów Ant Design. Punkt odniesienia funkcjonalnego: lokalna dokumentacja Kompletora `C:/Users/User/Desktop/kompletor/docs/pakowanie.md` (kolejka, zbieranie, koszyki, stanowisko). Implementacja Sellnexo jest własna.

## Zakres

- Kolejka z wyborem sklepu/konta, filtrami, grupowaniem według metody dostawy i pakowaniem kolejnych zamówień.
- Lista zbierania do 100 zamówień, sumowanie produktów z zachowaniem wariantów, naturalne sortowanie półek, podział ilości na koszyki, wydruk listy i kart.
- Koszyki o unikalnych nazwach, przypisanie wolnych koszyków, ręczne zwolnienie, wymaganie skanu koszyka i automatyczne zwolnienie po spakowaniu.
- Stanowisko w oknie nad panelem: EAN/SKU, liczniki sztuk, potwierdzenie uwag, odłożenie do wyjaśnienia, powrót do kolejki.
- Skan numeru zamówienia lub `KOSZ-NAZWA` otwiera stanowisko. Poza polami tekstowymi kolejka rozpoznaje szybkie wpisanie kodu zakończone Enterem. Na stanowisku skan odbywa się w opisanym polu.
- Osobny wybór statusów gotowych do pakowania dla źródła, m.in. dla liczbowych statusów PrestaShop. Domyślne statusy: `processing`, `new`, `ready_for_shipment`, `ready_for_pickup`. Znane statusy końcowe są blokowane.

## Dane i zapis

`GET/POST /v1/admin/packing` sprawdza uwierzytelnienie i dostęp do źródła po stronie serwera. Korzysta z już odebranych zamówień sklepów i cache importu Allegro. Nie uruchamia importu automatycznie. Kolejka zawiera wyłącznie informacje potrzebne do pakowania, bez adresu, telefonu i e-maila klienta.

Stan jest wspólny dla użytkowników uprawnionych do tego samego źródła i zapisywany w istniejącym `app_records`, namespace `sellio-connector`, pod `packing:store:<id>` lub `packing:allegro:<account>:<seller>`. Nie wymaga nowej migracji. Zapis warunkowy po wersji chroni przed nadpisaniem zmian innego stanowiska. Otwarcie zamówienia rezerwuje je na 15 minut; zamknięcie zwalnia rezerwację. Po wygaśnięciu należy otworzyć zamówienie ponownie. Zapis porównuje aktualne pozycje i uwagi ze stanem przy otwarciu; konflikt wymaga ponownego sprawdzenia paczki. Po błędzie klient odczytuje stan, ale nie ponawia zapisu automatycznie.

W demo i lokalnym podglądzie używane są wyłącznie przykładowe zamówienia, z osobnym stanem `sellnexo-packing-demo-v1` w localStorage. Produkcyjny panel korzysta z API.

## Granice integracji

„Spakowano” zapisuje etap pakowania w Sellnexo. Nie zmienia stanów magazynowych, statusów w kanałach sprzedaży, nie wystawia faktur ani etykiet i nie zamawia kuriera. Te operacje wymagają osobnych integracji. Braki trafiają do „Do wyjaśnienia”; moduł nie wysyła części zamówienia automatycznie. Nie implementuje kompletowania zestawów, rezerwacji magazynowych, harmonogramów kurierów ani osobnego pełnoekranowego stanowiska Kompletora.

EAN, zdjęcia, warianty, półki i uwagi są pokazywane, jeśli źródło je przekazuje. Dla sklepów EAN/zdjęcie/półka są również uzupełniane z istniejącego katalogu i jego nadpisań. Brak danych nie jest zastępowany przykładowymi wartościami. Starsze konektory mogą nie przekazywać uwag czy lokalizacji. Wydruki zawierają czytelne numery i dane produktów; nie generują kodów kreskowych ani etykiet przewoźnika. Koszyki i postęp są rozdzielone według źródeł zamówień.

## Sprawdzenie

`node --experimental-strip-types --test tests/packing.test.ts`

`node --experimental-strip-types --experimental-test-module-mocks --test tests/admin-api.test.ts`

`npx playwright test tests/packing.spec.ts --reporter=line`

`npm run check`
