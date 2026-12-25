# Powiadomienia Slack

Właściciel lub administrator firmy może podłączyć jeden kanał przez Incoming Webhook. W aplikacji Slack włącz Incoming Webhooks i wybierz Add New Webhook to Workspace. Wskaż kanał i zatwierdź dostęp. [Instrukcja Slacka](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/).

W Sellnexo otwórz **Ustawienia → Integracje → Dodaj integrację → Slack**. Wklej adres w polu hasła i zaznacz zdarzenia. Zapis włącza powiadomienia. Przycisk **Wyślij test na zapisany kanał** wysyła osobną wiadomość. Zapisanie pustego pola przy edycji zachowuje dotychczasowy adres. Odłączenie usuwa konfigurację firmy z Sellnexo. Webhook można też unieważnić w Slacku.

## Zakres

- Dla zadań obsługiwanych przez worker dostępne są sukcesy importu zamówień Allegro, publikacji i synchronizacji ofert Allegro oraz synchronizacji katalogu.
- Opcja błędów obejmuje końcowe stany `failed` i `unknown` tych operacji. Pośrednie próby `retry_wait` są pomijane.
- Wiadomość zawiera rodzaj operacji, wynik, identyfikator zadania i odsyłacz do Centrum zadań. Nie zawiera danych klientów ani treści błędu dostawcy.
- Powiadomienia są wysyłane po zakończeniu zadania. Brak potwierdzenia ze Slacka nie uruchamia ponownie operacji ani wysyłki. Worker loguje `slack_notification_failed`. Przerwanie procesu może spowodować pominięcie powiadomienia.
- Demo zapisuje jedynie wybrane kategorie w przeglądarce. Nie wymaga sekretu i nie wysyła powiadomień.

## Konfiguracja serwera

API i worker muszą korzystać z tego samego istniejącego klucza `SELLIO_INTEGRATION_ENCRYPTION_KEY` (32 bajty w Base64). Adres webhooka jest szyfrowany w rekordzie organizacji. Nie umieszczaj go w repozytorium ani w logach.

Testy lokalne bez Slacka uruchom poleceniami `node --experimental-strip-types --test tests/slack.test.ts` oraz `npx playwright test --config playwright.slack.config.ts`.
