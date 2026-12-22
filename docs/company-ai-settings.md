# Wspólna konfiguracja AI firmy

Produkcyjne API używa zakresu `organization:<organization_id>` ustalonego z uwierzytelnionego członkostwa. Żądanie nie może wskazać innego użytkownika jako źródła klucza. Odczyt i generowanie są wspólne dla zespołu; zapis obu konfiguracji wymaga roli `owner`. Generowanie szkiców przez członka nie przyznaje uprawnień do zapisu produktu ani wysyłania wiadomości.

Klucze pozostają rozdzielone w magazynie `sellio-ai`:

- `settings:organization:<id>` — opisy produktów;
- `responder:organization:<id>` — szkice odpowiedzi i tłumaczenia.

Nie ma przełączania na klucz drugiego modułu ani automatycznego wyboru klucza dowolnego członka. Demo zachowuje dotychczasowe lokalne zachowanie.

## Migracja przed wdrożeniem

Najpierw zastosować migrację `supabase/migrations/20261222200000_company_ai_settings.sql`. Dodaje czyszczenie kluczy dopiero przy usunięciu firmy i aktualizuje audyt osieroconych rekordów. Usunięcie członka zespołu nie usuwa wspólnej konfiguracji.

Uruchomić w środowisku backendu z dostępem do bazy i dotychczasowego `SELLIO_AI_ENCRYPTION_KEY`:

```sh
node --experimental-strip-types scripts/migrate-ai-company-settings.ts ORGANIZATION_ID SOURCE_USER_ID
node --experimental-strip-types scripts/migrate-ai-company-settings.ts ORGANIZATION_ID SOURCE_USER_ID --apply
```

Pierwsze wywołanie jest podglądem. Skrypt sprawdza jednoznaczne członkostwo źródła oraz właściciela firmy. Każdy moduł migruje osobno wraz z modelem, promptami i historią. Brak źródła daje `source-missing`; właściciel musi wtedy skonfigurować ten moduł. Kopia jest szyfrowana dla nowego zakresu, zapisywana warunkowo `onlyIfNew` i nigdy nie nadpisuje istniejącej konfiguracji firmy. Oryginały pozostają nietknięte, więc ponowienie lub powrót do poprzedniego backendu nie usuwa kluczy.

Przed przełączeniem API należy wykonać migrację dla każdej używanej firmy, wybierając uzgodnionego użytkownika źródłowego. Nie wdrażać samej zmiany zakresu bez przygotowania konfiguracji firm.

Preflight z 22.12.2026 dla wskazanej firmy potwierdził właściciela `darek@ore4x4.pl` oraz konto źródłowe `michal@ore4x4.pl`: istnieje konfiguracja Email respondera, brak konfiguracji opisów produktów u Michała. Nie wykonano migracji produkcyjnej ani wdrożenia w ramach lokalnej zmiany.

## Sprawdzenie

`node --experimental-strip-types --experimental-test-module-mocks --test tests/admin-api.test.ts tests/message-responder-settings.test.ts`

`npx playwright test --config playwright.company-ai.config.ts`
