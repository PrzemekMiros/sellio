# Pobieranie wiadomości eBay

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
przeczytanej. Wysyłanie i zmiana statusów pozostają poza tym etapem.

Wiadomości nie są zapisywane w bazie, localStorage ani cache serwera. Odpowiedzi
API mają `Cache-Control: no-store`. Po odłączeniu konta kolejne odczyty są blokowane.
Publiczne demo nadal korzysta z przykładowych rozmów, oddzielnie od panelu.

## Testy

- `npm run test:ebay` — odczyt, uprawnienia, odświeżanie starszych tokenów, błędy API.
- `npm run test:admin-api` — autoryzacja, firma, konto i brak publicznych zapisów.
- `npx playwright test --config playwright.ebay-messages.config.ts` — widok panelu
  z kontrolowanym API, paginacja, komunikaty, bezpieczeństwo renderowania i mobile.

Specyfikacja: https://developer.ebay.com/develop/api/spec/message_api.json
