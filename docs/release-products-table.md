# Wdrożenie tabeli produktów — 2026-12-11

## Zakres i bezpieczeństwo

Lista produktów używa React, Ant Design i modułu `@ant-design/pro-table` z rodziny ProComponents. Niepotrzebny ProLayout i jego podatna zależność `path-to-regexp` zostały usunięte. Backend, migracje, klucze i konfiguracja działających integracji nie są zmieniane w ramach przygotowania wydania. Nie rozłączaj ani nie podłączaj ponownie sklepów.

W drzewie roboczym są też wcześniejsze zmiany design systemu i ustawień konta. Przed utworzeniem wydania przejrzyj cały zakres `git diff` i pliki nieśledzone; nie publikuj przypadkowo samego pliku tabeli bez komponentów, adaptera i lockfile. Zrzuty w `artifacts` nie są wymagane do działania aplikacji.

## Powtarzalna kontrola lokalna

1. Użyj wersji Node i npm zgodnych z zainstalowanym Astro: Node >=22.23.4, npm >=9.6.5. Testy serwerowe korzystają z eksperymentalnego mockowania modułów; lokalnie sprawdzono Node 26.13.0. Lokalne npm 9.5.1 zgłasza ostrzeżenie wersji — przed czystą instalacją w CI użyj wspieranej wersji.
2. W czystym checkout uruchom `npm ci`, następnie `npx playwright install chromium`.
3. Uruchom `npm run verify:release`. Skrypt kończy się przy pierwszym błędzie: audit (high/critical), typy, testy API/Allegro/eBay, testy UI, test gotowego bundla, produkcyjny build wraz z kontrolami dokumentacji i SEO.

Testy readiness korzystają z osobnego portu 4325 i katalogów `.astro/readiness*`. Nie uruchamiaj dwóch zestawów readiness jednocześnie. Test produkcyjny buduje osobny artefakt z testową konfiguracją Supabase i przechwytuje ruch do API — NIE potwierdza działania usług na żywo. Nie publikuj `.astro/readiness-dist`. Właściwy build powstaje w `dist` ze zwykłej konfiguracji środowiska.

## Wyniki kontroli lokalnych — 2026-12-11

Zakończone powodzeniem: typy (0 błędów, 8 wskazówek), build (107 stron i 9 testów artefaktów), API (72), Allegro (54), eBay (7), UI produktów/design systemu (12), bundle produkcyjny (1) i wybrane testy sesji/ładowania produktów (4). Uruchomiono poszczególne kontrole; agregujący skrypt `verify:release` dodano do kolejnych wydań. Nie uruchomiono całej pozostałej kolekcji testów przeglądarkowych ani testów integracji na żywo.

## Znane ograniczenia

- Audit pozostawia 4 wpisy moderate w łańcuchu Astro → SVGO → css-select/css-what. Zero high/critical po usunięciu ProLayout. Brak bezpiecznej automatycznej poprawki w obecnym zakresie zależności; nie używaj `npm audit fix --force` (proponuje downgrade Astro). Wymaga dalszego śledzenia i decyzji właściciela wydania; nie jest to pełny audyt bezpieczeństwa.
- Bundle tabeli ma około 1,67 MB przed kompresją; build zgłasza próg 500 kB. Sprawdź pierwsze ładowanie na wolniejszym łączu na stagingu. Nie podniesiono progu tylko po to, aby ukryć ostrzeżenie.
- Operacje zbiorcze dotyczą wczytanego katalogu. Przy przekroczeniu limitu pobierania tabela informuje o niepełnej liczbie produktów.

## Przed publikacją

- Zachowaj identyfikator aktualnego, działającego wdrożenia i możliwość jego przywrócenia u hosta. Zrób kopię danych przed testami zapisów.
- Zweryfikuj konfigurację środowiska builda i funkcji na docelowym hoście bez zmiany kluczy, adresów callback/webhook lub kont integracji. Nie kopiuj testowych zmiennych z konfiguracji Playwright.
- Uruchom preview/staging. Upewnij się, że jego backend i funkcje cykliczne nie zapisują do produkcyjnych sklepów. Sam osobny adres frontendu nie izoluje danych.
- Po zalogowaniu porównaj listę magazynów i liczbę produktów ze starą wersją; sprawdź wyszukiwanie, status, dostępność, paginację, zaznaczenia i ponowne otwarcie edytora. Nie powinno być błędów JS ani nieoczekiwanych 401/403/5xx.
- Edycję i częściowe błędy operacji zbiorczych sprawdzaj na dedykowanych produktach testowych. Usuwania, generowania AI i publikacji Allegro nie testuj na rzeczywistym katalogu bez osobnej zgody.
- Dopiero po tych kontrolach i akceptacji ograniczeń publikuj zatwierdzone wydanie. Przygotowanie lokalne nie jest zgodą na automatyczny deploy.

## Po wdrożeniu i rollback

Sprawdź logowanie, odczyt produktów oraz istniejące integracje bez ich ponownej autoryzacji. Przez pierwszą godzinę obserwuj logi backendu, błędy przeglądarki, 401/403/5xx i czas ładowania listy. Przy błędach autoryzacji, pustej liście mimo istniejących danych, błędnym wyborze sklepu albo uszkodzeniu zapisów wstrzymaj operacje zbiorcze i przywróć poprzedni artefakt wdrożenia u hosta. Następnie ponownie sprawdź logowanie i odczyt katalogu.

Rollback kodu nie cofa zmian danych wykonanych przez użytkowników. Nie powtarzaj automatycznie operacji o nieznanym wyniku; najpierw sprawdź zapis w katalogu i stan oferty na marketplace. To wydanie nie wymaga migracji bazy.
