# Powiadomienia Slack

Otwórz **Ustawienia → Integracje → Dodaj integrację → Slack**. Opcjonalnie wybierz zdarzenia i kliknij **Połącz**. W razie potrzeby zaloguj się do Slacka. Następnie wybierz przestrzeń roboczą i kanał, a następnie zatwierdź dostęp. Po powrocie do panelu sprawdź nazwę kanału. Każda firma ma jeden kanał. Połączenie i zmianę kanału może wykonać właściciel lub administrator firmy.

## Jednorazowe przygotowanie aplikacji przez operatora Sellnexo

1. W [panelu Slack API](https://api.slack.com/apps) utwórz aplikację z [manifestu](./slack-manifest.json). Sprawdź uprawnienie `incoming-webhook` i włączenie Incoming Webhooks.
2. Adres przekierowania musi być równy `APP_ORIGIN` z dopisanym `/api/slack/callback`. Manifest wskazuje na https://app.sellnexo.pl/api/slack/callback. Do lokalnego testu z prawdziwym Slackiem potrzebny jest własny adres HTTPS obsługujący panel i API na tej samej domenie.
3. W środowisku serwera API ustaw `SLACK_CLIENT_ID` i `SLACK_CLIENT_SECRET` z Basic Information. Sprawdź klucz szyfrujący opisany poniżej. Nie wpisuj sekretu do kodu ani do zmiennych PUBLIC.
4. Przed podłączeniem zewnętrznych firm skonfiguruj dystrybucję aplikacji w Slacku. [Dokumentacja OAuth Slacka](https://docs.slack.dev/authentication/installing-with-oauth/).

## Alternatywna konfiguracja ręczna

Kliknij **Użyj webhooka ręcznie**. Wklej adres w polu hasła i opcjonalnie zaznacz zdarzenia. Pusty wybór wyłącza automatyczne powiadomienia i zachowuje połączenie. Przycisk **Wyślij test na zapisany kanał** wysyła osobną wiadomość. Zapisanie pustego pola przy edycji zachowuje dotychczasowy adres. Odłączenie usuwa konfigurację firmy z Sellnexo. Webhook można też unieważnić w Slacku.

## Zakres

- O pomyślnym wykonaniu zadania można powiadamiać tylko dla synchronizacji katalogu. Zapisane wcześniej opcje importu zamówień i obsługi ofert Allegro są ignorowane.
- Opcja błędów obejmuje końcowe stany `failed` i `unknown` tych operacji. Pośrednie próby `retry_wait` są pomijane.
- Wiadomość zawiera rodzaj operacji, wynik, identyfikator zadania i odsyłacz do Centrum zadań. Nie zawiera danych klientów ani treści błędu dostawcy.
- Powiadomienia są wysyłane po zakończeniu zadania. Brak potwierdzenia ze Slacka nie uruchamia ponownie operacji ani wysyłki. Worker loguje `slack_notification_failed`. Przerwanie procesu może spowodować pominięcie powiadomienia.
- Demo zapisuje jedynie wybrane kategorie w przeglądarce. Nie wymaga sekretu i nie wysyła powiadomień.

## Konfiguracja serwera

API i worker muszą korzystać z tego samego istniejącego klucza `SELLIO_INTEGRATION_ENCRYPTION_KEY` (32 bajty w Base64). Adres webhooka jest szyfrowany w rekordzie organizacji. Nie umieszczaj go w repozytorium ani w logach.

Testy lokalne bez Slacka uruchom poleceniami `node --experimental-strip-types --test tests/slack.test.ts tests/slack-oauth.test.ts` oraz `npx playwright test --config playwright.slack.config.ts`.
