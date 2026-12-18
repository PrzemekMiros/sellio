# Połączenie Sellio z Allegro (produkcja)

Centrum wiadomości wymaga również zakresu `allegro:api:messaging` w aplikacji Allegro. Po wdrożeniu modułu połącz konto ponownie, aby nadać to uprawnienie; samo odświeżenie tokena nie rozszerza zgody. Rozmowy i odpowiedzi są dostępne w `/admin/allegro/wiadomosci`. Publiczne demo nie pobiera rzeczywistej korespondencji.

Konto sprzedawcy i aplikacja API to osobne elementy. Właściciel Sellio rejestruje jedną aplikację na https://apps.developer.allegro.pl/. Sprzedawcy korzystają potem z przycisku „Połącz konto Allegro”; nie podają kluczy aplikacji w panelu Sellio.

## Konfiguracja aplikacji przez właściciela Sellio

1. Zarejestruj aplikację webową Sellio korzystającą z Authorization Code flow.
2. Ustaw dokładny Redirect URI: `https://sellnexo.pl/api/allegro/callback` (bez końcowego ukośnika).
3. Włącz zakresy `allegro:api:profile:read`, `allegro:api:sale:offers:read`, `allegro:api:sale:offers:write`, `allegro:api:sale:settings:read` oraz `allegro:api:orders:read`. Starsze połączenia bez tych uprawnień wymagają ponownej autoryzacji. Po błędzie `invalid_scope` sprawdź wszystkie zakresy w aplikacji, której Client ID jest ustawiony na serwerze.
4. W Netlify → allsellio → Environment variables dodaj `ALLEGRO_CLIENT_ID` i `ALLEGRO_CLIENT_SECRET`. Ustaw kontekst Production i oznacz sekret jako secret. Jeśli plan pozwala, ogranicz zakres do Functions; w planie bez wyboru zakresów pozostaw domyślne zakresy dla sekretów. Nie wklejaj sekretu do czatu ani plików repozytorium.
5. `ALLEGRO_TOKEN_ENCRYPTION_KEY` musi zawierać 32 losowe bajty w Base64. Sprawdź, czy został już skonfigurowany, zanim wygenerujesz nowy. Nie zastępuj istniejącego klucza: służy do odszyfrowania zapisanych połączeń.
6. Wdróż ponownie funkcje Netlify, aby dostały nowe zmienne środowiskowe.
7. Zaloguj się do Sellio, otwórz Integracje → Połączenie z Allegro, kliknij „Połącz konto Allegro” i zaakceptuj zgodę na stronie Allegro.
8. Po powrocie sprawdź login konta oraz przycisk „Sprawdź połączenie”. Odśwież stronę, aby potwierdzić trwałość połączenia.

## Działanie i zakres

### Wymagany User-Agent

Przed połączeniem konta uzupełnij `PUBLIC_ALLEGRO_CONTACT_EMAIL` prawdziwym adresem kontaktowym właściciela i opublikuj stronę `https://sellnexo.pl/integracja-allegro/`. Zawiera ona opis funkcji, uprawnień, bezpieczeństwa i scenariusz weryfikacji; bez kontaktu wyświetla informację o nieukończonej dokumentacji.

Skopiuj identyfikator wygenerowany w panelu Allegro do serwerowej zmiennej `ALLEGRO_USER_AGENT` (Production, dostępnej dla Functions). Nie dopisuj prefiksu `User-Agent:` ani samodzielnie nie zmieniaj adresu dokumentacji. Wcześniej zapisano identyfikator `AlSellio/1.0 (+https://github.com/PrzemekMiros/sellio/blob/main/README.md)` — jego aktualność trzeba potwierdzić w panelu Allegro. README i strona publiczna muszą opisywać bieżącą integrację. Następnie wdróż funkcje ponownie. Brak poprawnego nagłówka blokuje rozpoczęcie OAuth. Nagłówek trafia do zapytań REST API o profil, oferty, ustawienia i zamówienia.

Wymagania Allegro: https://developer.allegro.pl/tutorials/informacje-podstawowe-b21569boAI1#user-agent

