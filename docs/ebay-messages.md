# Pobieranie wiadomości eBay i odpowiadanie

`/admin/wiadomosci/ebay` korzysta z autoryzowanego endpointu
`GET /v1/admin/ebay/messages`. Konto jest wybierane po stronie serwera spośród
uprawnionych członków firmy. Parametr klienta nie może wskazać innego właściciela.

## Uruchomienie

1. Wdróż kod API i panelu. Nowa migracja nie jest potrzebna.
2. W aplikacji eBay Production sprawdź dostępność zakresu
   `https://api.ebay.com/oauth/api_scope/commerce.message`.
3. W SellNexo przejdź do Integracji i połącz konto eBay ponownie, zatwierdzając
   nową zgodę OAuth. Dotychczasowy refresh token nie rozszerza uprawnień samodzielnie.
4. Otwórz zakładkę wiadomości eBay. Rozmowy pobierają się automatycznie.
   Przycisk „Odśwież rozmowę” w górnym pasku ponawia odczyt na żądanie.

Brak nowej zgody daje 409 z instrukcją ponownego połączenia. Odmowa API daje 403
z informacją o sprawdzeniu uprawnień aplikacji; nie jest zamieniana na pustą listę.
Jeżeli eBay nie udostępnia zakresu tej aplikacji, potrzebna jest aktywacja dostępu
po stronie eBay. Samo wdrożenie nie potwierdza dostępności produkcyjnego API.

Lista rozmów i treść są stronicowane po 25 pozycji. Panel pokazuje aktywne rozmowy od użytkowników. Górny pasek udostępnia wybór
rozmowy w szufladzie oraz poprzednią/następną rozmowę, również między stronami.
API nadal obsługuje inne źródła i filtry statusu. Wyświetlamy tekst bez wykonywania
HTML oraz odnośniki HTTPS do załączników. Odczyt nie oznacza wiadomości jako
przeczytanej. Odpowiedź tekstową w istniejącej rozmowie można wysłać formularzem
w dotychczasowym edytorze odpowiedzi. Nowe rozmowy, wysyłanie załączników i zmiana statusów nie są obsługiwane.

## Wspólny interfejs i AI

Rzeczywista skrzynka eBay korzysta z tego samego widoku rozmowy co demo i Allegro:
historia, wybór rozmów, filtry, szkice, przycisk „Przygotuj szkic AI” oraz Ctrl+Enter.
Adapter eBay zachowuje strony po 25 pozycji i odnośniki do załączników.
Starsze wiadomości są dołączane przyciskiem „Wczytaj starsze wiadomości”.

W eBay dostępne są tłumaczenia wiadomości na polski, wybór języka odpowiedzi
i edytowalny podgląd tekstu do wysłania. AI przygotowuje wyłącznie szkic.
Wysyłana jest sprawdzona wersja z podglądu; błąd lub nieaktualne tłumaczenie blokuje
wysłanie również skrótem klawiaturowym. Szkic i ręczne poprawki tłumaczenia pozostają
przy swojej rozmowie po przełączeniu na inną.

Tłumaczenia i szkice korzystają z istniejącej konfiguracji w **Ustawienia → Email responder**.
Brak konfiguracji AI nie blokuje odczytu; odpowiedź bez AI można wysłać po wyborze
„Bez tłumaczenia”. Szczegóły: [Tłumaczenia rozmów](message-translations.md).

## Wysyłanie odpowiedzi

`POST /v1/admin/ebay/messages` przyjmuje JSON `{ "conversationId": "…", "text": "…" }`.
Konto jest rozstrzygane przez serwer w kontekście zalogowanego użytkownika i firmy,
tak samo jak podczas odczytu. Wymagana jest zgoda `commerce.message`.
Backend wywołuje `POST /commerce/message/v1/send_message` z `conversationId`
i `messageText`; nie przyjmuje od klienta odbiorcy ani tokenów eBay.

Treść musi zawierać od 1 do 2000 znaków. Po potwierdzeniu przez eBay panel czyści
szkic, pokazuje sukces i ponownie pobiera rozmowę. Błąd zachowuje szkic.
Szkice są osobne dla każdej rozmowy i pozostają tylko w pamięci otwartego panelu.
Przycisk jest blokowany podczas wysyłania. Nie ma automatycznych ponowień wysyłki
do eBay ani gwarancji deduplikacji między kartami przeglądarki.
Po timeout lub niejednoznacznym błędzie sprawdź rozmowę w eBay przed ponowieniem.

## Uruchomienie produkcyjne

1. Wdróż razem backend i panel; migracja bazy nie jest potrzebna.
2. Sprawdź konfigurację serwera: `EBAY_ENVIRONMENT=production`, `EBAY_CLIENT_ID`,
   `EBAY_CLIENT_SECRET`, `EBAY_RUNAME`, `EBAY_TOKEN_ENCRYPTION_KEY` oraz działającą bazę aplikacji.
3. Jeśli konto ma już zgodę `commerce.message`, ponowne połączenie nie jest wymagane.
   W przeciwnym razie połącz je ponownie w Integracjach.
4. Otwórz Wiadomości → eBay, wybierz rozmowę, wpisz właściwą odpowiedź i kliknij
   „Wyślij odpowiedź”. Sprawdź potwierdzenie oraz obecność wiadomości w eBay.
5. HTTP 403 wymaga sprawdzenia dostępu aplikacji do Message API po stronie eBay.
   Wdrożenie kodu nie nadaje tych uprawnień.

Wiadomości nie są zapisywane w bazie, localStorage ani cache serwera. Odpowiedzi
API mają `Cache-Control: no-store`. Po odłączeniu konta kolejne odczyty są blokowane.
Publiczne demo nadal korzysta z przykładowych rozmów, oddzielnie od panelu.

## Testy

- `npm run test:ebay` — odczyt, odpowiedzi, walidacja, uprawnienia, odświeżanie starszych tokenów, błędy API.
- `npm run test:admin-api` — autoryzacja, firma, konto i brak publicznych zapisów.
- `npx playwright test --config playwright.ebay-messages.config.ts` — widok panelu
  z kontrolowanym API, paginacja, szkic AI, tłumaczenia, wysyłka poprawionej wersji,
  blokada wysyłki po błędzie tłumacza, rozdzielenie demo, bezpieczeństwo renderowania i mobile.
  Dla zainstalowanego Chrome można ustawić `PLAYWRIGHT_CHANNEL=chrome`.

Specyfikacja: https://developer.ebay.com/develop/api/spec/message_api.json
