# Katalog interfejsu Sellnexo

Lokalizacja: `/admin/ustawienia/design-system`. Zakres: wyłącznie katalog w Ustawieniach,
bez migracji operacyjnych ekranów i bez zmian API. Nie przywraca usuniętego nagłówka strony.

## Inwentaryzacja wzorców

| Źródło w panelu | Przykłady w katalogu |
| --- | --- |
| palette.css, admin-tokens.css, admin-light.css, admin-dark.css | Kolory semantyczne, typografia, odstępy, promienie, cień, gęstość tabel |
| Icon.astro | Wszystkie 31 ikon i rozmiary 14–32 px |
| admin-buttons.css | Przyciski główne, zwykłe, ciche, destrukcyjne, ikonowe, disabled, busy |
| AccountSettings, TeamManagement, product-editor | Pola tekstowe, e-mail, hasło, URL, liczby, daty, select, textarea, jednostki, readonly, disabled, błąd, checkbox i radio |
| SidebarNav, AccountMenu, ThemeToggle, AdminLayout | Rozwijana nawigacja, aktywna pozycja, breadcrumbs, avatar i menu konta; rzeczywisty przełącznik motywu pozostaje w topbarze |
| HelpOverview, WordpressProductImport, AIDescriptionSettings | Akordeony pomocy, synchronizacji, promptów i parametrów |
| WordpressProducts | Toolbar, magazyn, sortowanie, zaznaczanie strony / wszystkich wyników, bulkbar, miniatura, SKU, ilość, cena, integracja, akcje wiersza, paginacja |
| WordpressOrders | Wiersz zamówienia, statusy WooCommerce/Allegro i fallback PrestaShop, modal ze szczegółami |
| AllegroListing | Kroki wystawiania, rozwijane filtry, formularz oferty, ustawienia wspólne, GPSR, raport zbiorczy |
| AllegroOffers | Filtry statusów z licznikami, statusy ofert, postęp aktualizacji, błąd walidacji i okno korekty szkicu |
| WordpressProducts / rich-description-editor | Edytor wizualny/HTML, P/H2/H3, bold/italic, listy, linki, media, warianty, parametry i relacje |
| AllegroTemplates | Sekcje tekstu, zdjęcia i danych produktu, dodawanie/usuwanie, informacja o układach i podglądzie |
| AIDescriptionSettings, generatory w WordpressProducts | Biblioteka promptów, edytowalny prompt z licznikiem, przycisk generowania, informacja o ochronie klucza |
| IntegrationOverview, Wordpress/Prestashop/Allegro/Ebay/Fakturownia/CSVIntegration | Dostawcy i mapa połączeń, stany gotowe/wkrótce, formularz połączenia i informacja o bezpieczeństwie |
| WordpressProductImport, CSVIntegration | Kroki importu, wybór pliku CSV, raport, źródło magazynowe, checkboxy synchronizacji |
| AccountSettings, TeamManagement | Role, zaproszenie, strefa usunięcia i potwierdzenie |
| ModulePage, LoadingIndicator, DataSkeleton | Karty metryk, animowane kropki, pasek nawigacji, skeleton z widocznym toolbarem/nagłówkiem, progress, komunikaty, brak danych/uprawnień, oznaczenie W przygotowaniu |

To katalog wzorców, nie osadzenie wszystkich aplikacyjnych komponentów razem.
Nie uruchamia ich skryptów integracyjnych. Powtarzalne warianty formularzy mają wspólne
przykłady; operacje zewnętrzne są oznaczone jako demo lub nieaktywne. Nie przedstawia
planowanych funkcji wysyłek i historii operatorów jako już działających.

## Implementacja i izolacja

- `src/components/DesignSystem.astro` składa sekcje z `components/design-system/`.
- `Section.astro` zapewnia wspólną kartę, kotwicę, nagłówek i wskazanie źródła.
- `design-system.css` ma selektory ograniczone do `.ds-catalog`; nie nadpisuje innych ekranów.
- Używane są rzeczywiste tokeny panelu, wspólne klasy przycisków, `Icon` i `DataSkeleton`.
- Wszystkie karty korzystają z `--radius-card`, a kontrolki i dialogi z ich własnych tokenów.
- Skrypty `lib/design-system/` inicjalizują tylko własny korzeń, także po `astro:page-load`.
- Przykłady nie wysyłają żądań API, nie zapisują localStorage ani nie zmieniają danych konta.
- Wybór pliku pokazuje wyłącznie nazwę. Nie czyta i nie wysyła zawartości.
- Edytor HTML dopuszcza wyłącznie bezpieczne znaczniki typograficzne i linki HTTP(S);
  nie jest zamiennikiem sanitizacji produkcyjnego edytora. Formatowanie natywne używa
  istniejącego w projekcie podejścia `execCommand` (API deprecated, 2 wskazówki Astro).

## Interakcje

Tabela ma 6 stałych rekordów. Zmiana filtra czyści zaznaczenia; zmiana strony i sortowania
je zachowuje. Wybór wszystkich wyników obejmuje cały przefiltrowany zestaw.
Potwierdzenie operacji zamraża listę ID. Pierwszy przebieg symuluje jeden błąd, ponowienie
dotyczy tylko tej pozycji. To demonstracja raportowania, nie integracja marketplace.

Zakładki obsługują strzałki, Home i End. Dialogi natywne obsługują Escape, izolują fokus
i oddają go do wywołującego. Potwierdzenie usunięcia resetuje zgodę przy każdym otwarciu.
Stany opisuje tekst, nie sam kolor. Animacje wyłącza `prefers-reduced-motion`.

## Weryfikacja

Uruchom `npm run dev`, używając istniejącego serwera, jeżeli port 4321 jest już zajęty.

```text
npm run check
npm run build
npx playwright test tests/design-system.spec.ts --reporter=line
git diff --check
npm run check:colors
```

Testy obejmują wybór i filtry tabeli, częściowy wynik i ponowienie, zakładki klawiaturą,
dialogi, sanitizację edytora, brak żądań mutujących, reduced motion oraz szerokości
320/390/768/1024/1440 w obu motywach. Podgląd wizualny należy sprawdzać także po zmianach tokenów.

Znany niezależny problem: `check:colors` wykrywa istniejące literały kolorów
w `src/styles/allegro-listing.css` (statusy ofert). Plik nie jest zmieniany w ramach katalogu.
