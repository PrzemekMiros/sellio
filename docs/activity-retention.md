# Historia i logi: 7 dni

1. Wykonaj migrację `supabase/migrations/20261213190000_activity_events.sql`.
   Tworzy ona tabelę `activity_events`, indeks i polityki RLS używane przez
   endpoint `/v1/admin/activity`. Starsza migracja `20261213170000_activity_history.sql`
   dotyczy poprzedniego, niewykorzystywanego już magazynu `app_records`.
2. Wykonaj również migrację dodającą `user_email` do `activity_events`, a następnie
   wdróż frontend i backend Node, w tym `activity-maintenance`.
3. Sprawdź zapis działania i odczyt `/v1/admin/activity` po zalogowaniu.

Serwer ustala czas wpisu. Historia użytkownika jest filtrowana do ostatnich
168 godzin i pobierana stronami, bez ograniczania całego tygodnia do 250 wpisów.
Odczyt i zapis usuwają wygasłe wpisy danego użytkownika. Proces `backend/maintenance.ts`
usuwa wygasłe wpisy wszystkich użytkowników co godzinę również bez ruchu.
Wpis może zatem fizycznie pozostawać w tabeli do godziny po upływie retencji,
ale nie będzie już zwracany przez API. Ręczne czyszczenie nadal usuwa własną historię.

Zakres to zdarzenia istniejącego mechanizmu „Historia i logi”, nie logi hostingu,
historia zamówień ani kopie zapasowe Supabase. Retencję backupów ustawia się
osobno u dostawcy. Nie odtwarzamy zdarzeń, których wcześniejsze zapisy nie powiodły się.
Demo nadal korzysta z danych lokalnych i nie zapisuje działań do produkcyjnej bazy.
