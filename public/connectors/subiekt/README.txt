SELLNEXO / SUBIEKT GT — IMPORT PRODUKTOW, CEN I STANOW
Wersja docelowa: InsERT GT 1.89 SP1 HF1. Wymaga proby na lokalnej bazie.

1. Administrator Sellnexo wdraza migracje 20261211180000_subiekt_provider.sql
   oraz nowy kod aplikacji. W Integracjach wybierz Subiekt GT, wpisz nazwe
   podmiotu i magazynu, zapisz ID i jednorazowo pokazany token.
2. Na komputerze Windows z dostepem do bazy Subiekta zapisz Sync-Subiekt.ps1
   w prywatnym katalogu. Administrator SQL nadaje kontu Windows uprawnienie
   SELECT do tw__Towar, tw_Cena, tw_Stan i sl_Magazyn. Konektor uzywa
   uwierzytelnienia Windows. Nie wymaga otwierania portu SQL do Internetu.
3. Uruchom Windows PowerShell 5.1 w tym katalogu:
   powershell.exe -NoProfile -File .\Sync-Subiekt.ps1 -Configure
   Podaj serwer SQL, nazwe bazy, ID magazynu i numer poziomu cen brutto PLN.
   Numery potwierdz z administratorem Subiekta. Nie wybieraj cennika walutowego.
   Token zapisuje sie zaszyfrowany przez Windows DPAPI. Konfiguracje odczyta
   tylko ten sam uzytkownik na tym samym komputerze. Nie udostepniaj pliku.
4. Podglad bez wysylania:
   powershell.exe -NoProfile -File .\Sync-Subiekt.ps1 -Preview
   Porownaj nazwy, symbole, ceny brutto i fizyczne stany z Subiektem.
   Po potwierdzeniu uruchom bez -Preview, aby wyslac dane do Sellnexo.
   Jesli polityka Windows blokuje skrypt, administrator powinien go
   zweryfikowac i podpisac zgodnie z polityka firmy.
5. Harmonogram zadan Windows: to samo konto Windows, co przy konfiguracji,
   uruchomienie np. co 5 minut; program powershell.exe; argumenty:
   -NoProfile -File "C:\Sellnexo\Sync-Subiekt.ps1"
   Wybierz ustawienie nieuruchamiania kolejnej instancji aktywnego zadania.

ZAKRES
Odczyt kartotek rodzaju 1 (towary), symbolu/SKU, nazwy, ceny brutto i stanu
fizycznego jednego magazynu. Stan nie jest pomniejszany o rezerwacje.
Towar zablokowany jest wysylany jako nieaktywny. Brak rekordu stanu to zero.
Brak ceny przerywa import. Uslugi, komplety, zdjecia i dokumenty nie sa
przenoszone. Towar usuniety z bazy nie jest automatycznie usuwany z Sellnexo;
przed usunieciem zablokuj go i zsynchronizuj. Uzywaj osobnej integracji
dla kazdego podmiotu/magazynu. Nie zmieniaj bazy ani magazynu istniejacej
integracji — utworz nowa, aby uniknac zmieszania identyfikatorow.

Konektor odczytuje SQL lokalnie, bez zapisu do Subiekta. Licencja Sfera
nie jest wykorzystywana w tym jednokierunkowym wariancie. Zapis dokumentow
przez Sfere nie jest czescia tego konektora.

Ponowienie partii aktualizuje te same ID towarow. W przypadku przerwania
czesc partii moze byc juz zapisana; uruchom ponownie pelny przebieg.
Usuniecie integracji w Sellnexo uniewaznia token. Nowy token uzyskasz
tworzac nowa integracje. SQL i tokeny nie sa wypisywane w dzienniku.
