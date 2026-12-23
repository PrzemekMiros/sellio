# Tłumaczenia rozmów

Skrzynki Allegro i eBay korzystają ze wspólnego widoku rozmów i pozwalają czytać wiadomości klienta po polsku oraz pisać polski szkic z edytowalną wersją do wysłania w jednym z 15 języków. Dostępne są angielski, czeski, niemiecki, francuski, hiszpański, włoski, węgierski, słowacki, rumuński, niderlandzki, ukraiński, bułgarski, litewski, szwedzki i portugalski (wariant europejski). Tryb rozmowy (automatyczny, wybrany język, polski lub bez tłumaczenia) jest zapamiętywany w przeglądarce per kanał i wątek. Teksty i tłumaczenia nie są zapisywane w localStorage; pamięć podręczna działa do opuszczenia widoku (maksymalnie 250 wpisów na zamontowaną skrzynkę).

## Konfiguracja

Rzeczywiste tłumaczenia wymagają osobnego klucza API i modelu w **Ustawienia → Email responder**. Korzystają z tej samej konfiguracji co szkice odpowiedzi, ale bez instrukcji stylu i historii marki. Serwer wywołuje Responses API z `store: false`; nie wysyła tłumaczeń do marketplace. Endpoint `POST /v1/admin/ai/message-translations` wymaga uwierzytelnienia i używa konfiguracji bieżącego użytkownika.

Demo korzysta wyłącznie z lokalnych przykładów. Przycisk **Wstaw odpowiedź** i szkic AI pozwalają przejść cały proces bez płatnych wywołań. Własny tekst w demo pokazuje informację o ograniczeniu, zamiast udawać poprawne tłumaczenie. Rzeczywista skrzynka eBay korzysta z tego samego interfejsu, pobiera wiadomości z konta eBay oraz używa skonfigurowanego AI do tłumaczeń i szkiców. Dopiero przycisk wysyłki lub Ctrl+Enter wysyła zatwierdzoną odpowiedź do eBay.

## Zachowanie

W **Email responder → Typowe odpowiedzi** można zapisać do 10 wzorców: temat lub sytuację (120 znaków) i treść odpowiedzi (2000 znaków). Wzorce są używane przez **Napisz z AI** w Allegro i eBay, dopasowywane do rozmowy i pozostają szkicami do sprawdzenia. Nie zmieniają tłumaczenia wiadomości. Wpisy można edytować i usuwać, a zmiany zatwierdza przycisk **Zapisz konfigurację**.

- Najnowsza wiadomość klienta jest analizowana od razu; pozostałe tłumaczą się po wejściu w widoczny obszar historii.
- Polski szkic jest tłumaczony po 750 ms przerwy w pisaniu. Nieaktualne odpowiedzi API nie zmieniają bieżącej wersji.
- Ręcznie poprawiona wersja w języku klienta jest zachowana przy zmianie rozmowy. Zmiana polskiego źródła wymaga nowego tłumaczenia.
- Wysyłka i Ctrl+Enter wymagają aktualnego, niepustego tekstu do 2000 znaków. Błąd tłumacza nie powoduje wysyłki polskiego tekstu. Wyłączenie tłumaczenia jest jawnym wyborem użytkownika.
- Identyfikatory zawierające cyfry, adresy URL, adresy e-mail i wartości liczbowe/kwoty są zastępowane znacznikami i przywracane po weryfikacji. To nie zastępuje sprawdzenia znaczenia tłumaczenia przez użytkownika.
- Język spoza listy obsługiwanych języków wymaga ręcznego wyboru sposobu odpowiedzi. Oryginał wiadomości jest zawsze dostępny.

Testy lokalne wykorzystują kontrolowane odpowiedzi API. Nie potwierdzają działania z produkcyjnym modelem ani wysyłki do rzeczywistego konta marketplace.
