# Pełna skrzynka wiadomości Allegro

Produkcyjny panel automatycznie pobiera wszystkie strony listy rozmów, a po wyborze
rozmowy — wszystkie strony jej historii. Allegro public.v1 udostępnia maksymalnie
20 pozycji na zapytanie; panel pobiera kolejne porcje do końca listy.
Nie pobiera historii innych rozmów, dopóki użytkownik ich nie otworzy.

Lista rozmów, wyszukiwanie, filtry i licznik nieprzeczytanych obejmują całą pobraną
skrzynkę Allegro. Ręczne przełączanie stron i „Wczytaj starsze wiadomości” nie są
potrzebne w produkcyjnym Allegro. eBay zachowuje swoją paginację po 25 pozycji.

Podczas odczytu panel pokazuje liczbę pobranych pozycji. Duża skrzynka wymaga większej
liczby zapytań i może ładować się dłużej. Opuszczenie widoku przerywa pobieranie.
Powtarzające się identyfikatory są usuwane z wyniku; stale powtarzana strona przerywa
odczyt z błędem. Błąd dowolnej strony nie jest przedstawiany jako kompletna lista.
Nieudane odświeżenie nie kasuje szkiców ani wcześniej odczytanej historii.

Testy: `node --experimental-strip-types --test tests/allegro-message-pages.test.ts`
oraz `npx playwright test --config playwright.allegro-messages.config.ts`.
Test przeglądarkowy obejmuje 65 rozmów, historię 65 wiadomości, wyszukiwanie poza
pierwszą porcją, błędy dalszych stron, zachowanie szkicu i regresję eBay.

Dokumentacja API: https://developer.allegro.pl/tutorials/jak-zarzadzac-centrum-wiadomosci-XxWm2K890Fk
