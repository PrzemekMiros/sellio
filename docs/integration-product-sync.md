# Synchronizacja produktów a Base.com

W konfiguracji Allegro, eBay, WooCommerce i PrestaShop jest przełącznik
„Synchronizacja produktów”. Zmiana zapisuje się natychmiast, niezależnie od
formularza połączenia. Może ją zmienić właściciel połączenia w aktywnej firmie.

Gdy produktami zarządza Base.com, pozostaw przełącznik wyłączony. Nowe
połączenia mają go domyślnie wyłączonego. Włączenie nie uruchamia importu.
Migracja zachowuje dotychczasowe działanie istniejących połączeń; należy je
wyłączyć ręcznie, jeżeli mają służyć wyłącznie do innych funkcji.

Wyłączenie blokuje import katalogu WooCommerce/PrestaShop, pobieranie i zapis
stanów PrestaShop, odczyt inwentarza eBay oraz wysyłanie zmian ofert i zdjęć
do Allegro. Zadania importu sprawdzają ustawienie przed każdą stroną i przed
zapisem partii. Oczekujące publikacje/aktualizacje Allegro są zatrzymywane.
Wcześniej wysłane żądanie może się zakończyć; nie cofamy jego skutków ani nie
ponawiamy niepewnych zapisów. Odczyty służące weryfikacji ofert pozostają
dostępne. Ponowne włączenie wymaga ręcznego uruchomienia zatrzymanego zadania.

Katalog lokalny i jego lokalne opisy, wiadomości, zamówienia oraz połączenie
pozostają dostępne. To nie jest przełącznik całej integracji ani mechanizm
koordynacji z Base.com. Nie zmienia konfiguracji Subiekta, Fakturowni ani kurierów.

## Wdrożenie

1. Wykonaj `20261220220000_integration_product_sync.sql` w Supabase.
2. Wdróż API, worker i frontend z tej samej wersji.
3. W konfiguracji właściwego połączenia wyłącz synchronizację, jeśli produktami
   zarządza Base.com. Odśwież okno i sprawdź zapisany stan.

Tabela ma dostęp wyłącznie serwerowy i klucz obcy do połączenia z `ON DELETE
CASCADE`. Odświeżenie tokena nie nadpisuje ustawienia. Brak migracji lub błąd
odczytu blokuje operacje produktowe zamiast domyślnie je dopuszczać.