- Połączenie jest przypisane do użytkownika Sellnexo i może być współdzielone z jego zespołem. Ponowną autoryzację i odłączenie wykonuje wyłącznie właściciel połączenia; uprawnienia są sprawdzane na serwerze. Ponowna autoryzacja zastępuje konto dopiero po udanym zapisie.
- Tokeny i dane przepływu są szyfrowane AES-256-GCM, z identyfikatorem użytkownika jako AAD, przed zapisem w Supabase `app_records`, namespace `sellio-allegro`. Tokeny Allegro nie trafiają do klienta ani localStorage. Konfiguracja wymaga serwerowego `SUPABASE_SECRET_KEY` lub `SUPABASE_SERVICE_ROLE_KEY` oraz migracji magazynu `app_records`; role przeglądarkowe nie mają dostępu do tej tabeli.
- Zamówienia i kursory mają klucze `order:<owner>:<seller>:<order>` oraz `sync:<owner>:<seller>` (segmenty kodowane przez `encodeURIComponent`). Odczyt korzysta wyłącznie z identyfikatora sprzedawcy zapisanego w autoryzowanym połączeniu, nigdy z parametru żądania. Import przypina identyfikator sprzedawcy do pobieranego tokena, również po HTTP 401; zmiana konta przerywa operację.
- Publikacja korzysta z `POST /sale/product-offers`. Przed wysłaniem Sellio zapisuje blokadę publikacji przypisaną do użytkownika, magazynu i produktu. Przy niepewnym wyniku połączenia nie ponawia automatycznie żądania, ponieważ ponowny POST mógłby utworzyć duplikat.
- OAuth stosuje PKCE S256, losowy state, jednorazowe wykorzystanie state oraz cookie Secure/HttpOnly/SameSite=Lax. Sesja łączenia jest ważna 10 minut.
- Wymiana kodu z PKCE wysyła `client_id` i `code_verifier` w formularzu, bez nagłówka Basic, zgodnie z aktualnym poradnikiem Allegro. Odświeżanie tokenów nadal używa Basic z Client ID i Client Secret.
- Błędy powrotu OAuth pokazują bezpieczny kod przyczyny i losowy identyfikator diagnostyczny. Log funkcji `allegro-callback` zawiera tylko te wartości i status HTTP; nie zapisuje kodów autoryzacji, tokenów, cookies, treści błędów dostawcy ani danych konta.
- Odnowienie dostępu następuje przy sprawdzaniu połączenia oraz przez zadanie Netlify `allegro-maintenance` co 6 godzin. Cofnięta zgoda wymaga ponownej autoryzacji. Nie obiecujemy bezterminowego dostępu po zmianie hasła czy cofnięciu zgody w Allegro.
- Warunkowe zapisy ETag chronią przed równoczesnym odświeżaniem tokenów i przywróceniem połączenia po jego odłączeniu.
- Odłączenie usuwa dane dostępowe z Sellio. Zgodę po stronie Allegro użytkownik może dodatkowo cofnąć w „Powiązanych aplikacjach”.
- Działają odczyt ofert i ustawień, publikowanie szkiców, operacje na ofertach oraz import zamówień. Samo połączenie nie uruchamia publikacji ani automatycznej synchronizacji cen i stanów. Demo lokalne blokuje prawdziwe usługi zewnętrzne.

## Starsza historia zamówień

Rekordy `order:<owner>:<order>` i `sync:<owner>` mogą zawierać dane kilku sprzedawców. Sam `allegroAccountId` w ostatnim kursorze nie potwierdza właściciela każdego zamówienia. Dlatego nie kopiujemy automatycznie starej historii do aktualnego sprzedawcy i nie usuwamy jej podczas aktualizacji.

Po wdrożeniu uruchom import zamówień dla właściwego konta. Bieżący importer pobiera do 100 ostatnich zamówień i do 100 zdarzeń w jednym wywołaniu; nie jest to pełna migracja historyczna. Starsze rekordy wymagają osobnego, kontrolowanego odzyskania z potwierdzeniem właściciela przez API Allegro. Po przełączeniu sprzedawcy widoczna jest tylko jego nowa, rozdzielona historia; powrót do wcześniejszego sprzedawcy przywraca jego rozdzielone rekordy.

## Wdrożenie i testy

`npm run test:allegro`, `npm run test:admin-api`, `npm run test:auth`, `npm run check`, `npm run build`.

Netlify maskuje sekrety dla buildów lokalnych. Buduj na Netlify albo dostarcz poprawne publiczne ustawienia Supabase lokalnie przed `npm run build` i użyj `netlify deploy --no-build`. Przed publikacją potwierdź, że bundle nie zawiera zamaskowanych wartości. Sekrety Allegro są potrzebne wyłącznie funkcjom.

Dokumentacja Allegro: https://developer.allegro.pl/tutorials/uwierzytelnianie-i-autoryzacja-zlq9e75GdIR
