# eBay Production — Marketplace Account Deletion

## Wdrożenie

1. Wdróż kod z endpointem `GET/POST /api/ebay/account-deletion`.
2. Wykonaj w Supabase nową migrację `20261220200000_ebay_account_deletion.sql`.
   Poprzednia migracja `20261220160000_hidden_offers_cleanup.sql` jej nie zastępuje.
   Nowy kod zapisuje indeks konta zgodny ze starym schematem, dlatego kod można
   wdrożyć przed migracją. Nie zapisuj formularza eBay, dopóki oba kroki nie są gotowe.
   Po migracji nie cofaj samego API do wersji sprzed tej zmiany: stare zapisy
   połączeń bez indeksu będą odrzucane.
3. Ustaw w serwerowym `runtime.env`:

   ```dotenv
   EBAY_ENVIRONMENT=production
   EBAY_CLIENT_ID=<Production App ID>
   EBAY_CLIENT_SECRET=<Production Cert ID>
   EBAY_DELETION_VERIFICATION_TOKEN=<własny losowy token>
   ```

   Compose ustawia `APP_ORIGIN=https://app.sellnexo.pl` dla API. Zachowaj istniejący
   `EBAY_TOKEN_ENCRYPTION_KEY` (lub używany dotąd klucz zastępczy Allegro).
   Musi dekodować się z Base64 do 32 bajtów. Nie zmieniaj klucza użytego do
   zapisanych połączeń. RuName będzie potrzebny do OAuth, nie do samego challenge.
   Cert ID i tokenów nie umieszczaj w Git ani w czacie.
4. Wygeneruj token w lokalnym PowerShell bez wyświetlania go w terminalu:

   ```powershell
   node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
   ```

   Wklej tę samą wartość do `EBAY_DELETION_VERIFICATION_TOKEN` na serwerze i pola
   Verification token w eBay. Zmiana pliku env wymaga odtworzenia kontenera API
   przez Compose; samo `docker restart` nie wczyta nowych zmiennych.

## Formularz eBay (po wdrożeniu i konfiguracji)

- Marketplace Account Deletion: wybrane.
- Exempted from Marketplace Account Deletion: wyłączone.
- Email: adres do odbierania alertów o niedostępności endpointu.
- Endpoint: `https://app.sellnexo.pl/api/ebay/account-deletion`
- Verification token: dokładnie wartość ustawiona na serwerze.
- Save, a następnie Send Test Notification. Potwierdź sukces w panelu eBay.

Nie używaj adresu localhost ani callbacku OAuth w polu endpointu.
Odpowiedź GET bez `challenge_code` to celowo HTTP 400. Poprawny challenge zwraca
HTTP 200 i `challengeResponse`; podpisane, przetworzone powiadomienie POST — 204.
Nieprawidłowy podpis daje 412, awaria pobrania klucza lub usuwania danych — 503.
Sam sukces challenge nie potwierdza jeszcze obsługi powiadomień POST.

## Zakres i weryfikacja

Endpoint sprawdza podpis zgodnie z oficjalnym SDK eBay, pobierając klucz wyłącznie
z API wybranego środowiska. Usuwa pasujące zaszyfrowane połączenia i powiązane
rekordy eBay; nie usuwa użytkownika Sellnexo ani innych integracji. Transakcja
zapisuje minimalny skrót identyfikatora, aby opóźnione operacje OAuth nie odtworzyły
zamkniętego konta. Starsze profile bez indeksu wymagają odczytu zaszyfrowanych
rekordów; przy większej liczbie kont należy przenieść identyfikację do indeksu.

Obecna integracja nie zapisuje rzeczywistych rozmów eBay. Dodając ich synchronizację,
trzeba rozszerzyć usuwanie o nowe tabele i testy. Ta zmiana odblokowuje konfigurację
powiadomień, nie uruchamia jeszcze wysyłania wiadomości do klientów.

Kontrole lokalne: `npm run test:ebay`, `npm run test:audit`, `npm run check`.
Nie zastępują testu produkcyjnego z panelu eBay.

Źródła:
- https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion
- https://github.com/eBay/event-notification-nodejs-sdk
