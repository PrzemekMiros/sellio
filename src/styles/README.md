# Style Sellnexo

## Wspólny Tailwind

`tailwind.css` zawiera wspólny theme, semantyczne kolory i animacje.
Każde wejście deklaruje własne `@source`, aby logowanie i strona publiczna
nie ładowały utilities całego panelu. Klasy działają w Astro, React oraz
szablonach kontrolerów. Tailwind musi widzieć pełną nazwę klasy.

| Plik | Odpowiedzialność |
| --- | --- |
| `palette.css` | Kolory marki i zmienne motywów; bez układów stron. |
| `tailwind.css` | Wspólny theme, semantyczne tokeny i animacje Tailwinda. |
| `admin.css` | Panel, edytory i kontrakty starszych selektorów. Włącza Preflight. |
| `public.css` | Strona główna, marketing i poradniki; bez Preflight. |
| `auth.css` | Izolowany widok logowania i aktywacji; bez Preflight. |

Layout panelu importuje `palette.css` oraz `admin.css`. Strona główna importuje
paletę i `public.css`. `GuideLayout` osadza skompilowane style publiczne inline,
aby powłoka poradników była dostępna przed pierwszym renderowaniem. Dekoracje
hero są ograniczone do `body.home-site`, aby nie zmieniały nagłówków podstron.
Dokumentacja używa wspólnego theme i własnego importu Preflight oraz utilities.

## Jak dodawać style

- Układy, odstępy, rozmiary i responsywność zapisuj klasami Tailwinda w komponencie.
- Używaj `text-foreground`, `text-muted`, `bg-surface`, `bg-page`, `border-border`
  i `text-accent`. Tokeny rozwiązują się na elemencie, więc respektują motyw.
- Wygląd kontrolek Ant Design określaj przez `components/ui/admin-theme.ts`
  i `AdminAntProvider`. Do slotów używaj `classNames`, jeżeli komponent je udostępnia.
- Istniejące selektory wymagane przez kontrolery, starszy HTML, portale i SSR
  mają wspólne reguły z `@apply`. Nie zastępuj ich dodatkowymi arkuszami per ekran.
- CSS pozostaje dla zmiennych, złożonych dekoracji, animacji, formatowania
  otrzymanego HTML, izolacji druku i reguł przeglądarki. Nie zamieniaj takich reguł
  na nieczytelne ciągi arbitrary variants tylko dla wyeliminowania słowa CSS.
- Nie styluj generowanych klas Ant (`css-*`). Nie stosuj globalnych reguł
  natywnych inputów do wewnętrznych pól Ant Design.
- Nie przenoś układu do utilities bez usunięcia odpowiadających mu deklaracji:
  nieuwarstwione reguły CSS mają pierwszeństwo nad warstwą utilities.
- Przy starszych selektorach używaj `[line-height:...]` zamiast `leading-[...]`,
  jeśli wysokość linii ma nie wpływać na istniejące klasy rozmiaru tekstu.
  `leading-*` ustawia też `--tw-leading`.

## Weryfikacja

`npm run check:css` sprawdza składnię i importy, `npm run test:css` audytor,
a build sprawdza kompilację `@apply`. Migracje wymagają również kontroli
pierwszego renderowania, obu motywów, telefonu, otwartych modali i focusu.
Sprawdzenie samego `git diff --check` nie potwierdza wyglądu.
