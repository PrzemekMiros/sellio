# Sellnexo na VPS Hostinger

## Timeout SSH w GitHub Actions

Jeżeli po trzech próbach klient SSH zgłosi timeout połączenia TCP z portem 22,
workflow uruchomi `deploy-retry` na nowym runnerze dla tego samego SHA.
Nowy runner może korzystać z tej samej sieci. Drugi timeout kończy workflow błędem.
Błędy uwierzytelnienia, weryfikacji hosta, zerwanie sesji i błędy zdalnego
skryptu kończą zadanie bez automatycznego ponowienia. Po zerwaniu sesji sprawdź
aktywne wydanie i stan kontenerów przed ręcznym wznowieniem.

## Stan wdrożenia 2026-12-20

Aktywne wydanie: `354ce665bbde3c38e6e456e954873fe544df84cf`. Testy i publikacja
obrazów w Actions przeszły; połączenie runnera do portu SSH 22 zakończyło się
timeoutem przed uruchomieniem skryptu. Wdrożenie tych samych obrazów dokończono
przez administracyjne SSH, z blokadą wdrożenia, kontrolą zdrowia i możliwością
przywrócenia poprzedniego wydania. Wszystkie pięć kontenerów jest zdrowych;
produkcyjny test przeglądarkowy demo i logowania przeszedł. Przy przełączeniu
proxy kontrola HTTP raz zwróciła 404; ponowienie zakończyło się sukcesem.

SSH z komputera administratora działa. Sprawdzone reguły INPUT dopuszczają ruch,
UFW jest nieaktywne, a fail2ban nie jest zainstalowany. Nie ustalono przyczyny
timeoutu z sieci runnera ani stanu zapory po stronie dostawcy. Lokalna poprawka
workflow dodaje `ConnectTimeout=15` i `ConnectionAttempts=3`: ponawia zestawianie
połączenia, nie wykonanie zdalnego polecenia. Nie jest to dowód usunięcia przyczyny
problemu sieciowego. Historyczny run Actions nadal ma status failure.

## Stan wdrożenia 2026-12-17

Pierwsze wdrożenie przesłano bezpośrednio przez SCP z lokalnego buildu (bez
publikacji GitHub/GHCR). Wersja znajduje się w
`/opt/sellnexo/releases/20261217-hostinger-01`. Obrazy site, panel i runtime
zbudowano na VPS. Kolejne automatyczne wydania zmieniają dowiązanie
`/opt/sellnexo/current` na katalog SHA commita.

Uruchomiono site, panel, API, worker i maintenance; wszystkie pięć kontenerów
ma status healthy. HTTPS domeny głównej i ekranu logowania zwraca 200,
`https://app.sellnexo.pl/api/health` zwraca `{"ok":true}`. www i HTTP
przekierowują na HTTPS domeny głównej. n8n i Hermes pozostały uruchomione.
Użytkownik uzupełnił `/opt/sellnexo/shared/runtime.env` (root, prawa 600).
Panel przebudowano z publicznymi zmiennymi Supabase; do lokalnego buildu nie
pobierano sekretów serwera. Plik runtime.env w katalogu Compose jest dowiązaniem
do tego współdzielonego pliku.

Test Playwright na rzeczywistym `https://app.sellnexo.pl` potwierdził renderowanie
i odświeżanie centrum zadań demo, brak poziomego overflow przy szerokości 390 px,
ekran logowania oraz brak błędów konsoli i brakujących zasobów. Cztery testy
`test:hostinger` również przeszły. Nie zweryfikowano jeszcze logowania na konto
użytkownika, autoryzacji integracji ani rzeczywistego importu zamówień.
Test przeglądarkowy można uruchomić z `HOSTINGER_TEST_BASE_URL=https://app.sellnexo.pl`.

Kod wdrożenia znajduje się w repozytorium. Wynik konkretnego automatycznego wydania
sprawdzaj w GitHub Actions oraz przez odczyt dowiązania `/opt/sellnexo/current`.

## Podział aplikacji

