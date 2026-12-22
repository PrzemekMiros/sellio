# Historia i logi: 7 dni

1. Wykonaj migrację `supabase/migrations/20261213190000_activity_events.sql`.
   Tworzy ona tabelę `activity_events`, indeks i polityki RLS używane przez
   endpoint `/v1/admin/activity`. Starsza migracja `20261213170000_activity_history.sql`
   dotyczy poprzedniego, niewykorzystywanego już magazynu `app_records`.
2. Wykonaj również migrację dodającą `user_email` do `activity_events`, a następnie
   wdróż frontend i backend Node, w tym `activity-maintenance`.
3. Przed wdrożeniem nowego backendu wykonaj migrację
   `supabase/migrations/20261222180000_activity_organization.sql`.
   Dodaje firmę do zdarzeń i odczyt zespołowy przez RLS. Starsze wpisy są
   przypisywane tylko autorom z jedną firmą. Wpisy autorów z wieloma firmami
   pozostają nieprzypisane i nie pojawiają się w historii firmy; wymagają
   ustalenia źródłowej firmy, nie wolno kopiować ich do wszystkich firm.
4. Sprawdź zapis działania i odczyt `/v1/admin/activity` po zalogowaniu.

Serwer ustala czas, autora i aktywną firmę wpisu. Historia wszystkich użytkowników
tej firmy (również zwykłych członków) jest filtrowana do ostatnich
168 godzin i pobierana stronami, bez ograniczania całego tygodnia do 250 wpisów.
Odczyt próbuje usunąć wygasłe wpisy; błąd czyszczenia nie blokuje historii. Proces `backend/maintenance.ts`
usuwa wygasłe wpisy wszystkich użytkowników co godzinę również bez ruchu.
Wpis może zatem fizycznie pozostawać w tabeli do godziny po upływie retencji,
ale nie będzie już zwracany przez API. Ręczne czyszczenie nadal usuwa tylko własne
wpisy z aktywnej firmy; interfejs ponownie pobiera pozostałe wpisy zespołu.
Odczyt i zapis używają tokenu zalogowanego użytkownika oraz publicznego klucza
Supabase. RLS wymaga członkostwa w firmie, a zapis dodatkowo zgodności autora.
Nagłówek `X-Organization-Id` jest sprawdzany przez API; nie można nim wybrać
cudzej firmy. Zdarzenia nie są udostępniane globalnie między firmami.

Zakres to zdarzenia istniejącego mechanizmu „Historia i logi”, nie logi hostingu,
historia zamówień ani kopie zapasowe Supabase. Retencję backupów ustawia się
osobno u dostawcy. Nie odtwarzamy zdarzeń, których wcześniejsze zapisy nie powiodły się.
Demo nadal korzysta z danych lokalnych i nie zapisuje działań do produkcyjnej bazy.
