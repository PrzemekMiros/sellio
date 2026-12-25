SELLNEXO / SUBIEKT GT - IMPORT TOWAROW, CEN I STANOW
Wersja docelowa: InsERT GT 1.89 SP1 HF1. Wymaga proby na lokalnej bazie.

1. Administrator Sellnexo wdraza migracje 20261211180000_subiekt_provider.sql
   oraz aktualny panel i backend. W Integracjach wybierz Subiekt GT i utworz
   polaczenie. Zapisz pokazany jednorazowo ID oraz token.
2. Na komputerze Windows z dostepem do bazy Subiekta rozpakuj ten zestaw do
   prywatnego katalogu. Administrator SQL nadaje kontu Windows uprawnienie
   SELECT do tabel tw__Towar, tw_Cena, tw_Stan i sl_Magazyn. Konektor uzywa
   uwierzytelnienia Windows. Nie wymaga otwierania portu SQL do Internetu.
3. Uruchom Windows PowerShell 5.1 w tym katalogu:
   powershell.exe -NoProfile -File .\Sync-Subiekt.ps1 -Configure
   Podaj serwer SQL, nazwe bazy, ID magazynu, numer poziomu cen brutto PLN,
   ID integracji Sellnexo i token. Numery magazynu i cennika potwierdz z
   administratorem Subiekta. Nie wybieraj cennika walutowego.
   Token jest przechowywany lokalnie jako SecureString chroniony przez DPAPI.
   Konfiguracje odczyta tylko ten sam uzytkownik Windows na tym samym komputerze.
4. Podglad bez wysylania:
   powershell.exe -NoProfile -File .\Sync-Subiekt.ps1 -Preview
   Porownaj nazwy, symbole, ceny brutto i fizyczne stany z Subiektem.
   Po potwierdzeniu uruchom bez -Preview, aby wyslac dane do Sellnexo.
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
dla kazdego podmiotu i magazynu. Nie zmieniaj magazynu istniejacej integracji.

Konektor odczytuje SQL lokalnie i wysyla partie przez HTTPS. Nie zapisuje
dokumentow ani zmian do Subiekta. Licencja Sfera nie jest wykorzystywana.
Ponowienie partii aktualizuje te same ID towarow. Po przerwaniu uruchom ponownie
pelny przebieg. Usuniecie integracji w Sellnexo uniewaznia token.
