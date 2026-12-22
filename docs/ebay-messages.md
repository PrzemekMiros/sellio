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
w dotychczasowym edytorze odpowiedzi. Przycisk „Nowa” rozpoczyna rozmowę ze wskazanym
użytkownikiem eBay. Do wiadomości można dołączyć maksymalnie 5 zdjęć JPG/PNG,
każde do 2 MB. Zmiana statusów nie występuje w obecnym demo ani panelu.

## Wspólny interfejs i AI

Niepełny podgląd `latestMessage` nie blokuje listy rozmów: panel pokazuje
ostrzeżenie i pozwala pobrać pełną rozmowę. Wiadomości zawierające tylko
załącznik HTTPS są wyświetlane bez tekstu. Brak identyfikatora lub nieprawidłowa
treść pełnej wiadomości nadal zgłasza błąd, ale pozostawia listę rozmów dostępną.
Błąd dostępu do konta czyści dane tak jak wcześniej. Walidacja pełnych wiadomości
jest oddzielona od obsługi podglądów; niepełne dane nie są traktowane jako dowód
przeczytania wiadomości ani wysłania odpowiedzi.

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

| Funkcja widoczna w demo | Panel produkcyjny eBay |
| --- | --- |
| Historia, starsze wiadomości, załączniki do odczytu | Dane z konta eBay |
| Lista, wyszukiwanie, filtry wszystkich/nieprzeczytanych/szkiców, nawigacja | Dostępne; filtry dotyczą wczytanej strony |
| Tłumaczenie wiadomości i przełączanie oryginału | Skonfigurowane AI |
| Automatyczny lub ręczny język: angielski, niemiecki, francuski, włoski, polski, bez tłumaczenia | Dostępne |
| Edycja, zwijanie i rozwijanie podglądu odpowiedzi | Dostępne |
| „Wstaw odpowiedź” — wybór gotowego tekstu | Dostępne; tekst można poprawić przed wysłaniem |
| „Przygotuj szkic AI” | Skonfigurowane AI; bez automatycznej wysyłki |
| Wysyłka przyciskiem / Ctrl+Enter | Rzeczywista wysyłka do eBay |
| „Nowa” — login odbiorcy i wiadomość | Rzeczywista nowa rozmowa w eBay |
| Szkice i poprawki tłumaczeń przy zmianie rozmowy | Zachowane do opuszczenia panelu |

## Wysyłanie odpowiedzi

`POST /v1/admin/ebay/messages` przyjmuje JSON `{ "conversationId": "…", "text": "…" }`.
Nowa rozmowa przyjmuje `{ "recipient": "login_lub_id_użytkownika", "text": "…" }`.
Należy podać dokładnie jedno z pól `conversationId` i `recipient`.
Konto jest rozstrzygane przez serwer w kontekście zalogowanego użytkownika i firmy,
tak samo jak podczas odczytu. Wymagana jest zgoda `commerce.message`.
Backend wywołuje `POST /commerce/message/v1/send_message` z `conversationId`
i `messageText`, a dla nowej rozmowy z `otherPartyUsername` i `messageText`.
Tokeny eBay i wybór konta nadawcy pozostają wyłącznie po stronie serwera.

Wiadomość ze zdjęciami przyjmuje `multipart/form-data`: te same pola tekstowe
oraz powtarzane pole `files`. Serwer sprawdza rozszerzenie i sygnaturę pliku,
a brakujący lub alternatywny typ MIME JPG normalizuje do `image/jpeg`.
Zdjęcia są najpierw przesyłane do Media API przez pole `image`, pod adresem
`https://apim.ebay.com/commerce/media/v1_beta/image/create_image_from_file`
(sandbox: `apim.sandbox.ebay.com`). Wymagana jest zgoda `sell.inventory`.
Potwierdzone adresy zdjęć są następnie przekazywane w `messageMedia`.
Błąd przesłania któregokolwiek zdjęcia zatrzymuje wysyłkę całej wiadomości.
Błędy autoryzacji, limitu zapytań i niedostępności usługi mają osobne komunikaty.

Opis formatu uploadu: [eBay — Managing images](https://developer.ebay.com/api-docs/sell/static/inventory/managing-image-media.html).

Po potwierdzeniu nowej wiadomości panel odświeża listę i otwiera rozmowę dopasowaną
do identyfikatora wysłanej wiadomości. Jeśli eBay nie pokazuje jej jeszcze na liście,
panel potwierdza wysłanie i prosi o odświeżenie listy. Nie ponawia wysyłki.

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
