# Integracja Subiekt GT → Sellnexo

Wersja docelowa: InsERT GT 1.89 SP1 HF1. Zaimplementowano import kartotek towarów, cen brutto PLN i fizycznych stanów wybranego magazynu. Zgodność z konkretną instalacją wymaga lokalnej próby.

## Uruchomienie

1. Wdróż migrację `supabase/migrations/20261211180000_subiekt_provider.sql`, następnie backend i frontend.
2. W Integracjach wybierz Subiekt GT i utwórz połączenie. Zapisz jednorazowy token.
3. Pobierz `/connectors/subiekt-gt.zip`, rozpakuj go na komputerze z Windows i wykonaj dołączoną instrukcję `README.txt`.
4. Administrator SQL nadaje kontu Windows dostęp SELECT do tabel opisanych w instrukcji. Skrypt używa uwierzytelnienia Windows. Token jest zapisany lokalnie z szyfrowaniem DPAPI.
5. Wykonaj podgląd `-Preview`, porównaj dane z Subiektem i dopiero potem uruchom wysyłkę. Harmonogram opisano w instrukcji.

Integracja pojawia się na liście połączeń. Jej szczegóły pokazują czas i wielkość ostatniej odebranej partii. Token jest wyświetlany tylko po utworzeniu; usunięcie integracji unieważnia go.

## Zakres i ograniczenia

Konektor odczytuje SQL lokalnie i przesyła partie do Sellnexo przez HTTPS. W tym wariancie licencja Sfera nie jest wykorzystywana. Nie ma zapisu do Subiekta. Nie trzeba wystawiać serwera SQL do Internetu.

Obsługiwane są kartoteki rodzaju 1, symbole, nazwy, ceny brutto w PLN oraz fizyczne stany jednego magazynu. Rezerwacje nie są odejmowane. Usługi, komplety, zdjęcia oraz dokumenty nie są importowane. Zablokowany towar ma status nieaktywny w Sellnexo. Usunięcia kartotek nie są propagowane automatycznie; najpierw zablokuj kartotekę i wykonaj import. Osobna integracja jest wymagana dla każdego podmiotu i magazynu.

Stały klucz integracja + ID towaru pozwala ponawiać wysyłkę bez duplikatów. Nie scala się produktów po SKU. Partie mogą zapisać się częściowo przy awarii bazy; ponowienie pełnego przebiegu uzupełnia dane. Konektor ponawia każdą partię maksymalnie trzy razy i blokuje nakładające się uruchomienia z tą samą konfiguracją.

## Weryfikacja

Testy kontraktu oraz endpointu obejmują autoryzację, walidację pełnej partii przed zapisem, powtórzenie importu i zerowy stan. Skrypt sprawdzono parserem PowerShell. Nie wykonywano odczytu bazy użytkownika ani wdrożenia produkcyjnego.

Przed uruchomieniem wymagane jest porównanie lokalnego podglądu z magazynem i cennikiem w wersji 1.89 SP1 HF1. Struktura zapytania jest zamknięta; nie przyjmuje dowolnego SQL z konfiguracji.
