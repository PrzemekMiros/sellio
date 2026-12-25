# Polkurier w Sellnexo

## Konfiguracja

1. W Polkurierze otwórz **Ustawienia → Token API**. Potrzebne są ID konta i token API. Dostęp do osobnego środowiska testowego przyznaje Polkurier na wniosek (api@polkurier.pl).
2. W Sellnexo jako administrator lub właściciel firmy wybierz **Integracje → Dodaj integrację → Polkurier**. Wybierz środowisko i kliknij **Sprawdź i połącz**. Konto jest zapisywane po pomyślnym `test_auth_api`. Zmiana konta zastępuje bieżącą konfigurację firmy.
3. Otwórz **Przesyłki**. Na liście zleceń Polkuriera możesz wyszukiwać przesyłki, sprawdzać historię śledzenia i pobierać pojedyncze etykiety PDF. Odłączenie nie anuluje zleceń.
4. **Nowa przesyłka** obsługuje jedną paczkę standardową w Polsce, bez pobrania, usług dodatkowych, wyboru punktów i podjazdu kuriera. Podaj własny unikalny numer paczki, adresy i parametry. Przy kilku paczkach do tego samego zamówienia nadaj im odrębne numery. Wyceń przesyłkę, wybierz ofertę i potwierdź. Na produkcji potwierdzenie tworzy rzeczywiste zlecenie i może obciążyć saldo. Podjazd należy zorganizować osobno.

## Zachowanie integracji

API wymaga istniejącego klucza `SELLIO_INTEGRATION_ENCRYPTION_KEY` do szyfrowania tokenu. Token nie jest zwracany do panelu. Moduł korzysta z [WebService API Polkurier](https://www.polkurier.pl/api-docs/) przez serwer Sellnexo. Dostęp do operacji mają administrator i właściciel. Środowisko testowe jest domyślnym wyborem przy nowym połączeniu. Demo używa fikcyjnych danych i nie wykonuje żądań do przewoźnika.

Przed nadaniem integracja ponownie sprawdza ofertę i blokuje kolejne użycie tego samego numeru dla firmy, środowiska i konta. Jeśli wynik operacji jest niepewny, sprawdź najpierw zlecenia w Polkurierze. Nie ponawiaj nadania pod nowym numerem bez potwierdzenia, że poprzednie zlecenie nie powstało. Blokada w takim przypadku pozostaje do weryfikacji. Nie ma automatycznych ponowień ani automatycznego anulowania.

## Testy bez zleceń u przewoźnika

- `node --experimental-strip-types --test tests/polkurier.test.ts`
- `npx playwright test --config playwright.polkurier.config.ts`

Przed uruchomieniem produkcyjnym sprawdź na koncie sandbox wycenę, nadanie, odczyt numeru, historię oraz pobranie etykiety. Samo zapisanie połączenia i wycena nie uruchamiają nadania.