Jedno repozytorium, pięć niezależnych usług. Strona publiczna i panel mają osobne
obrazy oraz katalogi wynikowe. Strona nie otrzymuje sekretów API ani kodu serwera.
Wspólne komponenty i tokeny pozostają w jednym źródle; nie kopiujemy ich do drugiego
repozytorium. Obecny build Astro jest wspólny, a `build:hostinger` rozdziela wynik.
To rozdzielenie wdrożeń, nie dwie niezależne aplikacje źródłowe Astro. Późniejsze
przeniesienie do `apps/site`, `apps/panel`, `packages/ui` jest możliwe, ale nie jest
warunkiem migracji hostingu.

| Usługa | Adres / przeznaczenie | Sekrety |
| --- | --- | --- |
| site | sellnexo.pl; www przekierowuje na domenę główną | brak |
| panel | app.sellnexo.pl; / przekierowuje na /admin/ | brak |
| api | app.sellnexo.pl/api/* oraz /v1/* | runtime.env |
| worker | import zamówień, współbieżność 1, bez publicznego portu | runtime.env |
| maintenance | czyszczenie historii co godzinę i tokeny Allegro co 6 h | runtime.env |

Wykorzystujemy istniejący Traefik z siecią hosta, providerem Docker,
entrypoint `websecure` i resolverem `letsencrypt`. Compose tworzy własną sieć
`sellnexo`; Traefik na hoście Linux łączy się z adresami kontenerów tej sieci.
Nie publikuje portów kontenerów na VPS, nie dotyka projektów n8n ani Hermes.
Łączny limit RAM nowych usług wynosi około 1,9 GiB. To limity, nie rezerwacje.
Kompilację najlepiej wykonywać w GitHub Actions, aby nie obciążać 2 vCPU VPS.

API korzysta z `backend/handlers` i `backend/lib` w Node 24.
Lokalne `npm run backend` uruchamia `backend/api.ts`; wdrożenie używa zbudowanego
`api.mjs`. Worker i maintenance mają osobne entrypointy.

## 1. Przygotowanie bazy i integracji

- Zachowaj istniejący projekt Supabase. Zrób backup i sprawdź odtworzenie.
- Zastosuj brakujące migracje w kolejności; w szczególności
  `supabase/migrations/20261217120000_durable_jobs.sql`. Nie uruchamiaj ponownie
  wszystkich migracji na istniejącej bazie bez sprawdzenia historii.
- Supabase Authentication → URL Configuration: Site URL
  `https://app.sellnexo.pl`; dopuszczony Redirect URL
  `https://app.sellnexo.pl/logowanie` oraz warianty używane przez zaproszenia
  i reset hasła (`https://app.sellnexo.pl/logowanie?zaproszenie=1`).
- Allegro: zarejestruj callback `https://app.sellnexo.pl/api/allegro/callback`.
- eBay: ustaw Accepted URL dla używanego RuName na
  `https://app.sellnexo.pl/api/ebay/callback`.
- Zachowaj dokładnie dotychczasowe klucze szyfrujące Allegro, eBay, AI i skrzynki
  pocztowe. Zmiana kluczy uniemożliwi odczyt zapisanych połączeń.
- Sesje localStorage nie przechodzą pomiędzy domenami: użytkownicy zalogują się
  ponownie. Dokończ lub ponów rozpoczęte wcześniej autoryzacje OAuth na nowej domenie.
- W konektorach WooCommerce/PrestaShop/Subiekt zmień bazowy adres API na
  `https://app.sellnexo.pl`. Stary adres na domenie głównej przekierowuje 308,
  ale nie każdy konektor przenosi nagłówek Authorization między domenami.

## 2. Przygotowanie obrazów w GitHub

### Autodeploy

Workflow `Hostinger deploy` uruchamia się po pushu do `main` oraz ręcznie.
Testuje aplikację, publikuje trzy obrazy GHCR oznaczone pełnym SHA commita,
a następnie wywołuje na VPS `/opt/sellnexo/deploy-release.sh`.
Sekrety repozytorium: `HOSTINGER_DEPLOY_KEY` i `HOSTINGER_KNOWN_HOSTS`.
Klucz SSH ma wymuszone polecenie i `restrict`; nie służy do zwykłej sesji SSH.
Tymczasowy `GITHUB_TOKEN` pozwala pobrać Compose z tego samego commita i obrazy;
dane logowania do rejestru są usuwane po wdrożeniu. Nie ma stałego PAT na VPS.

Wersje trafiają do `/opt/sellnexo/releases/<SHA>`. `release.env` zapisuje tag obrazu,
a `/opt/sellnexo/current` zmienia się dopiero po zdrowych kontenerach i testach HTTPS.
Błąd aktualizacji przywraca poprzedni Compose i przypięte obrazy. Blokada `flock`
i concurrency workflow zapobiegają równoczesnym wdrożeniom. Migracje bazy nie są
wykonywane automatycznie; wymagają osobnego sprawdzenia zgodności z poprzednią wersją.
Skrypt serwerowy aktualizuje administrator, nie sam pipeline.

`bash tests/deploy-release.test.sh` sprawdza na atrapach odrzucanie poleceń,
rollback po błędzie, promocję zdrowej wersji i ponowne wywołanie tego samego SHA.

Najpierw zmiany muszą zostać zapisane w commicie i wysłane do repozytorium.
Przygotowanie plików lokalnie nie oznacza, że są już na GitHubie.

W repozytorium Settings → Secrets and variables → Actions → Variables ustaw:

- `PUBLIC_SUPABASE_URL`
- `PUBLIC_SUPABASE_PUBLISHABLE_KEY` (publiczny klucz, nigdy service-role)
- `PUBLIC_ALLEGRO_CONTACT_EMAIL`

Push do `main` uruchamia workflow **Hostinger deploy**. Można go także uruchomić
ręcznie z tej gałęzi. Weryfikuje kod i testy, publikuje trzy obrazy GHCR oznaczone
pełnym SHA commita i wdraża je na VPS zgodnie z opisem powyżej.
Serwerowych sekretów nie umieszczaj w argumentach budowania ani publicznych zmiennych.
Zachowaj SHA ostatniej działającej wersji do wycofania aktualizacji.

## 3. Jednorazowe przygotowanie VPS

Poniższy wariant ręczny dotyczy nowego serwera. Na skonfigurowanym VPS używamy
układu `releases`, `current` i `shared` opisanego powyżej; nie klonuj repozytorium
na istniejącą instalację i nie twórz drugiego runtime.env.

Potrzebny Docker Compose co najmniej 2.30 (obsługa `env_file: format: raw`).

```bash
docker compose version
git clone https://github.com/PrzemekMiros/sellio.git /opt/sellnexo
cd /opt/sellnexo
```

Jeżeli repozytorium jest prywatne, użyj klucza wdrożeniowego SSH z uprawnieniem
odczytu. Nie umieszczaj tokenu w URL ani historii poleceń. Jeśli `/opt/sellnexo`
już istnieje, sprawdź jego zawartość zamiast ponownie klonować.

```bash
cd /opt/sellnexo/deploy/hostinger
umask 077
cp runtime.env.example runtime.env
nano runtime.env
```

Uzupełnij istniejące wartości u siebie na serwerze. Nie wysyłaj ich na czat.
Plik jest ignorowany przez Git i wykluczony z kontekstu Docker. Compose odczytuje
wartości dosłownie; nie dodawaj cudzysłowów. Plik otrzymują tylko API, worker i
maintenance. Brak danych opcjonalnej integracji wyłącza jej konfigurację.

W przypadku prywatnych obrazów zaloguj VPS do GHCR kontem/tokenem mającym tylko
`read:packages`; podaj token w interaktywnym pytaniu o hasło:

```bash
docker login ghcr.io -u PrzemekMiros
```

## 4. Uruchomienie

Ustaw SHA udanego workflow (pełne 40 znaków, nie słowo `local`):

```bash
export RELEASE=TU_PELNY_SHA_COMMITA
docker compose config --quiet
docker compose pull
docker compose up -d --no-build
docker compose ps
```

Publiczny DNS `sellnexo.pl`, `www.sellnexo.pl`, `app.sellnexo.pl` musi wskazywać
VPS `2.24.172.229`. Let’s Encrypt wymaga dostępu do portu 80 i poprawnej delegacji
DNS. Przy DNSSEC po zmianie operatora upewnij się, że nie pozostał stary rekord DS.
Pocztowe A/MX/TXT pozostają zgodne z konfiguracją dostawcy poczty.

```bash
curl -I https://sellnexo.pl/
curl -I https://www.sellnexo.pl/
curl -I https://app.sellnexo.pl/logowanie
curl -fsS https://app.sellnexo.pl/api/health
docker compose exec worker node -e "fetch('http://127.0.0.1:9091/health').then(async r=>{console.log(await r.text());process.exit(r.ok?0:1)})"
```

Nie stosuj `curl -k` do potwierdzania certyfikatu. Healthcheck kontenera nie
zastępuje testu z Internetu. Przed propagacją można sprawdzić routing przez
`curl --resolve app.sellnexo.pl:443:2.24.172.229 https://app.sellnexo.pl/logowanie`,
ale certyfikat zostanie wydany dopiero po spełnieniu publicznego challenge.

## 5. Sprawdzenie działania i aktualizacje

Sprawdź logowanie, odświeżenie strony po zalogowaniu, zaproszenie użytkownika,
reset hasła, zapis produktu i odczyt po odświeżeniu, ponowne połączenie Allegro/eBay,
konektor sklepu oraz import i restart workera zgodnie z `docs/reliability.md`.
Testy lokalne z atrapami nie potwierdzają działania tych integracji produkcyjnie.

Aktualizacja: ustaw nowe `RELEASE`, wykonaj `pull` oraz `up -d --no-build`.
Sama strona może być wdrożona niezależnie:

```bash
docker compose pull site
docker compose up -d --no-build --no-deps site
```

Wycofanie: ustaw poprzednie SHA i wykonaj te same polecenia. Nie usuwaj bazy ani
tabel kolejki i nie cofaj destrukcyjnie migracji. Przy zmianach konfiguracji
zachowaj także kopię poprzedniego Compose. Nie skaluj maintenance powyżej jednej
instancji. Harmonogram wykonuje zaległą konserwację po starcie; nie odtwarza każdej
pominiętej godziny. Po przełączeniu wyłącz stare zadania harmonogramu w Netlify.

`restart: unless-stopped` wznawia zakończony proces. Sam status `unhealthy` nie
restartuje automatycznie kontenera: skonfiguruj alerty i zewnętrzne sprawdzanie
`/api/health`, a także alarmy dla `overdue`, `expiredLeases` i `unknown` workera.
Backup plików VPS trzymaj poza VPS; backup Supabase i test odtworzenia osobno.

## Lokalna weryfikacja

```bash
npm ci
npm run check
npm run build:hostinger
npm run test:hostinger
npm run test:hostinger:browser
npm run test:hostinger:docker
npm run test:jobs
```

Docker pakuje gotowy katalog `dist-hostinger`; nie kompiluje ponownie aplikacji.
Opcjonalny build lokalny wymaga Node 24, `npm ci` i poprawnych publicznych zmiennych
w `.env` przed `npm run build:hostinger`. Następnie wykonaj z katalogu repozytorium:
`docker compose -f deploy/hostinger/compose.yaml build site panel api`.
Domyślny tag to `local`. Na VPS preferuj gotowe obrazy CI, aby nie kompilować na 2 vCPU.

Konfiguracja opiera się na dokumentacji:
- https://doc.traefik.io/traefik/reference/routing-configuration/other-providers/docker/
- https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/

Wdrożenie zdalne, DNS/HTTPS, rzeczywiste sekrety, migracje produkcyjnej bazy i
konfiguracja OAuth wymagają wykonania na docelowych usługach. Pliki w repozytorium
same ich nie zmieniają.
