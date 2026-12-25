# Obsługa zamówień w SellNexo

Zakładki Faktury, Zwroty, Klienci i Statusy zamówień korzystają z zamówień zapisanych w SellNexo. Wybór zamówienia identyfikuje kanał, sklep lub konto Allegro oraz identyfikator zamówienia. Kliknięcie numeru otwiera kartę na liście zamówień.

## Praca w panelu

- W Fakturach wybierz zamówienie, sprawdź kwoty, pozycje, VAT i dane stron. Seria i rok tworzą osobny licznik. Po zapisie kliknij numer, aby wyświetlić wydruk lub zapisać go jako PDF przez przeglądarkę. Korekty zmniejszające są powiązane z dokumentem źródłowym. Znacznik płatności służy wyłącznie do ewidencji.
- W Zwrotach wybierz produkt i liczbę sztuk, powód, kwotę oraz opcjonalny numer przesyłki. Odrzucenie zwalnia sztuki i kwotę dla kolejnego zgłoszenia. Zgłoszenie zamknięte albo odrzucone można już tylko przeglądać. Potwierdzaj rozliczenie dopiero po faktycznym zwrocie pieniędzy.
- W Klientach wspólny adres e-mail łączy historię z różnych sklepów. Zamówienia bez adresu e-mail pozostają osobne. Zmiana adresu w kartotece zmienia powiązanie z historią. Wartości zamówień są sumowane oddzielnie dla każdej waluty.
- W Statusach utwórz etap i przypisz do niego do 100 zamówień naraz. Wybierz „Usuń przypisanie”, aby odłączyć etap. Lista zamówień pokazuje etykietę SellNexo obok statusu źródłowego. Nazwa dla klienta jest zapisaną konfiguracją. Panel nie publikuje jej automatycznie.

## Reguły, wydruki i ustawienia

W zakładce Automatyczne akcje właściciel lub administrator ustawia kolejność reguł. Wszystkie wpisane warunki muszą pasować. Zmiana statusu SellNexo uruchamia reguły tylko przy rzeczywistej zmianie. Każda reguła sprawdza status z początku zdarzenia. Zmiana statusu przez regułę nie uruchamia kolejnej serii zdarzeń. Opcja zatrzymania kończy ocenę pozostałych reguł. Historia pokazuje 200 ostatnich wykonań.

Zdarzenie nowego zamówienia dotyczy zamówień utworzonych po aktywacji reguły, z datą przekazaną przez sklep lub Allegro. Najpierw stosowany jest domyślny status. Ponowny import tego samego zamówienia nie powtarza akcji. Import i automatyzacja są osobnymi operacjami. Błąd automatyzacji jest logowany przez serwer i nie cofa zapisanego zamówienia. Podgląd w przycisku „Testuj” pozwala wybrać do 100 pasujących zamówień i ręcznie uruchomić jedną aktywną regułę również dla starszych danych.

Wydruki i eksporty przyjmują zaznaczenie z listy zamówień. Generowanie obejmuje tylko zaznaczone zamówienia zgodne z bieżącymi filtrami. Domyślne szablony można kopiować i edytować. Karty i tabele drukuje przeglądarka, która pozwala również zapisać PDF. Lista kompletacyjna sumuje pozycje według SKU i nazwy. Plik CSV zawiera nagłówki i wartości w kolejności wybranych kolumn. Dane klientów w eksporcie wymagają takiej samej ochrony jak dane w panelu.

Ustawienia obejmują liczbę zamówień na stronie, skaner, status początkowy, nagłówek i stopkę wydruków oraz separator CSV. Skaner działa jak klawiatura z klawiszem Enter. Wymaga ustawienia kursora w polu skanera na liście zamówień. Przy niejednoznacznym numerze nie otwiera żadnej karty.

Konfiguracja, historia i statusy korzystają z jednego wersjonowanego rekordu organizacji, aby status, tag i historia mogły zostać zapisane razem.

## Granice integracji

Dokumenty są rejestrem wewnętrznym. Pozycje są edytowalnym tekstem, kwota brutto pochodzi z zamówienia, a VAT jest zapisywany jako łączna kwota podana w formularzu. Moduł nie wylicza podatku według stawek pozycji i nie wysyła dokumentów do KSeF ani Fakturowni. Rejestracja zgłoszenia nie wykonuje przelewu, nie zmienia zapasów i nie aktualizuje marketplace.

## Zapis i testowanie

API `/v1/admin/order-office?view=…` przechowuje każdą zakładkę oddzielnie w ramach organizacji. Lista zamówień używa widoku `labels`. Właściciel i administrator mogą zapisywać dane. Konflikt wersji zwraca HTTP 409. Przed ponowną próbą odśwież widok i sprawdź stan dokumentu. Wersja demonstracyjna wykorzystuje lokalne dane przeglądarki.

```sh
node --experimental-strip-types --test tests/order-office.test.ts
npx playwright test tests/order-office.spec.ts
```
