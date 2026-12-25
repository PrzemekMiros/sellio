# Dwukierunkowa synchronizacja stanów Subiekt GT ↔ Sellnexo

Wersja docelowa: InsERT GT 1.89 SP1 HF1. Konektor importuje kartoteki, ceny brutto PLN i fizyczne stany wybranego magazynu do centralnego zapasu SellNexo. Opcjonalny zapis zwrotny tworzy dokumenty PW/RW przez licencjonowaną Sferę. Bezpośrednie zapisy do tabel Subiekta nie są wykonywane.

## Uruchomienie

1. Wdróż migracje `20261211180000_subiekt_provider.sql` i `20261225220000_subiekt_inventory_sync.sql`, następnie backend i frontend.
2. W Integracjach wybierz Subiekt GT i utwórz połączenie. Zapisz jednorazowy token.
3. Pobierz `/connectors/subiekt-gt.zip`, rozpakuj go na komputerze z Windows i wykonaj dołączoną instrukcję `README.txt`.
4. Konto Windows konektora otrzymuje SELECT do tabel opisanych w instrukcji. Sfera wymaga dodatkowo lokalnej rejestracji, SQL loginu i operatora Subiekta. Hasła są chronione DPAPI.
5. Pierwszy normalny import wykonaj z PW/RW wyłączonymi; zasieje on centralny `on_hand` z Subiekta bez tworzenia dokumentów. Sprawdź centralne stany w szczegółach integracji i skoryguj je w SellNexo, jeśli trzeba.
6. Uruchom `-Preview` i porównaj proponowane zmiany centralnego stanu oraz konflikty. Podgląd nie zmienia zapasu. Zapis zwrotny pozostaje wyłączony, dopóki nie włączysz przełącznika w SellNexo i lokalnej blokady w `-Configure`.
7. Po włączeniu obu blokad uruchom ponownie `-Preview`. Sprawdź dokładne cele PW/RW i wpisz `APPLY`. Pierwszy zwykły przebieg zapisze tylko zatwierdzony plan i ponownie odczyta stany Subiekta. Kolejne automatyczne PW/RW pozostanie aktywne dopiero po potwierdzeniu tego pierwszego dokumentu.

Integracja pojawia się na liście połączeń. Jej szczegóły pokazują centralny `on_hand`, dostępny stan, ostatnią synchronizację oraz konflikty. Rozbieżność po zmianach w obu systemach jest wstrzymywana do ręcznego wyboru wartości. Token jest wyświetlany tylko po utworzeniu; usunięcie integracji unieważnia go.

## Zakres i ograniczenia

Konektor odczytuje SQL lokalnie i przesyła partie przez HTTPS. Gdy zapis zwrotny jest włączony w obu miejscach, PW/RW są tworzone przez Sfera COM. Nie trzeba wystawiać serwera SQL do Internetu.

Obsługiwane są kartoteki rodzaju 1, symbole, nazwy, ceny brutto w PLN oraz fizyczne stany jednego magazynu. Centralne `on_hand` jest synchronizowane z fizycznym stanem Subiekta; `reserved` i próg bezpieczeństwa pozostają informacją SellNexo. Zamówienia nie rezerwują jeszcze zapasu przez ten przepływ. Obsługiwane są wyłącznie całkowite sztuki. Usługi, komplety, zdjęcia i dokumenty nie są importowane. Zablokowany towar ma status nieaktywny w SellNexo. Usunięcia kartotek nie są propagowane automatycznie; najpierw zablokuj kartotekę i wykonaj import. Osobna integracja jest wymagana dla każdego podmiotu i magazynu.

Stan centralny jest mapowany po integracji Subiekta i `tw_Id`, nie po SKU. Dla PW/RW konektor odczytuje aktualny stan przed zapisem i sprawdza wartość po `Zapisz`; ponowienie celu absolutnego nie tworzy kolejnej korekty, jeśli Subiekt już osiągnął cel. Niepotwierdzony lub równoczesny zapis jest wstrzymany. Partie katalogu ponawia się do trzech razy; blokada lokalna chroni przed nakładającymi się uruchomieniami.

## Weryfikacja

Testy obejmują kontrakt konektora, centralny stan, bezpieczne absolutne cele PW/RW, konflikty, ręczne rozstrzygnięcie i niezmienność podglądu. Skrypt sprawdzono parserem Windows PowerShell 5.1. Nie uruchomiono go z licencjonowaną instalacją Sfera w tym środowisku.

InsERT udostępnia dokumentację programową w Subiekcie: `Pomoc → InfoSfera → F1`. Publiczne materiały opisują Sferę jako bibliotekę obiektów; szczegóły PW/RW są zależne od instalacji. Przed włączeniem PW/RW wymagane jest sprawdzenie `-Preview`, autoryzacji Sfery i pierwszych dokumentów na lokalnej kopii bazy. PW/RW wpływają na wycenę Subiekta zgodnie z jego regułami. Struktura zapytań SQL jest zamknięta; konektor nie przyjmuje dowolnego SQL z konfiguracji i nie zapisuje w tabelach Subiekta.
