# Weryfikacja zdjęć w zadaniach Allegro

## Przyczyna

Allegro zamienia adresy zdjęć ze sklepu na adresy własnego CDN. Porównanie
oryginalnego adresu z CDN powodowało `provider_result_unknown`, również wtedy,
gdy tekst opisu był już zgodny. Sama liczba zdjęć nie dowodzi ich zgodności.

## Zmiana

- Przed wysłaniem oferty worker przesyła zewnętrzne zdjęcia przez
  `POST https://upload.allegro.pl/sale/images`.
- Każde potwierdzone mapowanie zapisuje w checkpoint zadania. Galeria,
  elementy IMAGE opisu i zdjęcia produktu używają tych samych mapowań.
- Wznowienie korzysta z zapisanych adresów; nie powtarza ukończonych uploadów.
  Przerwanie uploadu może spowodować ponowne przesłanie tego zasobu, ale nie oferty.
- Kontrola wersji oferty odbywa się po przygotowaniu zdjęć, przed PATCH.
- Po oznaczeniu `sent` zadanie nie ponawia POST/PATCH oferty. Nadal sprawdza
  zawartość, liczbę i kolejność zdjęć, opis oraz wymagany status publikacji.

## Starsze zadania „Wymaga rozstrzygnięcia”

Po wdrożeniu kodu, w tym nowej wersji workera, użyj **Sprawdź wynik**.
Worker może przesłać zdjęcia źródłowe do usługi obrazów, żeby ustalić ich adresy
CDN, i odczytać istniejącą ofertę. Nie aktualizuje ponownie oferty.
Sukces jest potwierdzany wyłącznie po zgodności wymaganych pól.
Jeżeli zdjęcie źródłowe zmieniło się, jest niedostępne lub Allegro zwróci
inny adres, zadanie może pozostać nierozstrzygnięte. Nie wymuszamy sukcesu.

Ta poprawka nie wymaga nowej migracji SQL. Testy lokalne z symulowanym API
nie zastępują sprawdzenia konkretnego zadania po wdrożeniu.

## Kontrole

- `npm run test:audit`: mapowanie galerii i opisu, starsze zadania, częściowy
  upload, zmiana wersji oferty, brak ponownego PATCH, odrzucanie innej galerii.
- `npm run test:jobs`: prawdziwy PostgreSQL, trwały checkpoint uploadu,
  wznowienie asynchronicznego zadania bez kolejnego uploadu/PATCH.
- Testy `tests/allegro-oauth.test.ts`: dedykowany host uploadu, przypisanie
  sprzedawcy i brak przekierowań.

Dokumentacja API: https://developer.allegro.pl/documentation/#operation/uploadOfferImageUsingPOST
