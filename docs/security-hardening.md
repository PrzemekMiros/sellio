# Poprawki bezpieczeństwa — 16.12.2026

## Zakres

- HTML opisów głównych i dodatkowych: wspólna lista dozwolonych elementów/atrybutów w przeglądarce i API. Wklejanie oraz przełączenie z HTML na widok wizualny przechodzą przez ten sam filtr. Surowy tekst nie jest przepisywany w trakcie pisania. Dozwolone formatowanie, nagłówki, listy i tabele pozostają; skrypty, event handlery, SVG/MathML, formularze i niebezpieczne adresy są usuwane.
- Usunięcie konta: nowy atomowy trigger obejmuje stare i rozdzielone po sprzedawcach zamówienia/kursory, powiązania i kolejkę ofert, stare wpisy historii oraz zaszyfrowaną konfigurację skrzynki. Zachowuje blokadę usunięcia właściciela z aktywnym zespołem i dane innych kont. Nowa funkcja `account_deletion_ready_v2` blokuje endpoint na starej bazie.
- Limity REST Allegro: współdzielony budżet w Supabase dla Client ID, atomowy CAS, 140 zapytań/s z burst 100 (poniżej 9000/min). HTTP 429 zapisuje wspólny cooldown zgodny z `Retry-After`, domyślnie 60 s. Nie ma automatycznego ponawiania publikacji ani czekania w funkcji. Błąd magazynu blokuje żądanie zamiast omijać limit. Działa dla wywołań `AllegroOAuth.api` i odczytu profilu; nie obejmuje starego, osobnego backendu deweloperskiego.
- CSP: build wylicza hashe dokładnych skryptów inline osobno dla każdego HTML; brak `unsafe-inline` i `unsafe-eval` dla skryptów. Style inline są dozwolone z powodu Ant CSS-in-JS. `connect-src` dopuszcza HTTPS/WSS ze względu na konfigurowalne backendy konektorów; nie jest to ścisła lista hostów. Netlify Edge + nagłówki statyczne dodają ochronę przed osadzaniem, MIME sniffing, ograniczają referrer i uprawnienia urządzeń. CSP dokumentów dotyczy builda, nie Vite dev.
- Zależności: `sanitize-html` 2.19.0; wymuszony `css-what` 8.1.0 usuwa zgłoszone advisory w drzewie SVGO/Astro bez cofania Astro. Override wymaga testu builda i parserów po kolejnych aktualizacjach. Instalacja odbyła się z `--ignore-scripts`.
- Usunięto wyścig modyfikujący nazwę użytkownika w DOM przed hydratacją Reacta; topbar korzysta ze wspólnego stanu wyświetlania, nie z ręcznych podmian elementów.

## Wdrożenie

1. Zastosuj na właściwym projekcie Supabase migracje do `20261216230000_account_marketplace_cleanup.sql` włącznie. Nie wykonywano ich na produkcji podczas przygotowania poprawki.
2. Wykonaj `npm ci --ignore-scripts`, `npm run test:security`, `npm run test:allegro`, `npm run test:admin-api`, `npm run check`, `npm run build`, `npm run test:security:browser`, `npm audit`. Używaj wersji Node/npm zgodnych z wymaganiami Astro (npm co najmniej 9.6.5; lokalne npm 9.5.1 zgłasza ostrzeżenie o wersji).
3. Wdróż pełny wynik `npm run build` wraz z funkcjami i Edge Function `security`. Samo `astro build` pomija generowanie CSP.
4. Po wdrożeniu sprawdź nagłówki `/logowanie/`, `/admin/`, odpowiedzi błędów API i callback OAuth, logowanie i połączenie testowego sprzedawcy. Nie traktuj lokalnych mocków jako testu prawdziwego Allegro.

## Granice weryfikacji

Test SQL uruchamia rzeczywiste funkcje i triggery PostgreSQL w lokalnym PGlite na minimalnym schemacie Auth/firm — bez połączenia z Supabase. Sprawdza rollback i izolację; nie zastępuje testu migracji pełnej bazy na stagingu ani weryfikacji backupów i polityk retencji operatora.

Sesja logowania Supabase nadal korzysta z istniejącego modelu klienta SPA. Ta poprawka nie migruje sesji do serwerowych cookies HttpOnly. Tokeny Allegro pozostają szyfrowane po stronie serwera. To naprawa konkretnych ustaleń audytu, nie certyfikat braku wszystkich podatności całego systemu.

Źródła: [limity Allegro](https://developer.allegro.pl/faq/), [sanitize-html](https://github.com/apostrophecms/apostrophe/blob/main/packages/sanitize-html/README.md), [wydania css-what](https://github.com/fb55/css-what/releases), [PGlite](https://pglite.dev/docs/).
# Zgodność sanitizera z Netlify Functions

`sanitize-html` 2.19 używa CommonJS `require()` do ładowania ESM `htmlparser2`.
Środowisko Lambda z wyłączonym `require(ESM)` odrzuca ten import przed obsługą
żądania, co blokuje całą funkcję `admin`, także odczyt integracji.

`npm run build` automatycznie uruchamia `prebuild`: bundluje aktualny sanitizer
razem z zależnościami do ignorowanego `netlify/generated/product-sanitizer.js`.
Backend importuje ten artefakt, frontend nadal korzysta ze wspólnego źródła.
Build wykonuje test sanitizacji z `--no-experimental-require-module` i przerywa
się przy błędzie. Nie zastępuj procesu wydania samym `astro build` ani nie pomijaj
hooków npm przy buildzie. `npm ci --ignore-scripts` pozostaje poprawnym krokiem instalacji.

Po wdrożeniu sprawdź start `/v1/admin/integrations/stores`: bez sesji powinien
zwrócić kontrolowane 401, a w zalogowanym panelu listę dostępnych integracji.
Lokalny test nie potwierdza jeszcze działania wdrożonej funkcji.
