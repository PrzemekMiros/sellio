# Retest OMS — poprawki lokalne z 20.12.2026

Materiały wejściowe: raport PDF i archiwum retestu dostarczone przez użytkownika, dotyczące rewizji `289aea3b`. Stan roboczy przed poprawkami: `aa2ea91`.

Odtworzenie oryginalnego zestawu na aktualnym kodzie: **30/35**, z niezgodnościami N1–N5. Testy korzystają z syntetycznych rekordów, atrap usług i lokalnej bazy PGlite.

| Przypadek | Poprawka i dowód |
| --- | --- |
| N1 | Pakowanie PrestaShop odczytuje produkt, nadpisanie, EAN, półkę i zdjęcie po kluczu `produkt:wariant`. WooCommerce zachowuje własną identyfikację. Test odrzuca EAN obcego produktu `7`, akceptuje `42:7`, sprawdza brak wariantu, nadpisanie i prawidłowe ukończenie pakowania. |
| N2 | Weryfikacja obejmuje liczbę, kolejność i tożsamość adresów zdjęć, także przy odpowiedzi potwierdzającej zapis. Obsługuje adresy tekstowe i obiekty `{url}`. Testy sprawdzają stary odczyt, opóźnione pojawienie się nowej galerii oraz wyczerpanie limitu odczytów. W każdym przypadku zapis PATCH następuje tylko raz. |
| N3 | Moduł PrestaShop 1.1.2 zwraca `combination_ids` dla każdego rodzica. Worker i finalna transakcja SQL sprawdzają kompletność wariantów. Testy obejmują brak manifestu, kompletny wariant, usunięcie ostatniej kombinacji oraz dane zapisane przez starszy worker. |
| N4 | Porównanie zamówienia korzysta z jawnych pól statusu i realizatora w stałej kolejności. Kolejność kluczy JSON nie blokuje pakowania; zmiana statusu, wersji lub realizatora nadal je blokuje. |
| N5 | Usunięcie ostatniej rejestracji sklepu usuwa lokalne zamówienia, zdarzenia i pakowanie w transakcji bazy. API ogranicza usunięcie do aktywnej firmy i nie kasuje danych osobno. Testy obejmują oba porządki usuwania, współdzieloną rejestrację, niezależne rekordy i wywołanie API. Raport sierot obejmuje również zamówienia oraz zdarzenia. |

Zaktualizowano atrapy testów katalogu i usuwania integracji do aktualnego kontraktu bazy. Rozszerzony retest został dodany do `npm run test:audit`, uruchamianego już w CI.

## Weryfikacja

- 355/355 testów Node, w tym retest API/SQL, testy katalogu, pakowania i bezpieczeństwa.
- Kontrola Astro bez błędów i ostrzeżeń.
- `npm run build:hostinger` zakończone powodzeniem.
- Test Playwright `tests/jobs-center.spec.ts` zaliczony.
- PHP lint, XML i zgodność zawartości ZIP ze źródłami modułów zaliczone.
- Lint zmienionych komponentów Ant Design bez uwag.

## Wdrożenie i ograniczenia

Zmiany są lokalne. Migracja `20261220120000_retest_integrity.sql` nie została wykonana na zdalnej bazie, a paczka `allsellioconnector-1.1.2.zip` nie została zainstalowana w sklepie.

Wdrożenie wymaga skoordynowanej aktualizacji bazy, backendu/workera i modułu PrestaShop. Do czasu aktualizacji modułu import bez manifestu zostanie zatrzymany, zachowując poprzedni katalog. Należy sprawdzić nowy moduł na kopii rzeczywistego sklepu przed instalacją produkcyjną.

Po odłączeniu ostatniego powiązania lokalne kopie zamówień, zdarzeń i pakowania nie są zachowywane. Dane źródłowego sklepu pozostają bez zmian. Historyczne sieroty raportuje `audit_orphan_records()`; migracja nie usuwa automatycznie danych o nieustalonym właścicielu.

Jeżeli Allegro przekształci adresy zdjęć tak, że nie można potwierdzić ich tożsamości, zadanie pozostanie niepotwierdzone i po ograniczonej liczbie odczytów otrzyma wynik niepewny. Nie nastąpi automatyczne powtórzenie zapisu.

Nie wykonano operacji na klientach ani testu obciążenia 10 sesjami. Lokalny test PHP potwierdza składnię i paczkę, a nie współpracę z konkretną instalacją PrestaShop/Base.com.
